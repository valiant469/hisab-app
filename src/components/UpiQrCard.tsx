import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, ExternalLink, QrCode } from 'lucide-react';
import { buildUpiAppLinks, formatRupees } from '../utils/format';

export function UpiQrCard({
  upiId,
  name,
  amountRupees,
  note = 'Hisab settlement',
  onUpiAppClick,
}: {
  upiId: string;
  name: string;
  amountRupees: number;
  note?: string;
  onUpiAppClick?: (appLabel: string) => void;
}) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [showQr, setShowQr] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);

  const links = buildUpiAppLinks({ upiId, name, amountRupees, note });

  useEffect(() => {
    if (!showQr || !links?.generic) return;
    QRCode.toDataURL(links.generic, {
      width: 220,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [showQr, links?.generic]);

  if (!links) return null;

  function handleCopyUpi() {
    navigator.clipboard.writeText(upiId);
    setCopiedUpi(true);
    setTimeout(() => setCopiedUpi(false), 2000);
  }

  return (
    <div className="bg-indigo-50/80 border border-indigo-200 rounded-xl p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold text-indigo-900 truncate">
            UPI ID: <span className="font-mono">{upiId}</span>
          </p>
          <p className="text-[10px] text-indigo-700">
            Copy UPI ID or scan QR in PhonePe / GPay / Paytm
          </p>
        </div>
        <button
          type="button"
          onClick={handleCopyUpi}
          className="inline-flex items-center gap-1 bg-white border border-indigo-200 hover:bg-indigo-100 text-indigo-800 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg shrink-0 cursor-pointer"
        >
          {copiedUpi ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          {copiedUpi ? 'Copied!' : 'Copy ID'}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setShowQr((s) => !s)}
          className="flex items-center justify-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold py-2 px-3 rounded-xl cursor-pointer"
        >
          <QrCode className="w-3.5 h-3.5" />
          {showQr ? 'Hide QR' : `Show QR (${formatRupees(Math.round(amountRupees * 100))})`}
        </button>
        <a
          href={links.generic}
          onClick={() => onUpiAppClick?.('UPI')}
          className="flex items-center justify-center gap-1.5 bg-white border border-indigo-200 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold py-2 px-3 rounded-xl"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          Open UPI App
        </a>
      </div>

      {showQr && qrDataUrl && (
        <div className="flex flex-col items-center bg-white rounded-xl p-3 border border-indigo-100">
          <img src={qrDataUrl} alt={`UPI QR for ${name}`} className="w-40 h-40" />
          <p className="text-[11px] text-slate-500 mt-1 text-center">
            Scan with any UPI app to pay {formatRupees(Math.round(amountRupees * 100))}
          </p>
        </div>
      )}
    </div>
  );
}
