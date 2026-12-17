import React, { useEffect, useState } from 'react';
import { X, Copy, Check, ArrowRight, Plus, UserPlus, Pencil, ExternalLink } from 'lucide-react';
import { api } from '../api';
import type { Friend, GroupDetail, PendingUpiPayment, User } from '../types';
import { buildUpiAppLinks, formatRelativeDate, formatRupees } from '../utils/format';
import { Avatar } from './Avatar';

export function GroupDetailModal({
  me,
  groupId,
  friends,
  onClose,
  onAddGroupExpense,
  onEditExpense,
  onUpiLaunched,
  onChanged,
}: {
  me: User;
  groupId: number;
  friends: Friend[];
  onClose: () => void;
  onAddGroupExpense: (groupId: number) => void;
  onEditExpense: (expenseId: number) => void;
  onUpiLaunched?: (pending: PendingUpiPayment) => void;
  onChanged: () => void;
}) {
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedCode, setCopiedCode] = useState(false);
  const [newMemberId, setNewMemberId] = useState('');

  async function load() {
    setLoading(true);
    try {
      const data = await api.groupDetail(groupId);
      setDetail(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [groupId]);

  async function handleRecordSuggestedSettlement(fromId: number, toId: number, amountPaise: number) {
    await api.createSettlement({
      from_user_id: fromId,
      to_user_id: toId,
      amount_rupees: amountPaise / 100,
      group_id: groupId,
      method: 'UPI',
      note: `Settled in ${detail?.group.name}`,
    });
    await load();
    onChanged();
  }

  async function handleAddMember() {
    if (!newMemberId) return;
    await api.addGroupMember(groupId, Number(newMemberId));
    setNewMemberId('');
    await load();
    onChanged();
  }

  const nonMembers = detail
    ? friends.filter((f) => !detail.members.some((m) => m.id === f.id))
    : [];

  return (
    <div className="fixed inset-0 z-40 bg-slate-900/35 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="glass-modal w-full max-w-2xl max-h-[92dvh] rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden pb-safe">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-slate-900 text-lg">
              {detail ? detail.group.name : 'Group Details'}
            </h2>
            {detail?.group.description && (
              <p className="text-xs text-slate-500">{detail.group.description}</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {detail && (
              <button
                onClick={() => {
                  navigator.clipboard.writeText(detail.group.invite_code);
                  setCopiedCode(true);
                  setTimeout(() => setCopiedCode(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 bg-teal-50 text-teal-800 border border-teal-200 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
                title="Share this code so friends can join from their account"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                Code: {detail.group.invite_code}
              </button>
            )}
            <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {loading || !detail ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading group...</div>
        ) : (
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {/* Summary banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 p-4 rounded-xl">
              <div>
                <p className="text-xs text-slate-500">Total Group Spend</p>
                <p className="text-xl font-bold text-slate-900">
                  {formatRupees(detail.totalGroupSpendPaise)}
                </p>
              </div>
              <button
                onClick={() => onAddGroupExpense(groupId)}
                className="inline-flex items-center gap-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold px-3.5 py-2 rounded-xl cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Group Bill
              </button>
            </div>

            {/* Simplified Settlement Plan */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Simplified Settlement Plan (Minimum Transfers)
              </h3>
              <p className="text-[11px] text-slate-400 mb-2">
                Includes bills &amp; settlements linked to this group.
              </p>
              {detail.simplifiedTransfers.length === 0 ? (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium px-3.5 py-3 rounded-xl">
                  Everyone in this group is completely settled up!
                </div>
              ) : (
                <div className="space-y-2">
                  {detail.simplifiedTransfers.map((t, i) => {
                    const canRecord = t.from.id === me.id || t.to.id === me.id;
                    const amountRupees = t.amount_paise / 100;
                    const upiLinks =
                      t.from.id === me.id
                        ? buildUpiAppLinks({
                            upiId: t.to.upi_id,
                            name: t.to.name,
                            amountRupees,
                            note: `Settled in ${detail.group.name}`,
                          })
                        : null;
                    return (
                      <div
                        key={i}
                        className="flex items-center justify-between gap-2 bg-amber-50/70 border border-amber-200 px-3.5 py-2.5 rounded-xl text-xs"
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900">
                            {t.from.id === me.id ? 'You' : t.from.name}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-amber-700" />
                          <span className="font-bold text-slate-900">
                            {t.to.id === me.id ? 'You' : t.to.name}
                          </span>
                          <span className="font-bold text-amber-900">
                            {formatRupees(t.amount_paise)}
                          </span>
                        </div>
                        {canRecord && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            {upiLinks && (
                              <a
                                href={upiLinks.generic}
                                onClick={() =>
                                  onUpiLaunched?.({
                                    friend: t.to,
                                    amount_rupees: amountRupees,
                                    group_id: groupId,
                                    note: `Settled in ${detail.group.name}`,
                                  })
                                }
                                className="inline-flex items-center gap-1 bg-indigo-600 hover:bg-indigo-700 text-white px-2.5 py-1 rounded-lg font-semibold"
                              >
                                <ExternalLink className="w-3 h-3" />
                                Pay UPI
                              </a>
                            )}
                            <button
                              onClick={() =>
                                handleRecordSuggestedSettlement(t.from.id, t.to.id, t.amount_paise)
                              }
                              className="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded-lg font-semibold cursor-pointer"
                            >
                              Mark Paid
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Members */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Members ({detail.members.length})
                </h3>
                {nonMembers.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={newMemberId}
                      onChange={(e) => setNewMemberId(e.target.value)}
                      className="text-xs border border-slate-300 rounded-lg px-2 py-1 bg-white"
                    >
                      <option value="">Add friend...</option>
                      {nonMembers.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={handleAddMember}
                      className="inline-flex items-center gap-1 bg-slate-800 text-white text-xs px-2.5 py-1 rounded-lg cursor-pointer"
                    >
                      <UserPlus className="w-3 h-3" /> Add
                    </button>
                  </div>
                )}
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                {detail.members.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between border border-slate-200 rounded-xl px-3 py-2"
                  >
                    <div className="flex items-center gap-2.5">
                      <Avatar name={m.name} color={m.avatar_color} size="sm" />
                      <span className="text-sm font-medium text-slate-800">
                        {m.id === me.id ? `${m.name} (You)` : m.name}
                      </span>
                    </div>
                    <span
                      className={`text-xs font-bold ${
                        m.net_paise > 0
                          ? 'text-emerald-600'
                          : m.net_paise < 0
                            ? 'text-rose-600'
                            : 'text-slate-400'
                      }`}
                    >
                      {m.net_paise > 0
                        ? `+${formatRupees(m.net_paise)}`
                        : m.net_paise < 0
                          ? `-${formatRupees(-m.net_paise)}`
                          : 'Settled'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Group Expenses */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                Group Expenses ({detail.expenses.length})
              </h3>
              {detail.expenses.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">No expenses in this group yet.</p>
              ) : (
                <div className="space-y-2">
                  {detail.expenses.map((e) => (
                    <div
                      key={e.id}
                      className="border border-slate-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{e.title}</p>
                        <p className="text-xs text-slate-500">
                          {formatRelativeDate(e.expense_date)} • Paid by{' '}
                          {e.paid_by === me.id ? 'You' : e.paid_by_name}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm font-bold text-slate-900">
                          {formatRupees(e.amount_paise)}
                        </span>
                        {e.paid_by === me.id && (
                          <button
                            onClick={() => onEditExpense(e.id)}
                            title="Edit expense"
                            className="p-1 text-slate-300 hover:text-teal-700 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
