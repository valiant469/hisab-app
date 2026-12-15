import React, { useState } from 'react';
import { CheckCircle2, X, IndianRupee } from 'lucide-react';
import { api } from '../api';
import type { PendingUpiPayment, User } from '../types';
import { formatRupees } from '../utils/format';
import { Avatar } from './Avatar';

export function UpiConfirmModal({
  me,
  pending,
  onDismiss,
  onConfirmed,
}: {
  me: User;
  pending: PendingUpiPayment;
  onDismiss: () => void;
  onConfirmed: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleConfirm() {
    setSaving(true);
    setError('');
    try {
      await api.createSettlement({
        from_user_id: me.id,
        to_user_id: pending.friend.id,
        amount_rupees: pending.amount_rupees,
        group_id: pending.group_id || null,
        method: 'UPI',
        note: pending.note || 'Paid via UPI app',
        settled_at: new Date().toISOString(),
      });
      onConfirmed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record settlement');
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="glass-modal w-full max-w-sm rounded-t-3xl sm:rounded-2xl p-5 space-y-4 pb-safe">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-full bg-teal-700 text-white flex items-center justify-center shrink-0">
              <IndianRupee className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Confirm UPI Payment</h3>
              <p className="text-[11px] text-slate-500">Auto-settle your Hisab balance</p>
            </div>
          </div>
          <button onClick={onDismiss} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-3 bg-white/60 border border-white/80 rounded-2xl p-3">
          <Avatar name={pending.friend.name} color={pending.friend.avatar_color} size="md" />
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-600">
              Did your UPI payment to <strong className="text-slate-900">{pending.friend.name}</strong>{' '}
              succeed?
            </p>
            <p className="text-lg font-extrabold text-teal-800 mt-0.5">
              {formatRupees(Math.round(pending.amount_rupees * 100))}
            </p>
          </div>
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-3 py-2 rounded-xl">
            {error}
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onDismiss}
            disabled={saving}
            className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-white/70 text-xs font-semibold text-slate-600 hover:bg-white cursor-pointer"
          >
            Not Yet
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={saving}
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            {saving ? 'Recording...' : 'Yes, Mark Settled'}
          </button>
        </div>
      </div>
    </div>
  );
}
