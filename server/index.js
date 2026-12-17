import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createDb, initSchema } from './db.js';
import {
  clearSessionCookie,
  createSession,
  getAuthMiddleware,
  hashPassword,
  pickAvatarColor,
  setSessionCookie,
  verifyPassword,
} from './auth.js';
import {
  computeGroupBalancesAndSimplification,
  computeViewerLedger,
  splitByPercentPaise,
  splitEquallyPaise,
} from './ledger.js';
import { seedDemoIfEmpty } from './seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IS_PROD = process.argv.includes('--prod') || process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 3000);

function toPaise(body) {
  if (Number.isInteger(body.amount_paise) && body.amount_paise > 0) return body.amount_paise;
  const rupees = Number(body.amount_rupees ?? body.amount);
  if (!Number.isFinite(rupees) || rupees <= 0) return 0;
  return Math.round(rupees * 100);
}

function generateInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += chars[crypto.randomInt(chars.length)];
  }
  return code;
}

const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export async function createApp(customDb = null) {
  const db = customDb || createDb();
  await initSchema(db);
  if (process.env.ENABLE_DEMO === 'true') {
    await seedDemoIfEmpty(db);
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const requireAuth = getAuthMiddleware(db);

  // ---------- HEALTH & LAN INFO ----------
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      storage: db.isRemote ? 'turso' : 'local-sqlite',
      time: new Date().toISOString(),
    });
  });

  app.get('/api/network-info', (_req, res) => {
    const nets = os.networkInterfaces();
    const urls = [];
    for (const iface of Object.values(nets)) {
      for (const addr of iface || []) {
        if (addr.family === 'IPv4' && !addr.internal) {
          urls.push(`http://${addr.address}:${PORT}`);
        }
      }
    }
    res.json({ port: PORT, urls });
  });

  // ---------- AUTH ----------
  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  app.post(
    '/api/auth/register',
    ah(async (req, res) => {
      const name = String(req.body?.name || '').trim();
      const rawUsername = String(req.body?.username || '').trim().toLowerCase().replace(/^@/, '');
      const password = String(req.body?.password || '');
      const upiId = String(req.body?.upi_id || '').trim();

      if (name.length < 2) return res.status(400).json({ error: 'Name must be at least 2 characters' });
      if (!/^[a-z0-9_]{3,24}$/.test(rawUsername)) {
        return res
          .status(400)
          .json({ error: 'Username must be 3–24 characters (letters, numbers, underscore)' });
      }
      if (password.length < 4) {
        return res.status(400).json({ error: 'Password must be at least 4 characters' });
      }

      const existing = await db.get(`SELECT id FROM users WHERE username = ?`, [rawUsername]);
      if (existing) {
        return res.status(409).json({ error: 'That username is already taken' });
      }

      const now = new Date().toISOString();
      const color = pickAvatarColor(rawUsername);
      const info = await db.run(
        `INSERT INTO users (name, username, password_hash, upi_id, avatar_color, is_guest, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?)`,
        [name, rawUsername, hashPassword(password), upiId, color, now]
      );

      const userId = info.lastInsertRowid;
      const { token, expires } = await createSession(db, userId);
      setSessionCookie(res, token, expires);

      res.status(201).json({
        user: { id: userId, name, username: rawUsername, upi_id: upiId, avatar_color: color },
      });
    })
  );

  app.post(
    '/api/auth/login',
    ah(async (req, res) => {
      const rawUsername = String(req.body?.username || '').trim().toLowerCase().replace(/^@/, '');
      const password = String(req.body?.password || '');
      const user = await db.get(
        `SELECT * FROM users WHERE username = ? AND is_guest = 0`,
        [rawUsername]
      );

      if (!user || !verifyPassword(password, user.password_hash)) {
        return res.status(401).json({ error: 'Invalid username or password' });
      }

      const { token, expires } = await createSession(db, Number(user.id));
      setSessionCookie(res, token, expires);
      res.json({
        user: {
          id: Number(user.id),
          name: user.name,
          username: user.username,
          upi_id: user.upi_id || '',
          avatar_color: user.avatar_color,
        },
      });
    })
  );

  app.post(
    '/api/auth/logout',
    ah(async (req, res) => {
      const cookieHeader = req.headers.cookie || '';
      const match = cookieHeader.match(/(?:^|;\s*)hisab_session=([^;]+)/);
      if (match) {
        const token = decodeURIComponent(match[1]);
        await db.run(`DELETE FROM sessions WHERE token = ?`, [token]);
      }
      clearSessionCookie(res);
      res.json({ ok: true });
    })
  );

  app.patch(
    '/api/auth/profile',
    requireAuth,
    ah(async (req, res) => {
      const name = String(req.body?.name || req.user.name).trim();
      const upiId = String(req.body?.upi_id ?? req.user.upi_id).trim();
      if (name.length < 2) return res.status(400).json({ error: 'Name must be at least 2 characters' });

      await db.run(`UPDATE users SET name = ?, upi_id = ? WHERE id = ?`, [name, upiId, req.user.id]);
      res.json({ user: { ...req.user, name, upi_id: upiId } });
    })
  );

  // ---------- FRIENDS & PEOPLE ----------
  app.get(
    '/api/friends',
    requireAuth,
    ah(async (req, res) => {
      const uid = req.user.id;
      const { balances } = await computeViewerLedger(db, uid);

      const knownUsers = await db.all(
        `SELECT DISTINCT u.id, u.name, u.username, u.upi_id, u.avatar_color, u.is_guest
         FROM users u
         WHERE u.id != ? AND (
           u.id IN (SELECT friend_id FROM friendships WHERE user_id = ?)
           OR (u.is_guest = 1 AND u.created_by = ?)
           OR u.id IN (
             SELECT gm2.user_id FROM group_members gm1
             JOIN group_members gm2 ON gm1.group_id = gm2.group_id
             WHERE gm1.user_id = ?
           )
         )
         ORDER BY u.name ASC`,
        [uid, uid, uid, uid]
      );

      const byId = new Map(knownUsers.map((u) => [Number(u.id), { ...u, id: Number(u.id) }]));
      for (const [otherId, b] of balances.entries()) {
        if (b.netPaise !== 0 && !byId.has(otherId)) {
          const u = await db.get(
            `SELECT id, name, username, upi_id, avatar_color, is_guest FROM users WHERE id = ?`,
            [otherId]
          );
          if (u) byId.set(Number(u.id), { ...u, id: Number(u.id) });
        }
      }

      const friends = Array.from(byId.values()).map((u) => {
        const b = balances.get(u.id) || { netPaise: 0, pendingSince: null, lastActivity: null };
        return {
          ...u,
          net_paise: b.netPaise,
          pending_since: b.pendingSince,
          last_activity: b.lastActivity,
        };
      });

      friends.sort((a, b) => {
        const absDiff = Math.abs(b.net_paise) - Math.abs(a.net_paise);
        if (absDiff !== 0) return absDiff;
        return a.name.localeCompare(b.name);
      });

      res.json({ friends });
    })
  );

  app.post(
    '/api/friends/add-registered',
    requireAuth,
    ah(async (req, res) => {
      const rawUsername = String(req.body?.username || '').trim().toLowerCase().replace(/^@/, '');
      if (!rawUsername) return res.status(400).json({ error: 'Enter a username to add' });

      const target = await db.get(
        `SELECT id, name, username, upi_id, avatar_color, is_guest FROM users WHERE username = ? AND is_guest = 0`,
        [rawUsername]
      );
      if (!target) {
        return res.status(404).json({ error: `No registered user found with @${rawUsername}` });
      }
      const targetId = Number(target.id);
      if (targetId === req.user.id) {
        return res.status(400).json({ error: 'You cannot add yourself as a friend' });
      }

      const now = new Date().toISOString();
      await db.tx(async (tx) => {
        await tx.run(
          `INSERT OR IGNORE INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?)`,
          [req.user.id, targetId, now]
        );
        await tx.run(
          `INSERT OR IGNORE INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?)`,
          [targetId, req.user.id, now]
        );
      });

      res.status(201).json({ friend: { ...target, id: targetId } });
    })
  );

  app.post(
    '/api/friends/add-guest',
    requireAuth,
    ah(async (req, res) => {
      const name = String(req.body?.name || '').trim();
      const upiId = String(req.body?.upi_id || '').trim();
      if (name.length < 1) return res.status(400).json({ error: 'Friend name is required' });

      const now = new Date().toISOString();
      const color = pickAvatarColor(name + now);
      const info = await db.run(
        `INSERT INTO users (name, username, password_hash, upi_id, avatar_color, is_guest, created_by, created_at)
         VALUES (?, NULL, NULL, ?, ?, 1, ?, ?)`,
        [name, upiId, color, req.user.id, now]
      );

      const friendId = info.lastInsertRowid;
      await db.run(
        `INSERT OR IGNORE INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?)`,
        [req.user.id, friendId, now]
      );

      res.status(201).json({
        friend: {
          id: friendId,
          name,
          username: null,
          upi_id: upiId,
          avatar_color: color,
          is_guest: 1,
          net_paise: 0,
          pending_since: null,
          last_activity: null,
        },
      });
    })
  );

  app.delete(
    '/api/friends/:id',
    requireAuth,
    ah(async (req, res) => {
      const uid = req.user.id;
      const friendId = Number(req.params.id);
      if (!friendId || friendId === uid) {
        return res.status(400).json({ error: 'Invalid friend ID' });
      }

      const { balances } = await computeViewerLedger(db, uid);
      const net = balances.get(friendId)?.netPaise || 0;
      if (net !== 0) {
        return res
          .status(400)
          .json({ error: 'Settle your balance with this friend before removing them.' });
      }

      const friend = await db.get(`SELECT id, is_guest, created_by FROM users WHERE id = ?`, [
        friendId,
      ]);
      if (!friend) return res.status(404).json({ error: 'Friend not found' });

      await db.tx(async (tx) => {
        await tx.run(
          `DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)`,
          [uid, friendId, friendId, uid]
        );
        if (Number(friend.is_guest) === 1 && Number(friend.created_by) === uid) {
          const refExp = await tx.get(
            `SELECT 1 FROM expenses WHERE paid_by = ? LIMIT 1`,
            [friendId]
          );
          const refSplit = await tx.get(
            `SELECT 1 FROM expense_splits WHERE user_id = ? LIMIT 1`,
            [friendId]
          );
          const refSettle = await tx.get(
            `SELECT 1 FROM settlements WHERE from_user_id = ? OR to_user_id = ? LIMIT 1`,
            [friendId, friendId]
          );
          if (!refExp && !refSplit && !refSettle) {
            await tx.run(`DELETE FROM users WHERE id = ?`, [friendId]);
          } else {
            await tx.run(`UPDATE users SET created_by = NULL WHERE id = ?`, [friendId]);
          }
        }
      });

      res.json({ ok: true });
    })
  );

  app.get(
    '/api/friends/:id/ledger',
    requireAuth,
    ah(async (req, res) => {
      const uid = req.user.id;
      const friendId = Number(req.params.id);
      const friend = await db.get(
        `SELECT id, name, username, upi_id, avatar_color, is_guest FROM users WHERE id = ?`,
        [friendId]
      );
      if (!friend) return res.status(404).json({ error: 'Friend not found' });

      const { balances, expenses, splitsByExpense, settlements } = await computeViewerLedger(db, uid);
      const summary = balances.get(friendId) || { netPaise: 0, pendingSince: null, lastActivity: null };

      const userRows = await db.all(`SELECT id, name FROM users`);
      const userMap = new Map(userRows.map((u) => [Number(u.id), { id: Number(u.id), name: u.name }]));
      const groupRows = await db.all(`SELECT id, name FROM groups`);
      const groupMap = new Map(groupRows.map((g) => [Number(g.id), { id: Number(g.id), name: g.name }]));

      const items = [];
      for (const exp of expenses) {
        const expId = Number(exp.id);
        const expPaidBy = Number(exp.paid_by);
        const splits = splitsByExpense.get(expId) || [];
        const involvesFriend =
          expPaidBy === friendId ||
          splits.some((s) => Number(s.user_id) === friendId && Number(s.share_paise) > 0);
        const involvesViewer =
          expPaidBy === uid ||
          splits.some((s) => Number(s.user_id) === uid && Number(s.share_paise) > 0);
        if (!involvesFriend || !involvesViewer) continue;

        let impactPaise = 0;
        if (expPaidBy === uid) {
          const friendSplit = splits.find((s) => Number(s.user_id) === friendId);
          impactPaise = friendSplit ? Number(friendSplit.share_paise) : 0;
        } else if (expPaidBy === friendId) {
          const viewerSplit = splits.find((s) => Number(s.user_id) === uid);
          impactPaise = viewerSplit ? -Number(viewerSplit.share_paise) : 0;
        }
        if (impactPaise === 0) continue;

        items.push({
          kind: 'expense',
          id: expId,
          title: exp.title,
          category: exp.category,
          expense_type: exp.expense_type,
          total_amount_paise: Number(exp.amount_paise),
          impact_paise: impactPaise,
          paid_by: userMap.get(expPaidBy) || null,
          group: exp.group_id ? groupMap.get(Number(exp.group_id)) || null : null,
          notes: exp.notes,
          date: exp.expense_date,
          can_delete: Number(exp.created_by) === uid || expPaidBy === uid,
        });
      }

      for (const st of settlements) {
        const fromId = Number(st.from_user_id);
        const toId = Number(st.to_user_id);
        const pairMatch =
          (fromId === uid && toId === friendId) || (fromId === friendId && toId === uid);
        if (!pairMatch) continue;
        const amt = Number(st.amount_paise);
        const impactPaise = fromId === uid ? amt : -amt;
        items.push({
          kind: 'settlement',
          id: Number(st.id),
          title: fromId === uid ? `You paid ${friend.name}` : `${friend.name} paid you`,
          method: st.method,
          status: st.status || 'approved',
          from_user_id: fromId,
          to_user_id: toId,
          total_amount_paise: amt,
          impact_paise: impactPaise,
          notes: st.note,
          date: st.settled_at,
          can_delete: Number(st.created_by) === uid || fromId === uid || toId === uid,
        });
      }

      items.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

      res.json({
        friend: { ...friend, id: Number(friend.id) },
        net_paise: summary.netPaise,
        pending_since: summary.pendingSince,
        items,
      });
    })
  );

  // ---------- GROUPS ----------
  app.get(
    '/api/groups',
    requireAuth,
    ah(async (req, res) => {
      const uid = req.user.id;
      const rows = await db.all(
        `SELECT g.* FROM groups g
         JOIN group_members gm ON gm.group_id = g.id
         WHERE gm.user_id = ?
         ORDER BY g.created_at DESC`,
        [uid]
      );

      const groups = await Promise.all(
        rows.map(async (g) => {
          const gid = Number(g.id);
          const data = await computeGroupBalancesAndSimplification(db, gid);
          const me = data.members.find((m) => m.id === uid);
          return {
            ...g,
            id: gid,
            created_by: Number(g.created_by),
            member_count: data.members.length,
            total_spend_paise: data.totalGroupSpendPaise,
            my_net_paise: me ? me.net_paise : 0,
            members: data.members,
          };
        })
      );

      res.json({ groups });
    })
  );

  app.post(
    '/api/groups',
    requireAuth,
    ah(async (req, res) => {
      const name = String(req.body?.name || '').trim();
      const description = String(req.body?.description || '').trim();
      const memberIds = Array.isArray(req.body?.member_ids)
        ? req.body.member_ids.map(Number).filter(Boolean)
        : [];

      if (name.length < 2) return res.status(400).json({ error: 'Group name must be at least 2 characters' });

      const now = new Date().toISOString();
      let inviteCode = generateInviteCode();
      while (await db.get(`SELECT id FROM groups WHERE invite_code = ?`, [inviteCode])) {
        inviteCode = generateInviteCode();
      }

      const uniqueMembers = Array.from(new Set([req.user.id, ...memberIds]));
      const groupId = await db.tx(async (tx) => {
        const info = await tx.run(
          `INSERT INTO groups (name, description, invite_code, created_by, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          [name, description, inviteCode, req.user.id, now]
        );
        const gid = info.lastInsertRowid;
        for (const mid of uniqueMembers) {
          await tx.run(
            `INSERT OR IGNORE INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)`,
            [gid, mid, now]
          );
        }
        return gid;
      });

      const group = await db.get(`SELECT * FROM groups WHERE id = ?`, [groupId]);
      res.status(201).json({ group: { ...group, id: Number(group.id) } });
    })
  );

  app.post(
    '/api/groups/join',
    requireAuth,
    ah(async (req, res) => {
      const code = String(req.body?.invite_code || '').trim().toUpperCase();
      if (!code) return res.status(400).json({ error: 'Invite code is required' });

      const group = await db.get(`SELECT * FROM groups WHERE invite_code = ?`, [code]);
      if (!group) return res.status(404).json({ error: `No group found with code ${code}` });

      const gid = Number(group.id);
      const now = new Date().toISOString();
      await db.tx(async (tx) => {
        await tx.run(
          `INSERT OR IGNORE INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)`,
          [gid, req.user.id, now]
        );
        const members = await tx.all(
          `SELECT u.id FROM group_members gm JOIN users u ON u.id = gm.user_id
           WHERE gm.group_id = ? AND u.is_guest = 0 AND u.id != ?`,
          [gid, req.user.id]
        );
        for (const m of members) {
          const mid = Number(m.id);
          await tx.run(
            `INSERT OR IGNORE INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?)`,
            [req.user.id, mid, now]
          );
          await tx.run(
            `INSERT OR IGNORE INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?)`,
            [mid, req.user.id, now]
          );
        }
      });

      res.json({ group: { ...group, id: gid } });
    })
  );

  app.get(
    '/api/groups/:id',
    requireAuth,
    ah(async (req, res) => {
      const groupId = Number(req.params.id);
      const membership = await db.get(
        `SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?`,
        [groupId, req.user.id]
      );
      if (!membership) return res.status(403).json({ error: 'You are not a member of this group' });

      const group = await db.get(`SELECT * FROM groups WHERE id = ?`, [groupId]);
      if (!group) return res.status(404).json({ error: 'Group not found' });

      const summary = await computeGroupBalancesAndSimplification(db, groupId);

      const rawExpenses = await db.all(
        `SELECT e.*, u.name AS paid_by_name, u.avatar_color AS paid_by_color
         FROM expenses e
         JOIN users u ON u.id = e.paid_by
         WHERE e.group_id = ?
         ORDER BY e.expense_date DESC, e.id DESC`,
        [groupId]
      );

      const expenses = await Promise.all(
        rawExpenses.map(async (e) => ({
          ...e,
          id: Number(e.id),
          paid_by: Number(e.paid_by),
          amount_paise: Number(e.amount_paise),
          splits: await db.all(
            `SELECT es.*, u.name, u.avatar_color FROM expense_splits es
             JOIN users u ON u.id = es.user_id WHERE es.expense_id = ?`,
            [Number(e.id)]
          ),
        }))
      );

      const settlements = await db.all(
        `SELECT s.*, fu.name AS from_name, tu.name AS to_name
         FROM settlements s
         JOIN users fu ON fu.id = s.from_user_id
         JOIN users tu ON tu.id = s.to_user_id
         WHERE s.group_id = ?
         ORDER BY s.settled_at DESC, s.id DESC`,
        [groupId]
      );

      res.json({
        group: { ...group, id: Number(group.id) },
        ...summary,
        expenses,
        settlements,
      });
    })
  );

  app.post(
    '/api/groups/:id/members',
    requireAuth,
    ah(async (req, res) => {
      const groupId = Number(req.params.id);
      const targetUserId = Number(req.body?.user_id);
      const membership = await db.get(
        `SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?`,
        [groupId, req.user.id]
      );
      if (!membership) return res.status(403).json({ error: 'Not a group member' });

      const target = await db.get(`SELECT id FROM users WHERE id = ?`, [targetUserId]);
      if (!target) return res.status(404).json({ error: 'User not found' });

      await db.run(
        `INSERT OR IGNORE INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)`,
        [groupId, targetUserId, new Date().toISOString()]
      );
      res.json({ ok: true });
    })
  );

  // ---------- EXPENSES ----------
  app.get(
    '/api/expenses',
    requireAuth,
    ah(async (req, res) => {
      const uid = req.user.id;
      const { expenses, splitsByExpense } = await computeViewerLedger(db, uid);

      const typeFilter = req.query.type ? String(req.query.type) : '';
      const categoryFilter = req.query.category ? String(req.query.category) : '';
      const friendFilter = req.query.friend_id ? Number(req.query.friend_id) : 0;
      const groupFilter = req.query.group_id ? Number(req.query.group_id) : 0;
      const q = String(req.query.q || '').trim().toLowerCase();

      const allUsers = await db.all(`SELECT id, name, username, avatar_color FROM users`);
      const userLookup = new Map(allUsers.map((u) => [Number(u.id), { ...u, id: Number(u.id) }]));
      const allGroups = await db.all(`SELECT id, name FROM groups`);
      const groupLookup = new Map(allGroups.map((g) => [Number(g.id), { ...g, id: Number(g.id) }]));

      const enriched = expenses
        .map((exp) => {
          const eid = Number(exp.id);
          const paidBy = Number(exp.paid_by);
          const gid = exp.group_id ? Number(exp.group_id) : null;
          const splits = splitsByExpense.get(eid) || [];
          const mySplit = splits.find((s) => Number(s.user_id) === uid);
          return {
            ...exp,
            id: eid,
            amount_paise: Number(exp.amount_paise),
            paid_by: paidBy,
            group_id: gid,
            paid_by_user: userLookup.get(paidBy) || null,
            group: gid ? groupLookup.get(gid) || null : null,
            my_share_paise: mySplit ? Number(mySplit.share_paise) : 0,
            splits,
            can_delete: Number(exp.created_by) === uid || paidBy === uid,
          };
        })
        .filter((exp) => {
          if (typeFilter && exp.expense_type !== typeFilter) return false;
          if (categoryFilter && exp.category !== categoryFilter) return false;
          if (groupFilter && exp.group_id !== groupFilter) return false;
          if (friendFilter) {
            const hasFriend =
              exp.paid_by === friendFilter ||
              exp.splits.some((s) => Number(s.user_id) === friendFilter);
            if (!hasFriend) return false;
          }
          if (q) {
            const hay = `${exp.title} ${exp.notes} ${exp.category} ${exp.paid_by_user?.name || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.id - a.id);

      res.json({ expenses: enriched });
    })
  );

  async function buildValidatedExpense(uid, body) {
    const title = String(body?.title || '').trim();
    const amountPaise = toPaise(body || {});
    const category = String(body?.category || 'Food & Drinks').trim() || 'Food & Drinks';
    const expenseType = ['personal', 'shared', 'iou'].includes(body?.expense_type)
      ? body.expense_type
      : 'shared';
    const splitMode = ['equal', 'exact', 'percent', 'iou'].includes(body?.split_mode)
      ? body.split_mode
      : 'equal';
    const paidBy = Number(body?.paid_by || uid);
    const groupId = body?.group_id ? Number(body.group_id) : null;
    const expenseDate = body?.expense_date
      ? new Date(body.expense_date).toISOString()
      : new Date().toISOString();
    const notes = String(body?.notes || '').trim();

    if (title.length < 1) return { status: 400, error: 'Title / description is required' };
    if (amountPaise <= 0) return { status: 400, error: 'Amount must be greater than ₹0' };

    if (groupId) {
      const mem = await db.get(
        `SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?`,
        [groupId, uid]
      );
      if (!mem) return { status: 403, error: 'You are not a member of that group' };
    }

    let computedSplits = [];
    try {
      if (expenseType === 'personal') {
        computedSplits = [{ user_id: uid, share_paise: amountPaise }];
      } else if (expenseType === 'iou') {
        const borrowerId = Number(body?.borrower_id);
        if (!borrowerId || borrowerId === paidBy) {
          return { status: 400, error: 'Payer and receiver must be two different people' };
        }
        computedSplits = [{ user_id: borrowerId, share_paise: amountPaise }];
      } else if (splitMode === 'equal') {
        const participantIds = Array.isArray(body?.participant_ids)
          ? Array.from(new Set(body.participant_ids.map(Number).filter(Boolean)))
          : [];
        if (participantIds.length === 0) {
          return { status: 400, error: 'Select at least one person to split with' };
        }
        computedSplits = splitEquallyPaise(amountPaise, participantIds, paidBy);
      } else if (splitMode === 'exact') {
        const rawSplits = Array.isArray(body?.splits) ? body.splits : [];
        computedSplits = rawSplits.map((s) => ({
          user_id: Number(s.user_id),
          share_paise:
            Number.isInteger(s.share_paise) && s.share_paise >= 0
              ? s.share_paise
              : Math.round(Number(s.share_rupees || 0) * 100),
        }));
        const sum = computedSplits.reduce((acc, s) => acc + s.share_paise, 0);
        if (sum !== amountPaise) {
          return {
            status: 400,
            error: `Split amounts (₹${(sum / 100).toFixed(2)}) must equal total bill (₹${(amountPaise / 100).toFixed(2)})`,
          };
        }
      } else if (splitMode === 'percent') {
        const rawSplits = Array.isArray(body?.splits) ? body.splits : [];
        computedSplits = splitByPercentPaise(
          amountPaise,
          rawSplits.map((s) => ({ user_id: Number(s.user_id), percent: Number(s.percent) }))
        );
      }
    } catch (err) {
      return { status: 400, error: err.message || 'Invalid split values' };
    }

    const finalPaidBy = expenseType === 'personal' ? uid : paidBy;
    const viewerInvolved =
      finalPaidBy === uid || computedSplits.some((s) => s.user_id === uid) || Boolean(groupId);
    if (!viewerInvolved) {
      return { status: 400, error: 'You must be involved in the expense or a group member' };
    }

    return {
      data: {
        title,
        amountPaise,
        category,
        expenseType,
        splitMode: expenseType === 'iou' ? 'iou' : splitMode,
        finalPaidBy,
        groupId,
        expenseDate,
        notes,
        computedSplits,
      },
    };
  }

  app.post(
    '/api/expenses',
    requireAuth,
    ah(async (req, res) => {
      const uid = req.user.id;
      const result = await buildValidatedExpense(uid, req.body);
      if (result.error) return res.status(result.status).json({ error: result.error });

      const {
        title,
        amountPaise,
        category,
        expenseType,
        splitMode,
        finalPaidBy,
        groupId,
        expenseDate,
        notes,
        computedSplits,
      } = result.data;

      const now = new Date().toISOString();
      const expenseId = await db.tx(async (tx) => {
        const info = await tx.run(
          `INSERT INTO expenses (title, amount_paise, category, expense_type, split_mode, paid_by, group_id, expense_date, notes, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            title,
            amountPaise,
            category,
            expenseType,
            splitMode,
            finalPaidBy,
            groupId,
            expenseDate,
            notes,
            uid,
            now,
          ]
        );
        const eid = info.lastInsertRowid;
        for (const sp of computedSplits) {
          await tx.run(
            `INSERT INTO expense_splits (expense_id, user_id, share_paise) VALUES (?, ?, ?)`,
            [eid, sp.user_id, sp.share_paise]
          );
        }
        return eid;
      });

      res.status(201).json({ id: expenseId });
    })
  );

  app.put(
    '/api/expenses/:id',
    requireAuth,
    ah(async (req, res) => {
      const uid = req.user.id;
      const expenseId = Number(req.params.id);
      const exp = await db.get(`SELECT * FROM expenses WHERE id = ?`, [expenseId]);
      if (!exp) return res.status(404).json({ error: 'Expense not found' });
      if (Number(exp.created_by) !== uid && Number(exp.paid_by) !== uid) {
        return res.status(403).json({ error: 'Only the creator or payer can edit this expense' });
      }

      const result = await buildValidatedExpense(uid, req.body);
      if (result.error) return res.status(result.status).json({ error: result.error });

      const {
        title,
        amountPaise,
        category,
        expenseType,
        splitMode,
        finalPaidBy,
        groupId,
        expenseDate,
        notes,
        computedSplits,
      } = result.data;

      await db.tx(async (tx) => {
        await tx.run(
          `UPDATE expenses
           SET title = ?, amount_paise = ?, category = ?, expense_type = ?, split_mode = ?, paid_by = ?, group_id = ?, expense_date = ?, notes = ?
           WHERE id = ?`,
          [
            title,
            amountPaise,
            category,
            expenseType,
            splitMode,
            finalPaidBy,
            groupId,
            expenseDate,
            notes,
            expenseId,
          ]
        );
        await tx.run(`DELETE FROM expense_splits WHERE expense_id = ?`, [expenseId]);
        for (const sp of computedSplits) {
          await tx.run(
            `INSERT INTO expense_splits (expense_id, user_id, share_paise) VALUES (?, ?, ?)`,
            [expenseId, sp.user_id, sp.share_paise]
          );
        }
      });

      res.json({ id: expenseId });
    })
  );

  app.delete(
    '/api/expenses/:id',
    requireAuth,
    ah(async (req, res) => {
      const expenseId = Number(req.params.id);
      const exp = await db.get(`SELECT * FROM expenses WHERE id = ?`, [expenseId]);
      if (!exp) return res.status(404).json({ error: 'Expense not found' });
      if (Number(exp.created_by) !== req.user.id && Number(exp.paid_by) !== req.user.id) {
        return res.status(403).json({ error: 'Only the creator or payer can delete this expense' });
      }
      await db.run(`DELETE FROM expenses WHERE id = ?`, [expenseId]);
      res.json({ ok: true });
    })
  );

  // ---------- SETTLEMENTS ----------
  app.post(
    '/api/settlements',
    requireAuth,
    ah(async (req, res) => {
      const uid = req.user.id;
      const fromUserId = Number(req.body?.from_user_id);
      const toUserId = Number(req.body?.to_user_id);
      const amountPaise = toPaise(req.body || {});
      const groupId = req.body?.group_id ? Number(req.body.group_id) : null;
      const method = String(req.body?.method || 'UPI').trim() || 'UPI';
      const note = String(req.body?.note || '').trim();
      const settledAt = req.body?.settled_at
        ? new Date(req.body.settled_at).toISOString()
        : new Date().toISOString();

      if (!fromUserId || !toUserId || fromUserId === toUserId) {
        return res.status(400).json({ error: 'Select two different people for settlement' });
      }
      if (amountPaise <= 0) return res.status(400).json({ error: 'Settlement amount must be > ₹0' });
      if (fromUserId !== uid && toUserId !== uid && !groupId) {
        return res
          .status(403)
          .json({ error: 'You can only record settlements involving yourself or your group' });
      }

      const toUser = await db.get(`SELECT id, is_guest FROM users WHERE id = ?`, [toUserId]);
      if (!toUser) return res.status(404).json({ error: 'Recipient user not found' });

      // If payer marks settled to a registered user, require receiver approval
      const status =
        fromUserId === uid && Number(toUser.is_guest) === 0 ? 'pending' : 'approved';

      const now = new Date().toISOString();
      const info = await db.run(
        `INSERT INTO settlements (from_user_id, to_user_id, amount_paise, group_id, method, note, status, settled_at, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [fromUserId, toUserId, amountPaise, groupId, method, note, status, settledAt, uid, now]
      );

      res.status(201).json({ id: info.lastInsertRowid, status });
    })
  );

  app.post(
    '/api/settlements/:id/approve',
    requireAuth,
    ah(async (req, res) => {
      const sid = Number(req.params.id);
      const st = await db.get(`SELECT * FROM settlements WHERE id = ?`, [sid]);
      if (!st) return res.status(404).json({ error: 'Settlement not found' });
      if (Number(st.to_user_id) !== req.user.id) {
        return res.status(403).json({ error: 'Only the receiver can approve this settlement' });
      }
      await db.run(`UPDATE settlements SET status = 'approved' WHERE id = ?`, [sid]);
      res.json({ ok: true, status: 'approved' });
    })
  );

  app.post(
    '/api/settlements/:id/reject',
    requireAuth,
    ah(async (req, res) => {
      const sid = Number(req.params.id);
      const st = await db.get(`SELECT * FROM settlements WHERE id = ?`, [sid]);
      if (!st) return res.status(404).json({ error: 'Settlement not found' });
      if (Number(st.to_user_id) !== req.user.id) {
        return res.status(403).json({ error: 'Only the receiver can decline this settlement' });
      }
      await db.run(`UPDATE settlements SET status = 'rejected' WHERE id = ?`, [sid]);
      res.json({ ok: true, status: 'rejected' });
    })
  );

  app.delete(
    '/api/settlements/:id',
    requireAuth,
    ah(async (req, res) => {
      const sid = Number(req.params.id);
      const st = await db.get(`SELECT * FROM settlements WHERE id = ?`, [sid]);
      if (!st) return res.status(404).json({ error: 'Settlement not found' });
      if (
        Number(st.created_by) !== req.user.id &&
        Number(st.from_user_id) !== req.user.id &&
        Number(st.to_user_id) !== req.user.id
      ) {
        return res.status(403).json({ error: 'Not allowed to delete this settlement' });
      }
      await db.run(`DELETE FROM settlements WHERE id = ?`, [sid]);
      res.json({ ok: true });
    })
  );

  // ---------- DASHBOARD & EXPORT ----------
  app.get(
    '/api/dashboard',
    requireAuth,
    ah(async (req, res) => {
      const uid = req.user.id;
      const { balances, expenses, splitsByExpense, settlements } = await computeViewerLedger(db, uid);

      let toReceivePaise = 0;
      let toPayPaise = 0;
      const pendingAlerts = [];
      const nowMs = Date.now();

      for (const [otherId, b] of balances.entries()) {
        if (b.netPaise > 0) toReceivePaise += b.netPaise;
        else if (b.netPaise < 0) toPayPaise += -b.netPaise;

        if (b.netPaise !== 0 && b.pendingSince) {
          const ageDays = Math.floor(
            (nowMs - new Date(b.pendingSince).getTime()) / (24 * 60 * 60 * 1000)
          );
          if (ageDays >= 2) {
            const u = await db.get(
              `SELECT id, name, username, avatar_color, upi_id FROM users WHERE id = ?`,
              [otherId]
            );
            if (u) {
              pendingAlerts.push({
                friend: { ...u, id: Number(u.id) },
                net_paise: b.netPaise,
                age_days: ageDays,
                pending_since: b.pendingSince,
              });
            }
          }
        }
      }

      pendingAlerts.sort((a, b) => b.age_days - a.age_days);

      const now = new Date();
      const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      let myMonthSpendPaise = 0;
      const categoryMap = new Map();

      for (const exp of expenses) {
        if (exp.expense_type === 'iou') continue;
        if (!exp.expense_date.startsWith(monthPrefix)) continue;
        const splits = splitsByExpense.get(Number(exp.id)) || [];
        const myShare = Number(splits.find((s) => Number(s.user_id) === uid)?.share_paise || 0);
        if (myShare > 0) {
          myMonthSpendPaise += myShare;
          categoryMap.set(exp.category, (categoryMap.get(exp.category) || 0) + myShare);
        }
      }

      const categoryBreakdown = Array.from(categoryMap.entries())
        .map(([category, amount_paise]) => ({ category, amount_paise }))
        .sort((a, b) => b.amount_paise - a.amount_paise);

      const allUsers = await db.all(`SELECT id, name, avatar_color FROM users`);
      const userLookup = new Map(allUsers.map((u) => [Number(u.id), { ...u, id: Number(u.id) }]));

      const recentActivity = [
        ...expenses.map((e) => {
          const eid = Number(e.id);
          const paidBy = Number(e.paid_by);
          const amt = Number(e.amount_paise);
          const splits = splitsByExpense.get(eid) || [];
          const myShare = Number(splits.find((s) => Number(s.user_id) === uid)?.share_paise || 0);
          let myImpactPaise = 0;
          if (e.expense_type !== 'personal') {
            myImpactPaise = paidBy === uid ? amt - myShare : -myShare;
          }
          return {
            kind: 'expense',
            id: eid,
            title: e.title,
            category: e.category,
            expense_type: e.expense_type,
            amount_paise: amt,
            my_share_paise: myShare,
            my_impact_paise: myImpactPaise,
            paid_by: userLookup.get(paidBy),
            date: e.expense_date,
          };
        }),
        ...settlements
          .filter((s) => !s.status || s.status === 'approved')
          .map((s) => {
            const fromId = Number(s.from_user_id);
            const amt = Number(s.amount_paise);
            return {
              kind: 'settlement',
              id: Number(s.id),
              title:
                fromId === uid ? `Settled with ${s.to_name}` : `${s.from_name} settled with you`,
              category: s.method,
              expense_type: 'settlement',
              amount_paise: amt,
              my_share_paise: 0,
              my_impact_paise: fromId === uid ? amt : -amt,
              paid_by: { id: fromId, name: s.from_name, avatar_color: s.from_color },
              date: s.settled_at,
            };
          }),
      ]
        .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
        .slice(0, 12);

      const pendingApprovals = settlements
        .filter((s) => Number(s.to_user_id) === uid && s.status === 'pending')
        .map((s) => ({
          id: Number(s.id),
          from_user: {
            id: Number(s.from_user_id),
            name: s.from_name,
            username: s.from_username,
            avatar_color: s.from_color,
          },
          amount_paise: Number(s.amount_paise),
          method: s.method,
          note: s.note || '',
          settled_at: s.settled_at,
        }))
        .sort((a, b) => b.settled_at.localeCompare(a.settled_at));

      res.json({
        to_receive_paise: toReceivePaise,
        to_pay_paise: toPayPaise,
        net_paise: toReceivePaise - toPayPaise,
        my_month_spend_paise: myMonthSpendPaise,
        month_label: now.toLocaleString('en-IN', { month: 'long', year: 'numeric' }),
        category_breakdown: categoryBreakdown,
        pending_alerts: pendingAlerts,
        pending_approvals: pendingApprovals,
        recent_activity: recentActivity,
      });
    })
  );

  app.get(
    '/api/export/csv',
    requireAuth,
    ah(async (req, res) => {
      const uid = req.user.id;
      const { expenses, splitsByExpense, settlements } = await computeViewerLedger(db, uid);
      const allUsers = await db.all(`SELECT id, name FROM users`);
      const userLookup = new Map(allUsers.map((u) => [Number(u.id), u.name]));

      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const rows = [
        [
          'Date',
          'Type',
          'Title',
          'Category/Method',
          'Paid By',
          'Total (INR)',
          'Your Share (INR)',
          'Notes',
        ]
          .map(esc)
          .join(','),
      ];

      for (const e of expenses) {
        const splits = splitsByExpense.get(Number(e.id)) || [];
        const myShare = Number(splits.find((s) => Number(s.user_id) === uid)?.share_paise || 0);
        rows.push(
          [
            e.expense_date.slice(0, 10),
            e.expense_type,
            e.title,
            e.category,
            userLookup.get(Number(e.paid_by)) || '',
            (Number(e.amount_paise) / 100).toFixed(2),
            (myShare / 100).toFixed(2),
            e.notes,
          ]
            .map(esc)
            .join(',')
        );
      }
      for (const s of settlements) {
        rows.push(
          [
            s.settled_at.slice(0, 10),
            'settlement',
            `${userLookup.get(Number(s.from_user_id))} -> ${userLookup.get(Number(s.to_user_id))}`,
            s.method,
            userLookup.get(Number(s.from_user_id)) || '',
            (Number(s.amount_paise) / 100).toFixed(2),
            '0.00',
            s.note,
          ]
            .map(esc)
            .join(',')
        );
      }

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="hisab-export.csv"');
      res.send(rows.join('\n'));
    })
  );

  // Error handler
  app.use((err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return { app, db };
}

async function startServer() {
  const { app, db } = await createApp();

  if (IS_PROD) {
    const distDir = path.join(__dirname, '..', 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Hisab ₹ server running at http://localhost:${PORT} (${db.isRemote ? 'Turso Cloud DB' : 'Local SQLite'})`
    );
    const nets = os.networkInterfaces();
    for (const iface of Object.values(nets)) {
      for (const addr of iface || []) {
        if (addr.family === 'IPv4' && !addr.internal) {
          console.log(`Mobile / LAN URL: http://${addr.address}:${PORT}`);
        }
      }
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  startServer();
}
