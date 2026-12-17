import React, { useMemo, useState } from 'react';
import { X, CheckCircle2 } from 'lucide-react';
import { api } from '../api';
import type { GroupSummary, PendingUpiPayment, User } from '../types';
import { formatRupees } from '../utils/format';
import { UpiQrCard } from './UpiQrCard';

export function SettleModal({
  me,
  friend,
  initialNetPaise,
  groupId = null,
  groups = [],
  onClose,
  onSaved,
  onUpiLaunched,
}: {
  me: User;
  friend: User;
  initialNetPaise: number; // >0 friend owes me; <0 I owe friend
  groupId?: number | null;
  groups?: GroupSummary[];
  onClose: () => void;
  onSaved: () => void;
  onUpiLaunched?: (pending: PendingUpiPayment) => void;
}) {
  const sharedGroups = useMemo(
    () => groups.filter((g) => g.members.some((m) => m.id === friend.id)),
    [groups, friend.id]
  );

  // Default direction: whoever owes pays
  const [direction, setDirection] = useState<'friend_to_me' | 'me_to_friend'>(
    initialNetPaise >= 0 ? 'friend_to_me' : 'me_to_friend'
  );
  const [amount, setAmount] = useState(
    initialNetPaise !== 0 ? (Math.abs(initialNetPaise) / 100).toString() : ''
  );
  const [selectedGroupId, setSelectedGroupId] = useState<string>(() => {
    if (groupId) return String(groupId);
    // Auto-select if there is exactly 1 shared group with an unsettled balance
    const activeShared = sharedGroups.filter((g) => g.my_net_paise !== 0);
    if (activeShared.length === 1) return String(activeShared[0].id);
    return '';
  });
  const [method, setMethod] = useState('UPI');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const parsedAmount = Number(amount);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Enter a valid amount in ₹');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.createSettlement({
        from_user_id: direction === 'me_to_friend' ? me.id : friend.id,
        to_user_id: direction === 'me_to_friend' ? friend.id : me.id,
        amount_rupees: parsedAmount,
        group_id: selectedGroupId ? Number(selectedGroupId) : null,
        method,
        note,
        settled_at: new Date(`${date}T12:00:00`).toISOString(),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settlement');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="glass-modal w-full max-w-md max-h-[92dvh] rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden pb-safe">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            <h2 className="font-bold text-slate-900">Record Settlement</h2>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {initialNetPaise !== 0 && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-600">
              Current balance:{' '}
              <span className="font-semibold text-slate-900">
                {initialNetPaise > 0
                  ? `${friend.name} owes you ${formatRupees(initialNetPaise)}`
                  : `You owe ${friend.name} ${formatRupees(-initialNetPaise)}`}
              </span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Who paid whom?</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDirection('friend_to_me')}
                className={`py-2 px-3 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                  direction === 'friend_to_me'
                    ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {friend.name} paid You
              </button>
              <button
                type="button"
                onClick={() => setDirection('me_to_friend')}
                className={`py-2 px-3 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                  direction === 'me_to_friend'
                    ? 'bg-teal-50 border-teal-500 text-teal-800'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                You paid {friend.name}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Amount (₹)</label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Method</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="w-full h-10 px-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                <option value="UPI">UPI (GPay/PhonePe)</option>
                <option value="Cash">Cash</option>
                <option value="Bank">Bank Transfer</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>

          {sharedGroups.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                For Group <span className="text-slate-400 font-normal">(keeps group balances synced)</span>
              </label>
              <select
                value={selectedGroupId}
                onChange={(e) => setSelectedGroupId(e.target.value)}
                className="w-full h-10 px-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                <option value="">General (Not linked to a group)</option>
                {sharedGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full h-10 px-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Note (optional)</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. GPay ref"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          {direction === 'me_to_friend' && friend.upi_id && Number.isFinite(parsedAmount) && parsedAmount > 0 && (
            <UpiQrCard
              upiId={friend.upi_id}
              name={friend.name}
              amountRupees={parsedAmount}
              note={note || 'Hisab settlement'}
              onUpiAppClick={(appLabel) => {
                onUpiLaunched?.({
                  friend,
                  amount_rupees: parsedAmount,
                  group_id: selectedGroupId ? Number(selectedGroupId) : null,
                  note: note || `Paid via ${appLabel}`,
                });
                onClose();
              }}
            />
          )}

          {direction === 'me_to_friend' && !friend.upi_id && (
            <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
              Tip: Ask {friend.name} to add their UPI ID in Profile Settings for QR &amp; 1-tap UPI pay.
            </p>
          )}

          {direction === 'me_to_friend' && !friend.is_guest && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              {friend.name} will be asked to confirm receipt before the balance clears.
            </p>
          )}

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
              className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Mark Settled'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
