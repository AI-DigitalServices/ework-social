'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuthStore } from '@/store/auth.store';
import api from '@/lib/api';
import { Loader2, CheckCircle2, AlertTriangle, Gift } from 'lucide-react';

/** Redeem a lifetime-deal code (AppSumo or giveaway) for the current workspace. */
export default function RedeemPage() {
  const { workspace, setWorkspace, addWorkspace } = useAuthStore();
  const workspaceId = workspace?.id;

  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [doneText, setDoneText] = useState('');
  const [created, setCreated] = useState<any>(null);

  // Prefill from ?code= if the link carries it.
  useEffect(() => {
    try {
      const c = new URLSearchParams(window.location.search).get('code');
      if (c) setCode(c);
    } catch {}
  }, []);

  const handleRedeem = async () => {
    if (!workspaceId || !code.trim()) return;
    setBusy(true); setError(''); setDoneText(''); setCreated(null);
    try {
      const res = await api.post(`/redeem/${workspaceId}`, { code: code.trim() });
      const ws = res.data?.workspace;
      if (ws?.id) {
        const entry = { id: ws.id, name: ws.name, slug: ws.slug, plan: ws.plan, isOwner: true, role: 'OWNER' as const };
        addWorkspace(entry);
        setCreated(entry);
        setDoneText(`Done. Your code unlocked a new ${res.data?.planDisplay || ''} lifetime workspace: ${ws.name}.`);
      } else {
        setDoneText(`Done. ${res.data?.planDisplay || 'Your'} plan is now active on this workspace.`);
      }
      setCode('');
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Could not redeem the code. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto py-10 px-4 space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
          <Gift className="w-6 h-6 text-blue-600" /> Redeem your code
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Paste your lifetime redemption code (from AppSumo or a community giveaway). It unlocks the plan on this workspace: {workspace?.name || 'your workspace'}.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <label className="block text-xs font-semibold text-slate-600">Redemption code</label>
        <input
          value={code}
          onChange={e => { setCode(e.target.value); setError(''); setDoneText(''); }}
          placeholder="EWS-XXXX-XXXX-XXXX-XXXX"
          autoComplete="off"
          spellCheck={false}
          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm outline-none focus:border-blue-500 font-mono uppercase"
        />
        <button
          onClick={handleRedeem}
          disabled={busy || !code.trim() || !workspaceId}
          className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-sm font-semibold rounded-lg"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
          {busy ? 'Checking the code' : 'Redeem'}
        </button>
        {error && <p className="text-xs text-red-600 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> {error}</p>}
        {doneText && (
          <p className="text-sm text-emerald-700 flex items-center gap-1">
            <CheckCircle2 className="w-4 h-4" /> {doneText}{' '}
            {created ? (
              <button onClick={() => { setWorkspace(created); window.location.href = '/dashboard'; }} className="underline font-semibold">Switch to it</button>
            ) : (
              <Link href="/dashboard" className="underline font-semibold">Go to your dashboard</Link>
            )}
          </p>
        )}
      </div>

      <p className="text-xs text-slate-400">
        The AI Agent includes a small number of runs a month. For more, connect your own Claude key in Settings, Integrations.
        Only workspace owners and admins can redeem a code. Each code unlocks one lifetime workspace: if this workspace already has one, your next code creates a new workspace on your account (up to 3).
      </p>
    </div>
  );
}
