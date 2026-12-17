import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDb } from './db.js';
import { createApp } from './index.js';

const tmpDbPath = path.join(os.tmpdir(), `hisab-api-test-${Date.now()}.sqlite`);
const customDb = createDb({ url: `file:${tmpDbPath}` });

const { app, db } = await createApp(customDb);
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const { port } = server.address();
const BASE = `http://127.0.0.1:${port}`;

async function apiFetch(pathname, { method = 'GET', body, cookie = '' } = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  const nextCookie = setCookie ? setCookie.split(';')[0] : cookie;
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json, cookie: nextCookie };
}

try {
  const regAlice = await apiFetch('/api/auth/register', {
    method: 'POST',
    body: { name: 'Alice', username: 'alice_t', password: 'password1', upi_id: 'alice@upi' },
  });
  assert.equal(regAlice.status, 201);
  const aliceCookie = regAlice.cookie;
  const aliceId = regAlice.json.user.id;

  const regBob = await apiFetch('/api/auth/register', {
    method: 'POST',
    body: { name: 'Bob', username: 'bob_t', password: 'password1', upi_id: 'bob@upi' },
  });
  assert.equal(regBob.status, 201);
  const bobCookie = regBob.cookie;
  const bobId = regBob.json.user.id;

  const addF = await apiFetch('/api/friends/add-registered', {
    method: 'POST',
    cookie: aliceCookie,
    body: { username: 'bob_t' },
  });
  assert.equal(addF.status, 201);

  const grp = await apiFetch('/api/groups', {
    method: 'POST',
    cookie: aliceCookie,
    body: { name: 'Goa Trip', member_ids: [] },
  });
  assert.equal(grp.status, 201);
  const inviteCode = grp.json.group.invite_code;
  const groupId = grp.json.group.id;

  const join = await apiFetch('/api/groups/join', {
    method: 'POST',
    cookie: bobCookie,
    body: { invite_code: inviteCode },
  });
  assert.equal(join.status, 200);

  const exp1 = await apiFetch('/api/expenses', {
    method: 'POST',
    cookie: aliceCookie,
    body: {
      title: 'Beach Shack Dinner',
      amount_rupees: 1000,
      category: 'Food & Drinks',
      expense_type: 'shared',
      split_mode: 'equal',
      paid_by: aliceId,
      group_id: groupId,
      participant_ids: [aliceId, bobId],
    },
  });
  assert.equal(exp1.status, 201);

  const expPersonal = await apiFetch('/api/expenses', {
    method: 'POST',
    cookie: aliceCookie,
    body: {
      title: 'Sunscreen',
      amount_rupees: 300,
      category: 'Shopping',
      expense_type: 'personal',
      paid_by: aliceId,
    },
  });
  assert.equal(expPersonal.status, 201);

  const aliceDash = await apiFetch('/api/dashboard', { cookie: aliceCookie });
  assert.equal(aliceDash.json.to_receive_paise, 50000);
  assert.equal(aliceDash.json.to_pay_paise, 0);
  assert.equal(aliceDash.json.my_month_spend_paise, 80000);

  const bobDash = await apiFetch('/api/dashboard', { cookie: bobCookie });
  assert.equal(bobDash.json.to_receive_paise, 0);
  assert.equal(bobDash.json.to_pay_paise, 50000);
  assert.equal(bobDash.json.my_month_spend_paise, 50000);

  // Edit the shared dinner from ₹1,000 to ₹1,200 (₹600 each)
  const editExp = await apiFetch(`/api/expenses/${exp1.json.id}`, {
    method: 'PUT',
    cookie: aliceCookie,
    body: {
      title: 'Beach Shack Dinner (Updated)',
      amount_rupees: 1200,
      category: 'Food & Drinks',
      expense_type: 'shared',
      split_mode: 'equal',
      paid_by: aliceId,
      group_id: groupId,
      participant_ids: [aliceId, bobId],
    },
  });
  assert.equal(editExp.status, 200);

  const aliceAfterEdit = await apiFetch('/api/dashboard', { cookie: aliceCookie });
  assert.equal(aliceAfterEdit.json.to_receive_paise, 60000);
  assert.equal(aliceAfterEdit.json.my_month_spend_paise, 90000); // ₹600 share + ₹300 personal

  const bobAfterEdit = await apiFetch('/api/dashboard', { cookie: bobCookie });
  assert.equal(bobAfterEdit.json.to_pay_paise, 60000);

  // Bob (payer) settles ₹600 with Alice -> should be pending until Alice approves
  const settle = await apiFetch('/api/settlements', {
    method: 'POST',
    cookie: bobCookie,
    body: {
      from_user_id: bobId,
      to_user_id: aliceId,
      amount_rupees: 600,
      group_id: groupId,
      method: 'UPI',
    },
  });
  assert.equal(settle.status, 201);
  assert.equal(settle.json.status, 'pending');

  // Balance should still be ₹600 until Alice approves, and Alice sees 1 pending approval
  const alicePending = await apiFetch('/api/dashboard', { cookie: aliceCookie });
  assert.equal(alicePending.json.to_receive_paise, 60000);
  assert.equal(alicePending.json.pending_approvals.length, 1);

  // Alice (receiver) approves receipt
  const approve = await apiFetch(`/api/settlements/${settle.json.id}/approve`, {
    method: 'POST',
    cookie: aliceCookie,
  });
  assert.equal(approve.status, 200);

  const aliceAfter = await apiFetch('/api/dashboard', { cookie: aliceCookie });
  assert.equal(aliceAfter.json.to_receive_paise, 0);
  assert.equal(aliceAfter.json.net_paise, 0);
  assert.equal(aliceAfter.json.pending_approvals.length, 0);

  const csvRes = await apiFetch('/api/export/csv', { cookie: aliceCookie });
  assert.equal(csvRes.status, 200);
  assert.ok(csvRes.json.includes('Beach Shack Dinner'));

  console.log('ALL MULTI-USER API TESTS PASSED');
} finally {
  server.close();
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      if (fs.existsSync(tmpDbPath + suffix)) fs.unlinkSync(tmpDbPath + suffix);
    } catch {
      // Windows async file handle release
    }
  }
}
