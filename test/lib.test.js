'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../public/lib.js');

test('fmt: Indian grouping, paise only when present, negatives', () => {
  assert.equal(L.fmt(0), '₹0');
  assert.equal(L.fmt(200000), '₹2,000');
  assert.equal(L.fmt(1500000), '₹15,000');
  assert.equal(L.fmt(15000000), '₹1,50,000');
  assert.equal(L.fmt(100000000), '₹10,00,000');
  assert.equal(L.fmt(25050), '₹250.50');
  assert.equal(L.fmt(5), '₹0.05');
  assert.equal(L.fmt(-845000), '−₹8,450');
});

test('parseRupees: valid, invalid, signed', () => {
  assert.equal(L.parseRupees('250'), 25000);
  assert.equal(L.parseRupees('₹1,250.5'), 125050);
  assert.equal(L.parseRupees(' 99.99 '), 9999);
  assert.equal(L.parseRupees('0'), 0);
  for (const bad of ['', 'abc', '12.345', '-5', '1e3', '12,,', '.5']) assert.equal(L.parseRupees(bad), null, bad);
  assert.equal(L.parseRupees('-5', true), -500);
  assert.equal(L.rupeesStr(25000), '250');
  assert.equal(L.rupeesStr(25050), '250.50');
});

test('parseQuick: "Lunch 250" style input', () => {
  assert.deepEqual(L.parseQuick('Lunch 250'), { found: true, amount: 25000, desc: 'Lunch' });
  assert.deepEqual(L.parseQuick('Salary 85,000'), { found: true, amount: 8500000, desc: 'Salary' });
  assert.deepEqual(L.parseQuick('₹250 chai'), { found: true, amount: 25000, desc: 'chai' });
  assert.deepEqual(L.parseQuick('Auto rs 140'), { found: true, amount: 14000, desc: 'Auto' });
  assert.equal(L.parseQuick('Lunch 250.50').amount, 25050);
  assert.equal(L.parseQuick('Gift for 2 friends 899').amount, 89900, 'last number is the amount');
  assert.equal(L.parseQuick('Gift for 2 friends 899').desc, 'Gift for 2 friends');
  assert.equal(L.parseQuick('Lunch').found, false);
  assert.equal(L.parseQuick('').found, false);
  assert.equal(L.parseQuick('Refund 0').found, false, 'zero is not an amount');
});

test('suggestCategory: history first, keywords second, never a blind guess', () => {
  const cats = [{ id: 1, slug: 'food' }, { id: 2, slug: 'trans' }, { id: 3, slug: 'shop' }, { id: 9, slug: 'salary' }];
  assert.equal(L.suggestCategory('Chai', {}, cats), 1);
  assert.equal(L.suggestCategory('Uber to airport', {}, cats), 2);
  assert.equal(L.suggestCategory('Salary', {}, cats), 9);
  assert.equal(L.suggestCategory('Gift', {}, cats), null, 'unknown words are not guessed');
  assert.equal(L.suggestCategory('Gift', { gift: 3 }, cats), 3, 'learns from own history');
  assert.equal(L.suggestCategory('Chai', { chai: 3 }, cats), 3, 'history beats keywords');
  assert.equal(L.suggestCategory('Chai', {}, cats, false), null, 'can be turned off');
  assert.equal(L.suggestCategory('Chai', { chai: 777 }, cats), 1, 'ignores categories that no longer exist');
});

test('budgetStatus: ok / warn / over / exactly at limit', () => {
  let s = L.budgetStatus(256000, 800000);
  assert.deepEqual([s.level, s.pct, s.left], ['ok', 32, 544000]);
  s = L.budgetStatus(2386000, 2500000);
  assert.equal(s.level, 'warn'); assert.match(s.text, /Almost at limit/);
  s = L.budgetStatus(230000, 200000);
  assert.equal(s.level, 'over'); assert.equal(s.text, 'Over by ₹300'); assert.equal(s.width, 100); assert.equal(s.pct, 115);
  s = L.budgetStatus(200000, 200000);
  assert.equal(s.level, 'warn'); assert.match(s.text, /At limit/);
});

test('goalStatus: only done when saved reaches target', () => {
  assert.equal(L.goalStatus(6200000, 8000000).done, false);
  assert.equal(L.goalStatus(6200000, 8000000).togo, 1800000);
  assert.equal(L.goalStatus(7999999, 8000000).pct, 99, 'never rounds up to 100% early');
  assert.equal(L.goalStatus(8000000, 8000000).done, true);
});

test('dates: month math and labels', () => {
  assert.equal(L.shiftMonth('2026-11', 1), '2026-12');
  assert.equal(L.shiftMonth('2026-12', 1), '2027-01');
  assert.equal(L.shiftMonth('2026-01', -1), '2025-12');
  assert.equal(L.lastDayOfMonth('2026-02'), '2026-02-28');
  assert.equal(L.lastDayOfMonth('2028-02'), '2028-02-29');
  assert.equal(L.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(L.monthLabel('2026-11'), 'November 2026');
  assert.equal(L.dayLabel('2026-11-05', '2026-11-05'), 'Today');
  assert.equal(L.dayLabel('2026-11-04', '2026-11-05'), 'Yesterday');
  assert.equal(L.goalDate(null), 'No target date');
  assert.equal(L.goalDate('2027-03-15'), 'Target: Mar 2027');
});
