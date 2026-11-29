'use strict';
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const auth = require('./auth');
const { seedCategories } = require('./db');
const { seedDemo } = require('./seed');

const MAX_PAISE = 1000000000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

class ApiError extends Error {
  constructor(status, code, message, field) { super(message); this.status = status; this.code = code; this.field = field; }
}
const bad = (message, field) => new ApiError(400, 'invalid', message, field);

function validDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return false;
  if (y < 2000) return false;
  return t.getTime() <= Date.now() + 2 * 864e5; // tolerate timezones; no far-future entries
}

function paise(v, field, { allowZero = false } = {}) {
  if (!Number.isInteger(v)) throw bad('Enter a valid amount in rupees.', field);
  if (v < 0 || (!allowZero && v === 0)) throw bad('Enter an amount above ₹0.', field);
  if (v > MAX_PAISE) throw bad('That amount is too large. The limit is ₹10,00,00,000.', field);
  return v;
}

function text(v, field, { max, required = false, label }) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) throw bad(`${label} is required.`, field);
  if (s.length > max) throw bad(`${label} must be ${max} characters or fewer.`, field);
  return s;
}

const nextMonth = (m) => { let [y, mo] = m.split('-').map(Number); mo += 1; if (mo > 12) { mo = 1; y += 1; } return `${y}-${String(mo).padStart(2, '0')}`; };
const monthRange = (m) => [`${m}-01`, `${nextMonth(m)}-01`];

