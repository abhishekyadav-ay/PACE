(function () {
'use strict';
const L = window.PaceLib;
const { fmt, parseRupees, rupeesStr, parseQuick } = L;
const root = document.getElementById('app');

/* ====================== templating (escapes by default) ====================== */
class Raw { constructor(s) { this.s = s; } }
const raw = (s) => new Raw(String(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const part = (v) => Array.isArray(v) ? v.map(part).join('') : v instanceof Raw ? v.s : (v === false || v == null) ? '' : esc(v);
const h = (s, ...v) => { let o = s[0]; v.forEach((x, i) => { o += part(x) + s[i + 1]; }); return new Raw(o); };
const $ = (sel) => document.querySelector(sel);

/* ====================== icons ====================== */
const P = {
  home: 'M4 11l8-7 8 7M6 10v10h12V10', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  target: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8z', dots: 'M5 12h.01M12 12h.01M19 12h.01',
  plus: 'M12 5v14M5 12h14', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4', edit: 'M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', close: 'M6 6l12 12M18 6L6 18', warn: 'M12 9v4M12 17h.01M10.3 4l-8 14a2 2 0 001.7 3h16a2 2 0 001.7-3l-8-14a2 2 0 00-3.4 0z',
  info: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8h.01M11 12h1v5h1', left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6',
  bank: 'M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18', cash: 'M3 6h18v12H3zM12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z',
  credit_card: 'M3 5h18v14H3zM3 10h18', wallet: 'M4 7h14a2 2 0 012 2v9a2 2 0 01-2 2H6a2 2 0 01-2-2V7zM4 7l12-3v3M16 13h.01',
  food: 'M7 3v8M5 3v5a2 2 0 002 2 2 2 0 002-2V3M7 11v10M17 3c-2 1.5-3 4-3 7 0 2 1 3 3 3v8',
  shop: 'M5 8h14l-1 12H6L5 8zM9 8V6a3 3 0 016 0v2', trans: 'M5 16V8a3 3 0 013-3h8a3 3 0 013 3v8H5zM5 12h14M8 19v2M16 19v2',
  bills: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3zM9 8h6M9 12h6', fun: 'M5 5l14 7-14 7V5z', health: 'M12 21s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 11c0 5.5-7 10-7 10z',
  salary: 'M12 19V5M5 12l7-7 7 7', other: 'M5 12h14', heart: 'M12 21s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 11c0 5.5-7 10-7 10z'
};
const icon = (n, cls) => raw(`<svg class="ic ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n] || P.other}"/></svg>`);
const ACCT_LABEL = { bank: 'Bank account', cash: 'Cash', credit_card: 'Credit card', wallet: 'Wallet' };

/* ====================== state ====================== */
const cm = () => L.todayISO().slice(0, 7);
const S = {
  booted: false, bootError: '', user: null, settings: {}, accounts: [], categories: [], noteIndex: {}, usuals: [],
  route: 'home', view: { status: 'loading' }, home: null, plan: null, pm: cm(),
  act: { q: '', flt: 'all', account: '', category: '', range: 'all', from: '', to: '', fOpen: false, items: [], total: 0, hasMore: false, dayNet: {}, status: 'loading', error: '', seq: 0 },
  quick: { text: '', cat: null, err: '', busy: false, token: null, tokenSig: '' },
  sheet: null, detail: null, confirm: null, toast: null,
  ui: { openBudget: null, editLimit: null, budgetForm: false, goalForm: null, goalOther: null, acctForm: null, revealed: false, pTab: 'budgets', authMode: 'login', authMsg: '' }
};
function resetState() {
  Object.assign(S, { user: null, settings: {}, accounts: [], categories: [], noteIndex: {}, usuals: [], home: null, plan: null, sheet: null, detail: null, confirm: null, toast: null, view: { status: 'loading' }, pm: cm() });
  S.act = { q: '', flt: 'all', account: '', category: '', range: 'all', from: '', to: '', fOpen: false, items: [], total: 0, hasMore: false, dayNet: {}, status: 'loading', error: '', seq: 0 };
  S.quick = { text: '', cat: null, err: '', busy: false, token: null, tokenSig: '' };
  Object.assign(S.ui, { openBudget: null, editLimit: null, budgetForm: false, goalForm: null, goalOther: null, acctForm: null, revealed: false, pTab: 'budgets' });
}

/* ====================== api ====================== */
class ApiError extends Error { constructor(status, code, msg, field) { super(msg); this.status = status; this.code = code; this.field = field; } }
async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Pace-CSRF': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) { throw new ApiError(0, 'network', 'Can’t reach Pace. Check your connection and try again.'); }
  let data = null;
  try { data = await res.json(); } catch (e) { /* non-JSON */ }
  if (!res.ok) {
    if (res.status === 401 && S.user) { resetState(); S.ui.authMsg = 'Your session ended. Please sign in again.'; render(); }
    const er = data && data.error;
    throw new ApiError(res.status, (er && er.code) || 'error', (er && er.message) || 'Something went wrong. Please try again.', er && er.field);
  }
  return data;
}
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).slice(0, 40);

/* ====================== helpers ====================== */
const M = (p) => (S.settings.hideAmounts && !S.ui.revealed) ? '₹ ••••' : fmt(p);
const catById = (id) => S.categories.find((c) => c.id === id);
const acctById = (id) => S.accounts.find((a) => a.id === id);
const hasAccounts = () => S.accounts.length > 0;
function preAccountId() {
  const st = S.settings;
  if (st.lastAccountId && acctById(st.lastAccountId)) return st.lastAccountId;
  if (st.defaultAccountId && acctById(st.defaultAccountId)) return st.defaultAccountId;
  return S.accounts[0] ? S.accounts[0].id : null;
}
const suggest = (note) => L.suggestCategory(note, S.noteIndex, S.categories, S.settings.suggest);
const txTitle = (t) => t.note || t.categoryName;
const isDesktop = () => window.matchMedia('(min-width:900px)').matches;
// Move focus to a field after a view opens, but never steal it if the person has already moved on to another field.
function focusSoon(sel) {
  requestAnimationFrame(() => {
    const ae = document.activeElement, el = $(sel);
    if (el && (!ae || ae === document.body || ae === document.documentElement || !root.contains(ae) || ae.tagName === 'BUTTON' || ae.tagName === 'A')) el.focus();
  });
}

/* ====================== toast ====================== */
let toastTimer = null;
function toast(msg, opts) {
  opts = opts || {};
  S.toast = { msg, bad: !!opts.bad, actions: opts.actions || [] };
  renderToast();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { S.toast = null; renderToast(); }, opts.ms || (opts.bad ? 9000 : 6500));
}
function dismissToast() { clearTimeout(toastTimer); S.toast = null; renderToast(); }
function toastHtml() {
  const t = S.toast;
  return t ? h`<div class="toast ${t.bad ? 'bad' : ''}"><span>${t.msg}</span>${t.actions.map((a, i) => h`<button data-a="toastAct" data-i="${i}">${a.label}</button>`)}<button data-a="dismissToast" aria-label="Dismiss message">${icon('close')}</button></div>` : '';
}
function renderToast() { const el = document.getElementById('toasts'); if (el) el.innerHTML = toastHtml().s; }

/* ====================== views: small pieces ====================== */
const skeleton = (n) => h`<div class="skel" role="status" aria-label="Loading">${Array.from({ length: n || 3 }, (_, i) => h`<div class="sk"><i style="width:40px;height:40px;border-radius:50%"></i><div style="flex:1;display:flex;flex-direction:column;gap:6px"><i style="height:12px;width:${70 - i * 8}%"></i><i style="height:10px;width:${40 - i * 4}%"></i></div><i style="height:14px;width:56px"></i></div>`)}<span class="mut" style="text-align:center">Loading…</span></div>`;
const errorState = (title, msg, action) => h`<div class="empty" role="alert"><div class="eic bad">${icon('warn', '')}</div><h3>${title}</h3><p>${msg || 'Your data is safe. This is likely a connection problem, so totals are hidden rather than shown as ₹0.'}</p><button class="btn" data-a="${action || 'retry'}">Try again</button></div>`;
const emptyState = (ic, title, body, actions) => h`<div class="empty"><div class="eic">${icon(ic)}</div><h3>${title}</h3><p>${body}</p>${actions || ''}</div>`;
function bar(label, st, extraCls) { return h`<div class="bar" role="img" aria-label="${label} ${st.pct} percent"><i class="${st.level === 'over' ? 'o' : st.level === 'warn' ? 'w' : ''} ${extraCls || ''}" style="width:${st.width}%"></i></div>`; }
const statusIcon = (st) => st.level === 'over' ? raw('<span aria-hidden="true">✕ </span>') : st.level === 'warn' ? raw('<span aria-hidden="true">⚠ </span>') : '';
const noAccountsCard = () => emptyState('bank', 'Where does your money live?', 'Add an account such as Cash or a bank. Entries only need one, and you can change it later.',
  h`<button class="btn" data-a="goAccounts">Add an account</button><button class="lnk" data-a="useCash">Use “Cash” for now</button>`);

function txRow(t, opts) {
  opts = opts || {};
  const sign = t.kind === 'in' ? '+' : '−';
  return h`<div class="row">
    <button class="rowmain" data-a="detail" data-id="${t.id}">
      <span class="ico">${icon(t.categoryIcon)}</span>
      <span class="rt"><b>${txTitle(t)}</b><span>${t.categoryName} · ${opts.showAcct ? t.accountName + ' · ' : ''}${L.dayLabel(t.date)}</span></span>
      <span class="amt num ${t.kind}">${sign}${fmt(t.amount)}</span>
    </button>
    <button class="ib hide-m" data-a="editTx" data-id="${t.id}" aria-label="Edit ${txTitle(t)}">${icon('edit')}</button>
    <button class="ib hide-m" data-a="deleteTx" data-id="${t.id}" data-title="${txTitle(t)}" aria-label="Delete ${txTitle(t)}">${icon('trash')}</button>
  </div>`;
}

/* ====================== HOME ====================== */
function quickState() {
  const p = parseQuick(S.quick.text);
  const sug = suggest(p.desc || '');
  const cat = catById(S.quick.cat) || (sug ? catById(sug) : null);
  const acct = acctById(preAccountId());
  return { p, sug, cat, acct, picked: !!catById(S.quick.cat) };
}
function quickLabel(q) { const n = q.cat ? q.cat.kind : 'out'; return S.quick.busy ? 'Saving…' : (n === 'in' ? 'Save income' : 'Save expense'); }
function quickChips(q) {
  const cats = [...S.categories.filter((c) => c.kind === 'out'), ...S.categories.filter((c) => c.kind === 'in')];
  return cats.map((c) => h`<button class="chip ${q.cat && q.cat.id === c.id ? 'on' : ''}" data-a="quickPick" data-id="${c.id}" aria-pressed="${q.cat && q.cat.id === c.id ? 'true' : 'false'}">${icon(c.icon)}${c.name}${(!q.picked && q.sug === c.id && q.p.found) ? raw('<span style="font-size:12px">· suggested</span>') : ''}</button>`);
}
function quickPreview(q) {
  if (!q.acct) return h`<span>Add an account first, then you can save entries here.</span>`;
  if (q.p.found) {
    return h`<b class="num">${fmt(q.p.amount)}</b><span>${q.cat && q.cat.kind === 'in' ? 'Money in' : 'Money out'}</span><span>·</span><span>${q.cat ? q.cat.name + (q.picked ? '' : ' (suggested)') : 'Choose a category'}</span><span>·</span><span>${q.acct.name}</span><span>·</span><span>Today</span><button class="lnk" data-a="quickMore">More options</button><span style="margin-left:auto"><span class="kbd" style="color:#F6F1E7;border-color:rgba(246,241,231,.5)">Enter</span> to save</span>`;
  }
  return h`<span>Account and date are already set (${q.acct.name}, today). Only the amount is required.</span>`;
}
function updateQuick() {
  const q = quickState();
  const c = document.getElementById('quick-chips'), p = document.getElementById('quick-preview'), b = document.getElementById('quick-save'), e = document.getElementById('quick-err');
  if (c) c.innerHTML = quickChips(q).map((x) => x.s).join('');
  if (p) p.innerHTML = quickPreview(q).s;
  if (b) { b.textContent = quickLabel(q); b.disabled = S.quick.busy; }
  if (e) e.innerHTML = S.quick.err ? h`<div class="err" role="alert">${S.quick.err}</div>`.s : '';
}

function insightFor(budgets) {
  if (!budgets.length) return null;
  const rows = budgets.map((b) => ({ b, st: L.budgetStatus(b.spent, b.limit) })).sort((a, b) => b.st.pct - a.st.pct);
  const top = rows[0];
  if (top.st.level === 'over') return { warn: true, text: `${top.b.categoryName} is over its limit by ${fmt(-top.st.left)}.` };
  if (top.st.level === 'warn') return { warn: true, text: `${top.b.categoryName} is at ${top.st.pct}% of its limit: ${fmt(top.st.left)} left of ${fmt(top.b.limit)}.` };
  const left = budgets.reduce((x, b) => x + Math.max(0, b.limit - b.spent), 0);
  return { warn: false, text: `You have ${fmt(left)} left in your monthly budgets.` };
}

function pageHome() {
  if (S.view.status === 'loading') return h`<div class="home"><div class="s-head">${skeleton(5)}</div></div>`;
  if (S.view.status === 'error') return errorState('Couldn’t load your home screen', null, 'retry');
  const d = S.home, m = cm(), name = L.MONTHS[Number(m.slice(5)) - 1];
  const net = d.totals.moneyIn - d.totals.moneyOut;
  const balTotal = S.accounts.reduce((x, a) => x + a.balance, 0);
  const q = quickState();
  const ins = insightFor(d.budgets);
  const sortedB = d.budgets.map((b) => ({ b, st: L.budgetStatus(b.spent, b.limit) })).sort((a, b) => b.st.pct - a.st.pct);
  const leftAll = d.budgets.reduce((x, b) => x + Math.max(0, b.limit - b.spent), 0);
  const activeGoals = d.goals.filter((g) => !L.goalStatus(g.saved, g.target).done);
  const goalsShown = (activeGoals.length ? activeGoals : d.goals).slice(0, 2);
  const mask = S.settings.hideAmounts;

  return h`<div class="home">
    <header class="hd s-head">
      <div><div class="eyebrow only-d">${L.dayShort(L.todayISO())}</div><h1 class="only-d">${name}</h1>
        <div class="word only-m">Pace</div></div>
      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
        ${mask ? h`<button class="ibtn" data-a="reveal" aria-pressed="${S.ui.revealed}">${S.ui.revealed ? 'Hide amounts' : 'Show amounts'}</button>` : ''}
        <span class="mut only-d">Quick add: press <span class="kbd">N</span> anywhere</span>
        <span class="mut only-m">${L.dayShort(L.todayISO())}</span>
      </div>
    </header>

    ${hasAccounts() ? h`<section class="qa s-quick only-d" aria-label="Quick add">
      <label for="quick-input">Add money in or out. Type what it was, then the amount.</label>
      <div class="qrow"><input id="quick-input" class="qin num" type="text" autocomplete="off" placeholder="Try “Lunch 250” or “Salary 85000”" value="${S.quick.text}" data-in="quick" aria-describedby="quick-preview">
        <button class="btn" id="quick-save" data-a="quickSave" ${S.quick.busy ? 'disabled' : ''}>${quickLabel(q)}</button></div>
      <div id="quick-chips" class="chips" role="group" aria-label="Category">${quickChips(q)}</div>
      <div id="quick-preview" class="pv" aria-live="polite">${quickPreview(q)}</div>
      <div id="quick-err">${S.quick.err ? h`<div class="err" role="alert">${S.quick.err}</div>` : ''}</div>
    </section>` : h`<section class="card s-quick">${noAccountsCard()}</section>`}

    <section class="hero o2 only-m" aria-label="This month">
      <div class="mut" style="color:#4A5046">Spent in ${name}</div>
      <div class="big num">${M(d.totals.moneyOut)}</div>
      <div class="hrow"><div><span class="l">Money in</span><b class="num in">+${M(d.totals.moneyIn)}</b></div><div><span class="l">Left over</span><b class="num">${M(net)}</b></div></div>
      <div class="bal"><span>In your accounts</span><b class="num">${M(balTotal)}</b></div>
    </section>
    ${hasAccounts() ? h`<button class="qc o3 only-m" data-a="openAdd" aria-label="Add an entry">${icon('plus')}Spent today? Enter an amount</button>` : ''}
    ${(hasAccounts() && S.usuals.length) ? h`<div class="usual o4 only-m" role="group" aria-label="Usual entries">${S.usuals.map((u, i) => h`<button class="u" data-a="usual" data-i="${i}">${u.note} · ${fmt(u.amount)}</button>`)}</div>` : ''}

    <div class="c1">
      <section class="card only-d" aria-label="This month">
        <div class="sh"><h2>This month</h2><span class="mut">${name} ${m.slice(0, 4)}</span></div>
        <div class="stats">
          <div class="stat"><div class="l">Money in</div><div class="v num in">+${M(d.totals.moneyIn)}</div></div>
          <div class="stat"><div class="l">Money out</div><div class="v num out">−${M(d.totals.moneyOut)}</div></div>
          <div class="stat"><div class="l">Left over</div><div class="v num">${M(net)}</div></div>
        </div>
      </section>
      <section class="card o7" aria-label="Recent activity">
        <div class="sh"><h2>Recent</h2>${d.totalEntries ? h`<a class="lnk" href="#/activity">See all activity</a>` : ''}</div>
        ${d.recent.length ? d.recent.map((t) => txRow(t)) : emptyState('plus', 'Nothing recorded yet', 'Add your first expense or income. Type an amount and you are done; Pace fills in the rest.', hasAccounts() ? h`<button class="btn" data-a="openAdd">Add first entry</button>` : '')}
      </section>
    </div>

    <div class="c2">
      ${ins ? h`<div class="insight ${ins.warn ? 'warn' : ''} o1">${icon(ins.warn ? 'warn' : 'info')}<div>${ins.text}</div></div>` : ''}
      <section class="card o5" aria-label="Budgets">
        <div class="sh"><h2>Budgets</h2>${d.budgets.length ? h`<a class="lnk" href="#/planning">All ${d.budgets.length}</a>` : ''}</div>
        ${d.budgets.length ? h`<div class="mut" style="margin-bottom:6px">Left to spend across budgets: <b class="num" style="color:var(--ink)">${M(leftAll)}</b></div>
          ${sortedB.slice(0, 3).map(({ b, st }) => h`<div class="bi"><div class="bn"><span>${b.categoryName}</span><span class="num">${M(b.spent)} of ${M(b.limit)}</span></div>${bar(b.categoryName, st)}<div class="bs"><span class="st ${st.level === 'over' ? 'o' : st.level === 'warn' ? 'w' : ''}">${statusIcon(st)}${st.text}</span><span class="num">${st.pct}%</span></div></div>`)}`
          : emptyState('target', 'No monthly limits set', 'Pick a category you spend on most and give it a limit. Pace tracks what is left.', h`<a class="btn" href="#/planning">Set a first budget</a>`)}
      </section>
      <section class="card o6" aria-label="Goals">
        <div class="sh"><h2>Goals</h2>${d.goals.length ? h`<a class="lnk" href="#/planning">All ${d.goals.length}</a>` : ''}</div>
        ${d.goals.length ? goalsShown.map((g) => { const gs = L.goalStatus(g.saved, g.target); return h`<div class="bi"><div class="bn"><span>${g.name}</span><span class="num">${M(g.saved)} of ${M(g.target)}</span></div>${bar(g.name, { pct: gs.pct, width: gs.pct, level: 'ok' })}<div class="bs"><span>${gs.done ? 'Goal reached' : M(gs.togo) + ' to go'}</span><span class="num">${gs.pct}%</span></div></div>`; })
          : emptyState('heart', 'Saving for something?', 'Name it, set a target and add money when you can. A date is optional.', h`<a class="btn" href="#/planning">Create a goal</a>`)}
      </section>
      ${hasAccounts() ? h`<section class="card only-d" aria-label="Accounts">
        <div class="sh"><h2>In your accounts</h2><a class="lnk" href="#/accounts">Manage</a></div>
        <div class="num" style="font-family:var(--serif);font-size:26px">${M(balTotal)}</div>
        <div class="mut" style="margin:2px 0 8px">Balance across accounts, separate from this month’s money in and out.</div>
        ${S.accounts.slice(0, 5).map((a) => h`<div class="acc-row"><span>${a.name}${a.type === 'credit_card' ? ' (owed)' : ''}</span><span class="num">${M(a.balance)}</span></div>`)}
      </section>` : ''}
    </div>
  </div>`;
}

/* ====================== ACTIVITY ====================== */
function actRange() {
  const A = S.act, t = L.todayISO();
  if (A.range === 'today') return [t, t];
  if (A.range === 'week') return [L.addDays(t, -6), t];
  if (A.range === 'month') return [cm() + '-01', L.lastDayOfMonth(cm())];
  if (A.range === 'custom') return [A.from, A.to];
  return ['', ''];
}
const actFiltered = () => { const A = S.act; return !!(A.q.trim() || A.flt !== 'all' || A.account || A.category || A.range !== 'all'); };
async function fetchAct(append) {
  const A = S.act, seq = ++A.seq;
  const p = new URLSearchParams();
  if (A.q.trim()) p.set('q', A.q.trim());
  if (A.flt !== 'all') p.set('kind', A.flt);
  if (A.account) p.set('account', A.account);
  if (A.category) p.set('category', A.category);
  const [from, to] = actRange();
  if (from) p.set('from', from);
  if (to) p.set('to', to);
  p.set('limit', '50'); p.set('offset', String(append ? A.items.length : 0));
  const d = await api('GET', '/api/transactions?' + p.toString());
  if (seq !== A.seq) return false;
  A.items = append ? A.items.concat(d.items) : d.items;
  A.total = d.total; A.hasMore = d.hasMore; A.dayNet = append ? Object.assign({}, A.dayNet, d.dayNet) : d.dayNet;
  A.status = 'ready';
  return true;
}
async function refreshAct(append) {
  const A = S.act;
  if (!append) { A.status = 'loading'; renderActList(); }
  try { await fetchAct(append); } catch (e) { if (e.status === 401) return; A.status = 'error'; A.error = e.message; }
  renderActList();
}
function actListHtml() {
  const A = S.act;
  if (A.status === 'loading') return skeleton(5);
  if (A.status === 'error') return errorState('Couldn’t load your entries', null, 'retryAct');
  if (!A.items.length) {
    return actFiltered()
      ? h`<div class="empty"><div class="eic">${icon('search')}</div><h3>No entries match${A.q.trim() ? h` “${A.q.trim()}”` : ''}</h3><p>Try a shorter word, or search a category or account name.</p><button class="btn s2" data-a="clearFilters">Clear search and filters</button></div>`
      : emptyState('plus', 'Nothing recorded yet', 'Add your first expense or income. Type an amount and you are done.', hasAccounts() ? h`<button class="btn" data-a="openAdd">Add first entry</button>` : h`<button class="btn" data-a="goAccounts">Add an account first</button>`);
  }
  const groups = [];
  A.items.forEach((t) => { let g = groups[groups.length - 1]; if (!g || g.date !== t.date) { g = { date: t.date, rows: [] }; groups.push(g); } g.rows.push(t); });
  return h`${groups.map((g) => { const net = A.dayNet[g.date] || 0; return h`<div><div class="dh"><span>${L.groupLabel(g.date)}</span><span class="num">${net >= 0 ? '+' : '−'}${fmt(Math.abs(net))}</span></div><div class="card tight">${g.rows.map((t) => txRow(t, { showAcct: true }))}</div></div>`; })}
    ${A.hasMore ? h`<div style="text-align:center"><button class="btn s2" data-a="loadMore">Show more (${A.total - A.items.length} left)</button></div>` : ''}`;
}
function renderActList() {
  const el = document.getElementById('act-list'); if (!el) return;
  el.innerHTML = actListHtml().s;
  const c = document.getElementById('act-count'); if (c) c.textContent = S.act.status === 'ready' ? `${S.act.total} ${S.act.total === 1 ? 'entry' : 'entries'}` : '';
}
function pageActivity() {
  const A = S.act;
  const catOpts = (kind) => S.categories.filter((c) => c.kind === kind).map((c) => h`<option value="${c.id}" ${String(A.category) === String(c.id) ? 'selected' : ''}>${c.name}</option>`);
  const filtersOn = A.account || A.category || A.range !== 'all';
  return h`<div class="col" style="gap:18px">
    <header class="hd"><h1>Activity</h1><div class="mut" id="act-count">${A.status === 'ready' ? `${A.total} ${A.total === 1 ? 'entry' : 'entries'}` : ''}</div></header>
    <div class="search"><span aria-hidden="true">${icon('search')}</span><input id="act-search" type="search" placeholder="Search “netflix”, “food”, “cash”…" aria-label="Search activity by description, category or account" value="${A.q}" data-in="actSearch" autocomplete="off"></div>
    <div class="fc" role="group" aria-label="Filters">
      <button class="f" data-a="flt" data-v="all" aria-pressed="${A.flt === 'all'}">All</button>
      <button class="f" data-a="flt" data-v="out" aria-pressed="${A.flt === 'out'}">Money out</button>
      <button class="f" data-a="flt" data-v="in" aria-pressed="${A.flt === 'in'}">Money in</button>
      <button class="f" data-a="toggleFilters" aria-expanded="${A.fOpen}" aria-pressed="${!!filtersOn}">More filters${filtersOn ? ' •' : ''}</button>
      ${actFiltered() ? h`<button class="f" data-a="clearFilters">Clear all</button>` : ''}
    </div>
    ${A.fOpen ? h`<div class="panel">
      <div class="fld"><label for="f-acct">Account</label><select id="f-acct" data-ch="fAccount"><option value="">All accounts</option>${S.accounts.map((a) => h`<option value="${a.id}" ${String(A.account) === String(a.id) ? 'selected' : ''}>${a.name}</option>`)}</select></div>
      <div class="fld"><label for="f-cat">Category</label><select id="f-cat" data-ch="fCategory"><option value="">All categories</option><optgroup label="Money out">${catOpts('out')}</optgroup><optgroup label="Money in">${catOpts('in')}</optgroup></select></div>
      <div class="fld"><label for="f-range">Date</label><select id="f-range" data-ch="fRange">${[['all', 'All time'], ['month', 'This month'], ['week', 'Last 7 days'], ['today', 'Today'], ['custom', 'Custom range']].map(([v, l]) => h`<option value="${v}" ${A.range === v ? 'selected' : ''}>${l}</option>`)}</select></div>
      ${A.range === 'custom' ? h`<div class="fld"><label for="f-from">From</label><input id="f-from" type="date" value="${A.from}" max="${L.todayISO()}" data-ch="fFrom"></div><div class="fld"><label for="f-to">To</label><input id="f-to" type="date" value="${A.to}" max="${L.todayISO()}" data-ch="fTo"></div>${(A.from && A.to && A.from > A.to) ? h`<div class="err" style="flex-basis:100%">The start date is after the end date. Swap them to see results.</div>` : ''}` : ''}
    </div>` : ''}
    <div id="act-list" class="col" style="gap:14px">${actListHtml()}</div>
  </div>`;
}

/* ====================== PLANNING ====================== */
function pagePlanning() {
  if (S.view.status === 'loading') return h`<header class="hd"><h1>Planning</h1></header>${skeleton(5)}`;
  if (S.view.status === 'error') return errorState('Couldn’t load your plans', null, 'retry');
  const pl = S.plan, month = S.pm, cur = cm();
  const left = pl.budgets.reduce((x, b) => x + Math.max(0, b.limit - b.spent), 0);
  const budgeted = pl.budgets.reduce((x, b) => x + b.limit, 0);
  const saved = pl.goals.reduce((x, g) => x + g.saved, 0);
  const free = S.categories.filter((c) => c.kind === 'out' && !pl.budgets.some((b) => b.categoryId === c.id));
  const maxMonth = L.shiftMonth(cur, 1);
  const budgetCol = h`<section class="col p1" aria-label="Budgets">
    <div class="sh" style="margin-bottom:0"><h2 style="font-size:23px">Budgets</h2></div>
    ${pl.budgets.length ? h`<div class="card tight">${pl.budgets.map((b) => budgetRow(b))}</div>` : h`<div class="card">${emptyState('target', `No budgets for ${L.monthLabel(month)}`, 'Pick a category you spend on most and give it a limit. Pace tracks what is left.', pl.hasPrevious ? h`<button class="btn s2" data-a="copyBudgets">Copy budgets from your last month</button>` : '')}</div>`}
    ${S.ui.budgetForm ? h`<form class="card" data-form="budgetAdd" novalidate><div class="form">
        <div class="fld"><label for="b-cat">Category</label><select id="b-cat" name="categoryId" required>${free.map((c) => h`<option value="${c.id}">${c.name}</option>`)}</select></div>
        <div class="fld"><label for="b-limit">Monthly limit (₹)</label><input id="b-limit" name="limit" inputmode="decimal" autocomplete="off" placeholder="e.g. 5000" required></div>
        <button class="btn" type="submit">Save budget</button><button class="btn s2" type="button" data-a="budgetFormClose">Cancel</button></div>
        <div class="err" data-err hidden style="margin-top:10px" role="alert"></div></form>`
      : (free.length ? h`<button class="addbtn" data-a="budgetFormOpen">+ Add a budget for a category</button>` : (pl.budgets.length ? h`<p class="mut">Every expense category already has a budget this month.</p>` : ''))}
  </section>`;
  const goalCol = h`<section class="col p2" aria-label="Savings goals">
    <div class="sh" style="margin-bottom:0"><h2 style="font-size:23px">Savings goals</h2></div>
    ${pl.goals.length ? pl.goals.map((g) => goalCard(g)) : h`<div class="card">${emptyState('heart', 'Saving for something?', 'Name it, set a target and add money when you can. A date is optional.')}</div>`}
    ${S.ui.goalForm === 'new' ? goalForm(null) : h`<button class="addbtn" data-a="goalFormOpen" data-id="new">+ New goal</button>`}
  </section>`;
  return h`<div class="planning col" data-tab="${S.ui.pTab}" style="gap:18px">
    <header class="hd"><h1>Planning</h1>
      <div class="mnav" role="group" aria-label="Budget month"><button class="ib" data-a="pm" data-d="-1" aria-label="Previous month">${icon('left')}</button><b>${L.monthLabel(month)}</b><button class="ib" data-a="pm" data-d="1" aria-label="Next month" ${month >= maxMonth ? 'disabled' : ''}>${icon('right')}</button></div></header>
    <div class="summ"><div><div class="l">Left to spend across budgets</div><div class="v num">${fmt(left)}</div></div><div><div class="l">Budgeted this month</div><div class="v num">${fmt(budgeted)}</div></div><div><div class="l">Saved toward goals</div><div class="v num">${fmt(saved)}</div></div></div>
    <div class="seg only-m" role="group" aria-label="Show"><button data-a="pTab" data-v="budgets" aria-pressed="${S.ui.pTab === 'budgets'}">Budgets</button><button data-a="pTab" data-v="goals" aria-pressed="${S.ui.pTab === 'goals'}">Goals</button></div>
    <div class="two">${budgetCol}${goalCol}</div>
  </div>`;
}
function budgetRow(b) {
  const st = L.budgetStatus(b.spent, b.limit), open = S.ui.openBudget === b.id, cls = st.level === 'over' ? 'o' : st.level === 'warn' ? 'w' : '';
  return h`<div class="bi"><button class="bh" data-a="toggleBudget" data-id="${b.id}" aria-expanded="${open}">
      <span class="ico">${icon(b.categoryIcon)}</span>
      <span class="rt"><b>${b.categoryName}</b><span class="num">${fmt(b.spent)} of ${fmt(b.limit)}</span></span>
      <span class="stt ${cls}">${statusIcon(st)}${st.short}</span></button>
    ${bar(b.categoryName, st)}
    ${open ? h`<div class="ex" style="flex-direction:column;align-items:stretch"><div class="dt" style="border:0;padding:0"><span>Status</span><span class="st ${cls}">${statusIcon(st)}${st.text}</span></div>
        <div class="dt" style="border:0;padding:0"><span>Entries this month</span><span>${b.entries}</span></div>
        ${S.ui.editLimit === b.id ? h`<form class="inline-form" data-form="limit" data-id="${b.id}" novalidate><div class="fld"><label for="lim-${b.id}">Monthly limit (₹)</label><input id="lim-${b.id}" name="limit" inputmode="decimal" value="${rupeesStr(b.limit)}" autocomplete="off"></div><button class="ibtn pri" type="submit">Save</button><button class="ibtn" type="button" data-a="editLimit" data-id="">Cancel</button><div class="err" data-err hidden style="flex-basis:100%" role="alert"></div></form>`
          : h`<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="ibtn pri" data-a="seeEntries" data-id="${b.categoryId}" data-month="${b.month}">See ${b.entries} ${b.entries === 1 ? 'entry' : 'entries'}</button><button class="ibtn" data-a="limitStep" data-id="${b.id}" data-d="-50000" ${b.limit <= 50000 ? 'disabled' : ''} aria-label="Lower limit by 500 rupees">− ₹500</button><button class="ibtn" data-a="limitStep" data-id="${b.id}" data-d="50000" aria-label="Raise limit by 500 rupees">+ ₹500</button><button class="ibtn" data-a="editLimit" data-id="${b.id}">Edit limit</button><button class="ibtn dng" data-a="deleteBudget" data-id="${b.id}" data-name="${b.categoryName}">Delete</button></div>`}
      </div>` : ''}
  </div>`;
}
function goalCard(g) {
  const gs = L.goalStatus(g.saved, g.target);
  if (S.ui.goalForm === g.id) return goalForm(g);
  return h`<div class="goal"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px"><h3>${g.name}</h3><span class="mut">${L.goalDate(g.targetDate)}</span></div>
    ${bar(g.name, { pct: gs.pct, width: gs.pct, level: 'ok' })}
    <div class="bs"><span class="num">${fmt(g.saved)} saved of ${fmt(g.target)}</span><b class="num" style="color:var(--ink)">${gs.pct}%</b></div>
    <div class="mut" style="margin-top:2px">${gs.done ? 'Goal reached' : fmt(gs.togo) + ' still to save'}</div>
    ${S.ui.goalOther === g.id ? h`<form class="inline-form" data-form="goalOther" data-id="${g.id}" novalidate><div class="fld"><label for="go-${g.id}">Amount to add (₹)</label><input id="go-${g.id}" name="amount" inputmode="decimal" autocomplete="off" placeholder="e.g. 2500"></div><button class="ibtn pri" type="submit">Add</button><button class="ibtn" type="button" data-a="goalOther" data-id="">Cancel</button><div class="err" data-err hidden style="flex-basis:100%" role="alert"></div></form>`
      : h`<div class="gb">${[500, 1000, 5000].map((n) => h`<button class="ibtn pri" data-a="goalAdd" data-id="${g.id}" data-amt="${n * 100}" ${gs.done ? 'disabled' : ''}>+ ${fmt(n * 100)}</button>`)}<button class="ibtn" data-a="goalOther" data-id="${g.id}" ${gs.done ? 'disabled' : ''}>Other amount</button><button class="ibtn" data-a="goalFormOpen" data-id="${g.id}">Edit</button><button class="ibtn dng" data-a="deleteGoal" data-id="${g.id}" data-name="${g.name}">Delete</button></div>`}
  </div>`;
}
function goalForm(g) {
  return h`<form class="card" data-form="goalSave" data-id="${g ? g.id : ''}" novalidate><h3 style="font-size:19px;margin-bottom:8px">${g ? 'Edit goal' : 'New goal'}</h3><div class="form">
    <div class="fld"><label for="g-name">What are you saving for?</label><input id="g-name" name="name" maxlength="60" value="${g ? g.name : ''}" placeholder="e.g. Goa trip" required></div>
    <div class="fld"><label for="g-target">Target amount (₹)</label><input id="g-target" name="target" inputmode="decimal" autocomplete="off" value="${g ? rupeesStr(g.target) : ''}" placeholder="e.g. 40000" required></div>
    <div class="fld"><label for="g-saved">Saved so far (₹)</label><input id="g-saved" name="saved" inputmode="decimal" autocomplete="off" value="${g ? rupeesStr(g.saved) : ''}" placeholder="0"></div>
    <div class="fld"><label for="g-date">Target date (optional)</label><input id="g-date" name="targetDate" type="date" value="${g && g.targetDate ? g.targetDate : ''}"></div>
    <button class="btn" type="submit">${g ? 'Save changes' : 'Create goal'}</button><button class="btn s2" type="button" data-a="goalFormClose">Cancel</button></div>
    <div class="err" data-err hidden style="margin-top:10px" role="alert"></div></form>`;
}

/* ====================== ACCOUNTS ====================== */
function pageAccounts() {
  if (S.view.status === 'loading') return skeleton(3);
  if (S.view.status === 'error') return errorState('Couldn’t load your accounts', null, 'retry');
  const total = S.accounts.reduce((x, a) => x + a.balance, 0);
  const owed = S.accounts.filter((a) => a.type === 'credit_card' && a.balance < 0).reduce((x, a) => x - a.balance, 0);
  const defId = S.settings.defaultAccountId;
  const af = S.ui.acctForm;
  return h`<div class="col" style="gap:22px">
    <header class="hd"><h1>Accounts</h1><button class="btn" data-a="acctFormOpen" data-id="new">+ Add account</button></header>
    <div class="note">${icon('info')}<div><b>Balance and monthly money are different numbers.</b> Balances below are what each account holds in total. Home’s “This month” shows only what came in and went out this month, so the two will rarely match.</div></div>
    ${S.accounts.length ? h`<div class="tot"><div><div class="l">Total across accounts</div><div class="v num">${fmt(total)}</div></div>${owed ? h`<div><div class="l">Owed on credit card</div><div class="v num out">${fmt(owed)}</div></div>` : ''}</div>` : ''}
    <section class="card tight" aria-label="Your accounts">
      ${S.accounts.length ? S.accounts.map((a) => h`<div class="a"><div class="ico sq">${icon(a.type)}</div><div class="an"><b>${a.name}</b><span>${ACCT_LABEL[a.type]}${a.type === 'credit_card' ? ' · balance shows what you owe' : ''} · ${a.entries} ${a.entries === 1 ? 'entry' : 'entries'}</span></div>${a.id === defId ? h`<span class="badge">Default for new entries</span>` : ''}<div class="bal2 num ${a.balance < 0 ? 'out' : ''}">${fmt(a.balance)}</div><button class="ibtn" data-a="acctFormOpen" data-id="${a.id}" aria-label="Edit ${a.name}">Edit</button></div>`)
        : h`<div style="padding:12px 0">${noAccountsCard()}</div>`}
    </section>
    ${af ? acctForm(af === 'new' ? null : acctById(af)) : (S.accounts.length ? h`<p class="mut">Most people only visit this page once. Entry forms pick an account automatically.</p>` : '')}
  </div>`;
}
function acctForm(a) {
  const cc = a && a.type === 'credit_card';
  return h`<form class="card" data-form="acct" data-id="${a ? a.id : ''}" id="acct-form" novalidate><h2 style="font-size:20px;margin-bottom:10px">${a ? 'Edit account' : 'Add an account'}</h2><div class="form">
    <div class="fld"><label for="a-name">Name</label><input id="a-name" name="name" maxlength="40" value="${a ? a.name : ''}" placeholder="e.g. SBI Savings" required></div>
    <div class="fld"><label for="a-type">Type</label><select id="a-type" name="type" data-ch="acctType">${Object.keys(ACCT_LABEL).map((k) => h`<option value="${k}" ${(a ? a.type : 'bank') === k ? 'selected' : ''}>${ACCT_LABEL[k]}</option>`)}</select></div>
    <div class="fld"><label for="a-bal" id="a-bal-label">${cc ? 'Amount you owe (₹)' : (a ? 'Opening balance (₹), before any entries' : 'Current balance (₹)')}</label><input id="a-bal" name="opening" inputmode="decimal" autocomplete="off" value="${a ? rupeesStr(cc ? -a.opening : a.opening) : ''}" placeholder="0"></div>
    <button class="btn" type="submit">${a ? 'Save changes' : 'Save account'}</button><button class="btn s2" type="button" data-a="acctFormClose">Cancel</button>
    ${a ? h`<button class="btn d" type="button" data-a="deleteAcct" data-id="${a.id}" data-name="${a.name}">Delete account</button>` : ''}</div>
    <div class="hint" style="margin-top:8px" id="a-hint">${a ? 'Changing the opening balance changes the current balance by the same amount. Entries stay as they are.' : 'This becomes the starting balance. Entries you add later move it up or down.'}</div>
    <div class="err" data-err hidden style="margin-top:10px" role="alert"></div></form>`;
}

/* ====================== SETTINGS / MORE ====================== */
const toggle = (name, label, on) => h`<button class="tg" role="switch" aria-checked="${on}" aria-label="${label}" data-a="toggle" data-k="${name}"><i></i></button>`;
function pageSettings() {
  if (S.view.status === 'loading') return h`<header class="hd"><h1>Settings</h1></header>${skeleton(3)}`;
  if (S.view.status === 'error') return errorState('Couldn’t load your settings', null, 'retry');
  const st = S.settings;
  return h`<div class="col" style="gap:22px;max-width:860px">
    <header class="hd"><h1>Settings</h1></header>
    <section class="sec"><h2>Entering money</h2><div class="card tight">
      <div class="s-row"><div><b>Default account</b><span class="mut">Pre-selected for your first entry. After that Pace remembers the account you used last.</span></div>${S.accounts.length ? h`<select aria-label="Default account" data-ch="defaultAcct">${S.accounts.map((a) => h`<option value="${a.id}" ${a.id === st.defaultAccountId ? 'selected' : ''}>${a.name}</option>`)}</select>` : h`<a class="lnk" href="#/accounts">Add an account</a>`}</div>
      <div class="s-row"><div><b>Suggest categories from my notes</b><span class="mut">Uses your own past entries and common words like “chai” or “rent” to suggest, never lock, a category.</span></div>${toggle('suggest', 'Suggest categories from notes', st.suggest !== false)}</div>
      <div class="s-row"><div><b>Keep the add sheet open after saving</b><span class="mut">Useful when catching up on several entries at once.</span></div>${toggle('keepOpen', 'Keep add sheet open after saving', !!st.keepOpen)}</div>
    </div></section>
    <section class="sec"><h2>Display</h2><div class="card tight">
      <div class="s-row"><div><b>Currency</b><span class="mut">Amounts are shown in Indian format, for example ₹1,50,000.</span></div><b>Indian rupee (₹)</b></div>
      <div class="s-row"><div><b>Month starts on</b><span class="mut">Used for “This month” and budgets. Fixed to the 1st for now.</span></div><b>1st</b></div>
      <div class="s-row"><div><b>Hide amounts on Home</b><span class="mut">Shows dots instead of numbers until you tap “Show amounts”.</span></div>${toggle('hideAmounts', 'Hide amounts on Home', !!st.hideAmounts)}</div>
    </div></section>
    <section class="sec"><h2>Your data</h2><div class="card tight">
      <div class="s-row"><div><b>Export entries</b><span class="mut">Download every entry as a CSV file.</span></div><a class="btn s2" href="/api/export.csv" download>Export CSV</a></div>
      <div class="s-row"><div><b>Delete all data</b><span class="mut">Removes entries, budgets, goals and accounts. You will be asked to type DELETE${S.user.isDemo ? '' : ' and your password'} first.</span></div><button class="btn d" data-a="wipe">Delete everything</button></div>
    </div></section>
    <section class="sec"><h2>Account</h2><div class="card tight">
      <div class="s-row"><div><b>${S.user.isDemo ? 'Demo mode' : (S.user.name || 'Signed in')}</b><span class="mut">${S.user.isDemo ? 'Fictional data, removed automatically after 24 hours.' : S.user.email}</span></div><button class="btn s2" data-a="logout">${S.user.isDemo ? 'Exit demo' : 'Sign out'}</button></div>
    </div></section>
  </div>`;
}
function pageMore() {
  if (S.view.status === 'loading') return h`<header class="hd"><h1>More</h1></header>${skeleton(3)}`;
  if (S.view.status === 'error') return errorState('Couldn’t load your accounts', null, 'retry');
  const total = S.accounts.reduce((x, a) => x + a.balance, 0);
  return h`<div class="col" style="gap:16px"><header class="hd"><h1>More</h1></header>
    <section class="card" aria-label="Accounts"><div class="sh"><h2>Accounts</h2><a class="lnk" href="#/accounts">Manage</a></div>
      ${S.accounts.length ? h`<div class="mut">Total across accounts: <b class="num" style="color:var(--ink)">${fmt(total)}</b></div>${S.accounts.map((a) => h`<div class="a" style="min-height:56px"><div class="an"><b>${a.name}</b><span>${ACCT_LABEL[a.type]}${a.type === 'credit_card' ? ' · amount owed' : ''}</span></div><b class="num ${a.balance < 0 ? 'out' : ''}">${fmt(a.balance)}</b></div>`)}<p class="mut" style="margin-top:8px">These are all-time balances. They don’t change what you see as this month’s money in and out.</p>`
        : noAccountsCard()}</section>
    <section class="card tight menu" aria-label="Settings and data"><a href="#/settings"><span>Settings</span>${icon('right')}</a><a href="/api/export.csv" download><span>Export entries (CSV)</span>${icon('right')}</a><button data-a="logout"><span>${S.user.isDemo ? 'Exit demo' : 'Sign out'}</span>${icon('right')}</button></section></div>`;
}

/* ====================== OVERLAYS ====================== */
function sheetCat(sh) {
  const cats = S.categories.filter((c) => c.kind === sh.kind);
  let c = cats.find((x) => x.id === sh.categoryId);
  if (c) return { cat: c, src: 'pick' };
  c = cats.find((x) => x.id === suggest(sh.note)); if (c) return { cat: c, src: 'suggest' };
  const last = S.settings.lastCategory && S.settings.lastCategory[sh.kind];
  c = cats.find((x) => x.id === last); if (c) return { cat: c, src: 'last' };
  c = cats.find((x) => x.slug === (sh.kind === 'in' ? 'salary' : 'food')) || cats[0];
  return { cat: c, src: 'default' };
}
function sheetDyn(sh) {
  const sc = sheetCat(sh), cats = S.categories.filter((c) => c.kind === sh.kind);
  const hint = { pick: sh.id ? 'Current category. Tap another to change.' : 'Category set by you.', suggest: 'Suggested from your note. Tap another to change.', last: 'Pre-selected: your last used. Tap another to change.', default: 'Pre-selected. Tap another to change.' }[sc.src];
  return h`<div class="cg" role="group" aria-label="Category">${cats.map((c) => h`<button class="ct" data-a="sheetCat" data-id="${c.id}" aria-pressed="${c.id === sc.cat.id}">${c.id === sc.cat.id ? raw('<span class="tick" aria-hidden="true">✓</span>') : ''}${icon(c.icon)}${c.name}</button>`)}</div><div class="hint" style="margin-top:6px">${hint}</div>`;
}
function sheetSaveLabel(sh) {
  if (sh.busy) return 'Saving…';
  const a = parseRupees(sh.amount);
  const base = sh.id ? 'Save changes' : (sh.kind === 'in' ? 'Save income' : 'Save expense');
  return a && a > 0 ? `${base} · ${fmt(a)}` : base;
}
function sheetHtml() {
  const sh = S.sheet;
  if (sh.noAccount) return h`<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title"><div class="grab"></div><div class="shh"><h2 id="sheet-title">Add an account first</h2><button class="x" data-a="closeSheet" aria-label="Close">${icon('close')}</button></div>${noAccountsCard()}</div>`;
  const acct = acctById(sh.accountId);
  return h`<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title"><div class="grab"></div>
    <div class="shh">${sh.id ? h`<h2 id="sheet-title">Edit entry</h2>` : h`<h2 id="sheet-title" class="sr">Add entry</h2>`}
      <div class="seg" role="group" aria-label="Type"><button data-a="sheetKind" data-v="out" aria-pressed="${sh.kind === 'out'}">Spent</button><button data-a="sheetKind" data-v="in" aria-pressed="${sh.kind === 'in'}">Received</button></div>
      <button class="x" data-a="closeSheet" aria-label="Close">${icon('close')}</button></div>
    <div><label class="mut" for="sheet-amount">Amount</label><div class="amtrow ${sh.errField === 'amount' ? 'bad' : ''}"><span aria-hidden="true">₹</span><input id="sheet-amount" class="num" type="text" inputmode="decimal" autocomplete="off" placeholder="0" value="${sh.amount}" data-in="sheetAmount" aria-invalid="${sh.errField === 'amount'}"></div></div>
    <input id="sheet-note" class="note-in" type="text" maxlength="120" placeholder="What for? (optional) e.g. Lunch" aria-label="Note (optional)" autocomplete="off" value="${sh.note}" data-in="sheetNote">
    <div id="sheet-cats">${sheetDyn(sh)}</div>
    <div class="meta"><button class="mp" id="sheet-acct" data-a="toggleAcctPicker" aria-expanded="${sh.acctOpen}" aria-label="Account: ${acct ? acct.name : 'none'}"><span>${acct ? acct.name : 'Choose account'}</span><span aria-hidden="true">▾</span></button>
      <label class="mp date"><span class="sr">Date</span><input id="sheet-date" type="date" value="${sh.date}" max="${L.todayISO()}" data-in="sheetDate" required></label></div>
    ${sh.acctOpen ? h`<div class="pick" role="group" aria-label="Choose account">${S.accounts.map((a) => h`<button data-a="pickAcct" data-id="${a.id}" aria-pressed="${a.id === sh.accountId}"><span>${a.name}</span><span class="mut">${ACCT_LABEL[a.type]}</span></button>`)}</div>` : ''}
    <div id="sheet-err">${sh.err ? h`<div class="err" role="alert">${sh.err}</div>` : ''}</div>
    <button class="save" id="sheet-save" data-a="saveSheet" ${sh.busy ? 'disabled' : ''}>${sheetSaveLabel(sh)}</button>
  </div>`;
}
function updateSheet() {
  const sh = S.sheet; if (!sh || sh.noAccount) return;
  const c = document.getElementById('sheet-cats'), s = document.getElementById('sheet-save'), e = document.getElementById('sheet-err');
  if (c) c.innerHTML = sheetDyn(sh).s;
  if (s) { s.textContent = sheetSaveLabel(sh); s.disabled = !!sh.busy; }
  if (e) e.innerHTML = sh.err ? h`<div class="err" role="alert">${sh.err}</div>`.s : '';
  const a = document.querySelector('.amtrow'), i = document.getElementById('sheet-amount');
  if (a) a.classList.toggle('bad', sh.errField === 'amount');
  if (i) i.setAttribute('aria-invalid', String(sh.errField === 'amount'));
}
function detailHtml() {
  const t = S.detail;
  return h`<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="detail-title"><div class="grab"></div>
    <div class="shh"><h2 id="detail-title">${txTitle(t)}</h2><button class="x" data-a="closeDetail" aria-label="Close">${icon('close')}</button></div>
    <div class="big num ${t.kind}" style="font-family:var(--serif);font-size:40px">${t.kind === 'in' ? '+' : '−'}${fmt(t.amount)}</div>
    <div><div class="dt"><span>Type</span><span>${t.kind === 'in' ? 'Money in' : 'Money out'}</span></div><div class="dt"><span>Category</span><span>${t.categoryName}</span></div><div class="dt"><span>Account</span><span>${t.accountName}</span></div><div class="dt"><span>Date</span><span>${L.dayLabel(t.date)}${L.dayLabel(t.date) === L.dayShort(t.date) ? '' : ' · ' + L.dayShort(t.date)}</span></div>${t.note ? h`<div class="dt"><span>Note</span><span>${t.note}</span></div>` : ''}</div>
    <div class="btns"><button class="btn" data-a="editFromDetail">Edit</button><button class="btn d" data-a="deleteFromDetail">Delete</button></div></div>`;
}
function confirmHtml() {
  const c = S.confirm;
  if (c.kind === 'wipe') {
    return h`<form class="sheet" role="dialog" aria-modal="true" aria-labelledby="cf-title" data-form="wipe" novalidate><div class="grab"></div><div class="shh"><h2 id="cf-title">Delete all your data?</h2><button type="button" class="x" data-a="closeConfirm" aria-label="Close">${icon('close')}</button></div>
      <p>This permanently removes every entry, budget, goal and account${S.user.isDemo ? '' : ', but keeps your login'}. It can’t be undone. Consider exporting your entries first.</p>
      <div class="fld"><label for="wipe-text">Type DELETE to confirm</label><input id="wipe-text" name="confirm" autocomplete="off" data-in="wipeText"></div>
      ${S.user.isDemo ? '' : h`<div class="fld"><label for="wipe-pw">Your password</label><input id="wipe-pw" name="password" type="password" autocomplete="current-password"></div>`}
      <div class="err" data-err hidden role="alert"></div>
      <div class="btns"><button type="button" class="btn s2" data-a="closeConfirm">Cancel</button><button id="wipe-go" class="btn danger" type="submit" disabled>Delete everything</button></div></form>`;
  }
  return h`<div class="sheet" role="alertdialog" aria-modal="true" aria-labelledby="cf-title"><div class="grab"></div><div class="shh"><h2 id="cf-title">${c.title}</h2><button class="x" data-a="closeConfirm" aria-label="Close">${icon('close')}</button></div>
    <p>${c.body}</p><div class="err" data-err hidden role="alert"></div>
    <div class="btns"><button class="btn s2" data-a="closeConfirm">Cancel</button><button class="btn danger" id="confirm-go" data-a="confirmGo">${c.label}</button></div></div>`;
}

/* ====================== AUTH ====================== */
function authHtml() {
  const m = S.ui.authMode, signup = m === 'signup';
  return h`<main class="auth"><div class="auth-card">
    <div><div class="word">Pace</div><div class="tag">Your money, in perspective.</div></div>
    <div class="tabs2" role="tablist"><button role="tab" aria-selected="${!signup}" data-a="authMode" data-v="login">Sign in</button><button role="tab" aria-selected="${signup}" data-a="authMode" data-v="signup">Create account</button></div>
    ${S.ui.authMsg ? h`<div class="okbox" role="status">${S.ui.authMsg}</div>` : ''}
    <form data-form="auth" novalidate class="col" style="gap:12px">
      ${signup ? h`<div class="fld"><label for="au-name">Name (optional)</label><input id="au-name" name="name" autocomplete="name" maxlength="60"></div>` : ''}
      <div class="fld"><label for="au-email">Email</label><input id="au-email" name="email" type="email" autocomplete="email" required></div>
      <div class="fld"><label for="au-pw">Password</label><input id="au-pw" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" required>${signup ? h`<span class="hint">At least 8 characters.</span>` : ''}</div>
      <div class="err" data-err hidden role="alert"></div>
      <button class="btn wide" type="submit">${signup ? 'Create account' : 'Sign in'}</button>
    </form>
    <div class="divider">or</div>
    <button class="btn s2 wide" data-a="demo">Try the demo with fictional data</button>
    <p class="hint">The demo is a separate sandbox with made-up numbers. Your real account always starts empty.</p>
  </div></main>`;
}

/* ====================== SHELL ====================== */
const NAV = [['home', 'Home', 'home'], ['activity', 'Activity', 'list'], ['planning', 'Planning', 'target']];
const TITLES = { home: 'Home', activity: 'Activity', planning: 'Planning', more: 'More', accounts: 'Accounts', settings: 'Settings' };
function pageBody() {
  switch (S.route) {
    case 'activity': return pageActivity();
    case 'planning': return pagePlanning();
    case 'accounts': return pageAccounts();
    case 'settings': return pageSettings();
    case 'more': return pageMore();
    default: return pageHome();
  }
}
function appHtml() {
  const r = S.route, moreOn = ['more', 'accounts', 'settings'].includes(r);
  const link = (route, label, ic, sub) => h`<a class="nl ${sub ? 'sub' : ''}" href="#/${route}" ${r === route ? raw('aria-current="page"') : ''}>${sub ? '' : icon(ic)}${label}</a>`;
  return h`<div class="shell">
    <nav class="side" aria-label="Primary"><div class="word">Pace</div><div class="tag">Your money, in perspective.</div>
      <button class="btn add" data-a="openAdd">${icon('plus')}Add entry</button>
      ${NAV.map(([k, l, i]) => link(k, l, i))}<div class="grp">More</div>${link('accounts', 'Accounts', '', true)}${link('settings', 'Settings', '', true)}
      <div class="spacer"></div><div class="mut" style="padding:0 12px">${S.user.isDemo ? 'Demo mode' : (S.user.name || S.user.email || '')}</div><button class="nl" data-a="logout">${S.user.isDemo ? 'Exit demo' : 'Sign out'}</button></nav>
    <div class="content">
      ${S.user.isDemo ? h`<div class="demo" role="note">Demo mode: every number here is fictional and is deleted after 24 hours. <button data-a="logout">Exit demo</button></div>` : ''}
      <main class="main" id="main" tabindex="-1">${pageBody()}</main>
    </div>
    <nav class="nav" aria-label="Primary">
      <a class="nb" href="#/home" ${r === 'home' ? raw('aria-current="page"') : ''}>${icon('home')}Home</a>
      <a class="nb" href="#/activity" ${r === 'activity' ? raw('aria-current="page"') : ''}>${icon('list')}Activity</a>
      <button class="fab" data-a="openAdd" aria-label="Add entry">${icon('plus')}</button>
      <a class="nb" href="#/planning" ${r === 'planning' ? raw('aria-current="page"') : ''}>${icon('target')}Planning</a>
      <a class="nb" href="#/more" ${moreOn ? raw('aria-current="page"') : ''}>${icon('dots')}More</a>
    </nav>
    ${S.confirm ? h`<div class="scrim" data-a="closeConfirm"></div>${confirmHtml()}` : (S.sheet ? h`<div class="scrim" data-a="closeSheet"></div>${sheetHtml()}` : (S.detail ? h`<div class="scrim" data-a="closeDetail"></div>${detailHtml()}` : ''))}
    <div class="toasts" id="toasts" role="status" aria-live="polite">${toastHtml()}</div>
  </div>`;
}

function render() {
  const ae = document.activeElement;
  let f = null;
  if (ae && ae.id && root.contains(ae)) f = { id: ae.id, s: ae.selectionStart, e: ae.selectionEnd };
  let out;
  if (!S.booted) out = h`<div class="boot" role="status">Loading Pace…</div>`;
  else if (S.bootError) out = h`<div class="auth"><div class="auth-card">${errorState('Couldn’t reach Pace', S.bootError, 'bootRetry')}</div></div>`;
  else if (!S.user) out = authHtml();
  else out = appHtml();
  root.innerHTML = out.s;
  document.title = S.user ? `Pace · ${TITLES[S.route]}` : 'Pace · Your money, in perspective';
  if (f) { const el = document.getElementById(f.id); if (el) { el.focus({ preventScroll: true }); try { if (f.s != null && el.setSelectionRange) el.setSelectionRange(f.s, f.e); } catch (e) { /* not text */ } } }
}

/* ====================== data loading ====================== */
function applyBoot(b) { S.user = b.user; S.settings = b.settings || {}; S.accounts = b.accounts; S.categories = b.categories; S.noteIndex = b.noteIndex || {}; S.usuals = b.usuals || []; }
const loadBootstrap = async () => applyBoot(await api('GET', '/api/bootstrap?today=' + L.todayISO()));
let routeSeq = 0;
async function loadRoute(silent) {
  if (!S.user) return;
  const seq = ++routeSeq, r = S.route;
  if (!silent) { S.view = { status: 'loading' }; if (r === 'activity') S.act.status = 'loading'; render(); }
  try {
    const jobs = [loadBootstrap()];
    if (r === 'home') jobs.push(api('GET', '/api/home?month=' + cm()).then((d) => { S.home = d; }));
    else if (r === 'planning') jobs.push(api('GET', '/api/budgets?month=' + S.pm).then((d) => { S.plan = d; }));
    else if (r === 'activity') jobs.push(fetchAct(false));
    await Promise.all(jobs);
    if (seq !== routeSeq) return;
    S.view = { status: 'ready' };
  } catch (e) {
    if (seq !== routeSeq || e.status === 401) return;
    S.view = { status: 'error', error: e.message };
    if (r === 'activity') { S.act.status = 'error'; S.act.error = e.message; }
  }
  render();
  if (S.route === 'home' && S.quick.text) updateQuick();
}
const refresh = () => loadRoute(true);
function routeFromHash() { const r = (location.hash || '').replace(/^#\/?/, '').split('?')[0]; S.route = TITLES[r] ? r : 'home'; }
function go(r) { if (location.hash === '#/' + r) loadRoute(); else location.hash = '#/' + r; }
window.addEventListener('hashchange', () => {
  routeFromHash(); S.sheet = S.detail = S.confirm = null;
  S.ui.acctForm = S.ui.acctFormOnLoad ? 'new' : null; S.ui.acctFormOnLoad = false;
  S.ui.goalForm = null; S.ui.budgetForm = false; S.ui.openBudget = null; S.ui.editLimit = null; S.ui.goalOther = null;
  loadRoute(); window.scrollTo(0, 0);
});

async function boot() {
  S.bootError = '';
  try { await loadBootstrap(); S.booted = true; routeFromHash(); await loadRoute(); }
  catch (e) { S.booted = true; if (e.status === 401) { S.user = null; } else { S.bootError = e.message; } render(); }
}

/* ====================== actions ====================== */
function findTx(id) {
  id = Number(id);
  return (S.home && S.home.recent.find((t) => t.id === id)) || S.act.items.find((t) => t.id === id) || (S.detail && S.detail.id === id ? S.detail : null);
}
const txPayload = (t) => ({ kind: t.kind, amount: t.amount, categoryId: t.categoryId, accountId: t.accountId, date: t.date, note: t.note });
const FAIL = (e, retry) => toast(e.message, { bad: true, actions: retry ? [{ label: 'Try again', fn: retry }] : [] });

function openSheet(init) {
  init = init || {};
  if (!hasAccounts()) { S.sheet = { noAccount: true }; S.detail = null; render(); return; }
  const acct = init.accountId && acctById(init.accountId) ? init.accountId : preAccountId();
  S.sheet = { id: init.id || null, kind: init.kind || 'out', amount: init.amount || '', note: init.note || '', categoryId: init.categoryId || null, accountId: acct, date: init.date || L.todayISO(), acctOpen: false, err: '', errField: '', busy: false, token: null, tokenSig: '', prev: init.prev || null };
  S.detail = null;
  render();
  focusSoon('#sheet-amount');
}
function sheetFail(msg, field) { S.sheet.err = msg; S.sheet.errField = field || ''; S.sheet.busy = false; updateSheet(); if (field === 'amount') focusSoon('#sheet-amount'); }

async function saveSheet() {
  const sh = S.sheet; if (!sh || sh.busy) return;
  const amount = parseRupees(sh.amount);
  if (amount === null || amount <= 0) return sheetFail('Enter an amount above ₹0 to save, for example 250 or 250.50.', 'amount');
  if (amount > L.MAX_PAISE) return sheetFail('That amount is too large. The limit is ₹10,00,00,000.', 'amount');
  const cat = sheetCat(sh).cat;
  if (!cat) return sheetFail('Pick a category.');
  if (!sh.accountId) return sheetFail('Choose an account.');
  if (!sh.date) return sheetFail('Choose a date.');
  const payload = { kind: sh.kind, amount, categoryId: cat.id, accountId: sh.accountId, date: sh.date, note: sh.note.trim() };
  const sig = JSON.stringify(payload);
  if (!sh.id && (!sh.token || sh.tokenSig !== sig)) { sh.token = uid(); sh.tokenSig = sig; }
  sh.busy = true; sh.err = ''; sh.errField = ''; updateSheet();
  try {
    if (sh.id) {
      const r = await api('PATCH', '/api/transactions/' + sh.id, payload);
      S.sheet = null; render();
      const prev = sh.prev;
      toast('Saved changes', { actions: prev ? [{ label: 'Undo', fn: async () => { try { await api('PATCH', '/api/transactions/' + sh.id, prev); await refresh(); toast('Change undone'); } catch (e) { FAIL(e); } } }] : [] });
      await refresh();
      return r;
    }
    const r = await api('POST', '/api/transactions', Object.assign({ token: sh.token }, payload));
    const t = r.transaction;
    const keep = !!S.settings.keepOpen;
    if (keep) { Object.assign(sh, { amount: '', note: '', categoryId: null, token: null, tokenSig: '', busy: false, err: '' }); render(); focusSoon('#sheet-amount'); }
    else { S.sheet = null; render(); }
    toast(`Saved ${fmt(t.amount)} · ${t.categoryName}`, { actions: [{ label: 'Undo', fn: async () => { try { await api('DELETE', '/api/transactions/' + t.id); await refresh(); toast('Entry removed'); } catch (e) { FAIL(e); } } }].concat(keep ? [] : [{ label: 'Add another', fn: () => openSheet() }]) });
    await refresh();
  } catch (e) {
    if (S.sheet === sh) { if (e.code !== 'network') { sh.token = null; sh.tokenSig = ''; } sheetFail(e.message + (e.code === 'network' ? ' Your entry is still here.' : ''), e.field === 'amount' ? 'amount' : ''); }
  }
}

async function quickSave() {
  const Q = S.quick; if (Q.busy) return;
  const q = quickState();
  const fail = (m) => { Q.err = m; updateQuick(); };
  if (!q.acct) return fail('Add an account first, then you can save entries here.');
  if (!q.p.found) return fail('Add an amount so Pace can save this, for example “Lunch 250”.');
  if (q.p.amount > L.MAX_PAISE) return fail('That amount is too large. The limit is ₹10,00,00,000.');
  if (!q.cat) return fail('Pick a category above so nothing is filed in the wrong place.');
  const payload = { kind: q.cat.kind, amount: q.p.amount, categoryId: q.cat.id, accountId: q.acct.id, date: L.todayISO(), note: q.p.desc };
  const sig = JSON.stringify(payload);
  if (!Q.token || Q.tokenSig !== sig) { Q.token = uid(); Q.tokenSig = sig; }
  Q.busy = true; Q.err = ''; updateQuick();
  try {
    const r = await api('POST', '/api/transactions', Object.assign({ token: Q.token }, payload));
    const t = r.transaction;
    S.quick = { text: '', cat: null, err: '', busy: false, token: null, tokenSig: '' };
    toast(`Saved ${fmt(t.amount)} · ${t.categoryName}`, { actions: [{ label: 'Undo', fn: async () => { try { await api('DELETE', '/api/transactions/' + t.id); await refresh(); toast('Entry removed'); } catch (e) { FAIL(e); } } }] });
    await refresh();
    const inp = document.getElementById('quick-input'); if (inp) { inp.value = ''; inp.focus(); }
  } catch (e) {
    Q.busy = false; if (e.code !== 'network') { Q.token = null; Q.tokenSig = ''; }
    Q.err = e.message + (e.code === 'network' ? ' Your entry is still here.' : ''); updateQuick();
  }
}

async function deleteTx(id, title) {
  try {
    await api('DELETE', '/api/transactions/' + id);
    toast(`Deleted “${title}”`, { actions: [{ label: 'Undo', fn: async () => { try { await api('POST', `/api/transactions/${id}/restore`); await refresh(); toast('Entry restored'); } catch (e) { FAIL(e); } } }] });
    await refresh();
  } catch (e) { FAIL(e, () => deleteTx(id, title)); }
}

function openConfirm(c) { S.confirm = c; S.sheet = null; render(); }
function formErr(f, msg) { const el = f.querySelector('[data-err]'); if (el) { el.textContent = msg; el.hidden = false; } }
function formClear(f) { const el = f.querySelector('[data-err]'); if (el) { el.textContent = ''; el.hidden = true; } }
async function withBusy(f, fn) {
  const btns = [...f.querySelectorAll('button[type=submit]')];
  btns.forEach((b) => { b.disabled = true; }); formClear(f);
  try { await fn(); } catch (e) { formErr(f, e.message); btns.forEach((b) => { b.disabled = false; }); }
}
const need = (cond, msg) => { if (!cond) throw new Error(msg); };
const money = (v, label, opts) => {
  opts = opts || {}; const s = String(v == null ? '' : v).trim();
  if (!s && opts.optional) return 0;
  const p = parseRupees(s, opts.signed);
  need(p !== null, `Enter ${label} in rupees, for example 5000 or 5000.50.`);
  need(opts.zero || p !== 0, `${label[0].toUpperCase() + label.slice(1)} must be above ₹0.`);
  need(Math.abs(p) <= L.MAX_PAISE, 'That amount is too large. The limit is ₹10,00,00,000.');
  return p;
};

const forms = {
  async auth(f, d) {
    const signup = S.ui.authMode === 'signup';
    await withBusy(f, async () => {
      need(d.email && d.email.trim(), 'Enter your email.'); need(d.password, 'Enter your password.');
      if (signup) need(d.password.length >= 8, 'Use at least 8 characters for your password.');
      const r = await api('POST', signup ? '/api/auth/signup' : '/api/auth/login', { email: d.email, password: d.password, name: d.name || '' });
      resetState(); S.ui.authMsg = ''; S.user = r.user; await boot2();
    });
  },
  async budgetAdd(f, d) {
    await withBusy(f, async () => {
      need(d.categoryId, 'Pick a category.'); const limit = money(d.limit, 'a monthly limit');
      await api('POST', '/api/budgets', { month: S.pm, categoryId: Number(d.categoryId), limit });
      S.ui.budgetForm = false; toast('Budget saved'); await refresh();
    });
  },
  async limit(f, d, ds) {
    await withBusy(f, async () => {
      const limit = money(d.limit, 'a monthly limit');
      await api('PATCH', '/api/budgets/' + ds.id, { limit }); S.ui.editLimit = null; toast('Limit updated'); await refresh();
    });
  },
  async goalSave(f, d, ds) {
    await withBusy(f, async () => {
      need(d.name && d.name.trim(), 'Give the goal a name.');
      const target = money(d.target, 'a target amount'); const saved = money(d.saved, 'the saved amount', { optional: true, zero: true });
      need(saved <= target, 'Saved amount can’t be more than the target. Raise the target first.');
      const body = { name: d.name, target, saved, targetDate: d.targetDate || null };
      if (ds.id) await api('PATCH', '/api/goals/' + ds.id, body); else await api('POST', '/api/goals', body);
      S.ui.goalForm = null; toast(ds.id ? 'Goal updated' : 'Goal created'); await refresh();
    });
  },
  async goalOther(f, d, ds) {
    await withBusy(f, async () => { const amt = money(d.amount, 'an amount'); S.ui.goalOther = null; await addToGoal(Number(ds.id), amt); });
  },
  async acct(f, d, ds) {
    await withBusy(f, async () => {
      need(d.name && d.name.trim(), 'Give the account a name.');
      const cc = d.type === 'credit_card';
      let opening = money(d.opening, cc ? 'the amount you owe' : 'a balance', { optional: true, zero: true, signed: true });
      if (cc) opening = -opening;
      const body = { name: d.name, type: d.type, opening };
      if (ds.id) await api('PATCH', '/api/accounts/' + ds.id, body); else await api('POST', '/api/accounts', body);
      S.ui.acctForm = null; toast(ds.id ? 'Account updated' : 'Account added'); await refresh();
    });
  },
  async wipe(f, d) {
    await withBusy(f, async () => {
      await api('DELETE', '/api/data', { confirm: d.confirm, password: d.password });
      S.confirm = null; S.quick = { text: '', cat: null, err: '', busy: false, token: null, tokenSig: '' }; toast('All data deleted'); await refresh();
    });
  }
};
async function boot2() { try { await loadBootstrap(); if (!location.hash) history.replaceState(null, '', '#/home'); routeFromHash(); await loadRoute(); } catch (e) { S.bootError = e.message; render(); } }

async function addToGoal(id, amt) {
  const prev = (S.plan && S.plan.goals.find((g) => g.id === id)) || null;
  try {
    const r = await api('POST', `/api/goals/${id}/add`, { amount: amt });
    const g = r.goal;
    toast(`Added ${fmt(r.added)} to ${g.name}${r.capped ? ' (stopped at your target)' : ''}`, { actions: prev ? [{ label: 'Undo', fn: async () => { try { await api('PATCH', '/api/goals/' + id, { saved: prev.saved }); await refresh(); toast('Change undone'); } catch (e) { FAIL(e); } } }] : [] });
    await refresh();
  } catch (e) { FAIL(e, () => addToGoal(id, amt)); }
}

const actions = {
  nav: (d) => go(d.to),
  goAccounts: () => {
    S.sheet = null;
    if (S.route === 'accounts') { S.ui.acctForm = 'new'; render(); focusSoon('#a-name'); }
    else { S.ui.acctFormOnLoad = true; go('accounts'); }
  },
  async useCash() {
    const fromSheet = !!(S.sheet && S.sheet.noAccount);
    try {
      await api('POST', '/api/accounts', { name: 'Cash', type: 'cash', opening: 0 });
      if (fromSheet) S.sheet = null;
      toast('Added a Cash account'); await refresh();
      if (fromSheet) openSheet();
    } catch (e) { FAIL(e, actions.useCash); }
  },
  openAdd: () => openSheet(),
  closeSheet: () => { S.sheet = null; render(); },
  closeDetail: () => { S.detail = null; render(); },
  closeConfirm: () => { S.confirm = null; render(); },
  retry: () => loadRoute(),
  retryAct: () => refreshAct(false),
  bootRetry: () => { S.booted = false; render(); boot(); },
  dismissToast: () => dismissToast(),
  toastAct: (d) => { const a = S.toast && S.toast.actions[Number(d.i)]; dismissToast(); if (a) a.fn(); },
  reveal: () => { S.ui.revealed = !S.ui.revealed; render(); },
  detail: (d) => { const t = findTx(d.id); if (t) { S.detail = t; render(); } },
  editTx: (d) => { const t = findTx(d.id); if (t) openSheet({ id: t.id, kind: t.kind, amount: rupeesStr(t.amount), note: t.note, categoryId: t.categoryId, accountId: t.accountId, date: t.date, prev: txPayload(t) }); },
  editFromDetail: () => { const t = S.detail; if (t) actions.editTx({ id: t.id }); },
  deleteTx: (d) => deleteTx(Number(d.id), d.title),
  deleteFromDetail: () => { const t = S.detail; S.detail = null; render(); if (t) deleteTx(t.id, txTitle(t)); },
  quickSave, quickPick: (d) => { const id = Number(d.id); S.quick.cat = S.quick.cat === id ? null : id; S.quick.err = ''; updateQuick(); },
  quickMore: () => { const q = quickState(); openSheet({ kind: q.cat ? q.cat.kind : 'out', amount: q.p.found ? rupeesStr(q.p.amount) : '', note: q.p.desc, categoryId: q.picked ? q.cat.id : null }); S.quick = { text: '', cat: null, err: '', busy: false, token: null, tokenSig: '' }; },
  usual: (d) => { const u = S.usuals[Number(d.i)]; if (u) openSheet({ kind: u.kind, amount: rupeesStr(u.amount), note: u.note, categoryId: u.categoryId, accountId: u.accountId }); },
  sheetKind: (d) => { const sh = S.sheet; if (sh.kind !== d.v) { sh.kind = d.v; sh.categoryId = null; render(); focusSoon('#sheet-amount'); } },
  sheetCat: (d) => { S.sheet.categoryId = Number(d.id); S.sheet.err = ''; updateSheet(); },
  toggleAcctPicker: () => { S.sheet.acctOpen = !S.sheet.acctOpen; render(); },
  pickAcct: (d) => { S.sheet.accountId = Number(d.id); S.sheet.acctOpen = false; render(); },
  saveSheet,
  // activity
  flt: (d) => { S.act.flt = d.v; render(); refreshAct(false); },
  toggleFilters: () => { S.act.fOpen = !S.act.fOpen; render(); },
  clearFilters: () => { Object.assign(S.act, { q: '', flt: 'all', account: '', category: '', range: 'all', from: '', to: '' }); render(); refreshAct(false); },
  loadMore: () => refreshAct(true),
  // planning
  pm: (d) => { S.pm = L.shiftMonth(S.pm, Number(d.d)); S.ui.openBudget = null; S.ui.budgetForm = false; loadRoute(); },
  pTab: (d) => { S.ui.pTab = d.v; render(); },
  toggleBudget: (d) => { const id = Number(d.id); S.ui.openBudget = S.ui.openBudget === id ? null : id; S.ui.editLimit = null; render(); },
  seeEntries: (d) => { Object.assign(S.act, { q: '', flt: 'out', account: '', category: d.id, range: 'custom', from: d.month + '-01', to: L.lastDayOfMonth(d.month), fOpen: true }); go('activity'); },
  limitStep: async (d) => {
    const b = S.plan.budgets.find((x) => x.id === Number(d.id)); if (!b) return;
    const next = b.limit + Number(d.d);
    try { await api('PATCH', '/api/budgets/' + b.id, { limit: next }); await refresh(); toast(`Limit is now ${fmt(next)}`, { actions: [{ label: 'Undo', fn: async () => { try { await api('PATCH', '/api/budgets/' + b.id, { limit: b.limit }); await refresh(); } catch (e) { FAIL(e); } } }] }); } catch (e) { FAIL(e); }
  },
  editLimit: (d) => { S.ui.editLimit = d.id ? Number(d.id) : null; render(); if (d.id) focusSoon('#lim-' + d.id); },
  deleteBudget: (d) => openConfirm({ title: `Delete the ${d.name} budget?`, body: 'Your entries stay as they are. Only this month’s limit is removed.', label: 'Delete budget', run: async () => { await api('DELETE', '/api/budgets/' + d.id); S.ui.openBudget = null; toast('Budget deleted'); await refresh(); } }),
  budgetFormOpen: () => { S.ui.budgetForm = true; render(); focusSoon('#b-limit'); },
  budgetFormClose: () => { S.ui.budgetForm = false; render(); },
  async copyBudgets() { try { const r = await api('POST', '/api/budgets/copy', { to: S.pm }); toast(`Copied ${r.copied} ${r.copied === 1 ? 'budget' : 'budgets'}`); await refresh(); } catch (e) { FAIL(e); } },
  goalAdd: (d) => addToGoal(Number(d.id), Number(d.amt)),
  goalOther: (d) => { S.ui.goalOther = d.id ? Number(d.id) : null; render(); if (d.id) focusSoon('#go-' + d.id); },
  goalFormOpen: (d) => { S.ui.goalForm = d.id === 'new' ? 'new' : Number(d.id); render(); focusSoon('#g-name'); },
  goalFormClose: () => { S.ui.goalForm = null; render(); },
  deleteGoal: (d) => openConfirm({ title: `Delete “${d.name}”?`, body: 'The goal and its saved progress will be removed. This can’t be undone.', label: 'Delete goal', run: async () => { await api('DELETE', '/api/goals/' + d.id); toast('Goal deleted'); await refresh(); } }),
  // accounts
  acctFormOpen: (d) => { S.ui.acctForm = d.id === 'new' ? 'new' : Number(d.id); render(); const el = document.getElementById('acct-form'); if (el) el.scrollIntoView({ block: 'center' }); focusSoon('#a-name'); },
  acctFormClose: () => { S.ui.acctForm = null; render(); },
  deleteAcct: (d) => openConfirm({ title: `Delete “${d.name}”?`, body: 'You can only delete an account that has no entries, so no money history disappears.', label: 'Delete account', run: async () => { await api('DELETE', '/api/accounts/' + d.id); S.ui.acctForm = null; toast('Account deleted'); await refresh(); } }),
  // settings
  async toggle(d) {
    const k = d.k, next = k === 'suggest' ? !(S.settings.suggest !== false) : !S.settings[k];
    try { const r = await api('PATCH', '/api/settings', { [k]: next }); S.settings = r.settings; render(); } catch (e) { FAIL(e); }
  },
  wipe: () => openConfirm({ kind: 'wipe' }),
  async confirmGo() {
    const c = S.confirm, btn = document.getElementById('confirm-go'), box = btn.closest('.sheet');
    btn.disabled = true;
    try { await c.run(); S.confirm = null; render(); }
    catch (e) { btn.disabled = false; formErr(box, e.message); }
  },
  async logout() { try { await api('POST', '/api/auth/logout', {}); } catch (e) { /* session may already be gone */ } resetState(); S.ui.authMode = 'login'; S.ui.authMsg = ''; history.replaceState(null, '', location.pathname); render(); },
  authMode: (d) => { S.ui.authMode = d.v; S.ui.authMsg = ''; render(); },
  async demo(d, el) {
    el.disabled = true;
    try { const r = await api('POST', '/api/auth/demo', { today: L.todayISO() }); resetState(); S.user = r.user; await boot2(); }
    catch (e) { el.disabled = false; const card = el.closest('.auth-card'); const f = card.querySelector('form'); formErr(f, e.message); }
  }
};

/* ====================== events ====================== */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]'); if (!el || !root.contains(el)) return;
  const fn = actions[el.dataset.a]; if (!fn) return;
  if (el.tagName === 'A') e.preventDefault();
  fn(el.dataset, el);
});

