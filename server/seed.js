'use strict';
// Fictional demo data. Only ever written for users created through "Try the demo" (users.is_demo = 1).

const pad = (n) => String(n).padStart(2, '0');
function addDays(iso, d) {
  const [y, m, dd] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, dd + d));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

function seedDemo(db, userId, today) {
  const now = Date.now();
  const cat = {};
  db.prepare('SELECT id,slug FROM categories WHERE user_id=?').all(userId).forEach((c) => { cat[c.slug] = c.id; });
  const acc = {};
  const mk = db.prepare('INSERT INTO accounts(user_id,name,type,opening_paise,created_at) VALUES(?,?,?,?,?)');
  acc.hdfc = mk.run(userId, 'HDFC Savings', 'bank', 5000000, now).lastInsertRowid;
  acc.cash = mk.run(userId, 'Cash', 'cash', 300000, now).lastInsertRowid;
  acc.icici = mk.run(userId, 'ICICI Credit Card', 'credit_card', 0, now).lastInsertRowid;

  const ins = db.prepare('INSERT INTO transactions(user_id,account_id,category_id,kind,amount_paise,note,date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)');
  const tx = (daysAgo, a, c, kind, rupees, note) => ins.run(userId, acc[a], cat[c], kind, Math.round(rupees * 100), note, addDays(today, -daysAgo), now, now);

  // Recurring: a few items repeat so "usual" chips and suggestions have real history.
  [0, 3, 6, 9, 13, 18, 22, 27, 33, 41].forEach((d) => tx(d, 'cash', 'food', 'out', 90, 'Chai & samosa'));
  [0, 2, 5, 8, 12, 17, 24, 30, 36].forEach((d) => tx(d, 'hdfc', 'trans', 'out', 140, 'Auto to office'));
  [1, 8, 15, 22, 29, 38].forEach((d) => tx(d, 'hdfc', 'food', 'out', 1120, 'BigBasket groceries'));
  tx(1, 'icici', 'fun', 'out', 649, 'Netflix');
  tx(31, 'icici', 'fun', 'out', 649, 'Netflix');
  tx(2, 'hdfc', 'bills', 'out', 1860, 'Electricity bill');
  tx(2, 'cash', 'health', 'out', 430, 'Pharmacy');
  tx(3, 'icici', 'food', 'out', 1350, 'Barbeque Nation dinner');
  tx(3, 'icici', 'shop', 'out', 1899, 'Kurta, Myntra');
  tx(10, 'icici', 'shop', 'out', 2499, 'Running shoes');
  tx(4, 'hdfc', 'salary', 'in', 85000, 'Salary');
  tx(34, 'hdfc', 'salary', 'in', 85000, 'Salary');
  tx(4, 'hdfc', 'bills', 'out', 22000, 'Rent');
  tx(34, 'hdfc', 'bills', 'out', 22000, 'Rent');
  tx(4, 'hdfc', 'trans', 'out', 500, 'Metro card top-up');
  tx(14, 'hdfc', 'other_in', 'in', 3500, 'Freelance payment');
  tx(20, 'cash', 'fun', 'out', 800, 'Movie night');
  tx(45, 'hdfc', 'health', 'out', 1500, 'Doctor consultation');

  const month = today.slice(0, 7);
  const bud = db.prepare('INSERT INTO budgets(user_id,category_id,month,limit_paise) VALUES(?,?,?,?)');
  bud.run(userId, cat.food, month, 800000);
  bud.run(userId, cat.shop, month, 400000);
  bud.run(userId, cat.trans, month, 300000);
  bud.run(userId, cat.bills, month, 2500000);
  bud.run(userId, cat.fun, month, 200000);
  bud.run(userId, cat.health, month, 150000);

  const g = db.prepare('INSERT INTO goals(user_id,name,target_paise,saved_paise,target_date,created_at) VALUES(?,?,?,?,?,?)');
  g.run(userId, 'Goa trip', 4000000, 1850000, addDays(today, 120), now);
  g.run(userId, 'Emergency fund', 30000000, 12000000, null, now);
  g.run(userId, 'New laptop', 8000000, 6200000, addDays(today, 60), now);

  const settings = { defaultAccountId: Number(acc.hdfc), suggest: true, keepOpen: false, hideAmounts: false };
  db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(settings), userId);
}

module.exports = { seedDemo, addDays };
