import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  Download,
  IndianRupee,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
  UsersRound,
  Wallet,
  History,
} from 'lucide-react';
import { api } from './api';
import type { DashboardData, Expense, Friend, GroupSummary, PendingUpiPayment, User } from './types';
import { EXPENSE_CATEGORIES, daysPending, formatRelativeDate, formatRupees } from './utils/format';
import { AuthScreen } from './components/AuthScreen';
import { Avatar } from './components/Avatar';
import { AddExpenseModal } from './components/AddExpenseModal';
import { SettleModal } from './components/SettleModal';
import { FriendLedgerDrawer } from './components/FriendLedgerDrawer';
import { GroupDetailModal } from './components/GroupDetailModal';
import { MobileInstallModal, type BeforeInstallPromptEvent } from './components/MobileInstallModal';
import { UpiConfirmModal } from './components/UpiConfirmModal';

const PENDING_UPI_KEY = 'hisab_pending_upi';

type Tab = 'dashboard' | 'friends' | 'groups' | 'activity';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [tab, setTab] = useState<Tab>('dashboard');
  const [mobileDashTab, setMobileDashTab] = useState<'ledger' | 'recent' | 'spending'>('ledger');
  const [mobileFriendForm, setMobileFriendForm] = useState<'none' | 'reg' | 'guest'>('none');
  const [mobileGroupForm, setMobileGroupForm] = useState<'none' | 'create' | 'join'>('none');

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [syncing, setSyncing] = useState(false);

  // Modals & Drawers
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [addDefaultGroupId, setAddDefaultGroupId] = useState<number | null>(null);
  const [activeFriendId, setActiveFriendId] = useState<number | null>(null);
  const [activeGroupId, setActiveGroupId] = useState<number | null>(null);
  const [settleTarget, setSettleTarget] = useState<{ friend: User; netPaise: number } | null>(null);
  const [confirmUpiPending, setConfirmUpiPending] = useState<PendingUpiPayment | null>(null);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showMobileModal, setShowMobileModal] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  // Friends forms
  const [regUsername, setRegUsername] = useState('');
  const [guestName, setGuestName] = useState('');
  const [friendMsg, setFriendMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Groups forms
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupMembers, setNewGroupMembers] = useState<number[]>([]);
  const [joinCode, setJoinCode] = useState('');
  const [groupMsg, setGroupMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Activity filters
  const [searchQ, setSearchQ] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  // Profile form
  const [profileName, setProfileName] = useState('');
  const [profileUpi, setProfileUpi] = useState('');

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const checkPendingUpiReturn = useCallback(() => {
    try {
      const raw = sessionStorage.getItem(PENDING_UPI_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as PendingUpiPayment & { launchedAt?: number };
      if (parsed?.friend?.id && parsed.amount_rupees > 0) {
        setConfirmUpiPending(parsed);
      }
    } catch {
      sessionStorage.removeItem(PENDING_UPI_KEY);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setSyncing(true);
    try {
      const [d, f, g, e] = await Promise.all([
        api.dashboard(),
        api.friends(),
        api.groups(),
        api.expenses({ type: typeFilter, category: categoryFilter, q: searchQ }),
      ]);
      setDashboard(d);
      setFriends(f.friends);
      setGroups(g.groups);
      setExpenses(e.expenses);
    } finally {
      setSyncing(false);
    }
  }, [typeFilter, categoryFilter, searchQ]);

  useEffect(() => {
    checkPendingUpiReturn();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkPendingUpiReturn();
        if (user) loadAll();
      }
    };
    const onFocus = () => {
      checkPendingUpiReturn();
      if (user) loadAll();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, [checkPendingUpiReturn, user, loadAll]);

  function handleUpiLaunched(pending: PendingUpiPayment) {
    try {
      sessionStorage.setItem(
        PENDING_UPI_KEY,
        JSON.stringify({ ...pending, launchedAt: Date.now() })
      );
    } catch {
      // Ignore storage errors
    }
    setTimeout(() => {
      if (document.visibilityState === 'visible') {
        checkPendingUpiReturn();
      }
    }, 900);
  }

  useEffect(() => {
    api
      .me()
      .then((res) => {
        setUser(res.user);
        setProfileName(res.user.name);
        setProfileUpi(res.user.upi_id || '');
      })
      .catch(() => setUser(null))
      .finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (!user) return;
    loadAll();
  }, [user, loadAll]);

  // Multi-user auto-refresh every 15s
  useEffect(() => {
    if (!user) return;
    const timer = setInterval(() => {
      loadAll();
    }, 15000);
    return () => clearInterval(timer);
  }, [user, loadAll]);

  async function handleLogout() {
    await api.logout();
    setUser(null);
    setDashboard(null);
    setFriends([]);
    setGroups([]);
    setExpenses([]);
  }

  async function handleAddRegisteredFriend(e: React.FormEvent) {
    e.preventDefault();
    setFriendMsg(null);
    try {
      const res = await api.addRegisteredFriend(regUsername);
      setRegUsername('');
      setFriendMsg({ type: 'ok', text: `Connected with ${res.friend.name} (@${res.friend.username})!` });
      loadAll();
    } catch (err) {
      setFriendMsg({ type: 'err', text: err instanceof Error ? err.message : 'Could not add friend' });
    }
  }

  async function handleAddGuestFriend(e: React.FormEvent) {
    e.preventDefault();
    setFriendMsg(null);
    try {
      const res = await api.addGuestFriend({ name: guestName });
      setGuestName('');
      setFriendMsg({ type: 'ok', text: `Added guest friend ${res.friend.name}` });
      loadAll();
    } catch (err) {
      setFriendMsg({ type: 'err', text: err instanceof Error ? err.message : 'Could not add guest' });
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    setGroupMsg(null);
    try {
      const res = await api.createGroup({
        name: newGroupName,
        description: newGroupDesc,
        member_ids: newGroupMembers,
      });
      setNewGroupName('');
      setNewGroupDesc('');
      setNewGroupMembers([]);
      setGroupMsg({
        type: 'ok',
        text: `Group "${res.group.name}" created! Invite Code: ${res.group.invite_code}`,
      });
      loadAll();
    } catch (err) {
      setGroupMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create group' });
    }
  }

  async function handleJoinGroup(e: React.FormEvent) {
    e.preventDefault();
    setGroupMsg(null);
    try {
      const res = await api.joinGroup(joinCode);
      setJoinCode('');
      setGroupMsg({ type: 'ok', text: `Joined "${res.group.name}"!` });
      loadAll();
    } catch (err) {
      setGroupMsg({ type: 'err', text: err instanceof Error ? err.message : 'Invalid invite code' });
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    const res = await api.updateProfile({ name: profileName, upi_id: profileUpi });
    setUser(res.user);
    setShowProfileModal(false);
  }

  async function handleDeleteExpense(id: number) {
    if (!confirm('Delete this expense? Everyone’s balances will adjust automatically.')) return;
    await api.deleteExpense(id);
    loadAll();
  }

  async function handleApproveSettlement(id: number) {
    await api.approveSettlement(id);
    loadAll();
  }

  async function handleRejectSettlement(id: number) {
    await api.rejectSettlement(id);
    loadAll();
  }

  async function handleRemoveFriend(f: Friend) {
    if (f.net_paise !== 0) {
      setFriendMsg({
        type: 'err',
        text: `Settle your balance with ${f.name} before removing them.`,
      });
      return;
    }
    if (!confirm(`Remove ${f.name} from your friends list?`)) return;
    setFriendMsg(null);
    try {
      await api.removeFriend(f.id);
      setFriendMsg({ type: 'ok', text: `Removed ${f.name} from friends.` });
      loadAll();
    } catch (err) {
      setFriendMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not remove friend',
      });
    }
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Loading Hisab ₹...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onSuccess={(u) => {
          setUser(u);
          setProfileName(u.name);
          setProfileUpi(u.upi_id || '');
        }}
      />
    );
  }

  const friendsWhoOweMe = friends.filter((f) => f.net_paise > 0);
  const friendsIOwe = friends.filter((f) => f.net_paise < 0);

  return (
    <div className="h-[100dvh] md:min-h-screen md:h-auto w-full max-w-full overflow-hidden md:overflow-visible flex flex-col md:flex-row bg-aurora-mesh">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col glass-bar border-r p-4 justify-between shrink-0">
        <div>
          <div className="flex items-center gap-2.5 px-2 py-2 mb-6">
            <div className="h-9 w-9 rounded-xl bg-teal-700 text-white flex items-center justify-center font-bold">
              <IndianRupee className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-slate-900 leading-tight">Hisab ₹</h1>
              <p className="text-[11px] text-slate-500">Expenses & Splits</p>
            </div>
          </div>

          <button
            onClick={() => {
              setAddDefaultGroupId(null);
              setShowAddModal(true);
            }}
            className="w-full flex items-center justify-center gap-2 bg-teal-700 hover:bg-teal-800 text-white font-semibold py-2.5 px-4 rounded-xl text-sm shadow-xs mb-6 cursor-pointer transition"
          >
            <Plus className="w-4 h-4" />
            Add Expense / IOU
          </button>

          <nav className="space-y-1">
            {(
              [
                { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
                { id: 'friends', label: 'Friends & Ledger', icon: Users },
                { id: 'groups', label: 'Groups & Trips', icon: UsersRound },
                { id: 'activity', label: 'History & Analytics', icon: History },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                    active
                      ? 'bg-teal-50 text-teal-800 font-semibold'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-slate-200 pt-4 space-y-2">
          <div className="flex items-center gap-2.5 px-2">
            <Avatar name={user.name} color={user.avatar_color} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 truncate">{user.name}</p>
              <p className="text-xs text-slate-500 truncate">@{user.username}</p>
            </div>
            <button
              onClick={() => setShowProfileModal(true)}
              title="Profile & UPI settings"
              className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
          <button
            onClick={() => setShowMobileModal(true)}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-teal-700 hover:bg-teal-50 cursor-pointer transition"
          >
            <Smartphone className="w-4 h-4" />
            Install on Android / iOS
          </button>
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700 cursor-pointer transition"
          >
            <LogOut className="w-4 h-4" />
            Switch Account / Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden md:overflow-visible">
        {/* Top Mobile/Desktop Bar */}
        <header className="bg-transparent md:glass-bar md:border-b px-4 sm:px-6 pt-3 pb-1.5 sm:py-3 pt-safe flex items-center justify-between shrink-0 z-20">
          <div className="flex items-center gap-2 md:hidden min-w-0">
            <span className="font-extrabold text-xl tracking-tight text-slate-900 truncate">
              Hisab ₹
            </span>
          </div>
          <h2 className="hidden md:block font-bold text-slate-900 capitalize">
            {tab === 'dashboard'
              ? 'Overview & Give/Take'
              : tab === 'friends'
                ? 'Friends & Individual Ledgers'
                : tab === 'groups'
                  ? 'Groups & Trips'
                  : 'All Transactions & Spending'}
          </h2>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={loadAll}
              title="Sync latest multi-user updates"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-card text-xs font-semibold text-slate-700 hover:bg-white/80 cursor-pointer transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin text-teal-700' : ''}`} />
              <span>Sync</span>
            </button>
            <button
              onClick={() => setShowAccountMenu(true)}
              className="md:hidden rounded-full cursor-pointer ring-2 ring-white/80 shadow-xs hover:ring-teal-200 transition"
              title="Account & Mobile Settings"
              aria-label="Account & Mobile Settings"
            >
              <Avatar name={user.name} color={user.avatar_color} size="sm" />
            </button>
          </div>
        </header>

        <main className="flex-1 min-h-0 flex flex-col overflow-hidden md:overflow-visible px-4 pb-2 pt-2 sm:p-6 max-w-6xl w-full mx-auto gap-3 md:gap-6">
          {/* ---------------- DASHBOARD TAB ---------------- */}
          {tab === 'dashboard' && dashboard && (
            <>
              {/* Mobile Fit-to-Screen Dashboard (floating glass cards over aurora mesh) */}
              <div className="md:hidden flex-1 min-h-0 flex flex-col gap-3">
                {/* Hero Balance Card */}
                <div className="glass-card rounded-3xl p-4 shrink-0 space-y-3">
                  <div>
                    <p className="text-xs font-medium text-slate-600 flex items-center gap-1.5 mb-0.5">
                      <Wallet className="w-3.5 h-3.5 text-slate-500" />
                      <span>Net Balance</span>
                    </p>
                    <div className="flex items-center gap-2">
                      <p
                        className={`text-3xl font-extrabold tracking-tight truncate ${
                          dashboard.net_paise >= 0 ? 'text-teal-800' : 'text-rose-600'
                        }`}
                      >
                        {formatRupees(dashboard.net_paise, true)}
                      </p>
                      <span
                        className={`text-xs ${
                          dashboard.net_paise >= 0 ? 'text-emerald-600' : 'text-rose-500'
                        }`}
                      >
                        {dashboard.net_paise >= 0 ? '▲' : '▼'}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-slate-600 mt-1">
                      {dashboard.month_label.split(' ')[0]} Spend{' '}
                      <span className="font-bold text-slate-900">
                        {formatRupees(dashboard.my_month_spend_paise)}
                      </span>
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="flex items-center justify-center gap-1.5 bg-emerald-500/12 border border-emerald-500/20 rounded-xl px-2.5 py-2">
                      <span className="h-4 w-4 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                        <ArrowUpRight className="w-2.5 h-2.5" />
                      </span>
                      <span className="text-xs font-bold text-emerald-800 truncate">
                        To Get {formatRupees(dashboard.to_receive_paise)}
                      </span>
                    </div>
                    <div className="flex items-center justify-center gap-1.5 bg-rose-500/12 border border-rose-500/20 rounded-xl px-2.5 py-2">
                      <span className="h-4 w-4 rounded-full bg-rose-500 text-white flex items-center justify-center shrink-0">
                        <ArrowDownLeft className="w-2.5 h-2.5" />
                      </span>
                      <span className="text-xs font-bold text-rose-700 truncate">
                        To Pay {formatRupees(dashboard.to_pay_paise)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Pending Settlement Approvals (Mobile) */}
                {dashboard.pending_approvals && dashboard.pending_approvals.length > 0 && (
                  <div className="glass-card rounded-2xl p-3 border-amber-300/80 bg-amber-50/75 shrink-0 space-y-2">
                    <p className="text-[11px] font-bold text-amber-900 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-amber-700" />
                      <span>Confirm Payments Received ({dashboard.pending_approvals.length})</span>
                    </p>
                    <div className="space-y-1.5 max-h-28 overflow-y-auto">
                      {dashboard.pending_approvals.map((pa) => (
                        <div
                          key={pa.id}
                          className="flex items-center justify-between gap-2 bg-white/80 rounded-xl px-2.5 py-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {pa.from_user.name} paid {formatRupees(pa.amount_paise)}
                            </p>
                            <p className="text-[10px] text-slate-500 truncate">
                              via {pa.method}
                              {pa.note ? ` • ${pa.note}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() => handleApproveSettlement(pa.id)}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold px-2.5 py-1 rounded-lg cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => handleRejectSettlement(pa.id)}
                              className="bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold px-2 py-1 rounded-lg cursor-pointer"
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Floating Segmented Tab Pill */}
                <div className="grid grid-cols-3 glass-card p-1 rounded-full shrink-0">
                  {(
                    [
                      { id: 'ledger', label: 'Give & Take' },
                      { id: 'recent', label: 'Recent' },
                      { id: 'spending', label: 'Spending' },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      onClick={() => setMobileDashTab(st.id)}
                      className={`py-1.5 text-xs font-semibold rounded-full transition cursor-pointer ${
                        mobileDashTab === st.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                {/* Floating Individual Cards List */}
                <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-0.5">
                  {mobileDashTab === 'ledger' && (
                    <>
                      {friendsWhoOweMe.length === 0 && friendsIOwe.length === 0 ? (
                        <div className="glass-card rounded-2xl p-6 text-center">
                          <p className="text-xs font-medium text-slate-600">
                            All settled up with friends!
                          </p>
                          <p className="text-[11px] text-slate-400 mt-1">
                            Tap the + button below to split a bill or log an IOU.
                          </p>
                        </div>
                      ) : (
                        <>
                          {friendsWhoOweMe.map((f) => {
                            const age = daysPending(f.pending_since);
                            return (
                              <div
                                key={f.id}
                                className="glass-card rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2"
                              >
                                <button
                                  onClick={() => setActiveFriendId(f.id)}
                                  className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer"
                                >
                                  <Avatar name={f.name} color={f.avatar_color} size="md" />
                                  <div className="min-w-0">
                                    <p className="text-sm font-bold text-slate-900 truncate">
                                      {f.name}
                                    </p>
                                    <p className="text-xs text-emerald-700 font-medium">
                                      Owes you {formatRupees(f.net_paise)}
                                      {age >= 2 && (
                                        <span className="text-slate-500 font-normal"> ({age}d)</span>
                                      )}
                                    </p>
                                  </div>
                                </button>
                                <button
                                  onClick={() => setSettleTarget({ friend: f, netPaise: f.net_paise })}
                                  className="text-xs font-semibold bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/20 text-emerald-800 px-3.5 py-1.5 rounded-full shrink-0 cursor-pointer"
                                >
                                  Settle
                                </button>
                              </div>
                            );
                          })}
                          {friendsIOwe.map((f) => {
                            const age = daysPending(f.pending_since);
                            return (
                              <div
                                key={f.id}
                                className="glass-card rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2"
                              >
                                <button
                                  onClick={() => setActiveFriendId(f.id)}
                                  className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer"
                                >
                                  <Avatar name={f.name} color={f.avatar_color} size="md" />
                                  <div className="min-w-0">
                                    <p className="text-sm font-bold text-slate-900 truncate">
                                      {f.name}
                                      {age >= 2 && (
                                        <span className="text-xs font-medium text-slate-500">
                                          {' '}({age}d)
                                        </span>
                                      )}
                                    </p>
                                    <p className="text-xs text-rose-600 font-medium">
                                      You owe {formatRupees(-f.net_paise)}
                                    </p>
                                  </div>
                                </button>
                                <button
                                  onClick={() => setSettleTarget({ friend: f, netPaise: f.net_paise })}
                                  className="text-xs font-semibold bg-rose-500/12 hover:bg-rose-500/20 border border-rose-500/20 text-rose-700 px-4 py-1.5 rounded-full shrink-0 cursor-pointer"
                                >
                                  Pay
                                </button>
                              </div>
                            );
                          })}
                        </>
                      )}
                    </>
                  )}

                  {mobileDashTab === 'recent' && (
                    <>
                      {dashboard.recent_activity.length === 0 ? (
                        <div className="glass-card rounded-2xl p-6 text-center text-xs text-slate-500">
                          No activity yet. Tap + below to log an expense.
                        </div>
                      ) : (
                        dashboard.recent_activity.slice(0, 8).map((act) => (
                          <div
                            key={`${act.kind}-${act.id}`}
                            className="glass-card rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 truncate">
                                {act.title}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {formatRelativeDate(act.date)} •{' '}
                                {act.kind === 'expense' && act.paid_by
                                  ? act.paid_by.id === user.id
                                    ? 'You paid'
                                    : `${act.paid_by.name.split(' ')[0]} paid`
                                  : act.category}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="text-xs font-bold text-slate-900">
                                {formatRupees(act.amount_paise)}
                              </p>
                              {act.my_impact_paise !== 0 && act.kind === 'expense' && (
                                <p
                                  className={`text-[10px] font-semibold ${
                                    act.my_impact_paise > 0 ? 'text-emerald-600' : 'text-rose-600'
                                  }`}
                                >
                                  {act.my_impact_paise > 0
                                    ? `+${formatRupees(act.my_impact_paise)}`
                                    : `-${formatRupees(-act.my_impact_paise)}`}
                                </p>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </>
                  )}

                  {mobileDashTab === 'spending' && (
                    <div className="glass-card rounded-2xl p-4">
                      {dashboard.category_breakdown.length === 0 ? (
                        <p className="text-xs text-slate-500 py-4 text-center">
                          No personal spending this month yet.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {dashboard.category_breakdown.map((cat) => {
                            const pct =
                              dashboard.my_month_spend_paise > 0
                                ? Math.round(
                                    (cat.amount_paise / dashboard.my_month_spend_paise) * 100
                                  )
                                : 0;
                            return (
                              <div key={cat.category}>
                                <div className="flex justify-between text-xs mb-1">
                                  <span className="font-medium text-slate-700">{cat.category}</span>
                                  <span className="font-bold text-slate-900">
                                    {formatRupees(cat.amount_paise)} ({pct}%)
                                  </span>
                                </div>
                                <div className="h-2 bg-white/60 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-teal-600 rounded-full"
                                    style={{ width: `${Math.max(4, pct)}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Desktop Full Dashboard */}
              <div className="hidden md:block space-y-6">
              {/* KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="glass-card rounded-2xl p-4 shadow-2xs">
                  <div className="flex items-center justify-between text-xs font-semibold text-emerald-700 mb-1">
                    <span>You Will Get</span>
                    <ArrowDownLeft className="w-4 h-4" />
                  </div>
                  <p className="text-xl sm:text-2xl font-bold text-emerald-700">
                    {formatRupees(dashboard.to_receive_paise)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    From {friendsWhoOweMe.length} {friendsWhoOweMe.length === 1 ? 'friend' : 'friends'}
                  </p>
                </div>

                <div className="glass-card rounded-2xl p-4 shadow-2xs">
                  <div className="flex items-center justify-between text-xs font-semibold text-rose-600 mb-1">
                    <span>You Need to Pay</span>
                    <ArrowUpRight className="w-4 h-4" />
                  </div>
                  <p className="text-xl sm:text-2xl font-bold text-rose-600">
                    {formatRupees(dashboard.to_pay_paise)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    To {friendsIOwe.length} {friendsIOwe.length === 1 ? 'friend' : 'friends'}
                  </p>
                </div>

                <div className="glass-card rounded-2xl p-4 shadow-2xs">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-600 mb-1">
                    <span>Net Position</span>
                    <IndianRupee className="w-4 h-4 text-teal-700" />
                  </div>
                  <p
                    className={`text-xl sm:text-2xl font-bold ${
                      dashboard.net_paise >= 0 ? 'text-teal-700' : 'text-rose-600'
                    }`}
                  >
                    {formatRupees(dashboard.net_paise, true)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">Overall give/take balance</p>
                </div>

                <div className="glass-card rounded-2xl p-4 shadow-2xs">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-600 mb-1">
                    <span>My Spend ({dashboard.month_label.split(' ')[0]})</span>
                    <Wallet className="w-4 h-4 text-indigo-600" />
                  </div>
                  <p className="text-xl sm:text-2xl font-bold text-slate-900">
                    {formatRupees(dashboard.my_month_spend_paise)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">Only your actual share</p>
                </div>
              </div>

              {/* Pending Settlement Approvals (Desktop) */}
              {dashboard.pending_approvals && dashboard.pending_approvals.length > 0 && (
                <div className="glass-card rounded-2xl p-4 bg-amber-50/75 border-amber-200 space-y-2.5">
                  <div className="flex items-center gap-2 text-amber-900 font-bold text-sm">
                    <Clock className="w-4 h-4 text-amber-700" />
                    <span>Confirm Payments Received ({dashboard.pending_approvals.length})</span>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {dashboard.pending_approvals.map((pa) => (
                      <div
                        key={pa.id}
                        className="flex items-center justify-between gap-3 bg-white/85 border border-amber-200 rounded-xl px-3.5 py-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar name={pa.from_user.name} color={pa.from_user.avatar_color} size="sm" />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {pa.from_user.name} marked {formatRupees(pa.amount_paise)} paid
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {pa.method}
                              {pa.note ? ` • ${pa.note}` : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => handleApproveSettlement(pa.id)}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => handleRejectSettlement(pa.id)}
                            className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold px-2.5 py-1.5 rounded-lg cursor-pointer"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Pending 2+ Days Alert */}
              {dashboard.pending_alerts.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
                  <div className="flex items-center gap-2 text-amber-900 font-bold text-sm mb-2.5">
                    <Clock className="w-4 h-4 text-amber-700" />
                    <span>Pending for 2+ Days (Don’t Forget!)</span>
                  </div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {dashboard.pending_alerts.map((al) => (
                      <button
                        key={al.friend.id}
                        onClick={() => setActiveFriendId(al.friend.id)}
                        className="flex items-center justify-between bg-white border border-amber-200 hover:border-amber-400 rounded-xl px-3 py-2.5 text-left cursor-pointer transition"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar name={al.friend.name} color={al.friend.avatar_color} size="sm" />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">{al.friend.name}</p>
                            <p className="text-[11px] text-amber-700 font-medium">
                              Pending {al.age_days} days
                            </p>
                          </div>
                        </div>
                        <span
                          className={`text-xs font-bold shrink-0 ${
                            al.net_paise > 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {al.net_paise > 0
                            ? `+${formatRupees(al.net_paise)}`
                            : `-${formatRupees(-al.net_paise)}`}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Give & Take Split Columns */}
              <div className="grid md:grid-cols-2 gap-4">
                <div className="glass-card rounded-2xl p-4">
                  <h3 className="font-bold text-sm text-slate-900 mb-3 flex items-center justify-between">
                    <span>Friends Who Owe You</span>
                    <span className="text-xs font-semibold text-emerald-700">
                      {formatRupees(dashboard.to_receive_paise)}
                    </span>
                  </h3>
                  {friendsWhoOweMe.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">Nobody owes you money right now.</p>
                  ) : (
                    <div className="space-y-2">
                      {friendsWhoOweMe.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 border border-slate-100"
                        >
                          <button
                            onClick={() => setActiveFriendId(f.id)}
                            className="flex items-center gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                          >
                            <Avatar name={f.name} color={f.avatar_color} size="md" />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 truncate">{f.name}</p>
                              <p className="text-[11px] text-slate-500">
                                {f.pending_since ? `Since ${formatRelativeDate(f.pending_since)}` : 'Active'}
                              </p>
                            </div>
                          </button>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-emerald-700">
                              {formatRupees(f.net_paise)}
                            </span>
                            <button
                              onClick={() => setSettleTarget({ friend: f, netPaise: f.net_paise })}
                              className="text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-lg cursor-pointer"
                            >
                              Settle
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="glass-card rounded-2xl p-4">
                  <h3 className="font-bold text-sm text-slate-900 mb-3 flex items-center justify-between">
                    <span>Friends You Need to Pay</span>
                    <span className="text-xs font-semibold text-rose-600">
                      {formatRupees(dashboard.to_pay_paise)}
                    </span>
                  </h3>
                  {friendsIOwe.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">You don’t owe anyone money right now!</p>
                  ) : (
                    <div className="space-y-2">
                      {friendsIOwe.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 border border-slate-100"
                        >
                          <button
                            onClick={() => setActiveFriendId(f.id)}
                            className="flex items-center gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                          >
                            <Avatar name={f.name} color={f.avatar_color} size="md" />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 truncate">{f.name}</p>
                              <p className="text-[11px] text-slate-500">
                                {f.pending_since ? `Since ${formatRelativeDate(f.pending_since)}` : 'Active'}
                              </p>
                            </div>
                          </button>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-rose-600">
                              {formatRupees(-f.net_paise)}
                            </span>
                            <button
                              onClick={() => setSettleTarget({ friend: f, netPaise: f.net_paise })}
                              className="text-[11px] font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700 px-2.5 py-1 rounded-lg cursor-pointer"
                            >
                              Pay
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Recent Activity + Category Breakdown */}
              <div className="grid lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 glass-card rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-bold text-sm text-slate-900">Recent Activity</h3>
                    <button
                      onClick={() => setTab('activity')}
                      className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                    >
                      View all
                    </button>
                  </div>
                  {dashboard.recent_activity.length === 0 ? (
                    <p className="text-xs text-slate-400 py-8 text-center">
                      No expenses logged yet. Click “Add Expense / IOU” to start!
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {dashboard.recent_activity.slice(0, 8).map((act) => (
                        <div key={`${act.kind}-${act.id}`} className="py-2.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">{act.title}</p>
                            <p className="text-xs text-slate-500">
                              {formatRelativeDate(act.date)} • {act.category}
                              {act.kind === 'expense' && act.paid_by && (
                                <> • Paid by {act.paid_by.id === user.id ? 'You' : act.paid_by.name}</>
                              )}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-sm font-bold text-slate-900">
                              {formatRupees(act.amount_paise)}
                            </p>
                            {act.expense_type === 'personal' ? (
                              <p className="text-[11px] text-slate-400">Personal</p>
                            ) : act.kind === 'settlement' ? (
                              <p className="text-[11px] text-emerald-600 font-medium">Settlement</p>
                            ) : act.my_impact_paise > 0 ? (
                              <p className="text-[11px] text-emerald-600 font-semibold">
                                +{formatRupees(act.my_impact_paise)} to get
                              </p>
                            ) : act.my_impact_paise < 0 ? (
                              <p className="text-[11px] text-rose-600 font-semibold">
                                {formatRupees(-act.my_impact_paise)} you owe
                              </p>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="glass-card rounded-2xl p-4">
                  <h3 className="font-bold text-sm text-slate-900 mb-3">
                    {dashboard.month_label} Breakdown
                  </h3>
                  {dashboard.category_breakdown.length === 0 ? (
                    <p className="text-xs text-slate-400 py-8 text-center">
                      No personal spending this month yet.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {dashboard.category_breakdown.map((cat) => {
                        const pct =
                          dashboard.my_month_spend_paise > 0
                            ? Math.round((cat.amount_paise / dashboard.my_month_spend_paise) * 100)
                            : 0;
                        return (
                          <div key={cat.category}>
                            <div className="flex justify-between text-xs mb-1">
                              <span className="font-medium text-slate-700">{cat.category}</span>
                              <span className="font-bold text-slate-900">
                                {formatRupees(cat.amount_paise)} ({pct}%)
                              </span>
                            </div>
                            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-teal-600 rounded-full"
                                style={{ width: `${Math.max(4, pct)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
              </div>
            </>
          )}

          {/* ---------------- FRIENDS TAB ---------------- */}
          {tab === 'friends' && (
            <div className="flex-1 min-h-0 flex flex-col gap-3 md:gap-5">
              {/* Mobile compact action toggles */}
              <div className="md:hidden grid grid-cols-2 gap-2 shrink-0">
                <button
                  onClick={() =>
                    setMobileFriendForm((v) => (v === 'reg' ? 'none' : 'reg'))
                  }
                  className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-full text-xs font-semibold transition cursor-pointer ${
                    mobileFriendForm === 'reg'
                      ? 'bg-gradient-to-r from-teal-700 to-cyan-600 text-white shadow-md shadow-teal-600/20'
                      : 'glass-card text-slate-800 hover:bg-white/75'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" /> Connect @user
                </button>
                <button
                  onClick={() =>
                    setMobileFriendForm((v) => (v === 'guest' ? 'none' : 'guest'))
                  }
                  className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-full text-xs font-semibold transition cursor-pointer ${
                    mobileFriendForm === 'guest'
                      ? 'bg-gradient-to-r from-teal-700 to-cyan-600 text-white shadow-md shadow-teal-600/20'
                      : 'glass-card text-slate-800 hover:bg-white/75'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" /> Add Guest
                </button>
              </div>

              <div className="grid md:grid-cols-2 gap-3 md:gap-4 shrink-0">
                <form
                  onSubmit={handleAddRegisteredFriend}
                  className={`${
                    mobileFriendForm === 'reg' ? 'block' : 'hidden'
                  } md:block glass-card rounded-2xl p-3.5 sm:p-4 space-y-2.5`}
                >
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <UserPlus className="w-4 h-4 text-teal-700" />
                    <span>Connect Registered Friend</span>
                  </div>
                  <p className="hidden md:block text-xs text-slate-500">
                    Add a friend by their @username so both of you see live shared expenses & balances.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value)}
                      placeholder="Enter @username"
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white/65 border border-white/85 text-sm focus:bg-white/90 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="submit"
                      className="bg-gradient-to-r from-teal-700 to-cyan-600 hover:from-teal-800 hover:to-cyan-700 text-white px-4 py-2 rounded-xl text-xs font-semibold shadow-xs cursor-pointer shrink-0"
                    >
                      Connect
                    </button>
                  </div>
                </form>

                <form
                  onSubmit={handleAddGuestFriend}
                  className={`${
                    mobileFriendForm === 'guest' ? 'block' : 'hidden'
                  } md:block glass-card rounded-2xl p-3.5 sm:p-4 space-y-2.5`}
                >
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Users className="w-4 h-4 text-teal-700" />
                    <span>Add Guest Friend</span>
                  </div>
                  <p className="hidden md:block text-xs text-slate-500">
                    Track splits & IOUs for a friend who hasn’t created an account yet.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder="Friend's name"
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white/65 border border-white/85 text-sm focus:bg-white/90 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="submit"
                      className="bg-teal-900/90 hover:bg-teal-950 text-white px-4 py-2 rounded-xl text-xs font-semibold shadow-xs cursor-pointer shrink-0"
                    >
                      Add Guest
                    </button>
                  </div>
                </form>
              </div>

              {friendMsg && (
                <div
                  className={`text-xs px-3.5 py-2.5 rounded-2xl border backdrop-blur-md shrink-0 ${
                    friendMsg.type === 'ok'
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-900'
                      : 'bg-rose-500/15 border-rose-500/30 text-rose-900'
                  }`}
                >
                  {friendMsg.text}
                </div>
              )}

              <div className="flex-1 min-h-0 flex flex-col glass-card rounded-3xl overflow-hidden p-3 sm:p-4">
                <div className="px-1 pb-2.5 flex items-center gap-2 shrink-0">
                  <span className="font-bold text-sm text-slate-900">All Friends</span>
                  <span className="text-[11px] font-semibold text-slate-600 bg-slate-900/5 px-2 py-0.5 rounded-full">
                    {friends.length}
                  </span>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
                {friends.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">
                    No friends added yet. Connect a friend above or join a group!
                  </p>
                ) : (
                  <div className="space-y-2">
                    {friends.map((f) => {
                      const age = f.net_paise !== 0 ? daysPending(f.pending_since) : 0;
                      return (
                        <div
                          key={f.id}
                          className="glass-subcard rounded-2xl p-2.5 sm:p-3 flex items-center justify-between gap-2.5 sm:gap-3 hover:bg-white/65 transition"
                        >
                          <button
                            onClick={() => setActiveFriendId(f.id)}
                            className="flex items-center gap-2.5 sm:gap-3 text-left flex-1 min-w-0 cursor-pointer"
                          >
                            <Avatar name={f.name} color={f.avatar_color} size="md" />
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-sm text-slate-900 truncate">
                                {f.name}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                {f.username ? (
                                  <span className="text-[11px] font-medium text-teal-800 bg-white/70 border border-white/90 px-2 py-0.5 rounded-full">
                                    @{f.username}
                                  </span>
                                ) : (
                                  <span className="text-[11px] font-medium text-slate-600 bg-white/60 border border-white/80 px-2 py-0.5 rounded-full">
                                    Guest
                                  </span>
                                )}
                                {age >= 2 && (
                                  <span className="text-[11px] text-amber-800 bg-amber-400/20 border border-amber-400/30 px-2 py-0.5 rounded-full font-semibold">
                                    {age}d pending
                                  </span>
                                )}
                              </div>
                              <p className="hidden sm:block text-xs text-slate-500 mt-0.5">
                                Click to view full itemized ledger & WhatsApp summary
                              </p>
                            </div>
                          </button>

                          <div className="flex items-center gap-2.5 shrink-0">
                            <div className="text-right">
                              {f.net_paise > 0 ? (
                                <>
                                  <p className="text-sm font-bold text-emerald-700">
                                    +{formatRupees(f.net_paise)}
                                  </p>
                                  <p className="text-[11px] text-emerald-600 font-medium">Owes you</p>
                                </>
                              ) : f.net_paise < 0 ? (
                                <>
                                  <p className="text-sm font-bold text-rose-600">
                                    -{formatRupees(-f.net_paise)}
                                  </p>
                                  <p className="text-[11px] text-rose-500 font-medium">You owe</p>
                                </>
                              ) : (
                                <span className="text-[11px] font-semibold text-slate-600 bg-slate-900/5 border border-white/80 px-2.5 py-1 rounded-full">
                                  • Settled
                                </span>
                              )}
                            </div>
                            {f.net_paise !== 0 ? (
                              <button
                                onClick={() => setSettleTarget({ friend: f, netPaise: f.net_paise })}
                                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition ${
                                  f.net_paise > 0
                                    ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-800 border-emerald-500/25'
                                    : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 border-rose-500/25'
                                }`}
                              >
                                {f.net_paise > 0 ? 'Settle' : 'Pay'}
                              </button>
                            ) : (
                              <button
                                onClick={() => handleRemoveFriend(f)}
                                title={`Remove ${f.name}`}
                                className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-500/10 cursor-pointer transition"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                </div>
              </div>
            </div>
          )}

          {/* ---------------- GROUPS TAB ---------------- */}
          {tab === 'groups' && (
            <div className="flex-1 min-h-0 flex flex-col gap-3 md:gap-5">
              {/* Mobile compact toggles */}
              <div className="md:hidden grid grid-cols-2 gap-2.5 shrink-0">
                <button
                  onClick={() =>
                    setMobileGroupForm((v) => (v === 'create' ? 'none' : 'create'))
                  }
                  className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-full text-xs font-semibold transition cursor-pointer ${
                    mobileGroupForm === 'create'
                      ? 'bg-gradient-to-r from-teal-700 to-cyan-600 text-white shadow-md shadow-teal-600/20'
                      : 'glass-card text-slate-800 hover:bg-white/75'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" /> New Group
                </button>
                <button
                  onClick={() =>
                    setMobileGroupForm((v) => (v === 'join' ? 'none' : 'join'))
                  }
                  className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-full text-xs font-semibold transition cursor-pointer ${
                    mobileGroupForm === 'join'
                      ? 'bg-gradient-to-r from-teal-700 to-cyan-600 text-white shadow-md shadow-teal-600/20'
                      : 'glass-card text-slate-800 hover:bg-white/75'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" /> Join by Code
                </button>
              </div>

              <div className="grid md:grid-cols-2 gap-3 md:gap-4 shrink-0">
                <form
                  onSubmit={handleCreateGroup}
                  className={`${
                    mobileGroupForm === 'create' ? 'block' : 'hidden'
                  } md:block glass-card rounded-2xl p-3.5 sm:p-4 space-y-2.5`}
                >
                  <h3 className="font-bold text-sm text-slate-900">Create a Hangout / Trip Group</h3>
                  <input
                    type="text"
                    required
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    placeholder="Group name (e.g. Goa Trip, Flatmates)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                  <input
                    type="text"
                    value={newGroupDesc}
                    onChange={(e) => setNewGroupDesc(e.target.value)}
                    placeholder="Short description (optional)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                  {friends.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-slate-600 mb-1.5">Add Friends:</p>
                      <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                        {friends.map((f) => {
                          const picked = newGroupMembers.includes(f.id);
                          return (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() =>
                                setNewGroupMembers((prev) =>
                                  picked ? prev.filter((x) => x !== f.id) : [...prev, f.id]
                                )
                              }
                              className={`px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer ${
                                picked
                                  ? 'bg-teal-700 text-white border-teal-700'
                                  : 'bg-slate-50 text-slate-700 border-slate-200'
                              }`}
                            >
                              {f.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <button
                    type="submit"
                    className="w-full bg-teal-700 hover:bg-teal-800 text-white py-2 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Create Group & Generate Invite Code
                  </button>
                </form>

                <form
                  onSubmit={handleJoinGroup}
                  className={`${
                    mobileGroupForm === 'join' ? 'flex' : 'hidden'
                  } md:flex glass-card rounded-2xl p-3.5 sm:p-4 flex-col justify-between space-y-3`}
                >
                  <div className="space-y-2">
                    <h3 className="font-bold text-sm text-slate-900">Join a Friend’s Group</h3>
                    <p className="text-xs text-slate-500">
                      Ask your friend for their 6-character group invite code (e.g.{' '}
                      <code className="bg-slate-100 px-1.5 py-0.5 rounded">SQUAD4</code>) to sync
                      all group bills automatically.
                    </p>
                    <input
                      type="text"
                      required
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="Enter 6-character code"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-mono uppercase tracking-widest"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full bg-slate-800 hover:bg-slate-900 text-white py-2 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Join Group
                  </button>
                </form>
              </div>

              {groupMsg && (
                <div
                  className={`text-xs px-4 py-2 rounded-xl border shrink-0 ${
                    groupMsg.type === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  {groupMsg.text}
                </div>
              )}

              <div className="flex-1 min-h-0 overflow-y-auto">
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                {groups.map((g) => (
                  <button
                    key={g.id}
                    onClick={() => setActiveGroupId(g.id)}
                    className="glass-card hover:bg-white/75 rounded-3xl p-4 text-left transition cursor-pointer flex flex-col justify-between gap-3.5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <h4 className="font-bold text-slate-900 truncate">{g.name}</h4>
                        <span className="text-[11px] font-mono bg-slate-900/5 border border-white/80 text-slate-700 px-2.5 py-0.5 rounded-full shrink-0">
                          {g.invite_code}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 line-clamp-1">
                        {g.description || `${g.member_count} members`}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-white/60 flex items-center justify-between text-xs">
                      <div>
                        <p className="text-slate-500">Total Spend</p>
                        <p className="text-sm font-bold text-slate-900">{formatRupees(g.total_spend_paise)}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-slate-500">Your Balance</p>
                        <p
                          className={`text-sm font-bold ${
                            g.my_net_paise > 0
                              ? 'text-emerald-700'
                              : g.my_net_paise < 0
                                ? 'text-rose-600'
                                : 'text-slate-500'
                          }`}
                        >
                          {g.my_net_paise > 0
                            ? `Get ${formatRupees(g.my_net_paise)}`
                            : g.my_net_paise < 0
                              ? `Pay ${formatRupees(-g.my_net_paise)}`
                              : 'Settled'}
                        </p>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
              </div>
            </div>
          )}

          {/* ---------------- ACTIVITY & ANALYTICS TAB ---------------- */}
          {tab === 'activity' && (
            <div className="flex-1 min-h-0 flex flex-col gap-3 md:gap-4">
              <div className="glass-card rounded-3xl p-3 sm:p-4 space-y-2 sm:space-y-0 sm:flex sm:flex-wrap sm:items-center sm:gap-3 shrink-0">
                <div className="flex items-center gap-2 flex-1 min-w-0 sm:min-w-[180px]">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      placeholder="Search bills, friends..."
                      className="w-full pl-9 pr-3 py-2 rounded-full bg-white/75 border border-white/90 text-sm placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <a
                    href="/api/export/csv"
                    title="Export CSV"
                    className="sm:hidden inline-flex items-center justify-center gap-1 bg-white/80 hover:bg-white border border-white/90 text-slate-700 text-xs font-semibold px-3.5 py-2 rounded-full shrink-0 transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV
                  </a>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value)}
                    className="min-w-0 px-3 py-1.5 rounded-full bg-white/80 border border-white/90 text-xs font-semibold text-slate-800 truncate focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="">All Types</option>
                    <option value="shared">Split Bills</option>
                    <option value="iou">Give / Take</option>
                    <option value="personal">Personal</option>
                  </select>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="min-w-0 px-3 py-1.5 rounded-full bg-white/80 border border-white/90 text-xs font-semibold text-slate-800 truncate focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="">All Categories</option>
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <a
                  href="/api/export/csv"
                  className="hidden sm:inline-flex items-center justify-center gap-1.5 bg-white/75 hover:bg-white border border-white/90 text-teal-900 text-xs font-semibold px-3.5 py-2 rounded-full transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </a>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto glass-card rounded-3xl p-2.5 sm:p-3">
                {expenses.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">
                    No matching expenses found.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {expenses.map((exp) => (
                      <div
                        key={exp.id}
                        className="glass-subcard rounded-2xl p-3.5 space-y-1.5 hover:bg-white/70 transition"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-sm text-slate-900 truncate">
                            {exp.title}
                          </span>
                          <span className="text-sm font-bold text-slate-900 shrink-0">
                            {formatRupees(exp.amount_paise)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                          <p className="truncate">
                            {formatRelativeDate(exp.expense_date)} • Paid by{' '}
                            <span className="font-medium text-slate-700">
                              {exp.paid_by === user.id ? 'You' : exp.paid_by_user?.name}
                            </span>
                            {exp.expense_type === 'shared' && (
                              <> • {exp.splits.length} people</>
                            )}
                          </p>
                          {exp.expense_type !== 'iou' && (
                            <span className="text-[11px] text-slate-500 font-medium shrink-0">
                              Share: {formatRupees(exp.my_share_paise)}
                            </span>
                          )}
                        </div>

                        {exp.notes && (
                          <p className="text-xs text-slate-500">{exp.notes}</p>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                            <span className="text-[11px] font-medium bg-white/75 border border-white/90 text-slate-700 px-2.5 py-0.5 rounded-full">
                              {exp.expense_type === 'iou' ? `${exp.category} • IOU` : exp.category}
                            </span>
                            {exp.group && (
                              <span className="text-[11px] bg-white/75 border border-white/90 text-slate-700 px-2.5 py-0.5 rounded-full font-medium">
                                {exp.group.name}
                              </span>
                            )}
                          </div>
                          {exp.can_delete && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => {
                                  setEditingExpense(exp);
                                  setAddDefaultGroupId(null);
                                  setShowAddModal(true);
                                }}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-teal-700 hover:bg-white/80 cursor-pointer transition"
                                title="Edit expense"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeleteExpense(exp.id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-500/10 cursor-pointer transition"
                                title="Delete expense"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Mobile Floating Dock Bottom Nav with Center + Add */}
      <div className="md:hidden shrink-0 px-3 pt-1 pb-2 pb-safe z-30">
        <nav className="glass-bar rounded-3xl shadow-lg grid grid-cols-5 items-center px-1 py-1">
          {(
            [
              { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
              { id: 'friends', label: 'Friends', icon: Users },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className="flex items-center justify-center py-1 cursor-pointer"
              >
                <span
                  className={`flex flex-col items-center justify-center px-3 py-1 rounded-2xl text-[11px] transition ${
                    active
                      ? 'bg-teal-500/12 text-teal-800 font-semibold'
                      : 'text-slate-500 font-medium'
                  }`}
                >
                  <Icon className="w-4 h-4 mb-0.5" />
                  {item.label}
                </span>
              </button>
            );
          })}

          <div className="flex items-center justify-center">
            <button
              onClick={() => {
                setEditingExpense(null);
                setAddDefaultGroupId(null);
                setShowAddModal(true);
              }}
              aria-label="Add Expense"
              className="-mt-3 h-12 w-12 rounded-full bg-gradient-to-tr from-teal-700 to-cyan-500 hover:from-teal-800 hover:to-cyan-600 active:scale-95 text-white flex items-center justify-center shadow-lg shadow-teal-600/35 border-2 border-white/80 cursor-pointer transition"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>

          {(
            [
              { id: 'groups', label: 'Groups', icon: UsersRound },
              { id: 'activity', label: 'History', icon: History },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className="flex items-center justify-center py-1 cursor-pointer"
              >
                <span
                  className={`flex flex-col items-center justify-center px-3 py-1 rounded-2xl text-[11px] transition ${
                    active
                      ? 'bg-teal-500/12 text-teal-800 font-semibold'
                      : 'text-slate-500 font-medium'
                  }`}
                >
                  <Icon className="w-4 h-4 mb-0.5" />
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Modals & Drawers */}
      {showAddModal && (
        <AddExpenseModal
          me={user}
          friends={friends}
          groups={groups}
          defaultGroupId={addDefaultGroupId}
          initialExpense={editingExpense}
          onClose={() => {
            setShowAddModal(false);
            setEditingExpense(null);
          }}
          onSaved={() => {
            setShowAddModal(false);
            setEditingExpense(null);
            loadAll();
          }}
          onFriendAdded={(f) => setFriends((prev) => [...prev, f])}
        />
      )}

      {activeFriendId !== null && (
        <FriendLedgerDrawer
          me={user}
          friendId={activeFriendId}
          onClose={() => setActiveFriendId(null)}
          onOpenSettle={(friend, netPaise) => setSettleTarget({ friend, netPaise })}
          onEditExpense={(expenseId) => {
            const target = expenses.find((e) => e.id === expenseId);
            if (!target) return;
            setActiveFriendId(null);
            setEditingExpense(target);
            setShowAddModal(true);
          }}
          onUpiLaunched={(pending) => {
            setActiveFriendId(null);
            handleUpiLaunched(pending);
          }}
          onChanged={loadAll}
        />
      )}

      {activeGroupId !== null && (
        <GroupDetailModal
          me={user}
          groupId={activeGroupId}
          friends={friends}
          onClose={() => setActiveGroupId(null)}
          onAddGroupExpense={(gid) => {
            setActiveGroupId(null);
            setEditingExpense(null);
            setAddDefaultGroupId(gid);
            setShowAddModal(true);
          }}
          onEditExpense={(expenseId) => {
            const target = expenses.find((e) => e.id === expenseId);
            if (!target) return;
            setActiveGroupId(null);
            setEditingExpense(target);
            setShowAddModal(true);
          }}
          onUpiLaunched={(pending) => {
            setActiveGroupId(null);
            handleUpiLaunched(pending);
          }}
          onChanged={loadAll}
        />
      )}

      {settleTarget && (
        <SettleModal
          me={user}
          friend={settleTarget.friend}
          initialNetPaise={settleTarget.netPaise}
          groups={groups}
          onClose={() => setSettleTarget(null)}
          onUpiLaunched={handleUpiLaunched}
          onSaved={() => {
            setSettleTarget(null);
            setActiveFriendId(null);
            loadAll();
          }}
        />
      )}

      {confirmUpiPending && (
        <UpiConfirmModal
          me={user}
          pending={confirmUpiPending}
          onDismiss={() => {
            sessionStorage.removeItem(PENDING_UPI_KEY);
            setConfirmUpiPending(null);
          }}
          onConfirmed={() => {
            sessionStorage.removeItem(PENDING_UPI_KEY);
            setConfirmUpiPending(null);
            setActiveFriendId(null);
            setActiveGroupId(null);
            loadAll();
          }}
        />
      )}

      {showProfileModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveProfile}
            className="glass-modal w-full max-w-sm rounded-t-3xl sm:rounded-2xl p-5 space-y-4 pb-safe"
          >
            <h3 className="font-bold text-slate-900">Profile & UPI Settings</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Display Name</label>
              <input
                type="text"
                required
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                UPI ID (included in WhatsApp reminders)
              </label>
              <input
                type="text"
                value={profileUpi}
                onChange={(e) => setProfileUpi(e.target.value)}
                placeholder="e.g. aarav@upi"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="flex-1 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {showMobileModal && (
        <MobileInstallModal
          installPrompt={installPrompt}
          onClearInstallPrompt={() => setInstallPrompt(null)}
          onClose={() => setShowMobileModal(false)}
        />
      )}

      {showAccountMenu && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowAccountMenu(false)}
        >
          <div
            className="glass-modal w-full max-w-sm rounded-t-3xl sm:rounded-2xl p-5 space-y-3 pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
              <Avatar name={user.name} color={user.avatar_color} />
              <div className="min-w-0 flex-1">
                <p className="font-bold text-slate-900 truncate">{user.name}</p>
                <p className="text-xs text-slate-500 truncate">
                  @{user.username}
                  {user.upi_id ? ` • ${user.upi_id}` : ''}
                </p>
              </div>
            </div>
            <button
              onClick={() => {
                setShowAccountMenu(false);
                setShowProfileModal(true);
              }}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-slate-50 text-sm font-semibold text-slate-800 cursor-pointer"
            >
              <Settings className="w-4 h-4 text-slate-500" />
              Profile & UPI ID Settings
            </button>
            <button
              onClick={() => {
                setShowAccountMenu(false);
                setShowMobileModal(true);
              }}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-teal-50 text-sm font-semibold text-teal-800 cursor-pointer"
            >
              <Smartphone className="w-4 h-4 text-teal-700" />
              Install on Android / iOS
            </button>
            <button
              onClick={() => {
                setShowAccountMenu(false);
                handleLogout();
              }}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-rose-50 text-sm font-semibold text-rose-700 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Switch Account / Sign Out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
