'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { open } = require('../server/db');
const { createApp } = require('../server/app');

let server, base, db;
test.before(async () => {
  db = open(':memory:');
  const app = createApp(db);
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); db.close(); });

function client() {
  let cookie = '';
  async function call(method, url, body, headers = {}) {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Pace-CSRF': '1', ...(cookie ? { cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const sc = res.headers.getSetCookie?.() || [];
    for (const c of sc) { const kv = c.split(';')[0]; cookie = kv.endsWith('=') ? '' : kv; }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  }
  return { call, get cookie() { return cookie; } };
}

const today = new Date().toISOString().slice(0, 10);
const month = today.slice(0, 7);
async function signup(email, name = 'T') {
  const c = client();
  const r = await c.call('POST', '/api/auth/signup', { email, password: 'correct horse', name });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return c;
}
async function setup(email) {
  const c = await signup(email);
  const boot = (await c.call('GET', '/api/bootstrap')).data;
  const hdfc = (await c.call('POST', '/api/accounts', { name: 'HDFC', type: 'bank', opening: 100000 })).data.account;
  const cc = (await c.call('POST', '/api/accounts', { name: 'Card', type: 'credit_card', opening: 0 })).data.account;
  const cat = (slug) => boot.categories.find((x) => x.slug === slug).id;
  return { c, hdfc, cc, cat };
}

test('auth: signup validation, duplicate, login, wrong password, logout', async () => {
  const c = client();
  assert.equal((await c.call('POST', '/api/auth/signup', { email: 'nope', password: 'longenough' })).status, 400);
  assert.equal((await c.call('POST', '/api/auth/signup', { email: 'a@x.io', password: 'short' })).status, 400);
  assert.equal((await c.call('POST', '/api/auth/signup', { email: 'a@x.io', password: 'longenough', name: 'A' })).status, 201);
  assert.equal((await c.call('GET', '/api/me')).data.user.email, 'a@x.io');
  assert.equal((await c.call('POST', '/api/auth/signup', { email: 'A@X.io', password: 'longenough' })).status, 409);
  await c.call('POST', '/api/auth/logout', {});
  assert.equal((await c.call('GET', '/api/me')).status, 401);
  const c2 = client();
  assert.equal((await c2.call('POST', '/api/auth/login', { email: 'a@x.io', password: 'wrongwrong' })).status, 401);
  assert.equal((await c2.call('POST', '/api/auth/login', { email: 'a@x.io', password: 'longenough' })).status, 200);
  assert.equal((await c2.call('GET', '/api/bootstrap')).status, 200);
});

test('auth: unauthenticated requests are rejected, CSRF header required', async () => {
  const c = client();
  assert.equal((await c.call('GET', '/api/bootstrap')).status, 401);
  assert.equal((await c.call('GET', '/api/transactions')).status, 401);
  const res = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 403);
});

test('new real users get categories but no accounts, entries, budgets or goals (no sample data)', async () => {
  const c = await signup('fresh@x.io');
  const b = (await c.call('GET', '/api/bootstrap')).data;
  assert.equal(b.accounts.length, 0);
  assert.ok(b.categories.length >= 8);
  const h = (await c.call('GET', `/api/home?month=${month}`)).data;
  assert.equal(h.totalEntries, 0);
  assert.equal(h.budgets.length, 0);
  assert.equal(h.goals.length, 0);
  assert.equal(h.totals.moneyIn, 0);
});

