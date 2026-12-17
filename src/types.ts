export interface User {
  id: number;
  name: string;
  username: string | null;
  upi_id?: string;
  avatar_color: string;
  is_guest?: number;
}

export interface Friend extends User {
  net_paise: number; // >0 friend owes you, <0 you owe friend
  pending_since: string | null;
  last_activity: string | null;
}

export interface ExpenseSplit {
  id: number;
  expense_id: number;
  user_id: number;
  share_paise: number;
  name: string;
  username?: string | null;
  avatar_color: string;
}

export interface Expense {
  id: number;
  title: string;
  amount_paise: number;
  category: string;
  expense_type: 'personal' | 'shared' | 'iou';
  split_mode: 'equal' | 'exact' | 'percent' | 'iou';
  paid_by: number;
  paid_by_user?: User | null;
  group_id: number | null;
  group?: { id: number; name: string } | null;
  expense_date: string;
  notes: string;
  my_share_paise: number;
  splits: ExpenseSplit[];
  can_delete: boolean;
}

export interface GroupSummary {
  id: number;
  name: string;
  description: string;
  invite_code: string;
  created_by: number;
  member_count: number;
  total_spend_paise: number;
  my_net_paise: number;
  members: Array<User & { net_paise: number }>;
}

export interface GroupDetail {
  group: {
    id: number;
    name: string;
    description: string;
    invite_code: string;
    created_by: number;
  };
  members: Array<User & { net_paise: number }>;
  simplifiedTransfers: Array<{
    from: User;
    to: User;
    amount_paise: number;
  }>;
  totalGroupSpendPaise: number;
  expenses: Array<Expense & { paid_by_name: string; paid_by_color: string }>;
  settlements: Array<{
    id: number;
    from_user_id: number;
    to_user_id: number;
    from_name: string;
    to_name: string;
    amount_paise: number;
    method: string;
    note: string;
    settled_at: string;
  }>;
}

export interface PendingApproval {
  id: number;
  from_user: User;
  amount_paise: number;
  method: string;
  note: string;
  settled_at: string;
}

export interface DashboardData {
  to_receive_paise: number;
  to_pay_paise: number;
  net_paise: number;
  my_month_spend_paise: number;
  month_label: string;
  category_breakdown: Array<{ category: string; amount_paise: number }>;
  pending_alerts: Array<{
    friend: User;
    net_paise: number;
    age_days: number;
    pending_since: string;
  }>;
  pending_approvals: PendingApproval[];
  recent_activity: Array<{
    kind: 'expense' | 'settlement';
    id: number;
    title: string;
    category: string;
    expense_type: string;
    amount_paise: number;
    my_share_paise: number;
    my_impact_paise: number;
    paid_by?: User;
    date: string;
  }>;
}

export interface FriendLedgerItem {
  kind: 'expense' | 'settlement';
  id: number;
  title: string;
  category?: string;
  method?: string;
  status?: 'pending' | 'approved' | 'rejected';
  from_user_id?: number;
  to_user_id?: number;
  expense_type?: string;
  total_amount_paise: number;
  impact_paise: number;
  paid_by?: { id: number; name: string };
  group?: { id: number; name: string } | null;
  notes: string;
  date: string;
  can_delete: boolean;
}

export interface FriendLedger {
  friend: User;
  net_paise: number;
  pending_since: string | null;
  items: FriendLedgerItem[];
}

export interface PendingUpiPayment {
  friend: User;
  amount_rupees: number;
  group_id?: number | null;
  note?: string;
}
