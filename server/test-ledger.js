import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDb, initSchema } from './db.js';
import {
  computeGroupBalancesAndSimplification,
  computeViewerLedger,
  splitByPercentPaise,
  splitEquallyPaise,
} from './ledger.js';

// Test splitEquallyPaise integer remainder safety
const eq = splitEquallyPaise(10000, [1, 2, 3], 1);
assert.equal(eq.reduce((s, x) => s + x.share_paise, 0), 10000);
assert.deepEqual(
  eq.map((x) => x.share_paise),
  [3333, 3334, 3333]
);

// Test splitByPercentPaise
const pct = splitByPercentPaise(100000, [
  { user_id: 1, percent: 50 },
  { user_id: 2, percent: 30 },
  { user_id: 3, percent: 20 },
]);
assert.deepEqual(
  pct.map((x) => x.share_paise),
  [50000, 30000, 20000]
);

const tmpDbPath = path.join(os.tmpdir(), `hisab-test-${Date.now()}.sqlite`);
const db = createDb({ url: `file:${tmpDbPath}` });

try {
  await initSchema(db);

  await db.run(`INSERT INTO users (id, name, username, avatar_color, is_guest, upi_id, created_at) VALUES (1, 'Aarav', 'aarav', '#000', 0, '', '2026-12-01T00:00:00Z')`);
  await db.run(`INSERT INTO users (id, name, username, avatar_color, is_guest, upi_id, created_at) VALUES (2, 'Priya', 'priya', '#000', 0, '', '2026-12-01T00:00:00Z')`);
  await db.run(`INSERT INTO users (id, name, username, avatar_color, is_guest, upi_id, created_at) VALUES (3, 'Rohan', 'rohan', '#000', 0, '', '2026-12-01T00:00:00Z')`);
  await db.run(`INSERT INTO groups (id, name, invite_code, created_by, created_at) VALUES (1, 'Trip', 'TRP123', 1, '2026-12-01T00:00:00Z')`);
  await db.run(`INSERT INTO group_members VALUES (1, 1, '2026-12-01T00:00:00Z'), (1, 2, '2026-12-01T00:00:00Z'), (1, 3, '2026-12-01T00:00:00Z')`);

  await db.run(
    `INSERT INTO expenses VALUES (1, 'Dinner', 90000, 'Food', 'shared', 'equal', 1, 1, '2026-12-10T20:00:00Z', '', 1, '2026-12-10T20:00:00Z')`
  );
  for (const sp of splitEquallyPaise(90000, [1, 2, 3], 1)) {
    await db.run(`INSERT INTO expense_splits (expense_id, user_id, share_paise) VALUES (1, ?, ?)`, [
      sp.user_id,
      sp.share_paise,
    ]);
  }

  await db.run(
    `INSERT INTO expenses VALUES (2, 'Cab', 30000, 'Travel', 'shared', 'exact', 2, 1, '2026-12-11T20:00:00Z', '', 2, '2026-12-11T20:00:00Z')`
  );
  await db.run(`INSERT INTO expense_splits (expense_id, user_id, share_paise) VALUES (2, 3, 30000)`);

  const aaravLedger = await computeViewerLedger(db, 1);
  assert.equal(aaravLedger.balances.get(2).netPaise, 30000);
  assert.equal(aaravLedger.balances.get(3).netPaise, 30000);

  const priyaLedger = await computeViewerLedger(db, 2);
  assert.equal(priyaLedger.balances.get(1).netPaise, -30000);
  assert.equal(priyaLedger.balances.get(3).netPaise, 30000);

  const groupSummary = await computeGroupBalancesAndSimplification(db, 1);
  assert.equal(groupSummary.simplifiedTransfers.length, 1);
  assert.equal(groupSummary.simplifiedTransfers[0].from.id, 3);
  assert.equal(groupSummary.simplifiedTransfers[0].to.id, 1);
  assert.equal(groupSummary.simplifiedTransfers[0].amount_paise, 60000);

  await db.run(
    `INSERT INTO settlements (id, from_user_id, to_user_id, amount_paise, group_id, method, note, status, settled_at, created_by, created_at)
     VALUES (1, 2, 1, 30000, 1, 'UPI', '', 'approved', '2026-12-12T10:00:00Z', 2, '2026-12-12T10:00:00Z')`
  );
  const aaravAfter = await computeViewerLedger(db, 1);
  assert.equal(aaravAfter.balances.get(2).netPaise, 0);
  assert.equal(aaravAfter.balances.get(2).pendingSince, null);

  console.log('ALL LEDGER TESTS PASSED');
} finally {
  db.close();
  try {
    if (fs.existsSync(tmpDbPath)) fs.unlinkSync(tmpDbPath);
  } catch {
    // Windows async file handle release
  }
}