test('transactions: create, validation, balances, totals, edit, delete, restore', async () => {
  const { c, hdfc, cc, cat } = await setup('tx@x.io');
  const bad1 = await c.call('POST', '/api/transactions', { kind: 'out', amount: 0, categoryId: cat('food'), accountId: hdfc.id, date: today });
  assert.equal(bad1.status, 400); assert.equal(bad1.data.error.field, 'amount');
  assert.equal((await c.call('POST', '/api/transactions', { kind: 'out', amount: 12.5, categoryId: cat('food'), accountId: hdfc.id, date: today })).status, 400);
  assert.equal((await c.call('POST', '/api/transactions', { kind: 'out', amount: 5000, categoryId: cat('salary'), accountId: hdfc.id, date: today })).status, 400, 'category kind must match');
  assert.equal((await c.call('POST', '/api/transactions', { kind: 'out', amount: 5000, categoryId: cat('food'), accountId: hdfc.id, date: '2999-01-01' })).status, 400);
  assert.equal((await c.call('POST', '/api/transactions', { kind: 'out', amount: 5000, categoryId: cat('food'), accountId: hdfc.id, date: '2026-02-30' })).status, 400);
  assert.equal((await c.call('POST', '/api/transactions', { kind: 'out', amount: 5000, categoryId: 99999, accountId: hdfc.id, date: today })).status, 400);

  const t1 = (await c.call('POST', '/api/transactions', { kind: 'out', amount: 25000, categoryId: cat('food'), accountId: hdfc.id, date: today, note: 'Lunch', token: 'tok-1' })).data.transaction;
  assert.equal(t1.amount, 25000);
  const dup = await c.call('POST', '/api/transactions', { kind: 'out', amount: 25000, categoryId: cat('food'), accountId: hdfc.id, date: today, note: 'Lunch', token: 'tok-1' });
  assert.equal(dup.status, 200); assert.equal(dup.data.duplicate, true); assert.equal(dup.data.transaction.id, t1.id);

  await c.call('POST', '/api/transactions', { kind: 'in', amount: 8500000, categoryId: cat('salary'), accountId: hdfc.id, date: today, note: 'Salary' });
  await c.call('POST', '/api/transactions', { kind: 'out', amount: 100000, categoryId: cat('shop'), accountId: cc.id, date: today, note: 'Shoes' });

  let accts = (await c.call('GET', '/api/accounts')).data.accounts;
  assert.equal(accts.find((a) => a.id === hdfc.id).balance, 100000 + 8500000 - 25000);
  assert.equal(accts.find((a) => a.id === cc.id).balance, -100000, 'credit card shows what is owed as negative');

  let home = (await c.call('GET', `/api/home?month=${month}`)).data;
  assert.equal(home.totals.moneyIn, 8500000);
  assert.equal(home.totals.moneyOut, 125000);
  assert.equal(home.recent.length, 3);

  // edit
  const ed = await c.call('PATCH', `/api/transactions/${t1.id}`, { amount: 30000, note: 'Big lunch' });
  assert.equal(ed.data.transaction.amount, 30000);
  accts = (await c.call('GET', '/api/accounts')).data.accounts;
  assert.equal(accts.find((a) => a.id === hdfc.id).balance, 100000 + 8500000 - 30000);
  assert.equal((await c.call('PATCH', `/api/transactions/${t1.id}`, { amount: -5 })).status, 400);

  // delete → everything updates; restore → comes back
  assert.equal((await c.call('DELETE', `/api/transactions/${t1.id}`)).status, 200);
  assert.equal((await c.call('GET', `/api/transactions/${t1.id}`)).status, 404);
  home = (await c.call('GET', `/api/home?month=${month}`)).data;
  assert.equal(home.totals.moneyOut, 100000);
  assert.equal((await c.call('GET', '/api/accounts')).data.accounts.find((a) => a.id === hdfc.id).balance, 100000 + 8500000);
  assert.equal((await c.call('POST', `/api/transactions/${t1.id}/restore`)).status, 200);
  assert.equal((await c.call('GET', `/api/home?month=${month}`)).data.totals.moneyOut, 130000);
  assert.equal((await c.call('DELETE', '/api/transactions/987654')).status, 404);
});

