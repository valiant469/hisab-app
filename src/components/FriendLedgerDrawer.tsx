import React, { useEffect, useState } from 'react';
import { X, Copy, Check, Clock, Trash2, CheckCircle2, Share2, Pencil } from 'lucide-react';
import { api } from '../api';
import type { FriendLedger, PendingUpiPayment, User } from '../types';
import {
  buildWhatsAppReminder,
  daysPending,
  formatRelativeDate,
  formatRupees,
} from '../utils/format';
import { Avatar } from './Avatar';
import { UpiQrCard } from './UpiQrCard';

export function FriendLedgerDrawer({
  me,
  friendId,
  onClose,
  onOpenSettle,
  onEditExpense,
  onUpiLaunched,
  onChanged,
}: {
  me: User;
  friendId: number;
  onClose: () => void;
  onOpenSettle: (friend: User, netPaise: number) => void;
  onEditExpense: (expenseId: number) => void;
  onUpiLaunched?: (pending: PendingUpiPayment) => void;
  onChanged: () => void;
}) {
  const [ledger, setLedger] = useState<FriendLedger | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const data = await api.friendLedger(friendId);
      setLedger(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [friendId]);

  async function handleDelete(kind: 'expense' | 'settlement', id: number) {
    if (!confirm(`Delete this ${kind}? Balances will update automatically.`)) return;
    if (kind === 'expense') await api.deleteExpense(id);
    else await api.deleteSettlement(id);
    await load();
    onChanged();
  }

  async function handleApprove(id: number) {
    await api.approveSettlement(id);
    await load();
    onChanged();
  }

  async function handleReject(id: number) {
    await api.rejectSettlement(id);
    await load();
    onChanged();
  }

  async function handleShareOrCopyReminder() {
    if (!ledger) return;
    const text = buildWhatsAppReminder(me, ledger);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: `Hisab with ${ledger.friend.name}`, text });
        return;
      } catch {
        // User cancelled or share unsupported; fall back to copy
      }
    }
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const pendingAge = ledger?.pending_since ? daysPending(ledger.pending_since) : 0;
  const upiPayHref =
    ledger && ledger.net_paise < 0 && ledger.friend.upi_id
      ? `upi://pay?pa=${encodeURIComponent(ledger.friend.upi_id)}&pn=${encodeURIComponent(
          ledger.friend.name
        )}&am=${(-ledger.net_paise / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent('Hisab settlement')}`
      : null;

  return (
    <div className="fixed inset-0 z-40 bg-slate-900/35 backdrop-blur-sm flex justify-end">
      <div className="glass-modal w-full max-w-lg h-full flex flex-col pt-safe pb-safe">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          {ledger ? (
            <div className="flex items-center gap-3">
              <Avatar name={ledger.friend.name} color={ledger.friend.avatar_color} />
              <div>
                <h2 className="font-bold text-slate-900">{ledger.friend.name}</h2>
                <p className="text-xs text-slate-500">
                  {ledger.friend.username ? `@${ledger.friend.username}` : 'Guest friend'}
                  {ledger.friend.upi_id ? ` • ${ledger.friend.upi_id}` : ''}
                </p>
              </div>
            </div>
          ) : (
            <div className="font-semibold text-slate-700">Loading ledger...</div>
          )}
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading || !ledger ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading transaction history...</div>
        ) : (
          <>
            <div className="p-5 bg-slate-50 border-b border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-500">Net Balance</p>
                  {ledger.net_paise > 0 ? (
                    <p className="text-2xl font-bold text-emerald-700">
                      Owes you {formatRupees(ledger.net_paise)}
                    </p>
                  ) : ledger.net_paise < 0 ? (
                    <p className="text-2xl font-bold text-rose-600">
                      You owe {formatRupees(-ledger.net_paise)}
                    </p>
                  ) : (
                    <p className="text-2xl font-bold text-slate-600">All settled up (₹0)</p>
                  )}
                </div>
                {pendingAge >= 2 && ledger.net_paise !== 0 && (
                  <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-800 text-xs font-semibold px-2.5 py-1 rounded-full">
                    <Clock className="w-3.5 h-3.5" />
                    Pending {pendingAge}d
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => onOpenSettle(ledger.friend, ledger.net_paise)}
                  className="flex-1 min-w-[120px] inline-flex items-center justify-center gap-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold py-2.5 px-3 rounded-xl cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Settle Up
                </button>
                <button
                  onClick={handleShareOrCopyReminder}
                  className="inline-flex items-center justify-center gap-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold py-2.5 px-3 rounded-xl cursor-pointer"
                >
                  {copied ? (
                    <Check className="w-4 h-4 text-emerald-600" />
                  ) : typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? (
                    <Share2 className="w-4 h-4" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  {copied ? 'Copied!' : 'Share / Copy'}
                </button>
              </div>

              {upiPayHref && ledger.friend.upi_id && (
                <UpiQrCard
                  upiId={ledger.friend.upi_id}
                  name={ledger.friend.name}
                  amountRupees={-ledger.net_paise / 100}
                  note="Hisab settlement"
                  onUpiAppClick={(appLabel) =>
                    onUpiLaunched?.({
                      friend: ledger.friend,
                      amount_rupees: -ledger.net_paise / 100,
                      note: `Paid via ${appLabel}`,
                    })
                  }
                />
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {ledger.items.length === 0 ? (
                <div className="text-center py-12 text-sm text-slate-400">
                  No shared bills or payments with {ledger.friend.name} yet.
                </div>
              ) : (
                ledger.items.map((item) => (
                  <div
                    key={`${item.kind}-${item.id}`}
                    className="border border-slate-200 rounded-xl p-3.5 flex items-start justify-between gap-3 bg-white"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-slate-900">{item.title}</span>
                        {item.group && (
                          <span className="text-[11px] bg-teal-50 text-teal-700 px-2 py-0.5 rounded-full font-medium">
                            {item.group.name}
                          </span>
                        )}
                        {item.kind === 'settlement' && (
                          <>
                            <span className="text-[11px] bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full font-medium">
                              {item.method || 'Settlement'}
                            </span>
                            {item.status === 'pending' && (
                              <span className="text-[11px] bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-semibold">
                                Pending Approval
                              </span>
                            )}
                            {item.status === 'rejected' && (
                              <span className="text-[11px] bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full font-semibold">
                                Declined
                              </span>
                            )}
                          </>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {formatRelativeDate(item.date)}
                        {item.kind === 'expense' && item.paid_by && (
                          <>
                            {' '}
                            • {item.paid_by.id === me.id ? 'You' : item.paid_by.name} paid{' '}
                            {formatRupees(item.total_amount_paise)}
                          </>
                        )}
                      </p>
                      {item.notes && <p className="text-xs text-slate-400 mt-1">{item.notes}</p>}
                      {item.kind === 'settlement' &&
                        item.status === 'pending' &&
                        item.to_user_id === me.id && (
                          <div className="flex gap-1.5 mt-2">
                            <button
                              onClick={() => handleApprove(item.id)}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold px-2.5 py-1 rounded-lg cursor-pointer"
                            >
                              Confirm Received
                            </button>
                            <button
                              onClick={() => handleReject(item.id)}
                              className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-semibold px-2.5 py-1 rounded-lg cursor-pointer"
                            >
                              Not Received
                            </button>
                          </div>
                        )}
                    </div>

                    <div className="text-right shrink-0 flex items-center gap-2">
                      <div>
                        <p
                          className={`text-sm font-bold ${
                            item.impact_paise > 0 ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          {item.kind === 'settlement'
                            ? formatRupees(item.total_amount_paise)
                            : item.impact_paise > 0
                              ? `+${formatRupees(item.impact_paise)}`
                              : `-${formatRupees(-item.impact_paise)}`}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {item.kind === 'settlement'
                            ? item.impact_paise > 0
                              ? 'You paid'
                              : 'You received'
                            : item.impact_paise > 0
                              ? 'Gets back'
                              : 'You owe'}
                        </p>
                      </div>
                      {item.can_delete && (
                        <div className="flex items-center gap-0.5">
                          {item.kind === 'expense' && (
                            <button
                              onClick={() => onEditExpense(item.id)}
                              title="Edit expense"
                              className="p-1.5 text-slate-300 hover:text-teal-700 cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            onClick={() => handleDelete(item.kind, item.id)}
                            title="Delete entry"
                            className="p-1.5 text-slate-300 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
