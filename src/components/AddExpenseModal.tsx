import React, { useMemo, useState } from 'react';
import { X, Plus, Users, HandCoins, Wallet } from 'lucide-react';
import { api } from '../api';
import type { Expense, Friend, GroupSummary, User } from '../types';
import { EXPENSE_CATEGORIES, formatRupees } from '../utils/format';

export function AddExpenseModal({
  me,
  friends,
  groups,
  defaultGroupId = null,
  initialExpense = null,
  onClose,
  onSaved,
  onFriendAdded,
}: {
  me: User;
  friends: Friend[];
  groups: GroupSummary[];
  defaultGroupId?: number | null;
  initialExpense?: Expense | null;
  onClose: () => void;
  onSaved: () => void;
  onFriendAdded: (friend: Friend) => void;
}) {
  const [mode, setMode] = useState<'shared' | 'iou' | 'personal'>(
    initialExpense ? initialExpense.expense_type : 'shared'
  );
  const [title, setTitle] = useState(initialExpense ? initialExpense.title : '');
  const [amount, setAmount] = useState(
    initialExpense ? String(initialExpense.amount_paise / 100) : ''
  );
  const [category, setCategory] = useState(
    initialExpense ? initialExpense.category : 'Food & Drinks'
  );
  const [date, setDate] = useState(
    initialExpense
      ? initialExpense.expense_date.slice(0, 10)
      : new Date().toISOString().slice(0, 10)
  );
  const [notes, setNotes] = useState(initialExpense ? initialExpense.notes || '' : '');
  const [groupId, setGroupId] = useState<string>(
    initialExpense?.group_id
      ? String(initialExpense.group_id)
      : defaultGroupId
        ? String(defaultGroupId)
        : ''
  );

  // Shared options
  const [paidBy, setPaidBy] = useState<number>(initialExpense ? initialExpense.paid_by : me.id);
  const [splitMode, setSplitMode] = useState<'equal' | 'exact' | 'percent'>(
    initialExpense && initialExpense.split_mode !== 'iou' ? initialExpense.split_mode : 'equal'
  );
  const [selectedIds, setSelectedIds] = useState<number[]>(
    initialExpense && initialExpense.splits.length > 0
      ? initialExpense.splits.map((s) => Number(s.user_id))
      : [me.id]
  );
  const [customValues, setCustomValues] = useState<Record<number, string>>(() => {
    if (!initialExpense) return {};
    const map: Record<number, string> = {};
    if (initialExpense.split_mode === 'exact') {
      for (const s of initialExpense.splits) {
        map[Number(s.user_id)] = String(s.share_paise / 100);
      }
    } else if (initialExpense.split_mode === 'percent' && initialExpense.amount_paise > 0) {
      for (const s of initialExpense.splits) {
        const pct = Math.round((s.share_paise / initialExpense.amount_paise) * 10000) / 100;
        map[Number(s.user_id)] = String(pct);
      }
    }
    return map;
  });

  // IOU options
  const [iouDirection, setIouDirection] = useState<'gave' | 'took'>(
    initialExpense?.expense_type === 'iou' && initialExpense.paid_by !== me.id ? 'took' : 'gave'
  );
  const [iouFriendId, setIouFriendId] = useState<string>(() => {
    if (initialExpense?.expense_type === 'iou') {
      return initialExpense.paid_by === me.id
        ? String(initialExpense.splits[0]?.user_id || '')
        : String(initialExpense.paid_by);
    }
    return friends[0] ? String(friends[0].id) : '';
  });

  // Quick add guest friend inline
  const [showQuickGuest, setShowQuickGuest] = useState(false);
  const [guestName, setGuestName] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const allPeople = useMemo(
    () => [{ ...me, name: `You (${me.name.split(' ')[0]})` }, ...friends],
    [me, friends]
  );

  const totalPaise = Math.round((Number(amount) || 0) * 100);

  const previewPerPersonPaise = useMemo(() => {
    if (mode !== 'shared' || splitMode !== 'equal' || selectedIds.length === 0 || totalPaise <= 0) {
      return 0;
    }
    return Math.round(totalPaise / selectedIds.length);
  }, [mode, splitMode, selectedIds.length, totalPaise]);

  function toggleParticipant(id: number) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function handleGroupChange(newGroupId: string) {
    setGroupId(newGroupId);
    if (!newGroupId) return;
    const grp = groups.find((g) => g.id === Number(newGroupId));
    if (grp) {
      setSelectedIds(grp.members.map((m) => m.id));
    }
  }

  async function handleQuickAddGuest() {
    if (!guestName.trim()) return;
    try {
      const res = await api.addGuestFriend({ name: guestName.trim() });
      onFriendAdded(res.friend);
      setSelectedIds((prev) => [...prev, res.friend.id]);
      if (!iouFriendId) setIouFriendId(String(res.friend.id));
      setGuestName('');
      setShowQuickGuest(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add friend');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const numAmount = Number(amount);
    if (!title.trim()) {
      setError('Enter what the expense was for');
      return;
    }
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setError('Enter a valid amount in ₹');
      return;
    }

    const isoDate = new Date(`${date}T12:00:00`).toISOString();

    try {
      setSaving(true);
      let payload: Record<string, unknown>;
      if (mode === 'personal') {
        payload = {
          title: title.trim(),
          amount_rupees: numAmount,
          category,
          expense_type: 'personal',
          split_mode: 'equal',
          paid_by: me.id,
          expense_date: isoDate,
          notes,
        };
      } else if (mode === 'iou') {
        const fid = Number(iouFriendId);
        if (!fid) {
          setError('Select a friend first');
          setSaving(false);
          return;
        }
        payload = {
          title: title.trim(),
          amount_rupees: numAmount,
          category: 'Other',
          expense_type: 'iou',
          split_mode: 'iou',
          paid_by: iouDirection === 'gave' ? me.id : fid,
          borrower_id: iouDirection === 'gave' ? fid : me.id,
          group_id: groupId ? Number(groupId) : null,
          expense_date: isoDate,
          notes,
        };
      } else {
        if (selectedIds.length === 0) {
          setError('Select at least one person to split with');
          setSaving(false);
          return;
        }
        payload = {
          title: title.trim(),
          amount_rupees: numAmount,
          category,
          expense_type: 'shared',
          split_mode: splitMode,
          paid_by: paidBy,
          group_id: groupId ? Number(groupId) : null,
          expense_date: isoDate,
          notes,
        };
        if (splitMode === 'equal') {
          payload.participant_ids = selectedIds;
        } else if (splitMode === 'exact') {
          payload.splits = selectedIds.map((uid) => ({
            user_id: uid,
            share_rupees: Number(customValues[uid] || 0),
          }));
        } else if (splitMode === 'percent') {
          payload.splits = selectedIds.map((uid) => ({
            user_id: uid,
            percent: Number(customValues[uid] || 0),
          }));
        }
      }

      if (initialExpense) {
        await api.updateExpense(initialExpense.id, payload);
      } else {
        await api.createExpense(payload);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full max-w-lg max-h-[92dvh] rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden pb-safe">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h2 className="font-bold text-slate-900">
            {initialExpense ? 'Edit Expense or Hisab' : 'Add Expense or Hisab'}
          </h2>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 bg-slate-100 p-1 rounded-xl gap-1">
            <button
              type="button"
              onClick={() => setMode('shared')}
              className={`flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
                mode === 'shared' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Split Bill
            </button>
            <button
              type="button"
              onClick={() => setMode('iou')}
              className={`flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
                mode === 'iou' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
              }`}
            >
              <HandCoins className="w-3.5 h-3.5" />
              Give / Take
            </button>
            <button
              type="button"
              onClick={() => setMode('personal')}
              className={`flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
                mode === 'personal' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              Personal
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4">
          <div className="grid grid-cols-5 gap-3">
            <div className="col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  mode === 'iou'
                    ? 'e.g. Cash loan / Metro recharge'
                    : mode === 'personal'
                      ? 'e.g. Groceries / Coffee'
                      : 'e.g. Dinner'
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Amount (₹)</label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {mode !== 'iou' && (
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl border border-slate-300 text-sm bg-white truncate focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className={`min-w-0 ${mode === 'iou' ? 'col-span-2' : ''}`}>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full h-10 px-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          {mode === 'iou' && (
            <div className="space-y-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setIouDirection('gave')}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                    iouDirection === 'gave'
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                      : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  I Gave Money (They owe me)
                </button>
                <button
                  type="button"
                  onClick={() => setIouDirection('took')}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                    iouDirection === 'took'
                      ? 'bg-rose-50 border-rose-500 text-rose-800'
                      : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  I Took Money (I owe them)
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">Friend</label>
                  <button
                    type="button"
                    onClick={() => setShowQuickGuest((s) => !s)}
                    className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                  >
                    + Quick add friend
                  </button>
                </div>
                <select
                  value={iouFriendId}
                  onChange={(e) => setIouFriendId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="">Select friend...</option>
                  {friends.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} {f.username ? `(@${f.username})` : '(Guest)'}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {mode === 'shared' && (
            <div className="space-y-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Who Paid?</label>
                  <select
                    value={paidBy}
                    onChange={(e) => setPaidBy(Number(e.target.value))}
                    className="w-full h-10 px-2.5 rounded-xl border border-slate-300 text-sm bg-white truncate"
                  >
                    {allPeople.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-slate-700 mb-1 truncate">
                    Group <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <select
                    value={groupId}
                    onChange={(e) => handleGroupChange(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl border border-slate-300 text-sm bg-white truncate"
                  >
                    <option value="">No group</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-700">Split Mode</label>
                  <div className="flex gap-1 bg-white border border-slate-200 rounded-lg p-0.5">
                    {(['equal', 'exact', 'percent'] as const).map((sm) => (
                      <button
                        key={sm}
                        type="button"
                        onClick={() => setSplitMode(sm)}
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded-md cursor-pointer ${
                          splitMode === sm ? 'bg-teal-700 text-white' : 'text-slate-600'
                        }`}
                      >
                        {sm === 'equal' ? 'Equal' : sm === 'exact' ? 'Exact ₹' : '%'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] text-slate-500">
                    Select people involved ({selectedIds.length} selected)
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowQuickGuest((s) => !s)}
                    className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add friend
                  </button>
                </div>

                <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                  {allPeople.map((p) => {
                    const checked = selectedIds.includes(p.id);
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs ${
                          checked ? 'bg-white border-teal-300' : 'bg-slate-100/60 border-transparent'
                        }`}
                      >
                        <label className="flex items-center gap-2 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleParticipant(p.id)}
                            className="accent-teal-700"
                          />
                          <span className="font-medium text-slate-800">{p.name}</span>
                        </label>
                        {checked && splitMode === 'equal' && totalPaise > 0 && (
                          <span className="text-teal-700 font-semibold">
                            ~{formatRupees(previewPerPersonPaise)}
                          </span>
                        )}
                        {checked && splitMode !== 'equal' && (
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            value={customValues[p.id] || ''}
                            onChange={(e) =>
                              setCustomValues((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                            placeholder={splitMode === 'exact' ? '₹' : '%'}
                            className="w-20 px-2 py-1 text-right rounded-md border border-slate-300 bg-white text-xs"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {showQuickGuest && (
            <div className="flex gap-2 bg-teal-50 border border-teal-200 p-2.5 rounded-xl">
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Friend's name (guest)"
                className="flex-1 px-2.5 py-1.5 rounded-lg border border-teal-300 bg-white text-xs"
              />
              <button
                type="button"
                onClick={handleQuickAddGuest}
                className="px-3 py-1.5 bg-teal-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                Add
              </button>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Notes <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any extra detail to remember later..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          {error && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-3 py-2 rounded-xl">
              {error}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving...' : initialExpense ? 'Save Changes' : 'Save Entry'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