test('transactions: search and filters', async () => {
  const { c, hdfc, cc, cat } = await setup('search@x.io');
  const mk = (kind, amount, slug, acct, note, date = today) => c.call('POST', '/api/transactions', { kind, amount, categoryId: cat(slug), accountId: acct.id, date, note });
  await mk('out', 9000, 'food', hdfc, 'Chai');
  await mk('out', 64900, 'fun', cc, 'Netflix');
  await mk('in', 500000, 'salary', hdfc, 'Pay');
  await mk('out', 10000, 'trans', hdfc, '100% auto_ride');
  await mk('out', 7000, 'food', hdfc, 'Old snack', '2024-03-04');
  const q = async (qs) => (await c.call('GET', '/api/transactions?' + qs)).data;
  assert.equal((await q('q=netflix')).total, 1);
  assert.equal((await q('q=food')).total, 2, 'matches category name');
  assert.equal((await q('q=card')).total, 1, 'matches account name');
  assert.equal((await q('q=%25')).total, 1, 'LIKE wildcards are escaped');
  assert.equal((await q('q=_')).total, 1);
  assert.equal((await q('kind=in')).total, 1);
  assert.equal((await q(`account=${cc.id}`)).total, 1);
  assert.equal((await q(`category=${cat('food')}`)).total, 2);
  assert.equal((await q(`from=${month}-01&to=${today}`)).total, 4);
  assert.equal((await q('limit=2')).items.length, 2);
  assert.equal((await q('limit=2')).hasMore, true);
  assert.equal((await q('q=zzzz')).total, 0);
  assert.equal((await c.call('GET', '/api/transactions?from=bad')).status, 400);
  const day = (await q(`from=${today}&to=${today}`));
  assert.equal(day.dayNet[today], 500000 - 9000 - 64900 - 10000);
});

test('data isolation: users cannot read or change each other’s records', async () => {
  const a = await setup('iso-a@x.io');
  const b = await setup('iso-b@x.io');
  const t = (await a.c.call('POST', '/api/transactions', { kind: 'out', amount: 1000, categoryId: a.cat('food'), accountId: a.hdfc.id, date: today, note: 'secret' })).data.transaction;
  const g = (await a.c.call('POST', '/api/goals', { name: 'Private goal', target: 100000 })).data.goal;
  const bud = (await a.c.call('POST', '/api/budgets', { month, categoryId: a.cat('food'), limit: 50000 })).data.budget;

  assert.equal((await b.c.call('GET', `/api/transactions/${t.id}`)).status, 404);
  assert.equal((await b.c.call('PATCH', `/api/transactions/${t.id}`, { amount: 5 })).status, 404);
  assert.equal((await b.c.call('DELETE', `/api/transactions/${t.id}`)).status, 404);
  assert.equal((await b.c.call('PATCH', `/api/goals/${g.id}`, { name: 'x' })).status, 404);
  assert.equal((await b.c.call('POST', `/api/goals/${g.id}/add`, { amount: 100 })).status, 404);
  assert.equal((await b.c.call('DELETE', `/api/goals/${g.id}`)).status, 404);
  assert.equal((await b.c.call('PATCH', `/api/budgets/${bud.id}`, { limit: 1 })).status, 404);
  assert.equal((await b.c.call('DELETE', `/api/accounts/${a.hdfc.id}`)).status, 404);
  assert.equal((await b.c.call('PATCH', `/api/accounts/${a.hdfc.id}`, { name: 'hacked' })).status, 404);
  // b cannot write into a's account or category
  assert.equal((await b.c.call('POST', '/api/transactions', { kind: 'out', amount: 1000, categoryId: b.cat('food'), accountId: a.hdfc.id, date: today })).status, 400);
  assert.equal((await b.c.call('POST', '/api/transactions', { kind: 'out', amount: 1000, categoryId: a.cat('food'), accountId: b.hdfc.id, date: today })).status, 400);
  const list = (await b.c.call('GET', '/api/transactions')).data;
  assert.equal(list.total, 0);
  assert.equal((await b.c.call('GET', '/api/goals')).data.goals.length, 0);
  // a's data is untouched
  assert.equal((await a.c.call('GET', `/api/transactions/${t.id}`)).data.transaction.note, 'secret');
});

