/* Pure helpers shared by the UI and the unit tests. No DOM access here. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PaceLib = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MAX_PAISE = 1000000000;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const pad = (n) => String(n).padStart(2, '0');

  // Integer paise -> "₹1,50,000" (Indian grouping). Shows paise only when non-zero.
  function fmt(p) {
    const neg = p < 0; p = Math.abs(p);
    const r = Math.floor(p / 100), ps = p % 100;
    const s = String(r);
    const o = s.length > 3 ? s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + s.slice(-3) : s;
    return (neg ? '−' : '') + '₹' + o + (ps ? '.' + String(ps).padStart(2, '0') : '');
  }

  // "250", "1,250.50", "₹ 99" -> paise. Returns null when it is not a valid rupee amount.
  function parseRupees(str, signed) {
    let s = String(str == null ? '' : str).replace(/[₹\s]/g, '');
    let neg = false;
    if (signed && s.startsWith('-')) { neg = true; s = s.slice(1); }
    // commas are allowed only between digits (1,50,000), never doubled or trailing
    if (!/^\d+(,\d+)*(\.\d{1,2})?$/.test(s)) return null;
    s = s.replace(/,/g, '');
    const parts = s.split('.');
    const v = Number(parts[0]) * 100 + Number(((parts[1] || '') + '00').slice(0, 2));
    if (!Number.isSafeInteger(v)) return null;
    return neg ? -v : v;
  }

  // Paise -> editable string without ₹ or grouping ("250" or "250.50").
  function rupeesStr(p) {
    const r = Math.floor(Math.abs(p) / 100), ps = Math.abs(p) % 100;
    return (p < 0 ? '-' : '') + r + (ps ? '.' + String(ps).padStart(2, '0') : '');
  }

  // "Lunch 250" -> { found:true, amount:25000, desc:'Lunch' }. Last number wins.
  function parseQuick(text) {
    const t = String(text || '');
    const m = [...t.matchAll(/(?:₹\s*)?\d[\d,]*(?:\.\d{1,2})?/g)];
    const clean = (s) => s.replace(/₹/g, '').replace(/\b(rs\.?|inr)\b/gi, '').replace(/\s+/g, ' ').trim();
    if (!m.length) return { found: false, amount: 0, desc: clean(t) };
    const last = m[m.length - 1];
    const amount = parseRupees(last[0]);
    const desc = clean(t.slice(0, last.index) + ' ' + t.slice(last.index + last[0].length));
    return { found: amount !== null && amount > 0, amount: amount || 0, desc };
  }

  const KEYWORDS = {
    food: /chai|tea\b|coffee|lunch|dinner|breakfast|snack|swiggy|zomato|grocer|restaurant|cafe|café|biryani|pizza|bigbasket|blinkit|zepto|samosa/i,
    trans: /\bauto\b|uber|\bola\b|rapido|metro|\bbus\b|train|fuel|petrol|diesel|\bcab\b|taxi|parking|toll/i,
    bills: /\brent\b|electric|\bbill\b|recharge|wifi|broadband|\bwater\b|\bgas\b|\bemi\b|insurance/i,
    fun: /netflix|movie|game|concert|spotify|prime video|hotstar|party/i,
    health: /pharm|doctor|medic|hospital|clinic|\bgym\b|dentist/i,
    shop: /amazon|myntra|flipkart|shirt|shoes|kurta|clothes|\bmall\b/i,
    salary: /salary|payroll|stipend|wages/i
  };

  // Suggest a category id from a note: the person's own history first, then keywords. Never guesses blindly.
  function suggestCategory(note, noteIndex, categories, enabled) {
    if (enabled === false) return null;
    const n = String(note || '').trim().toLowerCase();
    if (!n) return null;
    const idx = noteIndex && noteIndex[n];
    if (idx && categories.some((c) => c.id === idx)) return idx;
    for (const slug of Object.keys(KEYWORDS)) {
      if (KEYWORDS[slug].test(n)) { const c = categories.find((x) => x.slug === slug); if (c) return c.id; }
    }
    return null;
  }

  // Budget progress. 'ok' | 'warn' (85%+) | 'over' (spent more than limit).
  function budgetStatus(spent, limit) {
    const pct = limit > 0 ? Math.round((spent * 100) / limit) : 0;
    const left = limit - spent;
    let level = 'ok', text = fmt(left) + ' left', short = fmt(left) + ' left';
    if (spent > limit) { level = 'over'; text = 'Over by ' + fmt(-left); short = 'Over limit'; }
    else if (pct >= 85) { level = 'warn'; text = (left === 0 ? 'At limit' : 'Almost at limit') + ' · ' + fmt(left) + ' left'; short = left === 0 ? 'At limit' : 'Almost at limit'; }
    return { pct, left, level, text, short, width: Math.min(pct, 100) };
  }

  function goalStatus(saved, target) {
    const done = saved >= target;
    return { done, pct: target > 0 ? Math.min(100, Math.floor((saved * 100) / target)) : 0, togo: Math.max(0, target - saved) };
  }

  // ----- dates (all local, YYYY-MM-DD) -----
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayISO = () => ymd(new Date());
  function addDays(iso, n) { const [y, m, d] = iso.split('-').map(Number); return ymd(new Date(y, m - 1, d + n)); }
  function shiftMonth(m, n) { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
  function monthLabel(m) { const [y, mo] = m.split('-').map(Number); return `${MONTHS[mo - 1]} ${y}`; }
  function lastDayOfMonth(m) { const [y, mo] = m.split('-').map(Number); return ymd(new Date(y, mo, 0)); }
  function dayShort(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    let s = `${DOW[dt.getDay()]} ${d} ${MON[m - 1]}`;
    if (y !== new Date().getFullYear()) s += ` ${y}`;
    return s;
  }
  function dayLabel(iso, now) {
    const t = now || todayISO();
    if (iso === t) return 'Today';
    if (iso === addDays(t, -1)) return 'Yesterday';
    return dayShort(iso);
  }
  function groupLabel(iso, now) {
    const t = now || todayISO();
    if (iso === t || iso === addDays(t, -1)) return `${dayLabel(iso, t)} · ${dayShort(iso)}`;
    return dayShort(iso);
  }
  function goalDate(iso) {
    if (!iso) return 'No target date';
    const [y, m] = iso.split('-').map(Number);
    return `Target: ${MON[m - 1]} ${y}`;
  }

  return { MAX_PAISE, MONTHS, MON, fmt, parseRupees, rupeesStr, parseQuick, suggestCategory, budgetStatus, goalStatus, todayISO, addDays, shiftMonth, monthLabel, lastDayOfMonth, dayShort, dayLabel, groupLabel, goalDate };
});