let searchTimer = null;
document.addEventListener('input', (e) => {
  const t = e.target, k = t.dataset && t.dataset.in; if (!k) return;
  if (k === 'quick') { S.quick.text = t.value; S.quick.err = ''; updateQuick(); }
  else if (k === 'actSearch') { S.act.q = t.value; clearTimeout(searchTimer); searchTimer = setTimeout(() => refreshAct(false), 250); }
  else if (k === 'sheetAmount') { S.sheet.amount = t.value; S.sheet.err = ''; S.sheet.errField = ''; updateSheet(); }
  else if (k === 'sheetNote') { S.sheet.note = t.value; updateSheet(); }
  else if (k === 'sheetDate') { S.sheet.date = t.value; }
  else if (k === 'wipeText') { const b = document.getElementById('wipe-go'); if (b) b.disabled = t.value !== 'DELETE'; }
});
document.addEventListener('change', async (e) => {
  const t = e.target, k = t.dataset && t.dataset.ch; if (!k) return;
  const A = S.act;
  if (k === 'fAccount') { A.account = t.value; render(); refreshAct(false); }
  else if (k === 'fCategory') { A.category = t.value; render(); refreshAct(false); }
  else if (k === 'fRange') { A.range = t.value; if (t.value === 'custom' && !A.from) { A.from = cm() + '-01'; A.to = L.todayISO(); } render(); refreshAct(false); }
  else if (k === 'fFrom') { A.from = t.value; render(); refreshAct(false); }
  else if (k === 'fTo') { A.to = t.value; render(); refreshAct(false); }
  else if (k === 'defaultAcct') { try { const r = await api('PATCH', '/api/settings', { defaultAccountId: Number(t.value) }); S.settings = r.settings; toast('Default account updated'); render(); } catch (er) { FAIL(er); } }
  else if (k === 'acctType') {
    const cc = t.value === 'credit_card', lab = document.getElementById('a-bal-label'), form = t.closest('form');
    if (lab) lab.textContent = cc ? 'Amount you owe (₹)' : (form.dataset.id ? 'Opening balance (₹), before any entries' : 'Current balance (₹)');
  }
});
document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-form]'); if (!f) return;
  e.preventDefault();
  const fn = forms[f.dataset.form]; if (fn) fn(f, Object.fromEntries(new FormData(f)), f.dataset);
});
const editable = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
document.addEventListener('keydown', (e) => {
  if (!S.user) return;
  const overlay = S.confirm || S.sheet || S.detail;
  if (e.key === 'Escape' && overlay) { e.preventDefault(); if (S.confirm) S.confirm = null; else if (S.sheet) S.sheet = null; else S.detail = null; render(); return; }
  if (e.key === 'Enter' && e.target.id === 'quick-input') { e.preventDefault(); quickSave(); return; }
  if (e.key === 'Enter' && S.sheet && !S.sheet.noAccount && (e.target.id === 'sheet-amount' || e.target.id === 'sheet-note')) { e.preventDefault(); saveSheet(); return; }
  if ((e.key === 'n' || e.key === 'N') && !e.ctrlKey && !e.metaKey && !e.altKey && !editable(e.target) && !overlay) {
    e.preventDefault();
    const q = document.getElementById('quick-input');
    if (q && isDesktop()) q.focus(); else openSheet();
    return;
  }
  if (e.key === 'Tab' && overlay) { // keep keyboard focus inside the open dialog
    const dlg = document.querySelector('.sheet'); if (!dlg) return;
    const f = [...dlg.querySelectorAll('button:not([disabled]),input:not([disabled]),select,a[href],[tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (!dlg.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});

render();
boot();
})();