test('budgets: spent is calculated from entries, month-scoped, uniqueness, copy', async () => {
  const { c, hdfc, cat } = await setup('bud@x.io');
  const b = (await c.call('POST', '/api/budgets', { month, categoryId: cat('food'), limit: 500000 })).data.budget;
  assert.equal(b.spent, 0);
  assert.equal((await c.call('POST', '/api/budgets', { month, categoryId: cat('food'), limit: 1000 })).status, 409);
  assert.equal((await c.call('POST', '/api/budgets', { month, categoryId: cat('salary'), limit: 1000 })).status, 400, 'only expense categories');
  assert.equal((await c.call('POST', '/api/budgets', { month, categoryId: cat('fun'), limit: 0 })).status, 400);
  await c.call('POST', '/api/transactions', { kind: 'out', amount: 120000, categoryId: cat('food'), accountId: hdfc.id, date: today });
  await c.call('POST', '/api/transactions', { kind: 'out', amount: 99999, categoryId: cat('food'), accountId: hdfc.id, date: '2024-01-05' });
  let list = (await c.call('GET', `/api/budgets?month=${month}`)).data.budgets;
  assert.equal(list[0].spent, 120000); assert.equal(list[0].entries, 1);
  const up = await c.call('PATCH', `/api/budgets/${b.id}`, { limit: 100000 });
  assert.equal(up.data.budget.limit, 100000);
  // next month empty → copy
  const [y, m] = month.split('-').map(Number);
  const nm = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  assert.equal((await c.call('GET', `/api/budgets?month=${nm}`)).data.budgets.length, 0);
  const cp = await c.call('POST', '/api/budgets/copy', { to: nm });
  assert.equal(cp.data.copied, 1);
  assert.equal(cp.data.budgets[0].limit, 100000);
  assert.equal(cp.data.budgets[0].spent, 0);
  assert.equal((await c.call('DELETE', `/api/budgets/${b.id}`)).status, 200);
});

test('goals: create, add capped at target, edit, validation, delete', async () => {
  const { c } = await setup('goal@x.io');
  assert.equal((await c.call('POST', '/api/goals', { name: '', target: 1000 })).status, 400);
  assert.equal((await c.call('POST', '/api/goals', { name: 'Trip', target: 0 })).status, 400);
  assert.equal((await c.call('POST', '/api/goals', { name: 'Trip', target: 1000, targetDate: 'tomorrow' })).status, 400);
  const g = (await c.call('POST', '/api/goals', { name: 'Trip', target: 100000, targetDate: '2027-03-01' })).data.goal;
  assert.equal(g.saved, 0);
  const a1 = await c.call('POST', `/api/goals/${g.id}/add`, { amount: 40000 });
  assert.equal(a1.data.goal.saved, 40000);
  const a2 = await c.call('POST', `/api/goals/${g.id}/add`, { amount: 90000 });
  assert.equal(a2.data.goal.saved, 100000); assert.equal(a2.data.capped, true); assert.equal(a2.data.added, 60000);
  assert.equal((await c.call('POST', `/api/goals/${g.id}/add`, { amount: 100 })).status, 409);
  assert.equal((await c.call('PATCH', `/api/goals/${g.id}`, { saved: 200000 })).status, 400, 'saved cannot exceed target');
  const e = await c.call('PATCH', `/api/goals/${g.id}`, { target: 300000, saved: 150000, name: 'Big trip' });
  assert.equal(e.data.goal.target, 300000); assert.equal(e.data.goal.saved, 150000);
  assert.equal((await c.call('DELETE', `/api/goals/${g.id}`)).status, 200);
  assert.equal((await c.call('GET', '/api/goals')).data.goals.length, 0);
});

test('accounts: validation, duplicate names, cannot delete with entries, default account', async () => {
  const { c, hdfc, cat } = await setup('acct@x.io');
  assert.equal((await c.call('POST', '/api/accounts', { name: '', type: 'bank' })).status, 400);
  assert.equal((await c.call('POST', '/api/accounts', { name: 'X', type: 'crypto' })).status, 400);
  assert.equal((await c.call('POST', '/api/accounts', { name: 'hdfc', type: 'bank' })).status, 409, 'case-insensitive duplicate');
  const s = (await c.call('GET', '/api/bootstrap')).data.settings;
  assert.equal(s.defaultAccountId, hdfc.id, 'first account becomes default');
  const cash = (await c.call('POST', '/api/accounts', { name: 'Cash', type: 'cash' })).data.account;
  const t = (await c.call('POST', '/api/transactions', { kind: 'out', amount: 100, categoryId: cat('food'), accountId: cash.id, date: today })).data.transaction;
  const del = await c.call('DELETE', `/api/accounts/${cash.id}`);
  assert.equal(del.status, 409);
  await c.call('DELETE', `/api/transactions/${t.id}`);
  assert.equal((await c.call('DELETE', `/api/accounts/${cash.id}`)).status, 200);
  const ren = await c.call('PATCH', `/api/accounts/${hdfc.id}`, { name: 'HDFC Main', opening: 500 });
  assert.equal(ren.data.account.name, 'HDFC Main'); assert.equal(ren.data.account.balance, 500);
  assert.equal((await c.call('PATCH', '/api/settings', { defaultAccountId: 424242 })).status, 400);
  const st = (await c.call('PATCH', '/api/settings', { keepOpen: true, hideAmounts: true })).data.settings;
  assert.equal(st.keepOpen, true); assert.equal(st.hideAmounts, true);
});

