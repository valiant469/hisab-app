import { hashPassword, pickAvatarColor } from './auth.js';
import { splitEquallyPaise } from './ledger.js';

/**
 * Seeds a sample friend group only if the database has zero users.
 */
export async function seedDemoIfEmpty(db) {
  const existing = await db.get(`SELECT COUNT(*) AS cnt FROM users`);
  if (Number(existing?.cnt || 0) > 0) return;

  const now = new Date();
  const daysAgo = (d, hour = 20) => {
    const dt = new Date(now.getTime() - d * 24 * 60 * 60 * 1000);
    dt.setHours(hour, 15, 0, 0);
    return dt.toISOString();
  };

  const passHash = hashPassword('demo1234');
  const insertUserSql = `INSERT INTO users (name, username, password_hash, upi_id, avatar_color, is_guest, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`;

  const aaravId = (
    await db.run(insertUserSql, ['Aarav Sharma', 'aarav', passHash, 'aarav@upi', pickAvatarColor('aarav'), daysAgo(15)])
  ).lastInsertRowid;
  const priyaId = (
    await db.run(insertUserSql, ['Priya Verma', 'priya', passHash, 'priya@okicici', pickAvatarColor('priya'), daysAgo(15)])
  ).lastInsertRowid;
  const rohanId = (
    await db.run(insertUserSql, ['Rohan Mehta', 'rohan', passHash, 'rohan@ybl', pickAvatarColor('rohan'), daysAgo(15)])
  ).lastInsertRowid;
  const snehaId = (
    await db.run(insertUserSql, ['Sneha Nair', 'sneha', passHash, 'sneha@paytm', pickAvatarColor('sneha'), daysAgo(15)])
  ).lastInsertRowid;

  const allIds = [aaravId, priyaId, rohanId, snehaId];
  for (const u1 of allIds) {
    for (const u2 of allIds) {
      if (u1 !== u2) {
        await db.run(
          `INSERT OR IGNORE INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?)`,
          [u1, u2, daysAgo(15)]
        );
      }
    }
  }

  const groupId = (
    await db.run(
      `INSERT INTO groups (name, description, invite_code, created_by, created_at) VALUES (?, ?, ?, ?, ?)`,
      ['Weekend Hangouts', 'Dinners, movies & cabs with the squad', 'SQUAD4', aaravId, daysAgo(10)]
    )
  ).lastInsertRowid;

  for (const uid of allIds) {
    await db.run(`INSERT INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)`, [
      groupId,
      uid,
      daysAgo(10),
    ]);
  }

  const insertExpenseSql = `INSERT INTO expenses (title, amount_paise, category, expense_type, split_mode, paid_by, group_id, expense_date, notes, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  const insertSplitSql = `INSERT INTO expense_splits (expense_id, user_id, share_paise) VALUES (?, ?, ?)`;

  // 1. 4 days ago: Aarav paid ₹1,600 for Pizza & Cold Drinks
  const exp1 = (
    await db.run(insertExpenseSql, [
      'Pizza & Cold Drinks',
      160000,
      'Food & Drinks',
      'shared',
      'equal',
      aaravId,
      groupId,
      daysAgo(4, 21),
      'Dominoes near metro station',
      aaravId,
      daysAgo(4, 21),
    ])
  ).lastInsertRowid;
  for (const sp of splitEquallyPaise(160000, allIds, aaravId)) {
    await db.run(insertSplitSql, [exp1, sp.user_id, sp.share_paise]);
  }

  // 2. 3 days ago: Rohan paid ₹540 for Late Night Cab Home
  const exp2 = (
    await db.run(insertExpenseSql, [
      'Late Night Cab Home',
      54000,
      'Travel & Cab',
      'shared',
      'equal',
      rohanId,
      groupId,
      daysAgo(3, 23),
      'Uber Premier split 3 ways',
      rohanId,
      daysAgo(3, 23),
    ])
  ).lastInsertRowid;
  for (const sp of splitEquallyPaise(54000, [aaravId, priyaId, rohanId], rohanId)) {
    await db.run(insertSplitSql, [exp2, sp.user_id, sp.share_paise]);
  }

  // 3. 2 days ago: Priya paid ₹900 for IMAX Movie Tickets
  const exp3 = (
    await db.run(insertExpenseSql, [
      'IMAX Movie Tickets',
      90000,
      'Entertainment',
      'shared',
      'equal',
      priyaId,
      groupId,
      daysAgo(2, 19),
      'BookMyShow 2 seats + convenience fee',
      priyaId,
      daysAgo(2, 19),
    ])
  ).lastInsertRowid;
  for (const sp of splitEquallyPaise(90000, [aaravId, priyaId], priyaId)) {
    await db.run(insertSplitSql, [exp3, sp.user_id, sp.share_paise]);
  }

  // 4. Yesterday: Aarav paid ₹120 personal Chai & Samosa Break
  const exp4 = (
    await db.run(insertExpenseSql, [
      'Chai & Samosa Break',
      12000,
      'Food & Drinks',
      'personal',
      'equal',
      aaravId,
      null,
      daysAgo(1, 17),
      'Evening snacks',
      aaravId,
      daysAgo(1, 17),
    ])
  ).lastInsertRowid;
  await db.run(insertSplitSql, [exp4, aaravId, 12000]);

  // 5. Today: Aarav lent Sneha ₹500 cash
  const exp5 = (
    await db.run(insertExpenseSql, [
      'Cash for Metro Card Recharge',
      50000,
      'Other',
      'iou',
      'iou',
      aaravId,
      null,
      daysAgo(0, 11),
      'Direct cash IOU',
      aaravId,
      daysAgo(0, 11),
    ])
  ).lastInsertRowid;
  await db.run(insertSplitSql, [exp5, snehaId, 50000]);

  // 6. 1 day ago: Sneha settled ₹400 for Pizza via UPI
  await db.run(
    `INSERT INTO settlements (from_user_id, to_user_id, amount_paise, group_id, method, note, settled_at, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [snehaId, aaravId, 40000, groupId, 'UPI', 'Pizza share sent via GPay', daysAgo(1, 14), snehaId, daysAgo(1, 14)]
  );
}
