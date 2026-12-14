import React, { useEffect, useState } from 'react';
import { X, Smartphone, Copy, Check, Download, Wifi } from 'lucide-react';
import { api } from '../api';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function MobileInstallModal({
  installPrompt,
  onClearInstallPrompt,
  onClose,
}: {
  installPrompt: BeforeInstallPromptEvent | null;
  onClearInstallPrompt: () => void;
  onClose: () => void;
}) {
  const [lanUrls, setLanUrls] = useState<string[]>([]);
  const [copiedUrl, setCopiedUrl] = useState('');

  useEffect(() => {
    api
      .networkInfo()
      .then((res) => setLanUrls(res.urls || []))
      .catch(() => setLanUrls([]));
  }, []);

  async function handleInstallClick() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    onClearInstallPrompt();
  }

  function copyUrl(url: string) {
    navigator.clipboard.writeText(url);
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(''), 2000);
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden pb-safe">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-teal-700" />
            <h2 className="font-bold text-slate-900">Use on Android & iOS</h2>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[80dvh] overflow-y-auto">
          {installPrompt && (
            <button
              onClick={handleInstallClick}
              className="w-full flex items-center justify-center gap-2 bg-teal-700 hover:bg-teal-800 text-white font-semibold py-2.5 px-4 rounded-xl text-sm cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Install Hisab ₹ App on This Device
            </button>
          )}

          {/* LAN URL section */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Wifi className="w-4 h-4 text-teal-700" />
              <span>Open on Your Phone (Same Wi-Fi)</span>
            </div>
            {lanUrls.length === 0 ? (
              <p className="text-xs text-slate-500">
                Open this server’s URL on your phone browser while connected to the same Wi-Fi.
              </p>
            ) : (
              <div className="space-y-1.5">
                {lanUrls.map((url) => (
                  <div
                    key={url}
                    className="flex items-center justify-between bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs"
                  >
                    <code className="font-mono text-teal-800 font-semibold">{url}</code>
                    <button
                      onClick={() => copyUrl(url)}
                      className="inline-flex items-center gap-1 text-slate-600 hover:text-teal-700 font-semibold cursor-pointer"
                    >
                      {copiedUrl === url ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> Copy
                        </>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid gap-3 text-xs">
            <div className="border border-slate-200 rounded-xl p-3.5 space-y-1">
              <p className="font-bold text-slate-900">Android (Chrome)</p>
              <p className="text-slate-600">
                1. Open the URL above in <strong>Chrome</strong>.
                <br />
                2. Tap the <strong>⋮ Menu → Install app</strong> (or “Add to Home screen”).
              </p>
            </div>
            <div className="border border-slate-200 rounded-xl p-3.5 space-y-1">
              <p className="font-bold text-slate-900">iPhone / iPad (iOS Safari)</p>
              <p className="text-slate-600">
                1. Open the URL above in <strong>Safari</strong>.
                <br />
                2. Tap the <strong>Share</strong> icon (square with arrow) →{' '}
                <strong>Add to Home Screen</strong>.
              </p>
            </div>
          </div>

          <p className="text-[11px] text-slate-400">
            Note: For friends to access from outside your home Wi-Fi, host this Node server on a
            cloud host (Render, Railway, Fly.io, or VPS) with HTTPS.
          </p>
        </div>
      </div>
    </div>
  );
}