test('delete-all-data requires DELETE and the password; export is CSV with formula protection', async () => {
  const { c, hdfc, cat } = await setup('wipe@x.io');
  await c.call('POST', '/api/transactions', { kind: 'out', amount: 1000, categoryId: cat('food'), accountId: hdfc.id, date: today, note: '=HYPERLINK("x")' });
  const csv = (await c.call('GET', '/api/export.csv')).data;
  assert.match(csv, /^Date,Type,Amount \(INR\),Category,Account,Note/);
  assert.match(csv, /'=HYPERLINK/);
  assert.equal((await c.call('DELETE', '/api/data', { confirm: 'delete', password: 'correct horse' })).status, 400);
  assert.equal((await c.call('DELETE', '/api/data', { confirm: 'DELETE' })).status, 403);
  assert.equal((await c.call('DELETE', '/api/data', { confirm: 'DELETE', password: 'wrong password' })).status, 403);
  assert.equal((await c.call('GET', '/api/transactions')).data.total, 1, 'nothing deleted yet');
  assert.equal((await c.call('DELETE', '/api/data', { confirm: 'DELETE', password: 'correct horse' })).status, 200);
  assert.equal((await c.call('GET', '/api/transactions')).data.total, 0);
  assert.equal((await c.call('GET', '/api/accounts')).data.accounts.length, 0);
  assert.equal((await c.call('GET', '/api/me')).status, 200, 'login itself is kept');
});

test('demo mode: separate flagged user with fictional data; real users are untouched', async () => {
  const d = client();
  const r = await d.call('POST', '/api/auth/demo', { today });
  assert.equal(r.status, 201); assert.equal(r.data.user.isDemo, true); assert.equal(r.data.user.email, null);
  const b = (await d.call('GET', `/api/bootstrap?today=${today}`)).data;
  assert.equal(b.accounts.length, 3);
  assert.ok(b.usuals.length > 0, 'usual entries come from real (demo) history');
  const h = (await d.call('GET', `/api/home?month=${month}`)).data;
  assert.ok(h.totalEntries > 10);
  assert.equal(h.budgets.length, 6);
  // demo accounts cannot be logged into with a password
  assert.equal((await client().call('POST', '/api/auth/login', { email: '', password: 'whatever12' })).status, 401);
  // a fresh real user sees none of it
  const real = await signup('realone@x.io');
  assert.equal((await real.call('GET', '/api/transactions')).data.total, 0);
  // demo wipe needs no password but still needs DELETE
  assert.equal((await d.call('DELETE', '/api/data', { confirm: 'x' })).status, 400);
});

test('passwords are hashed, sessions stored hashed, cookie flags set', async () => {
  const c = client();
  const r = await c.call('POST', '/api/auth/signup', { email: 'flags@x.io', password: 'plaintext-pass-1' });
  const sc = r.headers.getSetCookie().join(' ');
  assert.match(sc, /HttpOnly/); assert.match(sc, /SameSite=Lax/);
  const u = db.prepare("SELECT * FROM users WHERE email='flags@x.io'").get();
  assert.ok(Buffer.isBuffer(u.pw_hash) && u.pw_hash.length === 64);
  assert.ok(!Buffer.from(u.pw_hash).toString('utf8').includes('plaintext'));
  const token = decodeURIComponent(c.cookie.split('=')[1]);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sessions WHERE token_hash=?').get(token).n, 0, 'raw token is not stored');
  const res = await fetch(base + '/api/me');
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
});