function createApp(db, opts = {}) {
  const app = express();
  const secureCookie = !!opts.secureCookie;
  app.disable('x-powered-by');
  app.use(express.json({ limit: '50kb' }));

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY'
    });
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
  });

  // CSRF: browsers cannot add a custom header cross-site without a CORS preflight, which we never allow.
  app.use('/api', (req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-Pace-CSRF') !== '1') {
      return res.status(403).json({ error: { code: 'csrf', message: 'Request blocked. Reload the page and try again.' } });
    }
    next();
  });

  const loginLimiter = auth.makeLimiter(10, 15 * 60 * 1000);
  const signupLimiter = auth.makeLimiter(20, 60 * 60 * 1000);

  // ---------- session loading ----------
  function loadUser(req) {
    const tok = auth.parseCookies(req.headers.cookie)[auth.COOKIE];
    if (!tok) return null;
    const row = db.prepare('SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?').get(auth.sha(tok));
    if (!row) return null;
    if (row.expires_at < Date.now()) { db.prepare('DELETE FROM sessions WHERE token_hash=?').run(auth.sha(tok)); return null; }
    return row;
  }
  const requireUser = (req, res, next) => {
    const u = loadUser(req);
    if (!u) return res.status(401).json({ error: { code: 'unauthenticated', message: 'Please sign in.' } });
    req.user = u;
    next();
  };

  const wrap = (fn) => (req, res, next) => { try { const r = fn(req, res, next); if (r && r.catch) r.catch(next); } catch (e) { next(e); } };

  const userDto = (u) => ({ id: u.id, name: u.name, email: u.email, isDemo: !!u.is_demo });
  const getSettings = (u) => { try { return JSON.parse(u.settings || '{}'); } catch { return {}; } };

  // ---------- auth ----------
  app.post('/api/auth/signup', wrap(async (req, res) => {
    if (!signupLimiter.take(req.ip)) throw new ApiError(429, 'rate', 'Too many sign-ups from this network. Try again later.');
    const email = text(req.body.email, 'email', { max: 254, required: true, label: 'Email' }).toLowerCase();
    if (!EMAIL_RE.test(email)) throw bad('Enter a valid email address.', 'email');
    const pw = typeof req.body.password === 'string' ? req.body.password : '';
    if (pw.length < 8) throw bad('Use at least 8 characters for your password.', 'password');
    if (pw.length > 200) throw bad('Password is too long (200 characters maximum).', 'password');
    const name = text(req.body.name, 'name', { max: 60, label: 'Name' });
    if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) throw new ApiError(409, 'exists', 'An account with that email already exists. Try signing in.', 'email');
    const { salt, hash } = await auth.hashPassword(pw);
    const id = db.transaction(() => {
      const uid = db.prepare('INSERT INTO users(email,name,pw_salt,pw_hash,is_demo,settings,created_at) VALUES(?,?,?,?,0,?,?)')
        .run(email, name, salt, hash, JSON.stringify({ suggest: true, keepOpen: false, hideAmounts: false }), Date.now()).lastInsertRowid;
      seedCategories(db, uid);
      return uid;
    })();
    const s = auth.createSession(db, id);
    auth.setCookie(res, s.token, s.expires, secureCookie);
    res.status(201).json({ user: userDto(db.prepare('SELECT * FROM users WHERE id=?').get(id)) });
  }));

  const DUMMY = { salt: crypto.randomBytes(16), hash: crypto.randomBytes(64) };
  app.post('/api/auth/login', wrap(async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const pw = typeof req.body.password === 'string' ? req.body.password : '';
    const key = `${req.ip}|${email}`;
    if (!loginLimiter.take(key)) throw new ApiError(429, 'rate', 'Too many sign-in attempts. Wait a few minutes and try again.');
    const u = db.prepare('SELECT * FROM users WHERE email=? AND is_demo=0').get(email);
    const ok = u ? await auth.verifyPassword(pw, u.pw_salt, u.pw_hash) : (await auth.verifyPassword(pw, DUMMY.salt, DUMMY.hash), false);
    if (!ok) throw new ApiError(401, 'credentials', 'That email and password don’t match. Check them and try again.');
    loginLimiter.reset(key);
    const s = auth.createSession(db, u.id);
    auth.setCookie(res, s.token, s.expires, secureCookie);
    res.json({ user: userDto(u) });
  }));

  app.post('/api/auth/logout', wrap((req, res) => {
    const tok = auth.parseCookies(req.headers.cookie)[auth.COOKIE];
    if (tok) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(auth.sha(tok));
    auth.clearCookie(res);
    res.json({ ok: true });
  }));

  app.post('/api/auth/demo', wrap((req, res) => {
    if (!signupLimiter.take('demo|' + req.ip)) throw new ApiError(429, 'rate', 'Too many demo sessions from this network. Try again later.');
    const today = validDate(req.body.today) ? req.body.today : new Date().toISOString().slice(0, 10);
    const uid = db.transaction(() => {
      const id = db.prepare('INSERT INTO users(email,name,is_demo,settings,created_at) VALUES(NULL,?,1,?,?)').run('Demo user', '{}', Date.now()).lastInsertRowid;
      seedCategories(db, id);
      seedDemo(db, id, today);
      return id;
    })();
    const s = auth.createSession(db, uid);
    auth.setCookie(res, s.token, s.expires, secureCookie);
    res.status(201).json({ user: userDto(db.prepare('SELECT * FROM users WHERE id=?').get(uid)) });
  }));

  app.get('/api/me', wrap((req, res) => {
    const u = loadUser(req);
    if (!u) return res.status(401).json({ error: { code: 'unauthenticated', message: 'Please sign in.' } });
    res.json({ user: userDto(u) });
  }));

  // ---------- shared queries ----------
  const accountsFor = (uid) => db.prepare(`
    SELECT a.id, a.name, a.type, a.opening_paise AS opening,
      a.opening_paise + COALESCE(SUM(CASE t.kind WHEN 'in' THEN t.amount_paise WHEN 'out' THEN -t.amount_paise END),0) AS balance,
      COUNT(t.id) AS entries
    FROM accounts a LEFT JOIN transactions t ON t.account_id=a.id AND t.deleted_at IS NULL
    WHERE a.user_id=? GROUP BY a.id ORDER BY a.id`).all(uid);

  const categoriesFor = (uid) => db.prepare('SELECT id,slug,name,kind,icon FROM categories WHERE user_id=? ORDER BY id').all(uid);

  const TX_SELECT = `SELECT t.id,t.kind,t.amount_paise AS amount,t.note,t.date,t.created_at AS createdAt,
      t.category_id AS categoryId,c.name AS categoryName,c.icon AS categoryIcon,c.slug AS categorySlug,
      t.account_id AS accountId,a.name AS accountName
    FROM transactions t JOIN categories c ON c.id=t.category_id JOIN accounts a ON a.id=t.account_id`;

  const txById = (uid, id) => db.prepare(`${TX_SELECT} WHERE t.user_id=? AND t.id=? AND t.deleted_at IS NULL`).get(uid, id);

  function budgetsFor(uid, month) {
    const [from, to] = monthRange(month);
    return db.prepare(`
      SELECT b.id, b.category_id AS categoryId, c.name AS categoryName, c.icon AS categoryIcon, b.month, b.limit_paise AS "limit",
        COALESCE((SELECT SUM(t.amount_paise) FROM transactions t WHERE t.user_id=b.user_id AND t.category_id=b.category_id AND t.kind='out' AND t.deleted_at IS NULL AND t.date>=? AND t.date<?),0) AS spent,
        (SELECT COUNT(*) FROM transactions t WHERE t.user_id=b.user_id AND t.category_id=b.category_id AND t.kind='out' AND t.deleted_at IS NULL AND t.date>=? AND t.date<?) AS entries
      FROM budgets b JOIN categories c ON c.id=b.category_id WHERE b.user_id=? AND b.month=? ORDER BY b.id`).all(from, to, from, to, uid, month);
  }

  const goalsFor = (uid) => db.prepare('SELECT id,name,target_paise AS target,saved_paise AS saved,target_date AS targetDate FROM goals WHERE user_id=? ORDER BY id').all(uid);

  function noteIndex(uid) {
    // Most recent category used for each distinct note, so suggestions come from the person's own history.
    const rows = db.prepare(`SELECT lower(note) AS n, category_id AS c FROM transactions
      WHERE user_id=? AND deleted_at IS NULL AND note<>'' ORDER BY date DESC, id DESC LIMIT 2000`).all(uid);
    const map = {};
    for (const r of rows) if (!(r.n in map)) map[r.n] = r.c;
    return map;
  }

  function usuals(uid, today) {
    const since = today ? addDaysISO(today, -120) : '0000-00-00';
    return db.prepare(`SELECT note, amount_paise AS amount, category_id AS categoryId, account_id AS accountId, kind, COUNT(*) AS n, MAX(date) AS last
      FROM transactions WHERE user_id=? AND deleted_at IS NULL AND note<>'' AND kind='out' AND date>=?
      GROUP BY lower(note), amount_paise, category_id, account_id HAVING n>=2 ORDER BY n DESC, last DESC LIMIT 3`).all(uid, since);
  }

  function addDaysISO(iso, d) {
    const [y, m, dd] = iso.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, dd + d));
    return t.toISOString().slice(0, 10);
  }

  // ---------- bootstrap + home ----------
  app.get('/api/bootstrap', requireUser, wrap((req, res) => {
    const today = validDate(req.query.today) ? req.query.today : null;
    res.json({
      user: userDto(req.user),
      settings: getSettings(req.user),
      accounts: accountsFor(req.user.id),
      categories: categoriesFor(req.user.id),
      noteIndex: noteIndex(req.user.id),
      usuals: usuals(req.user.id, today)
    });
  }));

  app.get('/api/home', requireUser, wrap((req, res) => {
    const month = String(req.query.month || '');
    if (!MONTH_RE.test(month)) throw bad('Invalid month.', 'month');
    const [from, to] = monthRange(month);
    const uid = req.user.id;
    const totals = db.prepare(`SELECT
        COALESCE(SUM(CASE WHEN kind='in' THEN amount_paise END),0) AS moneyIn,
        COALESCE(SUM(CASE WHEN kind='out' THEN amount_paise END),0) AS moneyOut
      FROM transactions WHERE user_id=? AND deleted_at IS NULL AND date>=? AND date<?`).get(uid, from, to);
    const recent = db.prepare(`${TX_SELECT} WHERE t.user_id=? AND t.deleted_at IS NULL ORDER BY t.date DESC, t.id DESC LIMIT 6`).all(uid);
    const totalEntries = db.prepare('SELECT COUNT(*) n FROM transactions WHERE user_id=? AND deleted_at IS NULL').get(uid).n;
    res.json({ month, totals, recent, totalEntries, budgets: budgetsFor(uid, month), goals: goalsFor(uid) });
  }));

  // ---------- transactions ----------
  const likeEsc = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);

  app.get('/api/transactions', requireUser, wrap((req, res) => {
    const uid = req.user.id;
    const q = req.query;
    const where = ['t.user_id=?', 't.deleted_at IS NULL'];
    const args = [uid];
    if (q.kind === 'in' || q.kind === 'out') { where.push('t.kind=?'); args.push(q.kind); }
    if (q.account) { where.push('t.account_id=?'); args.push(Number(q.account) || 0); }
    if (q.category) { where.push('t.category_id=?'); args.push(Number(q.category) || 0); }
    if (q.from) { if (!DATE_RE.test(q.from)) throw bad('Invalid start date.', 'from'); where.push('t.date>=?'); args.push(q.from); }
    if (q.to) { if (!DATE_RE.test(q.to)) throw bad('Invalid end date.', 'to'); where.push('t.date<=?'); args.push(q.to); }
    if (typeof q.q === 'string' && q.q.trim()) {
      const like = `%${likeEsc(q.q.trim().slice(0, 100))}%`;
      where.push("(t.note LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR a.name LIKE ? ESCAPE '\\')");
      args.push(like, like, like);
    }
    const limit = Math.min(Math.max(parseInt(q.limit, 10) || 50, 1), 200);
    const offset = Math.max(parseInt(q.offset, 10) || 0, 0);
    const W = where.join(' AND ');
    const base = 'FROM transactions t JOIN categories c ON c.id=t.category_id JOIN accounts a ON a.id=t.account_id';
    const total = db.prepare(`SELECT COUNT(*) n ${base} WHERE ${W}`).get(...args).n;
    const items = db.prepare(`${TX_SELECT} WHERE ${W} ORDER BY t.date DESC, t.id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
    let dayNet = {};
    if (items.length) {
      const lo = items[items.length - 1].date, hi = items[0].date;
      db.prepare(`SELECT t.date d, SUM(CASE t.kind WHEN 'in' THEN t.amount_paise ELSE -t.amount_paise END) net ${base} WHERE ${W} AND t.date>=? AND t.date<=? GROUP BY t.date`)
        .all(...args, lo, hi).forEach((r) => { dayNet[r.d] = r.net; });
    }
    res.json({ items, total, hasMore: offset + items.length < total, dayNet });
  }));

  function readTxBody(uid, b, { partialFrom } = {}) {
    const src = partialFrom ? { ...partialFrom, ...b } : b;
    const kind = src.kind;
    if (kind !== 'in' && kind !== 'out') throw bad('Choose whether this is money in or money out.', 'kind');
    const amount = paise(src.amount, 'amount');
    const cat = db.prepare('SELECT id,kind FROM categories WHERE id=? AND user_id=?').get(Number(src.categoryId), uid);
    if (!cat) throw bad('Pick a category.', 'categoryId');
    if (cat.kind !== kind) throw bad(`That category is for money ${cat.kind === 'in' ? 'in' : 'out'}. Pick a matching one.`, 'categoryId');
    const acc = db.prepare('SELECT id FROM accounts WHERE id=? AND user_id=?').get(Number(src.accountId), uid);
    if (!acc) throw bad('Pick an account.', 'accountId');
    if (!validDate(src.date)) throw bad('Enter a valid date that is not in the future.', 'date');
    const note = text(src.note, 'note', { max: 120, label: 'Note' });
    return { kind, amount, categoryId: cat.id, accountId: acc.id, date: src.date, note };
  }

  app.post('/api/transactions', requireUser, wrap((req, res) => {
    const uid = req.user.id;
    const token = typeof req.body.token === 'string' && req.body.token.length <= 64 ? req.body.token : null;
    if (token) {
      const dup = db.prepare('SELECT id FROM transactions WHERE user_id=? AND token=?').get(uid, token);
      if (dup) { const existing = txById(uid, dup.id); if (existing) return res.status(200).json({ transaction: existing, duplicate: true }); }
    }
    const v = readTxBody(uid, req.body);
    const now = Date.now();
    const id = db.prepare('INSERT INTO transactions(user_id,account_id,category_id,kind,amount_paise,note,date,created_at,updated_at,token) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(uid, v.accountId, v.categoryId, v.kind, v.amount, v.note, v.date, now, now, token).lastInsertRowid;
    // remember last-used account and category for faster next entry
    const st = getSettings(req.user);
    st.lastAccountId = v.accountId;
    st.lastCategory = { ...(st.lastCategory || {}), [v.kind]: v.categoryId };
    db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(st), uid);
    res.status(201).json({ transaction: txById(uid, id) });
  }));

  const idParam = (req) => { const n = Number(req.params.id); if (!Number.isInteger(n) || n < 1) throw new ApiError(404, 'not_found', 'Not found.'); return n; };
  const notFound = () => new ApiError(404, 'not_found', 'That entry no longer exists.');

  app.get('/api/transactions/:id', requireUser, wrap((req, res) => {
    const t = txById(req.user.id, idParam(req));
    if (!t) throw notFound();
    res.json({ transaction: t });
  }));

  app.patch('/api/transactions/:id', requireUser, wrap((req, res) => {
    const uid = req.user.id, id = idParam(req);
    const cur = db.prepare('SELECT * FROM transactions WHERE id=? AND user_id=? AND deleted_at IS NULL').get(id, uid);
    if (!cur) throw notFound();
    const v = readTxBody(uid, req.body, { partialFrom: { kind: cur.kind, amount: cur.amount_paise, categoryId: cur.category_id, accountId: cur.account_id, date: cur.date, note: cur.note } });
    db.prepare('UPDATE transactions SET account_id=?,category_id=?,kind=?,amount_paise=?,note=?,date=?,updated_at=? WHERE id=? AND user_id=?')
      .run(v.accountId, v.categoryId, v.kind, v.amount, v.note, v.date, Date.now(), id, uid);
    res.json({ transaction: txById(uid, id) });
  }));

  app.delete('/api/transactions/:id', requireUser, wrap((req, res) => {
    const r = db.prepare('UPDATE transactions SET deleted_at=? WHERE id=? AND user_id=? AND deleted_at IS NULL').run(Date.now(), idParam(req), req.user.id);
    if (!r.changes) throw notFound();
    res.json({ ok: true });
  }));

  app.post('/api/transactions/:id/restore', requireUser, wrap((req, res) => {
    const r = db.prepare('UPDATE transactions SET deleted_at=NULL WHERE id=? AND user_id=? AND deleted_at IS NOT NULL').run(idParam(req), req.user.id);
    if (!r.changes) throw new ApiError(404, 'not_found', 'That entry can no longer be restored.');
    res.json({ transaction: txById(req.user.id, idParam(req)) });
  }));

  // ---------- accounts ----------
  const ACCT_TYPES = ['bank', 'cash', 'credit_card', 'wallet'];
  function readAccountBody(b) {
    const name = text(b.name, 'name', { max: 40, required: true, label: 'Account name' });
    if (!ACCT_TYPES.includes(b.type)) throw bad('Choose an account type.', 'type');
    let opening = b.opening === undefined || b.opening === null ? 0 : b.opening;
    if (!Number.isInteger(opening) || Math.abs(opening) > MAX_PAISE * 10) throw bad('Enter a valid balance.', 'opening');
    return { name, type: b.type, opening };
  }

  app.get('/api/accounts', requireUser, wrap((req, res) => res.json({ accounts: accountsFor(req.user.id) })));

  app.post('/api/accounts', requireUser, wrap((req, res) => {
    const uid = req.user.id;
    const v = readAccountBody(req.body);
    try {
      const id = db.prepare('INSERT INTO accounts(user_id,name,type,opening_paise,created_at) VALUES(?,?,?,?,?)').run(uid, v.name, v.type, v.opening, Date.now()).lastInsertRowid;
      const st = getSettings(req.user);
      if (!st.defaultAccountId) { st.defaultAccountId = Number(id); db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(st), uid); }
      res.status(201).json({ account: accountsFor(uid).find((a) => a.id === Number(id)) });
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) throw new ApiError(409, 'exists', 'You already have an account with that name.', 'name');
      throw e;
    }
  }));

  app.patch('/api/accounts/:id', requireUser, wrap((req, res) => {
    const uid = req.user.id, id = idParam(req);
    const cur = db.prepare('SELECT * FROM accounts WHERE id=? AND user_id=?').get(id, uid);
    if (!cur) throw new ApiError(404, 'not_found', 'That account no longer exists.');
    const v = readAccountBody({ name: cur.name, type: cur.type, opening: cur.opening_paise, ...req.body });
    try {
      db.prepare('UPDATE accounts SET name=?,type=?,opening_paise=? WHERE id=? AND user_id=?').run(v.name, v.type, v.opening, id, uid);
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) throw new ApiError(409, 'exists', 'You already have an account with that name.', 'name');
      throw e;
    }
    res.json({ account: accountsFor(uid).find((a) => a.id === id) });
  }));

  app.delete('/api/accounts/:id', requireUser, wrap((req, res) => {
    const uid = req.user.id, id = idParam(req);
    const cur = db.prepare('SELECT * FROM accounts WHERE id=? AND user_id=?').get(id, uid);
    if (!cur) throw new ApiError(404, 'not_found', 'That account no longer exists.');
    const live = db.prepare('SELECT COUNT(*) n FROM transactions WHERE account_id=? AND deleted_at IS NULL').get(id).n;
    if (live > 0) throw new ApiError(409, 'in_use', `This account has ${live} ${live === 1 ? 'entry' : 'entries'}. Delete or move them first, so no money history disappears.`);
    db.transaction(() => {
      db.prepare('DELETE FROM transactions WHERE account_id=? AND user_id=?').run(id, uid); // only already-deleted rows remain
      db.prepare('DELETE FROM accounts WHERE id=? AND user_id=?').run(id, uid);
      const st = getSettings(req.user);
      let changed = false;
      if (st.defaultAccountId === id) { delete st.defaultAccountId; changed = true; }
      if (st.lastAccountId === id) { delete st.lastAccountId; changed = true; }
      if (changed) db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(st), uid);
    })();
    res.json({ ok: true });
  }));

  // ---------- budgets ----------
  app.get('/api/budgets', requireUser, wrap((req, res) => {
    const month = String(req.query.month || '');
    if (!MONTH_RE.test(month)) throw bad('Invalid month.', 'month');
    res.json({ month, budgets: budgetsFor(req.user.id, month), goals: goalsFor(req.user.id), hasPrevious: !!db.prepare('SELECT 1 FROM budgets WHERE user_id=? AND month<?').get(req.user.id, month) });
  }));

  app.post('/api/budgets', requireUser, wrap((req, res) => {
    const uid = req.user.id;
    const month = String(req.body.month || '');
    if (!MONTH_RE.test(month)) throw bad('Invalid month.', 'month');
    const cat = db.prepare("SELECT id FROM categories WHERE id=? AND user_id=? AND kind='out'").get(Number(req.body.categoryId), uid);
    if (!cat) throw bad('Pick an expense category.', 'categoryId');
    const limit = paise(req.body.limit, 'limit');
    try {
      const id = db.prepare('INSERT INTO budgets(user_id,category_id,month,limit_paise) VALUES(?,?,?,?)').run(uid, cat.id, month, limit).lastInsertRowid;
      res.status(201).json({ budget: budgetsFor(uid, month).find((b) => b.id === Number(id)) });
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) throw new ApiError(409, 'exists', 'That category already has a budget this month. Edit it instead.', 'categoryId');
      throw e;
    }
  }));

  app.patch('/api/budgets/:id', requireUser, wrap((req, res) => {
    const uid = req.user.id, id = idParam(req);
    const cur = db.prepare('SELECT * FROM budgets WHERE id=? AND user_id=?').get(id, uid);
    if (!cur) throw new ApiError(404, 'not_found', 'That budget no longer exists.');
    const limit = paise(req.body.limit, 'limit');
    db.prepare('UPDATE budgets SET limit_paise=? WHERE id=? AND user_id=?').run(limit, id, uid);
    res.json({ budget: budgetsFor(uid, cur.month).find((b) => b.id === id) });
  }));

  app.delete('/api/budgets/:id', requireUser, wrap((req, res) => {
    const r = db.prepare('DELETE FROM budgets WHERE id=? AND user_id=?').run(idParam(req), req.user.id);
    if (!r.changes) throw new ApiError(404, 'not_found', 'That budget no longer exists.');
    res.json({ ok: true });
  }));

  app.post('/api/budgets/copy', requireUser, wrap((req, res) => {
    const uid = req.user.id;
    const to = String(req.body.to || '');
    if (!MONTH_RE.test(to)) throw bad('Invalid month.', 'to');
    // copy from the most recent earlier month that has budgets
    const src = db.prepare('SELECT MAX(month) m FROM budgets WHERE user_id=? AND month<?').get(uid, to).m;
    if (!src) throw new ApiError(404, 'nothing', 'There are no earlier budgets to copy.');
    const n = db.prepare(`INSERT OR IGNORE INTO budgets(user_id,category_id,month,limit_paise)
      SELECT user_id,category_id,?,limit_paise FROM budgets WHERE user_id=? AND month=?`).run(to, uid, src).changes;
    res.json({ copied: n, from: src, budgets: budgetsFor(uid, to) });
  }));

  // ---------- goals ----------
  function readGoalBody(b, cur) {
    const name = text(b.name ?? cur?.name, 'name', { max: 60, required: true, label: 'Goal name' });
    const target = paise(b.target ?? cur?.target, 'target');
    let targetDate = b.targetDate === undefined ? (cur ? cur.targetDate : null) : b.targetDate;
    if (targetDate === '' || targetDate === null) targetDate = null;
    else if (typeof targetDate !== 'string' || !DATE_RE.test(targetDate) || isNaN(Date.parse(targetDate))) throw bad('Enter a valid target date or leave it empty.', 'targetDate');
    let saved = b.saved === undefined ? (cur ? cur.saved : 0) : b.saved;
    saved = paise(saved, 'saved', { allowZero: true });
    if (saved > target) throw bad('Saved amount can’t be more than the target. Raise the target first.', 'saved');
    return { name, target, targetDate, saved };
  }

  app.get('/api/goals', requireUser, wrap((req, res) => res.json({ goals: goalsFor(req.user.id) })));

  app.post('/api/goals', requireUser, wrap((req, res) => {
    const uid = req.user.id;
    const v = readGoalBody(req.body);
    const id = db.prepare('INSERT INTO goals(user_id,name,target_paise,saved_paise,target_date,created_at) VALUES(?,?,?,?,?,?)').run(uid, v.name, v.target, v.saved, v.targetDate, Date.now()).lastInsertRowid;
    res.status(201).json({ goal: goalsFor(uid).find((g) => g.id === Number(id)) });
  }));

  app.patch('/api/goals/:id', requireUser, wrap((req, res) => {
    const uid = req.user.id, id = idParam(req);
    const cur = goalsFor(uid).find((g) => g.id === id);
    if (!cur) throw new ApiError(404, 'not_found', 'That goal no longer exists.');
    const v = readGoalBody(req.body, cur);
    db.prepare('UPDATE goals SET name=?,target_paise=?,saved_paise=?,target_date=? WHERE id=? AND user_id=?').run(v.name, v.target, v.saved, v.targetDate, id, uid);
    res.json({ goal: goalsFor(uid).find((g) => g.id === id) });
  }));

  app.post('/api/goals/:id/add', requireUser, wrap((req, res) => {
    const uid = req.user.id, id = idParam(req);
    const cur = goalsFor(uid).find((g) => g.id === id);
    if (!cur) throw new ApiError(404, 'not_found', 'That goal no longer exists.');
    const amt = paise(req.body.amount, 'amount');
    const room = cur.target - cur.saved;
    if (room <= 0) throw new ApiError(409, 'full', 'This goal is already fully saved.');
    const add = Math.min(amt, room); // never exceed target
    db.prepare('UPDATE goals SET saved_paise=saved_paise+? WHERE id=? AND user_id=?').run(add, id, uid);
    res.json({ goal: goalsFor(uid).find((g) => g.id === id), added: add, capped: add < amt });
  }));

  app.delete('/api/goals/:id', requireUser, wrap((req, res) => {
    const r = db.prepare('DELETE FROM goals WHERE id=? AND user_id=?').run(idParam(req), req.user.id);
    if (!r.changes) throw new ApiError(404, 'not_found', 'That goal no longer exists.');
    res.json({ ok: true });
  }));

  // ---------- settings / data ----------
  app.patch('/api/settings', requireUser, wrap((req, res) => {
    const uid = req.user.id;
    const st = getSettings(req.user);
    const b = req.body || {};
    if ('suggest' in b) st.suggest = !!b.suggest;
    if ('keepOpen' in b) st.keepOpen = !!b.keepOpen;
    if ('hideAmounts' in b) st.hideAmounts = !!b.hideAmounts;
    if ('defaultAccountId' in b) {
      if (b.defaultAccountId === null) delete st.defaultAccountId;
      else {
        const a = db.prepare('SELECT id FROM accounts WHERE id=? AND user_id=?').get(Number(b.defaultAccountId), uid);
        if (!a) throw bad('Choose one of your accounts.', 'defaultAccountId');
        st.defaultAccountId = a.id;
      }
    }
    db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(st), uid);
    res.json({ settings: st });
  }));

  const csvCell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // neutralise spreadsheet formulas
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  app.get('/api/export.csv', requireUser, wrap((req, res) => {
    const rows = db.prepare(`${TX_SELECT} WHERE t.user_id=? AND t.deleted_at IS NULL ORDER BY t.date DESC, t.id DESC`).all(req.user.id);
    const lines = ['Date,Type,Amount (INR),Category,Account,Note'];
    for (const r of rows) lines.push([r.date, r.kind === 'in' ? 'Money in' : 'Money out', (r.amount / 100).toFixed(2), r.categoryName, r.accountName, r.note].map(csvCell).join(','));
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="pace-entries.csv"' });
    res.send(lines.join('\n') + '\n');
  }));

  app.delete('/api/data', requireUser, wrap(async (req, res) => {
    const u = req.user;
    if (req.body.confirm !== 'DELETE') throw bad('Type DELETE exactly to confirm.', 'confirm');
    if (!u.is_demo) {
      const pw = typeof req.body.password === 'string' ? req.body.password : '';
      if (!pw || !(await auth.verifyPassword(pw, u.pw_salt, u.pw_hash))) throw new ApiError(403, 'password', 'Password is incorrect. Nothing was deleted.', 'password');
    }
    db.transaction(() => {
      db.prepare('DELETE FROM transactions WHERE user_id=?').run(u.id);
      db.prepare('DELETE FROM budgets WHERE user_id=?').run(u.id);
      db.prepare('DELETE FROM goals WHERE user_id=?').run(u.id);
      db.prepare('DELETE FROM accounts WHERE user_id=?').run(u.id);
      db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify({ suggest: true, keepOpen: false, hideAmounts: false }), u.id);
    })();
    res.json({ ok: true });
  }));

  // ---------- housekeeping ----------
  function purge() {
    const now = Date.now();
    db.prepare('DELETE FROM sessions WHERE expires_at<?').run(now);
    db.prepare('DELETE FROM transactions WHERE deleted_at IS NOT NULL AND deleted_at<?').run(now - 864e5);
    db.prepare('DELETE FROM users WHERE is_demo=1 AND created_at<?').run(now - 864e5);
  }
  purge();
  const timer = setInterval(purge, 3600e3);
  timer.unref();
  app.locals.purge = purge;

  // ---------- static + errors ----------
  app.use('/api', (req, res) => res.status(404).json({ error: { code: 'not_found', message: 'Not found.' } }));
  app.use(express.static(path.join(__dirname, '..', 'public'), { etag: true, maxAge: 0 }));
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
  });

  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err instanceof ApiError) return res.status(err.status).json({ error: { code: err.code, message: err.message, field: err.field } });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'invalid', message: 'Could not read that request.' } });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: { code: 'too_large', message: 'That request is too large.' } });
    console.error(err);
    res.status(500).json({ error: { code: 'server', message: 'Something went wrong on our side. Your data is safe. Please try again.' } });
  });

  return app;
}

module.exports = { createApp };
