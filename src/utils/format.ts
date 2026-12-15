import type { FriendLedger, User } from '../types';

export const EXPENSE_CATEGORIES = [
  'Food & Drinks',
  'Travel & Cab',
  'Entertainment',
  'Groceries',
  'Rent & Utilities',
  'Shopping',
  'Health',
  'Other',
];

export function formatRupees(paise: number, showSign = false): string {
  const absRupees = Math.abs(paise) / 100;
  const hasDecimals = Math.abs(paise) % 100 !== 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(absRupees);

  if (!showSign || paise === 0) return formatted;
  return paise > 0 ? `+${formatted}` : `-${formatted}`;
}

export function formatRelativeDate(iso: string): string {
  if (!iso) return '';
  const dt = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / (24 * 60 * 60 * 1000));

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays > 1 && diffDays <= 7) return `${diffDays} days ago`;
  return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function daysPending(iso: string | null): number {
  if (!iso) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / (24 * 60 * 60 * 1000)));
}

export function buildWhatsAppReminder(me: User, ledger: FriendLedger): string {
  const { friend, net_paise, items } = ledger;
  const lines: string[] = [];
  if (net_paise > 0) {
    lines.push(`Hi ${friend.name}, quick Hisab update — net balance owed to me is *${formatRupees(net_paise)}*.`);
  } else if (net_paise < 0) {
    lines.push(`Hi ${friend.name}, quick Hisab update — I owe you *${formatRupees(-net_paise)}*.`);
  } else {
    lines.push(`Hi ${friend.name}, we are all settled up (₹0)!`);
  }

  const recent = items.slice(0, 5);
  if (recent.length > 0) {
    lines.push('');
    lines.push('Recent items:');
    for (const item of recent) {
      const sign = item.impact_paise > 0 ? `+${formatRupees(item.impact_paise)}` : formatRupees(item.impact_paise);
      lines.push(`• ${formatRelativeDate(item.date)} — ${item.title} (${sign})`);
    }
  }

  if (net_paise > 0 && me.upi_id) {
    lines.push('');
    lines.push(`UPI ID: ${me.upi_id}`);
  }
  return lines.join('\n');
}

export function buildUpiAppLinks({
  upiId,
  name,
  amountRupees,
  note = 'Hisab settlement',
}: {
  upiId?: string;
  name: string;
  amountRupees: number;
  note?: string;
}) {
  const cleanUpi = (upiId || '').trim();
  if (!cleanUpi || amountRupees <= 0) return null;
  const query = `pa=${encodeURIComponent(cleanUpi)}&pn=${encodeURIComponent(name)}&am=${amountRupees.toFixed(
    2
  )}&cu=INR&tn=${encodeURIComponent(note)}`;
  return {
    generic: `upi://pay?${query}`,
    gpay: `tez://upi/pay?${query}`,
    phonepe: `phonepe://pay?${query}`,
    paytm: `paytmmp://pay?${query}`,
  };
}
