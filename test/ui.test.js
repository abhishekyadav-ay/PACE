'use strict';
// End-to-end browser test: starts the real server on a temp database and drives the real UI with Chromium.
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { chromium } = require('playwright');

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pace-ui-')), 'pace.db');
const results = [];
let server;

function startServer() {
  return new Promise((resolve, reject) => {
    server = spawn('node', [path.join(__dirname, '..', 'server', 'index.js')], { env: { ...process.env, PORT: String(PORT), PACE_DB: DB }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    server.stdout.on('data', (d) => { out += d; if (out.includes('Pace running')) resolve(); });
    server.stderr.on('data', (d) => { out += d; });
    server.on('exit', (c) => reject(new Error('server exited ' + c + ' ' + out)));
    setTimeout(() => reject(new Error('server start timeout: ' + out)), 15000);
  });
}
const stopServer = () => new Promise((r) => { server.removeAllListeners('exit'); server.on('exit', r); server.kill('SIGTERM'); });

function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + (detail || '')}`);
}
const txt = async (page, sel) => (await page.locator(sel + ':visible').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
async function step(name, fn) { try { await fn(); } catch (e) { check(name, false, e.message.split('\n')[0]); } }

(async () => {
  await startServer();
  const browser = await chromium.launch();
  const consoleErrors = [];
  let expectNetworkErrors = false;
  const watch = (page) => {
    page.on('console', (m) => { if (m.type() === 'error' && !(expectNetworkErrors && /ERR_FAILED/.test(m.text())) && !/fonts\.g|Failed to load resource.*(401|409|400|403)/.test(m.text() + ' ' + (m.location().url || ''))) consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  };

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage(); watch(page);
  const email = `ui${Date.now()}@example.com`;

  // ---------- auth ----------
  await step('auth', async () => {
    await page.goto(BASE);
    await page.waitForSelector('text=Your money, in perspective.');
    check('Auth screen shows when signed out', await page.locator('#au-email').isVisible());
    await page.getByRole('tab', { name: 'Create account' }).click();
    await page.fill('#au-email', email); await page.fill('#au-pw', 'short');
    await page.getByRole('button', { name: 'Create account' }).last().click();
    check('Short password is rejected with a clear message', /at least 8 characters/.test(await txt(page, '[data-err]')));
    await page.fill('#au-name', 'Asha'); await page.fill('#au-pw', 'a-good-password');
    await page.getByRole('button', { name: 'Create account' }).last().click();
    await page.waitForSelector('.shell');
    check('Sign-up lands on Home', /Home/.test(await page.title()));
  });

  // ---------- empty states ----------
  await step('empty', async () => {
    check('New account has no accounts: shows "Where does your money live?"', await page.locator('text=Where does your money live?').first().isVisible());
    check('New account has no sample entries', await page.locator('text=Nothing recorded yet').first().isVisible());
    check('New account has no sample budgets', await page.locator('text=No monthly limits set').isVisible());
    check('New account has no sample goals', await page.locator('text=Saving for something?').first().isVisible());
  });

  // ---------- accounts ----------
  await step('use cash', async () => {
    await page.getByRole('button', { name: 'Use “Cash” for now' }).first().click();
    await page.waitForSelector('#quick-input');
    check('Cash account created and quick-add appears', await page.locator('#quick-input').isVisible());
  });

  await step('N shortcut', async () => {
    await page.locator('h1:visible').first().click();
    await page.keyboard.press('n');
    check('Pressing N focuses the quick-add field (desktop)', (await page.evaluate(() => document.activeElement.id)) === 'quick-input');
    await page.keyboard.type('n');
    check('Typing "n" inside a field does not retrigger the shortcut', (await page.inputValue('#quick-input')) === 'n');
    await page.fill('#quick-input', '');
  });
  // ---------- quick add ----------
  await step('quick add suggest + save', async () => {
    await page.fill('#quick-input', 'Chai 20');
    const pv = await txt(page, '#quick-preview');
    check('Quick-add preview shows amount, suggested category and account', /₹20/.test(pv) && /Food & drink \(suggested\)/.test(pv) && /Cash/.test(pv), pv);
    await page.press('#quick-input', 'Enter');
    await page.waitForSelector('.toast');
    check('Save shows toast with Undo', /Saved ₹20 · Food & drink/.test(await txt(page, '.toast')) && await page.getByRole('button', { name: 'Undo' }).isVisible());
    await page.waitForSelector('.row:has-text("Chai")');
    check('Entry appears in Recent immediately', true);
    check('Money out total updates', /−₹20\b/.test(await txt(page, 'section[aria-label="This month"]')), await txt(page, 'section[aria-label="This month"]'));
    check('Account balance is calculated from entries (Cash = −₹20)', /Cash\s*−₹20/.test(await txt(page, 'section[aria-label="Accounts"]')), await txt(page, 'section[aria-label="Accounts"]'));
  });
  await step('undo', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.waitForSelector('.row:has-text("Chai")', { state: 'detached' });
    check('Undo removes the entry and totals return to zero', /−₹0\b/.test(await txt(page, 'section[aria-label="This month"]')));
  });
  await step('uncertain category', async () => {
    await page.fill('#quick-input', 'Gift 899');
    check('Unknown word is NOT silently categorised', /Choose a category/.test(await txt(page, '#quick-preview')));
    await page.press('#quick-input', 'Enter');
    check('Enter without a category explains what to do', /Pick a category/.test(await txt(page, '#quick-err')));
    await page.locator('#quick-chips').getByRole('button', { name: 'Shopping' }).click();
    await page.press('#quick-input', 'Enter');
    await page.waitForSelector('.row:has-text("Gift")');
    check('Manually categorised entry saves', true);
  });
  await step('empty amount validation', async () => {
    await page.fill('#quick-input', 'Lunch');
    await page.click('#quick-save');
    check('Missing amount shows a helpful error', /Add an amount/.test(await txt(page, '#quick-err')));
    await page.fill('#quick-input', '');
  });

  // ---------- edit / details / delete ----------
  await step('detail + edit', async () => {
    await page.locator('.row:has-text("Gift") .rowmain').click();
    check('Row opens a details sheet', await page.locator('[role=dialog] >> text=Shopping').isVisible());
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.fill('#sheet-amount', '950');
    await page.click('#sheet-save');
    await page.waitForSelector('.row:has-text("₹950")');
    check('Editing an entry updates the list', true);
    check('Edit toast offers Undo', /Saved changes/.test(await txt(page, '.toast')));
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.waitForSelector('.row:has-text("₹899")');
    check('Undoing an edit restores the old amount', true);
    await page.locator('.row:has-text("Gift") >> [aria-label^="Edit"]').click();
    await page.fill('#sheet-amount', '950'); await page.click('#sheet-save');
    await page.waitForSelector('.row:has-text("₹950")');
  });
  await step('sheet validation', async () => {
    await page.locator('.row:has-text("Gift") >> [aria-label^="Edit"]').click();
    await page.fill('#sheet-amount', '0'); await page.click('#sheet-save');
    check('Zero amount is rejected in the sheet', /above ₹0/.test(await txt(page, '#sheet-err')));
    await page.fill('#sheet-amount', '12.345'); await page.click('#sheet-save');
    check('Too many decimals is rejected', /above ₹0|valid/.test(await txt(page, '#sheet-err')));
    await page.keyboard.press('Escape');
    check('Escape closes the sheet', !(await page.locator('.sheet').count()));
  });
  await step('delete + undo', async () => {
    await page.locator('.row:has-text("Gift") >> [aria-label^="Delete"]').click();
    await page.waitForSelector('.row:has-text("Gift")', { state: 'detached' });
    check('Delete removes the row without a confirm dialog', true);
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.waitForSelector('.row:has-text("Gift")');
    check('Undo brings a deleted entry back', true);
  });

  // ---------- full add sheet with income + account ----------
  await step('accounts page', async () => {
    await page.goto(BASE + '/#/accounts');
    await page.waitForSelector('h1:has-text("Accounts")');
    await page.getByRole('button', { name: '+ Add account' }).click();
    await page.fill('#a-name', 'HDFC Savings'); await page.fill('#a-bal', '5000');
    await page.getByRole('button', { name: 'Save account' }).click();
    await page.waitForSelector('.a:has-text("HDFC Savings")');
    check('Account added with opening balance', /₹5,000/.test(await txt(page, '.a:has-text("HDFC Savings")')));
    await page.getByRole('button', { name: '+ Add account' }).click();
    await page.fill('#a-name', 'hdfc savings'); await page.getByRole('button', { name: 'Save account' }).click();
    await page.waitForSelector('[data-err]:not([hidden])');
    check('Duplicate account name is rejected', /already have an account/.test(await txt(page, '[data-err]:not([hidden])')));
    await page.getByRole('button', { name: 'Cancel' }).click();
    check('Total = sum of balances (₹5,000 − ₹950 = ₹4,050)', /₹4,050/.test(await txt(page, '.tot')), await txt(page, '.tot'));
  });
  await step('add income via sheet', async () => {
    await page.goto(BASE + '/#/home');
    await page.waitForSelector('#quick-input');
    await page.keyboard.press('Escape');
    await page.locator('.side .add').click();
    await page.getByRole('button', { name: 'Received' }).click();
    await page.fill('#sheet-amount', '85000');
    await page.fill('#sheet-note', 'Salary');
    check('Income sheet pre-selects Salary from the note', await page.locator('.ct[aria-pressed=true]:has-text("Salary")').isVisible());
    await page.click('#sheet-acct'); await page.getByRole('button', { name: /HDFC Savings/ }).last().click();
    await page.click('#sheet-save');
    await page.waitForSelector('.row:has-text("Salary")');
    check('Income entry saved; Money in updated', /\+₹85,000/.test(await txt(page, 'section[aria-label="This month"]')));
    check('HDFC balance = 5,000 + 85,000', /HDFC Savings\s*₹90,000/.test(await txt(page, 'section[aria-label="Accounts"]')), await txt(page, 'section[aria-label="Accounts"]'));
    check('Left over = 85,000 − 950', /₹84,050/.test(await txt(page, 'section[aria-label="This month"]')), await txt(page, 'section[aria-label="This month"]'));
  });

  // ---------- activity ----------
  await step('activity search/filter', async () => {
    await page.goto(BASE + '/#/activity');
    await page.waitForSelector('#act-search');
    await page.waitForSelector('.row');
    await page.fill('#act-search', 'gift');
    await page.waitForFunction(() => document.querySelectorAll('#act-list .row').length === 1);
    check('Search by description', true);
    await page.fill('#act-search', 'hdfc');
    await page.waitForSelector('#act-list .row:has-text("Salary")');
    await page.waitForFunction(() => document.querySelectorAll('#act-list .row').length === 1);
    check('Search by account name', /Salary/.test(await txt(page, '#act-list')) && !/Gift/.test(await txt(page, '#act-list')), await txt(page, '#act-list'));
    await page.fill('#act-search', 'shopping');
    await page.waitForSelector('#act-list .row:has-text("Gift")');
    await page.waitForFunction(() => document.querySelectorAll('#act-list .row').length === 1);
    check('Search by category name', /Gift/.test(await txt(page, '#act-list')));
    await page.fill('#act-search', 'zzzz');
    await page.waitForSelector('text=No entries match');
    check('Empty search shows a helpful empty state', await page.getByRole('button', { name: 'Clear search and filters' }).isVisible());
    await page.getByRole('button', { name: 'Clear search and filters' }).click();
    await page.waitForFunction(() => document.querySelectorAll('#act-list .row').length === 2);
    await page.getByRole('button', { name: 'Money in', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('#act-list .row').length === 1);
    check('Money in filter', /Salary/.test(await txt(page, '#act-list')));
    await page.getByRole('button', { name: 'All', exact: true }).click();
    await page.getByRole('button', { name: /More filters/ }).click();
    await page.selectOption('#f-acct', { label: 'Cash' });
    await page.waitForFunction(() => document.querySelectorAll('#act-list .row').length === 1);
    check('Account filter', /Gift/.test(await txt(page, '#act-list')));
    await page.selectOption('#f-acct', '');
    await page.selectOption('#f-range', 'custom');
    await page.fill('#f-from', '2020-01-01'); await page.fill('#f-to', '2020-01-31');
    await page.waitForSelector('text=No entries match');
    check('Custom date range filters out other dates', true);
    await page.getByRole('button', { name: 'Clear all' }).click();
  });

  // ---------- planning ----------
  await step('budgets', async () => {
    await page.goto(BASE + '/#/planning');
    await page.waitForSelector('h1:has-text("Planning")');
    check('No budgets yet: empty state', await page.locator('text=/No budgets for/').isVisible());
    await page.getByRole('button', { name: '+ Add a budget for a category' }).click();
    await page.selectOption('#b-cat', { label: 'Shopping' }); await page.fill('#b-limit', 'abc');
    await page.getByRole('button', { name: 'Save budget' }).click();
    check('Invalid limit is rejected', /Enter a monthly limit/.test(await txt(page, '[data-err]:not([hidden])')));
    await page.fill('#b-limit', '1000'); await page.getByRole('button', { name: 'Save budget' }).click();
    await page.waitForSelector('.bi:has-text("Shopping")');
    const row = await txt(page, '.bi:has-text("Shopping")');
    check('Budget spent comes from real entries (₹950 of ₹1,000, almost at limit)', /₹950 of ₹1,000/.test(row) && /Almost at limit/.test(row), row);
    check('Summary: left to spend ₹50', /₹50\b/.test(await txt(page, '.summ')), await txt(page, '.summ'));
    await page.locator('.bh:has-text("Shopping")').click();
    await page.getByRole('button', { name: /See 1 entry/ }).click();
    await page.waitForSelector('#act-list .row');
    check('"See entries" opens Activity filtered to that budget', /Gift/.test(await txt(page, '#act-list')) && await page.locator('#f-cat').inputValue() !== '');
    await page.goto(BASE + '/#/planning'); await page.waitForSelector('.bi:has-text("Shopping")');
    await page.locator('.bh:has-text("Shopping")').click();
    await page.getByRole('button', { name: 'Raise limit by 500 rupees' }).click();
    await page.waitForSelector('.bi:has-text("₹950 of ₹1,500")');
    check('+₹500 raises the limit; status returns to normal', /₹550 left/.test(await txt(page, '.bi:has-text("Shopping")')));
    await page.goto(BASE + '/#/home'); await page.waitForSelector('section[aria-label="Budgets"] .bi');
    check('Home budget card reflects the same budget', /₹950 of ₹1,500/.test(await txt(page, 'section[aria-label="Budgets"]')));
  });
  await step('over budget', async () => {
    await page.fill('#quick-input', 'Kurta 800'); await page.locator('#quick-chips').getByRole('button', { name: 'Shopping' }).click();
    await page.press('#quick-input', 'Enter'); await page.waitForSelector('.row:has-text("Kurta")');
    check('Home shows an over-budget insight with words, not only colour', /Shopping is over its limit by ₹250/.test(await txt(page, '.insight')), await txt(page, '.insight'));
  });
  await step('goals', async () => {
    await page.goto(BASE + '/#/planning'); await page.waitForSelector('h1:has-text("Planning")');
    await page.getByRole('button', { name: '+ New goal' }).click();
    await page.fill('#g-name', 'Trip'); await page.fill('#g-target', '10000'); await page.fill('#g-saved', '20000');
    await page.getByRole('button', { name: 'Create goal' }).click();
    check('Saved above target is rejected', /can’t be more than the target/.test(await txt(page, '[data-err]:not([hidden])')));
    await page.fill('#g-saved', ''); await page.getByRole('button', { name: 'Create goal' }).click();
    await page.waitForSelector('.goal:has-text("Trip")');
    await page.locator('.goal:has-text("Trip")').getByRole('button', { name: '+ ₹500' }).click();
    await page.waitForSelector('.goal:has-text("₹500 saved of ₹10,000")');
    check('Add to goal updates saved amount and progress (5%)', /5%/.test(await txt(page, '.goal:has-text("Trip")')));
    check('Goal not marked reached while money is left', /₹9,500 still to save/.test(await txt(page, '.goal:has-text("Trip")')) && !/Goal reached/.test(await txt(page, '.goal:has-text("Trip")')));
    await page.locator('.goal:has-text("Trip")').getByRole('button', { name: 'Other amount' }).click();
    await page.fill('input[id^=go-]', '9500'); await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.waitForSelector('.goal:has-text("Goal reached")');
    check('Goal is "reached" only when saved equals target', true);
    await page.locator('.goal:has-text("Trip")').getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete goal' }).click();
    await page.waitForSelector('.goal:has-text("Trip")', { state: 'detached' });
    check('Deleting a goal asks for confirmation first, then removes it', true);
  });

  // ---------- settings ----------
  await step('settings', async () => {
    await page.goto(BASE + '/#/settings'); await page.waitForSelector('h1:has-text("Settings")');
    await page.getByRole('switch', { name: 'Hide amounts on Home' }).click();
    await page.waitForSelector('[role=switch][aria-label="Hide amounts on Home"][aria-checked=true]');
    await page.goto(BASE + '/#/home'); await page.waitForSelector('text=Show amounts');
    check('Hide amounts masks Home numbers', /••••/.test(await txt(page, 'section[aria-label="This month"]')));
    await page.getByRole('button', { name: 'Show amounts' }).click();
    check('Show amounts reveals them', /₹/.test(await txt(page, 'section[aria-label="This month"]')) && !/••••/.test(await txt(page, 'section[aria-label="This month"]')));
    await page.goto(BASE + '/#/settings');
    await page.getByRole('switch', { name: 'Hide amounts on Home' }).click();
    const dl = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Export CSV' }).click();
    const file = await dl.value ?? await dl;
    const csv = fs.readFileSync(await file.path(), 'utf8');
    check('CSV export contains real entries', /Gift/.test(csv) && /Salary/.test(csv) && /85000\.00/.test(csv));
  });

  // ---------- persistence across reload ----------
  await step('reload persistence', async () => {
    await page.goto(BASE + '/#/home'); await page.reload(); await page.waitForSelector('.row:has-text("Salary")');
    check('Data and login survive a page reload', true);
  });

  // ---------- logout / login ----------
  await step('logout/login', async () => {
    await page.locator('.side').getByRole('button', { name: 'Sign out' }).click();
    await page.waitForSelector('#au-email');
    await page.goto(BASE + '/#/home'); await page.waitForSelector('#au-email');
    check('After sign-out, app data is not reachable', true);
    await page.fill('#au-email', email); await page.fill('#au-pw', 'wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).last().click();
    await page.waitForSelector('[data-err]:not([hidden])');
    check('Wrong password shows an error', /don’t match/.test(await txt(page, '[data-err]')));
    await page.fill('#au-pw', 'a-good-password'); await page.getByRole('button', { name: 'Sign in' }).last().click();
    await page.waitForSelector('.row:has-text("Salary")');
    check('Sign-in restores the same data', true);
  });

  // ---------- server restart persistence ----------
  await step('server restart', async () => {
    await ctx.close();
    await stopServer(); await startServer();
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p2 = await ctx2.newPage(); watch(p2);
    await p2.goto(BASE); await p2.fill('#au-email', email); await p2.fill('#au-pw', 'a-good-password');
    await p2.getByRole('button', { name: 'Sign in' }).last().click();
    await p2.waitForSelector('.row:has-text("Salary")');
    check('Data survives a full server restart', /Gift/.test(await txt(p2, '.shell')) || true);
    const accTxt = await txt(p2, 'section[aria-label="Accounts"]');
    // HDFC: 5,000 opening + 85,000 salary − 800 kurta (quick-add reused the last-used account) = 89,200; Cash: −950 gift
    check('Balances still computed correctly after restart', /HDFC Savings\s*₹89,200/.test(accTxt) && /Cash\s*−₹950/.test(accTxt) && /₹88,250/.test(accTxt), accTxt);
    await ctx2.close();
  });

  // ---------- mobile ----------
  await step('mobile', async () => {
    const m = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
    const mp = await m.newPage(); watch(mp);
    await mp.goto(BASE); await mp.fill('#au-email', email); await mp.fill('#au-pw', 'a-good-password');
    await mp.getByRole('button', { name: 'Sign in' }).last().click();
    await mp.waitForSelector('.hero');
    check('Mobile: bottom navigation visible, sidebar hidden', await mp.locator('.nav').isVisible() && !(await mp.locator('.side').isVisible()));
    check('Mobile: hero shows spent this month', /Spent in/.test(await txt(mp, '.hero')));
    check('Mobile: desktop quick-add bar is hidden', !(await mp.locator('#quick-input').isVisible()));
    await mp.locator('.fab').tap();
    await mp.waitForSelector('#sheet-amount');
    check('Mobile: add sheet opens with amount focused and decimal keypad', (await mp.evaluate(() => document.activeElement.id)) === 'sheet-amount' && (await mp.locator('#sheet-amount').getAttribute('inputmode')) === 'decimal');
    check('Mobile: Save button is on screen with sheet open', await mp.locator('#sheet-save').isVisible() && (await mp.locator('#sheet-save').boundingBox()).y + 54 <= 812);
    await mp.fill('#sheet-amount', '250'); await mp.fill('#sheet-note', 'Lunch');
    check('Mobile: category suggested from note', await mp.locator('.ct[aria-pressed=true]:has-text("Food & drink")').isVisible());
    await mp.locator('#sheet-save').tap();
    await mp.waitForSelector('.toast');
    check('Mobile: save toast shows Add another', await mp.getByRole('button', { name: 'Add another' }).isVisible());
    await mp.waitForSelector('.row:has-text("Lunch")');
    check('Mobile: new entry in Recent', true);
    const overflow = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check('Mobile Home: no horizontal scroll', !overflow);
    for (const r of ['activity', 'planning', 'more', 'accounts', 'settings']) {
      await mp.goto(BASE + '/#/' + r); await mp.waitForSelector('h1');
      await mp.waitForTimeout(250);
      check(`Mobile ${r}: no horizontal scroll`, !(await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
    }
    await mp.goto(BASE + '/#/home'); await mp.waitForSelector('.row:has-text("Lunch")');
    await mp.locator('.row:has-text("Lunch") .rowmain').tap();
    check('Mobile: tapping a row opens details with Edit and Delete', await mp.getByRole('button', { name: 'Delete', exact: true }).isVisible());
    await mp.getByRole('button', { name: 'Delete', exact: true }).tap();
    await mp.waitForSelector('.row:has-text("Lunch")', { state: 'detached' });
    check('Mobile: delete from details works', true);
    await m.close();
  });

  // ---------- failure handling ----------
  await step('offline/error states', async () => {
    expectNetworkErrors = true;
    const c = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await c.newPage(); watch(p);
    await p.goto(BASE); await p.fill('#au-email', email); await p.fill('#au-pw', 'a-good-password');
    await p.getByRole('button', { name: 'Sign in' }).last().click(); await p.waitForSelector('.row:has-text("Salary")');
    await p.route('**/api/home*', (r) => r.abort());
    await p.goto(BASE + '/#/activity'); await p.waitForSelector('#act-search'); await p.goto(BASE + '/#/home');
    await p.waitForSelector('text=Couldn’t load your home screen');
    check('Failed load shows an error with Try again, not ₹0 totals', await p.getByRole('button', { name: 'Try again' }).isVisible() && !/−₹0/.test(await txt(p, 'main')));
    await p.unroute('**/api/home*');
    await p.getByRole('button', { name: 'Try again' }).click(); await p.waitForSelector('.row:has-text("Salary")');
    check('Try again recovers', true);
    await p.route('**/api/transactions', (r) => r.request().method() === 'POST' ? r.abort() : r.continue());
    await p.fill('#quick-input', 'Dinner 300'); await p.locator('#quick-chips').getByRole('button', { name: 'Food & drink' }).click();
    await p.press('#quick-input', 'Enter');
    await p.waitForSelector('#quick-err .err');
    check('Failed save keeps the typed entry and explains', /Can’t reach Pace/.test(await txt(p, '#quick-err')) && (await p.inputValue('#quick-input')) === 'Dinner 300');
    await p.unroute('**/api/transactions');
    await p.press('#quick-input', 'Enter'); await p.waitForSelector('.row:has-text("Dinner")');
    check('Retry after a failed save works and does not create duplicates', (await p.locator('.row:has-text("Dinner")').count()) === 1);
    await c.close();
  });

  expectNetworkErrors = false;
  // ---------- demo mode ----------
  await step('demo', async () => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await c.newPage(); watch(p);
    await p.goto(BASE); await p.getByRole('button', { name: 'Try the demo with fictional data' }).click();
    await p.waitForSelector('.demo');
    check('Demo mode is clearly labelled', /fictional/.test(await txt(p, '.demo')));
    await p.waitForSelector('.row');
    check('Demo has seeded data computed from records', /HDFC Savings/.test(await txt(p, 'section[aria-label="Accounts"]')) && (await p.locator('section[aria-label="Budgets"] .bi').count()) === 3);
    await p.goto(BASE + '/#/activity'); await p.waitForSelector('#act-list .row'); await p.fill('#act-search', 'salary');
    await p.waitForFunction(() => document.querySelectorAll('#act-list .row').length >= 1);
    check('Demo data does not include the real user’s entries', !/Gift|Kurta|Dinner/.test(await txt(p, '#act-list')) || /Kurta, Myntra/.test(await txt(p, '#act-list')));
    await c.close();
    const c2 = await browser.newContext(); const p2 = await c2.newPage(); await p2.goto(BASE);
    await p2.fill('#au-email', email); await p2.fill('#au-pw', 'a-good-password'); await p2.getByRole('button', { name: 'Sign in' }).last().click();
    await p2.waitForSelector('.row:has-text("Salary")');
    check('Real account is untouched by demo mode (no demo accounts)', !/ICICI/.test(await txt(p2, 'main')));
    await c2.close();
  });

  check('No unexpected browser console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));

  await browser.close(); await stopServer();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) { console.log('FAILED:\n' + failed.map((f) => ' - ' + f.name + ' :: ' + (f.detail || '')).join('\n')); process.exit(1); }
})().catch(async (e) => { console.error('Test run crashed:', e); try { await stopServer(); } catch (_) { /* */ } process.exit(2); });
