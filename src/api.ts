import type {
  DashboardData,
  Expense,
  Friend,
  FriendLedger,
  GroupDetail,
  GroupSummary,
  User,
} from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  networkInfo: () => request<{ port: number; urls: string[] }>('/api/network-info'),
  me: () => request<{ user: User }>('/api/auth/me'),
  register: (payload: { name: string; username: string; password: string; upi_id?: string }) =>
    request<{ user: User }>('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload: { username: string; password: string }) =>
    request<{ user: User }>('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  updateProfile: (payload: { name: string; upi_id: string }) =>
    request<{ user: User }>('/api/auth/profile', { method: 'PATCH', body: JSON.stringify(payload) }),

  dashboard: () => request<DashboardData>('/api/dashboard'),
  friends: () => request<{ friends: Friend[] }>('/api/friends'),
  addRegisteredFriend: (username: string) =>
    request<{ friend: Friend }>('/api/friends/add-registered', {
      method: 'POST',
      body: JSON.stringify({ username }),
    }),
  addGuestFriend: (payload: { name: string; upi_id?: string }) =>
    request<{ friend: Friend }>('/api/friends/add-guest', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  removeFriend: (friendId: number) =>
    request<{ ok: boolean }>(`/api/friends/${friendId}`, { method: 'DELETE' }),
  friendLedger: (friendId: number) => request<FriendLedger>(`/api/friends/${friendId}/ledger`),

  groups: () => request<{ groups: GroupSummary[] }>('/api/groups'),
  createGroup: (payload: { name: string; description?: string; member_ids: number[] }) =>
    request<{ group: GroupSummary }>('/api/groups', { method: 'POST', body: JSON.stringify(payload) }),
  joinGroup: (invite_code: string) =>
    request<{ group: GroupSummary }>('/api/groups/join', {
      method: 'POST',
      body: JSON.stringify({ invite_code }),
    }),
  groupDetail: (groupId: number) => request<GroupDetail>(`/api/groups/${groupId}`),
  addGroupMember: (groupId: number, user_id: number) =>
    request<{ ok: boolean }>(`/api/groups/${groupId}/members`, {
      method: 'POST',
      body: JSON.stringify({ user_id }),
    }),

  expenses: (params?: { type?: string; category?: string; friend_id?: number; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.type) qs.set('type', params.type);
    if (params?.category) qs.set('category', params.category);
    if (params?.friend_id) qs.set('friend_id', String(params.friend_id));
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ expenses: Expense[] }>(`/api/expenses${suffix}`);
  },
  createExpense: (payload: Record<string, unknown>) =>
    request<{ id: number }>('/api/expenses', { method: 'POST', body: JSON.stringify(payload) }),
  updateExpense: (id: number, payload: Record<string, unknown>) =>
    request<{ id: number }>(`/api/expenses/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteExpense: (id: number) =>
    request<{ ok: boolean }>(`/api/expenses/${id}`, { method: 'DELETE' }),

  createSettlement: (payload: {
    from_user_id: number;
    to_user_id: number;
    amount_rupees: number;
    group_id?: number | null;
    method?: string;
    note?: string;
    settled_at?: string;
  }) =>
    request<{ id: number; status: 'pending' | 'approved' }>('/api/settlements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  approveSettlement: (id: number) =>
    request<{ ok: boolean; status: string }>(`/api/settlements/${id}/approve`, { method: 'POST' }),
  rejectSettlement: (id: number) =>
    request<{ ok: boolean; status: string }>(`/api/settlements/${id}/reject`, { method: 'POST' }),
  deleteSettlement: (id: number) =>
    request<{ ok: boolean }>(`/api/settlements/${id}`, { method: 'DELETE' }),
};
