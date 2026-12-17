/**
 * Pure monetary & ledger computation helpers (integer paise precision).
 */

export function splitEquallyPaise(totalPaise, participantIds, priorityUserId = null) {
  const count = participantIds.length;
  if (count === 0) throw new Error('At least one participant is required');
  const base = Math.floor(totalPaise / count);
  let remainder = totalPaise - base * count;

  const ordered = [...participantIds];
  if (priorityUserId !== null) {
    ordered.sort((a, b) => (a === priorityUserId ? 1 : b === priorityUserId ? -1 : 0));
  }

  const result = new Map();
  for (const uid of ordered) {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder -= 1;
    result.set(uid, base + extra);
  }
  return participantIds.map((uid) => ({ user_id: uid, share_paise: result.get(uid) }));
}

export function splitByPercentPaise(totalPaise, entries) {
  const totalPct = entries.reduce((sum, e) => sum + Number(e.percent || 0), 0);
  if (Math.abs(totalPct - 100) > 0.05) {
    throw new Error(`Percentages must add up to 100% (currently ${totalPct.toFixed(2)}%)`);
  }
  const shares = entries.map((e) => ({
    user_id: e.user_id,
    share_paise: Math.floor((totalPaise * Number(e.percent)) / 100),
  }));
  const allocated = shares.reduce((s, x) => s + x.share_paise, 0);
  let diff = totalPaise - allocated;
  let i = 0;
  while (diff > 0 && shares.length > 0) {
    shares[i % shares.length].share_paise += 1;
    diff -= 1;
    i += 1;
  }
  return shares;
}

/**
 * Computes pairwise net balances for `viewerId` across all expenses & settlements.
 * Positive balance for friend F means: F owes viewer (+paise).
 * Negative balance for friend F means: viewer owes F (-paise).
 */
export async function computeViewerLedger(db, viewerId) {
  const expenses = await db.all(
    `SELECT DISTINCT e.*
     FROM expenses e
     LEFT JOIN expense_splits es ON es.expense_id = e.id
     WHERE e.paid_by = ? OR es.user_id = ?
     ORDER BY e.expense_date ASC, e.id ASC`,
    [viewerId, viewerId]
  );

  const expenseIds = expenses.map((e) => Number(e.id));
  const splitsByExpense = new Map();
  if (expenseIds.length > 0) {
    const placeholders = expenseIds.map(() => '?').join(',');
    const splits = await db.all(
      `SELECT es.*, u.name, u.username, u.avatar_color, u.is_guest, u.upi_id
       FROM expense_splits es
       JOIN users u ON u.id = es.user_id
       WHERE es.expense_id IN (${placeholders})`,
      expenseIds
    );
    for (const s of splits) {
      const eid = Number(s.expense_id);
      if (!splitsByExpense.has(eid)) splitsByExpense.set(eid, []);
      splitsByExpense.get(eid).push(s);
    }
  }

  const settlements = await db.all(
    `SELECT s.*,
            fu.name AS from_name, fu.username AS from_username, fu.avatar_color AS from_color, fu.upi_id AS from_upi,
            tu.name AS to_name, tu.username AS to_username, tu.avatar_color AS to_color, tu.upi_id AS to_upi
     FROM settlements s
     JOIN users fu ON fu.id = s.from_user_id
     JOIN users tu ON tu.id = s.to_user_id
     WHERE s.from_user_id = ? OR s.to_user_id = ?
     ORDER BY s.settled_at ASC, s.id ASC`,
    [viewerId, viewerId]
  );

  const events = [];
  for (const exp of expenses) {
    const splits = splitsByExpense.get(Number(exp.id)) || [];
    for (const sp of splits) {
      const spUserId = Number(sp.user_id);
      const expPaidBy = Number(exp.paid_by);
      const share = Number(sp.share_paise);
      if (spUserId === expPaidBy || share === 0) continue;
      if (expPaidBy === viewerId) {
        events.push({
          date: exp.expense_date,
          order: Number(exp.id),
          otherId: spUserId,
          delta: share,
        });
      } else if (spUserId === viewerId) {
        events.push({
          date: exp.expense_date,
          order: Number(exp.id),
          otherId: expPaidBy,
          delta: -share,
        });
      }
    }
  }

  for (const st of settlements) {
    if (st.status && st.status !== 'approved') continue;
    const fromId = Number(st.from_user_id);
    const toId = Number(st.to_user_id);
    const amt = Number(st.amount_paise);
    if (fromId === viewerId && toId !== viewerId) {
      events.push({
        date: st.settled_at,
        order: Number(st.id) + 10000000,
        otherId: toId,
        delta: amt,
      });
    } else if (toId === viewerId && fromId !== viewerId) {
      events.push({
        date: st.settled_at,
        order: Number(st.id) + 10000000,
        otherId: fromId,
        delta: -amt,
      });
    }
  }

  events.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);

  const balances = new Map();
  for (const ev of events) {
    const cur = balances.get(ev.otherId) || {
      netPaise: 0,
      pendingSince: null,
      lastActivity: ev.date,
    };
    const prevNet = cur.netPaise;
    const nextNet = prevNet + ev.delta;
    cur.netPaise = nextNet;
    cur.lastActivity = ev.date;

    if (nextNet === 0) {
      cur.pendingSince = null;
    } else if (prevNet === 0 || Math.sign(prevNet) !== Math.sign(nextNet)) {
      cur.pendingSince = ev.date;
    }
    balances.set(ev.otherId, cur);
  }

  return {
    balances,
    expenses,
    splitsByExpense,
    settlements,
  };
}

