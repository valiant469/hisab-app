import React, { useState } from 'react';
import { X, CheckCircle2, ExternalLink } from 'lucide-react';
import { api } from '../api';
import type { PendingUpiPayment, User } from '../types';
import { buildUpiAppLinks, formatRupees } from '../utils/format';

export function SettleModal({
  me,
  friend,
  initialNetPaise,
  groupId = null,
  onClose,
  onSaved,
  onUpiLaunched,
}: {
  me: User;
  friend: User;
  initialNetPaise: number; // >0 friend owes me; <0 I owe friend
  groupId?: number | null;
  onClose: () => void;
  onSaved: () => void;
  onUpiLaunched?: (pending: PendingUpiPayment) => void;
}) {
  // Default direction: whoever owes pays
  const [direction, setDirection] = useState<'friend_to_me' | 'me_to_friend'>(
    initialNetPaise >= 0 ? 'friend_to_me' : 'me_to_friend'
  );
  const [amount, setAmount] = useState(
    initialNetPaise !== 0 ? (Math.abs(initialNetPaise) / 100).toString() : ''
  );
  const [method, setMethod] = useState('UPI');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const parsedAmount = Number(amount);
  const upiLinks =
    direction === 'me_to_friend' && Number.isFinite(parsedAmount) && parsedAmount > 0
      ? buildUpiAppLinks({
          upiId: friend.upi_id,
          name: friend.name,
          amountRupees: parsedAmount,
          note: note || 'Hisab settlement',
        })
      : null;

  function handleUpiClick(appLabel: string) {
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) return;
    onUpiLaunched?.({
      friend,
      amount_rupees: parsedAmount,
      group_id: groupId,
      note: note || `Paid via ${appLabel}`,
    });
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter a valid amount in ₹');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.createSettlement({
        from_user_id: direction === 'me_to_friend' ? me.id : friend.id,
        to_user_id: direction === 'me_to_friend' ? friend.id : me.id,
        amount_rupees: num,
        group_id: groupId,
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
      <div className="glass-modal w-full max-w-md rounded-t-3xl sm:rounded-2xl overflow-hidden pb-safe">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            <h2 className="font-bold text-slate-900">Record Settlement</h2>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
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
            <div>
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
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Method</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                <option value="UPI">UPI (GPay/PhonePe)</option>
                <option value="Cash">Cash</option>
                <option value="Bank">Bank Transfer</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Note (optional)</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. GPay ref"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          {direction === 'me_to_friend' && upiLinks && (
            <div className="bg-indigo-50/80 border border-indigo-200 rounded-xl p-3 space-y-2">
              <a
                href={upiLinks.generic}
                onClick={() => handleUpiClick('UPI')}
                className="w-full flex items-center justify-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold py-2.5 px-3 rounded-xl"
              >
                <ExternalLink className="w-4 h-4" />
                Pay {formatRupees(Math.round(parsedAmount * 100))} via UPI App
              </a>
              <div className="grid grid-cols-3 gap-1.5">
                <a
                  href={upiLinks.gpay}
                  onClick={() => handleUpiClick('GPay')}
                  className="text-center py-1.5 rounded-lg bg-white border border-indigo-200 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
                >
                  GPay
                </a>
                <a
                  href={upiLinks.phonepe}
                  onClick={() => handleUpiClick('PhonePe')}
                  className="text-center py-1.5 rounded-lg bg-white border border-indigo-200 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
                >
                  PhonePe
                </a>
                <a
                  href={upiLinks.paytm}
                  onClick={() => handleUpiClick('Paytm')}
                  className="text-center py-1.5 rounded-lg bg-white border border-indigo-200 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
                >
                  Paytm
                </a>
              </div>
              <p className="text-[10px] text-indigo-700 text-center">
                Paying {friend.upi_id} • We’ll prompt to settle when you return
              </p>
            </div>
          )}

          {direction === 'me_to_friend' && !friend.upi_id && (
            <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
              Tip: Ask {friend.name} to add their UPI ID in Profile Settings for 1-tap UPI pay.
            </p>
          )}

          {error && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-3 py-2 rounded-xl">
              {error}
            </div>
          )}

          <div className="flex gap-2 pt-2">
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
