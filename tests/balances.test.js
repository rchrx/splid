import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateMemberBalances as calculate, simplifyDebts, expenseShares, memberHasHistory } from '../src/utils/debtSimplification.js';

const members = ids => [...ids].map(id => ({ id, name: id }));
const abc = members('ABC');
const expense = (amount, splitType = 'equal', splits = {}) => ({ amount, paidById: 'A', splitType, splits });
const payment = amount => ({ fromMemberId: 'B', toMemberId: 'A', amount });
const net = rows => rows.map(r => r.net);

function checkPlan(group, expenses, payments = []) {
  const balances = calculate(group, expenses, payments);
  const plan = simplifyDebts(balances).map(({ fromId, toId, amount }) => ({
    fromMemberId: fromId, toMemberId: toId, amount,
  }));
  assert.deepEqual(net(calculate(group, expenses, [...payments, ...plan])), group.map(() => 0));
  return plan;
}

test('seven expenses with different subsets and three payers', () => {
  const group = members('ABCDE');
  const expenses = [
    [101, 'C', 'ACDE'], [80, 'C', 'CE'], [701, 'B', 'ABCDE'], [300, 'B', 'ABC'],
    [500, 'E', 'ABCDE'], [2000, 'C', 'ACDE'], [1500, 'C', 'ABCDE'],
  ].map(([amount, paidById, ids]) => ({ amount, paidById, splitWith: [...ids] }));
  const balances = calculate(group, expenses);
  assert.deepEqual(net(balances), [-1165.45, 360.80, 2475.55, -1065.45, -605.45]);
  assert.deepEqual(checkPlan(group, expenses).map(t => [t.fromMemberId, t.toMemberId, t.amount]),
    [['A', 'C', 1165.45], ['D', 'C', 1065.45], ['E', 'C', 244.65], ['E', 'B', 360.80]]);
});

test('14,000 equal, percentage, weighted and exact splits settle to zero', () => {
  for (let cents = 10000; cents < 11000; cents++) {
    const amount = cents / 100;
    for (let n = 2; n <= 12; n++) {
      checkPlan(members('ABCDEFGHIJKL'.slice(0, n)), [expense(amount)]);
    }
    checkPlan(abc, [expense(amount, 'percentage', { A: 25, B: 25, C: 50 })]);
    checkPlan(abc, [expense(amount, 'shares', { A: 1, B: 2, C: 3 })]);
    checkPlan(abc, [expense(amount, 'exact', { A: 10, B: 20, C: (cents - 3000) / 100 })]);
  }
});

test('spare paise go to largest remainders, then participant order', () => {
  assert.deepEqual(calculate(abc, [expense(100)]).map(m => m.share), [33.34, 33.33, 33.33]);
  assert.deepEqual(calculate(abc, [expense(0.02, 'shares', { A: 1, B: 2, C: 3 })]).map(m => m.share), [0, 0.01, 0.01]);
  checkPlan(abc, Array(100).fill(expense(100)));
});

test('custom amounts override old equal selection and exclude blank or zero shares', () => {
  for (const mode of ['percentage', 'exact']) {
    const bill = { ...expense(100, mode, { A: '', B: '60', C: '40' }), splitWith: ['A','B'] };
    assert.deepEqual(net(calculate(abc, [bill])), [100,-60,-40]);
    assert.deepEqual(expenseShares(bill, abc), [{ id: 'B', paise: 6000 }, { id: 'C', paise: 4000 }]);
  }
});

test('partial and excess payments keep expenses separate and one paisa payable', () => {
  const bills = [{ ...expense(100), splitWith: ['B'] }];
  const rows = calculate(abc, bills, [payment(99.99)]);
  assert.deepEqual(rows.map(m => [m.paid, m.share, m.net]), [[100,0,0.01],[0,100,-0.01],[0,0,0]]);
  assert.deepEqual(checkPlan(abc, bills, [payment(99.99)]), [payment(0.01)]);
  assert.deepEqual(net(calculate(abc, bills, [payment(110)])), [-10,10,0]);
  assert.deepEqual(checkPlan(abc, bills, [payment(100)]), []);
});

test('invalid or incomplete history cannot yield a settlement plan', () => {
  for (const bill of [
    expense(100, 'exact', { A: 99.96 }), expense(100, 'percentage', { A: 99.99 }),
    expense(100, 'percentage', { A: -20, B: 120 }), expense(100, 'exact', { A: -20, B: 120 }),
    expense(0), expense(1.001), { ...expense(1), splitWith: [] }, { ...expense(1), paidById: 'D' },
    { ...expense(1), splitWith: ['A','D'] },
  ]) assert.throws(() => calculate(abc, [bill]));
  assert.throws(() => calculate(abc, [], [{ ...payment(1), toMemberId: 'D' }]));
  assert.throws(() => simplifyDebts([{ net: -100 }]));
});

test('past payers, participants and settlement parties are protected', () => {
  const group = { expenses: [{ ...expense(300), splitWith: ['B'] }], settlements: [] };
  assert.ok(memberHasHistory(group, 'A'));
  assert.ok(memberHasHistory(group, 'B'));
  assert.ok(!memberHasHistory(group, 'C'));
  group.settlements.push({ ...payment(1), fromMemberId: 'C' });
  assert.ok(memberHasHistory(group, 'C'));
});

test('independent zero-sum subsets avoid an unnecessary fourth payment', () => {
  assert.equal(simplifyDebts([-6,-4,-3,7,6].map((net,id) => ({ net,id }))).length, 3);
  checkPlan(members('ABCDEFGHIJKLMNOPQRST'), [expense(123.45)]);
});
