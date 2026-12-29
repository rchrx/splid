// Only convert back to rupees at the display/API boundary.
export const paise = value => Math.round(Number(value) * 100);

export function validAmount(value) {
  const n = paise(value);
  return Number.isSafeInteger(n) && n > 0 && n / 100 === Number(value);
}

export function equalSplitLabel(total, count, format) {
  const low = Math.floor(total / count);
  const extra = total % count;
  return extra ? `${extra} × ${format((low + 1) / 100)}, ${count - extra} × ${format(low / 100)}` : format(low / 100);
}

// Largest remainders receive the spare paise. Ties follow participant order.
function allocate(total, weights) {
  const denominator = weights.reduce((sum, w) => sum + BigInt(w), 0n);
  const parts = weights.map((weight, index) => {
    const product = BigInt(total) * BigInt(weight);
    return { index, amount: Number(product / denominator), remainder: product % denominator };
  });
  const spare = total - parts.reduce((sum, p) => sum + p.amount, 0);
  const ranked = [...parts].sort((a, b) => Number(b.remainder - a.remainder));
  for (let i = 0; i < spare; i++) ranked[i].amount++;
  return parts.map(p => p.amount);
}

export function expenseShares(expense, members) {
  const { amount, paidById, splitType = 'equal', splits = {} } = expense;
  const known = new Set(members.map(m => m.id));
  if (!validAmount(amount)) throw Error('Enter a positive amount with at most two decimal places.');
  if (!known.has(paidById)) throw Error('The payer is missing from this group.');
  const equal = splitType === 'equal';
  const ids = equal ? (expense.splitWith ?? [...known]) : Object.keys(splits).filter(id => Number(splits[id]) !== 0);
  if (!ids.length || new Set(ids).size !== ids.length || ids.some(id => !known.has(id))) {
    throw Error('Check the participants in this expense.');
  }
  const total = paise(amount);
  const weights = ids.map(id => {
    if (equal) return 1;
    if (!validAmount(splits[id])) throw Error('Use non-negative shares with at most two decimal places.');
    return paise(splits[id]);
  });
  const sum = weights.reduce((a, b) => a + b, 0);
  if (splitType === 'exact' && sum !== total) throw Error('Exact amounts must add up to the full bill.');
  if (splitType === 'percentage' && sum !== 10000) throw Error('Percentages must add up to exactly 100%.');
  if (!['equal', 'exact', 'percentage', 'shares'].includes(splitType)) throw Error('Unknown split method.');
  const amounts = splitType === 'exact' ? weights : allocate(total, weights);
  return ids.map((id, i) => ({ id, paise: amounts[i] }));
}

export function memberHasHistory(group, id) {
  return group.expenses.some(e => e.paidById === id ||
    ((e.splitType || 'equal') === 'equal' ? (e.splitWith?.includes(id) ?? true) : Number(e.splits?.[id]) > 0))
    || !!group.settlements?.some(s => s.fromMemberId === id || s.toMemberId === id);
}

export function calculateMemberBalances(members = [], expenses = [], settlements = []) {
  const ledger = new Map(members.map(m => [m.id, { ...m, paid: 0, share: 0, sent: 0, received: 0 }]));
  for (const expense of expenses) {
    let shares;
    try {
      shares = expenseShares(expense, members);
    } catch (error) {
      throw Error(`${expense.title || 'Expense'} — ${error.message}`);
    }
    ledger.get(expense.paidById).paid += paise(expense.amount);
    for (const share of shares) ledger.get(share.id).share += share.paise;
  }
  for (const { fromMemberId, toMemberId, amount } of settlements) {
    if (!ledger.has(fromMemberId) || !ledger.has(toMemberId) || fromMemberId === toMemberId || !validAmount(amount)) {
      throw Error('Check the amount and participants in settlement history.');
    }
    ledger.get(fromMemberId).sent += paise(amount);
    ledger.get(toMemberId).received += paise(amount);
  }
  return [...ledger.values()].map(({ paid, share, sent, received, ...member }) => {
    const net = (paid - share + sent - received) / 100;
    return { ...member, paid: paid / 100, share: share / 100, sent: sent / 100, received: received / 100,
      net, status: net > 0 ? 'owed' : net < 0 ? 'owes' : 'settled' };
  });
}

// Each independent zero-sum group of k members takes at most k - 1 transfers.
// Maximize the number of zero-sum prefixes over all orderings using subset DP.
function settlementGroups(rows) {
  // Bound exponential work for large groups, which still settle in full.
  if (rows.length > 16) return [rows];
  const size = 1 << rows.length;
  const sums = new Float64Array(size);
  const score = new Uint8Array(size);
  const last = new Uint8Array(size);
  for (let mask = 1; mask < size; mask++) {
    const bit = mask & -mask;
    sums[mask] = sums[mask ^ bit] + rows[Math.log2(bit)].net;
    for (let bits = mask; bits; bits &= bits - 1) {
      const pick = bits & -bits;
      if (score[mask ^ pick] >= score[mask]) {
        score[mask] = score[mask ^ pick];
        last[mask] = Math.log2(pick);
      }
    }
    if (!sums[mask]) score[mask]++;
  }
  const groups = [];
  for (let mask = size - 1; mask; mask ^= 1 << last[mask]) {
    if (!sums[mask]) groups.push([]);
    groups.at(-1).push(rows[last[mask]]);
  }
  return groups;
}

export function simplifyDebts(balances = []) {
  const rows = balances.map(b => ({ ...b, net: paise(b.net) })).filter(b => b.net);
  const total = rows.reduce((sum, b) => sum + Math.abs(b.net), 0);
  if (!Number.isSafeInteger(total) || rows.reduce((sum, b) => sum + b.net, 0) !== 0) {
    throw Error('Group balances do not reconcile.');
  }
  const transfers = [];
  for (const group of settlementGroups(rows)) {
    const debtors = group.filter(b => b.net < 0).sort((a,b) => a.net - b.net);
    const creditors = group.filter(b => b.net > 0).sort((a,b) => b.net - a.net);
    let i = 0;
    for (const from of debtors) {
      while (from.net < 0) {
        const to = creditors[i];
        const amount = Math.min(-from.net, to.net);
        transfers.push({ id: `tx_${from.id}_${to.id}`, fromId: from.id, fromName: from.name,
          fromColor: from.color, toId: to.id, toName: to.name, toColor: to.color, amount: amount / 100 });
        from.net += amount;
        to.net -= amount;
        if (!to.net) i++;
      }
    }
  }
  return transfers;
}
