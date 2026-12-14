import crypto from 'node:crypto';

const SESSION_COOKIE = 'hisab_session';
const SESSION_DAYS = 30;

const AVATAR_COLORS = [
  '#0f766e',
  '#0369a1',
  '#4338ca',
  '#7c3aed',
  '#be185d',
  '#b45309',
  '#15803d',
  '#b91c1c',
];

export function pickAvatarColor(seedText = '') {
  let hash = 0;
  for (let i = 0; i < seedText.length; i += 1) {
    hash = (hash * 31 + seedText.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, hex] = storedHash.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(hex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export async function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await db.run(
    `INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
    [token, userId, now.toISOString(), expires.toISOString()]
  );
  return { token, expires };
}

export function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function setSessionCookie(res, token, expires) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${expires.toUTCString()}`
  );
}

export function clearSessionCookie(res) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
  );
}

export function getAuthMiddleware(db) {
  return async (req, res, next) => {
    try {
      const cookies = parseCookies(req.headers.cookie || '');
      const token = cookies[SESSION_COOKIE];
      if (!token) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      const row = await db.get(
        `SELECT s.token, s.expires_at, u.id, u.name, u.username, u.upi_id, u.avatar_color, u.is_guest
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token = ?`,
        [token]
      );

      if (!row || new Date(row.expires_at) <= new Date()) {
        if (row) await db.run(`DELETE FROM sessions WHERE token = ?`, [token]);
        clearSessionCookie(res);
        return res.status(401).json({ error: 'Session expired. Please sign in again.' });
      }

      req.user = {
        id: Number(row.id),
        name: row.name,
        username: row.username,
        upi_id: row.upi_id || '',
        avatar_color: row.avatar_color,
      };
      req.sessionToken = token;
      next();
    } catch (err) {
      next(err);
    }
  };
}
