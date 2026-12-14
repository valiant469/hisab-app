import React, { useState } from 'react';
import { IndianRupee, Users, ShieldCheck, ArrowRight } from 'lucide-react';
import { api } from '../api';
import type { User } from '../types';

const DEMO_USERS = [
  { username: 'aarav', name: 'Aarav', color: '#0f766e' },
  { username: 'priya', name: 'Priya', color: '#0369a1' },
  { username: 'rohan', name: 'Rohan', color: '#4338ca' },
  { username: 'sneha', name: 'Sneha', color: '#be185d' },
];

export function AuthScreen({ onSuccess }: { onSuccess: (user: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [upiId, setUpiId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login({ username, password })
          : await api.register({ name, username, password, upi_id: upiId });
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoLogin(demoUsername: string) {
    setError('');
    setLoading(true);
    try {
      const res = await api.login({ username: demoUsername, password: 'demo1234' });
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="h-[100dvh] md:min-h-screen md:h-auto bg-gradient-to-br from-teal-900 via-teal-800 to-slate-900 flex items-center justify-center p-3 sm:p-4 overflow-hidden md:overflow-y-auto pt-safe pb-safe">
      <div className="w-full max-w-4xl max-h-full grid md:grid-cols-2 bg-white rounded-2xl shadow-2xl overflow-hidden">
        {/* Desktop left panel (hidden on compact mobile to avoid scrolling) */}
        <div className="hidden md:flex bg-teal-700 text-white p-8 flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2 bg-white/15 px-3 py-1.5 rounded-full text-sm font-medium mb-6">
              <IndianRupee className="w-4 h-4" />
              <span>Multi-User Expense & Split Ledger</span>
            </div>
            <h1 className="text-3xl font-bold tracking-tight mb-3">
              Hisab ₹ — Never forget who paid what.
            </h1>
            <p className="text-teal-100 text-sm leading-relaxed mb-6">
              Track personal spending and friend-group bills in Indian Rupees. Everyone in your
              squad logs in and sees live balances—even for hangouts from 3 days ago.
            </p>
            <div className="space-y-3 text-sm">
              <div className="flex items-start gap-2.5">
                <Users className="w-4 h-4 mt-0.5 text-teal-200 shrink-0" />
                <span>Live multi-user sync via @username or 6-character group invite codes</span>
              </div>
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 mt-0.5 text-teal-200 shrink-0" />
                <span>Only your actual share counts toward your personal monthly budget</span>
              </div>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-teal-600/60">
            <p className="text-xs uppercase tracking-wider text-teal-200 font-semibold mb-2.5">
              Quick Demo (Test Multi-User Instantly)
            </p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_USERS.map((d) => (
                <button
                  key={d.username}
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoLogin(d.username)}
                  className="flex items-center justify-between bg-white/10 hover:bg-white/20 text-left px-3 py-2 rounded-lg text-xs font-medium transition cursor-pointer"
                >
                  <span>
                    {d.name} <span className="text-teal-200">@{d.username}</span>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-teal-200" />
                </button>
              ))}
            </div>
            <p className="text-[11px] text-teal-200 mt-2">
              Demo password for all 4 accounts:{' '}
              <code className="bg-black/20 px-1 rounded">demo1234</code>
            </p>
          </div>
        </div>

        {/* Form panel (fits single mobile screen cleanly) */}
        <div className="flex flex-col justify-between p-4 sm:p-6 md:p-8 max-h-full overflow-y-auto">
          {/* Compact mobile brand banner */}
          <div className="md:hidden flex items-center justify-between bg-teal-700 text-white px-3.5 py-2.5 rounded-xl mb-3 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                <IndianRupee className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="font-bold text-sm leading-tight">Hisab ₹</p>
                <p className="text-[11px] text-teal-100 truncate">Expenses & Friend Ledger</p>
              </div>
            </div>
          </div>

          <div className="flex bg-slate-100 p-1 rounded-xl mb-3 sm:mb-5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-lg transition cursor-pointer ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-lg transition cursor-pointer ${
                mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Vijay Mahto"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. vijay or aarav"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 4 characters"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            {mode === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  UPI ID <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <input
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="e.g. vijay@okicici"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            )}

            {error && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs px-3 py-2 rounded-xl">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold py-2.5 rounded-xl text-sm transition cursor-pointer"
            >
              {loading ? 'Please wait...' : mode === 'login' ? 'Sign In to Hisab ₹' : 'Create Account'}
            </button>
          </form>

          {/* Compact mobile quick demo bar */}
          <div className="md:hidden mt-3 pt-3 border-t border-slate-200 shrink-0">
            <p className="text-[11px] font-semibold text-slate-500 mb-1.5">
              Quick Demo (<code className="bg-slate-100 px-1 rounded">demo1234</code>):
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {DEMO_USERS.map((d) => (
                <button
                  key={d.username}
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoLogin(d.username)}
                  className="py-1.5 px-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold truncate cursor-pointer active:bg-teal-100"
                >
                  {d.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