/**
 * Computes simplified debt transfers inside a group.
 */
export async function computeGroupBalancesAndSimplification(db, groupId) {
  const members = await db.all(
    `SELECT u.id, u.name, u.username, u.avatar_color, u.is_guest, u.upi_id
     FROM group_members gm
     JOIN users u ON u.id = gm.user_id
     WHERE gm.group_id = ?
     ORDER BY u.name ASC`,
    [groupId]
  );

  const net = new Map(members.map((m) => [Number(m.id), 0]));

  const expenses = await db.all(
    `SELECT * FROM expenses WHERE group_id = ? ORDER BY expense_date DESC, id DESC`,
    [groupId]
  );

  const splits = await db.all(
    `SELECT es.* FROM expense_splits es
     JOIN expenses e ON e.id = es.expense_id
     WHERE e.group_id = ?`,
    [groupId]
  );

  for (const exp of expenses) {
    const pid = Number(exp.paid_by);
    net.set(pid, (net.get(pid) || 0) + Number(exp.amount_paise));
  }
  for (const sp of splits) {
    const uid = Number(sp.user_id);
    net.set(uid, (net.get(uid) || 0) - Number(sp.share_paise));
  }

  const settlements = await db.all(
    `SELECT * FROM settlements WHERE group_id = ? AND status = 'approved' ORDER BY settled_at DESC, id DESC`,
    [groupId]
  );

  for (const st of settlements) {
    const fId = Number(st.from_user_id);
    const tId = Number(st.to_user_id);
    const amt = Number(st.amount_paise);
    net.set(fId, (net.get(fId) || 0) + amt);
    net.set(tId, (net.get(tId) || 0) - amt);
  }

  const memberMap = new Map(members.map((m) => [Number(m.id), m]));
  const memberBalances = members.map((m) => ({
    ...m,
    id: Number(m.id),
    net_paise: net.get(Number(m.id)) || 0,
  }));

  const creditors = [];
  const debtors = [];
  for (const [uid, amount] of net.entries()) {
    if (amount > 0) creditors.push({ user_id: uid, amount });
    else if (amount < 0) debtors.push({ user_id: uid, amount: -amount });
  }
  creditors.sort((a, b) => b.amount - a.amount);
  debtors.sort((a, b) => b.amount - a.amount);

  const simplifiedTransfers = [];
  let ci = 0;
  let di = 0;
  while (ci < creditors.length && di < debtors.length) {
    const c = creditors[ci];
    const d = debtors[di];
    const transfer = Math.min(c.amount, d.amount);
    if (transfer > 0) {
      simplifiedTransfers.push({
        from: memberMap.get(d.user_id) || { id: d.user_id, name: 'Member' },
        to: memberMap.get(c.user_id) || { id: c.user_id, name: 'Member' },
        amount_paise: transfer,
      });
    }
    c.amount -= transfer;
    d.amount -= transfer;
    if (c.amount === 0) ci += 1;
    if (d.amount === 0) di += 1;
  }

  return {
    members: memberBalances,
    simplifiedTransfers,
    totalGroupSpendPaise: expenses
      .filter((e) => e.expense_type !== 'iou')
      .reduce((sum, e) => sum + Number(e.amount_paise), 0),
  };
}
