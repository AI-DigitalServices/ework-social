'use client';

import { useState, useEffect, useCallback } from 'react';
import PlatformIcon from '@/components/ui/PlatformIcon';
import { CheckCircle, Plus, Trash2, ExternalLink, RefreshCw, AlertCircle } from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import api from '@/lib/api';
import { usePlanLimits } from '@/hooks/usePlanLimits';
import BlueskyConnectModal from '@/components/settings/BlueskyConnectModal';
import { ConfirmDialog } from '@/components/patterns';
import { Dialog } from '@/components/ui';

const allPlatforms = [
  { id: 'facebook',  name: 'Facebook',          description: 'Pages, posts, analytics & auto-responder',        phase: 1, apiPlatform: 'FACEBOOK'  },
  { id: 'instagram', name: 'Instagram',          description: 'Feed, Reels, Stories & DM auto-responder',        phase: 1, apiPlatform: 'INSTAGRAM' },
  { id: 'linkedin',  name: 'LinkedIn',           description: 'Company pages & personal profiles',               phase: 1, apiPlatform: 'LINKEDIN'  },
  { id: 'bluesky',   name: 'Bluesky',            description: 'Posts, threads & growing global audience',        phase: 1, apiPlatform: 'BLUESKY'   },
  { id: 'twitter',   name: 'Twitter / X',        description: '@Mentions pulled into inbox every 10 min — free', phase: 1, apiPlatform: 'TWITTER'   },
  { id: 'tiktok',    name: 'TikTok',             description: 'Video posts & analytics',                         phase: 1, apiPlatform: 'TIKTOK'    },
  { id: 'youtube',   name: 'YouTube',            description: 'Videos, shorts & channel analytics',              phase: 1, apiPlatform: 'YOUTUBE'   },
  { id: 'google-business', name: 'Google Business Profile', description: 'Post updates to your Google Search & Maps listing', phase: 1, apiPlatform: 'GOOGLE_BUSINESS' },
  { id: 'threads',   name: 'Threads',            description: 'Posts, replies & growing Meta audience',          phase: 1, apiPlatform: 'THREADS'   },
  { id: 'pinterest', name: 'Pinterest',          description: 'Pins, boards & analytics',                        phase: 3, apiPlatform: 'PINTEREST' },
  { id: 'whatsapp',  name: 'WhatsApp Business',  description: 'Broadcasts & auto-responder',                     phase: 3, apiPlatform: 'WHATSAPP'  },
  { id: 'telegram',  name: 'Telegram',           description: 'Channel posts & bot auto-responder',              phase: 4, apiPlatform: 'TELEGRAM'  },
  { id: 'reddit',    name: 'Reddit',             description: 'Subreddit posts & community management',          phase: 4, apiPlatform: 'REDDIT'    },
];

// Hidden until Google approves our API project (flip NEXT_PUBLIC_GBP_ENABLED=true on Vercel).
const GBP_ON = process.env.NEXT_PUBLIC_GBP_ENABLED === 'true';
const platforms = allPlatforms.filter((p) => p.id !== 'google-business' || GBP_ON);

const platformColors: Record<string, { border: string; bg: string; text: string; badge: string }> = {
  FACEBOOK:  { border: 'border-blue-200',  bg: 'bg-blue-50',  text: 'text-blue-700',  badge: 'bg-blue-100 text-blue-700' },
  INSTAGRAM: { border: 'border-pink-200',  bg: 'bg-pink-50',  text: 'text-pink-700',  badge: 'bg-pink-100 text-pink-700' },
  LINKEDIN:  { border: 'border-blue-300',  bg: 'bg-blue-50',  text: 'text-blue-800',  badge: 'bg-blue-100 text-blue-800' },
  TWITTER:   { border: 'border-slate-300', bg: 'bg-slate-50', text: 'text-slate-800', badge: 'bg-slate-100 text-slate-800' },
  TIKTOK:    { border: 'border-slate-300', bg: 'bg-slate-50', text: 'text-slate-900', badge: 'bg-slate-100 text-slate-900' },
  YOUTUBE:   { border: 'border-red-200',   bg: 'bg-red-50',   text: 'text-red-600',   badge: 'bg-red-100 text-red-600' },
  GOOGLE_BUSINESS: { border: 'border-emerald-200', bg: 'bg-emerald-50', text: 'text-emerald-700', badge: 'bg-emerald-100 text-emerald-700' },
  BLUESKY:   { border: 'border-sky-200',   bg: 'bg-sky-50',   text: 'text-sky-700',   badge: 'bg-sky-100 text-sky-700' },
  THREADS:   { border: 'border-slate-300',  bg: 'bg-slate-50',  text: 'text-slate-800',  badge: 'bg-slate-100 text-slate-800' },
  default:   { border: 'border-slate-200', bg: 'bg-slate-50', text: 'text-slate-700', badge: 'bg-slate-100 text-slate-700' },
};

const phaseLabels: Record<number, string> = {
  1: 'Available now',
  3: 'Coming soon',
};

interface ConnectedAccount {
  id: string;
  platform: string;
  accountName: string;
  accountId: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/* ── Twitter OAuth 2.0 connect modal ─────────────────────── */
function TwitterConnectModal({ onClose }: { onClose: () => void }) {
  const { workspace, token } = useAuthStore();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleOAuth = async () => {
    if (!workspace?.id || !token) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/twitter/auth-url?workspaceId=${workspace.id}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.message || 'Could not generate Twitter authorisation URL');
      }
      const { url } = await res.json();
      // Hand off to Twitter — callback lands back at /twitter/callback on the API
      window.location.href = url;
    } catch (err: any) {
      setError(err.message || 'Something went wrong. Please try again.');
      setLoading(false);
    }
  };

  return (
    <Dialog bare open onOpenChange={(o) => { if (!o) onClose(); }} title="Connect Twitter / X">
      <div style={{ background: '#fff', borderRadius: 20, padding: 32, width: 420, boxShadow: '0 24px 64px rgba(0,0,0,0.2)' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 24 }}>
          <div style={{ width: 48, height: 48, borderRadius: 14, background: 'linear-gradient(135deg,#1DA1F2,#0d8bd9)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 14px rgba(29,161,242,0.4)' }}>
            <span style={{ color: '#fff', fontSize: 22, fontWeight: 900 }}>𝕏</span>
          </div>
          <div>
            <h3 style={{ fontSize: 17, fontWeight: 800, color: '#1E293B' }}>Connect Twitter / X</h3>
            <p style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>Authorise eWork Social to read @mentions & send replies</p>
          </div>
        </div>

        {/* What you get */}
        <div style={{ background: 'linear-gradient(135deg,rgba(16,185,129,0.08),rgba(5,150,105,0.05))', border: '1px solid rgba(16,185,129,0.25)', borderRadius: 12, padding: '12px 14px', marginBottom: 20 }}>
          <p style={{ fontSize: 12, fontWeight: 700, color: '#059669', marginBottom: 6 }}>What you'll be able to do</p>
          <ul style={{ margin: 0, padding: '0 0 0 16px', listStyle: 'disc' }}>
            <li style={{ fontSize: 12, color: '#374151', marginBottom: 3 }}>@Mentions pulled into Engagement Hub every 10 min</li>
            <li style={{ fontSize: 12, color: '#374151', marginBottom: 3 }}>Reply to mentions directly from your inbox</li>
            <li style={{ fontSize: 12, color: '#374151' }}>Secure OAuth 2.0 — we never store your password</li>
          </ul>
        </div>

        {error && (
          <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 10, padding: '10px 14px', marginBottom: 16 }}>
            <p style={{ fontSize: 12, color: '#DC2626', margin: 0 }}>{error}</p>
          </div>
        )}

        {/* Buttons */}
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            onClick={onClose}
            style={{ flex: 1, padding: '11px', borderRadius: 12, border: '1.5px solid #E2E8F0', background: '#F8FAFC', color: '#64748B', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}
          >
            Cancel
          </button>
          <button
            onClick={handleOAuth}
            disabled={loading}
            style={{ flex: 2, padding: '11px', borderRadius: 12, border: 'none', background: loading ? '#E2E8F0' : 'linear-gradient(135deg,#1DA1F2,#0d8bd9)', color: loading ? '#94A3B8' : '#fff', fontWeight: 800, fontSize: 13, cursor: loading ? 'not-allowed' : 'pointer', boxShadow: loading ? 'none' : '0 4px 14px rgba(29,161,242,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
          >
            {loading ? (
              <>
                <span style={{ display: 'inline-block', width: 14, height: 14, border: '2px solid #94A3B8', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                Redirecting…
              </>
            ) : (
              <>
                <span style={{ fontWeight: 900, fontSize: 15 }}>𝕏</span>
                Authorise with Twitter
              </>
            )}
          </button>
        </div>
        <p style={{ fontSize: 11, color: '#94A3B8', textAlign: 'center', marginTop: 12 }}>
          You'll be redirected to Twitter to approve access, then brought back here automatically.
        </p>
      </div>
    </Dialog>
  );
}

/* ── Google Business: choose which locations to connect ───── */
function GbpPickModal({ remaining, onClose, onDone }: { remaining: number | null; onClose: () => void; onDone: (n: number) => void }) {
  const { workspace } = useAuthStore();
  const [items, setItems] = useState<{ id: string; accountName: string }[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!workspace?.id) return;
    api.get(`/social/gbp/pending?workspaceId=${workspace.id}`)
      .then((res) => {
        const list: { id: string; accountName: string }[] = res.data || [];
        setItems(list);
        const cap = remaining === null ? list.length : Math.max(0, remaining);
        setPicked(list.slice(0, cap).map((i) => i.id));
      })
      .catch(() => setError('Could not load your locations. Please connect again.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace?.id]);

  const full = remaining !== null && picked.length >= remaining;
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : full ? p : [...p, id]));

  const submit = async (ids: string[]) => {
    if (!workspace?.id) return;
    setSaving(true);
    setError('');
    try {
      const res = await api.post('/social/gbp/confirm', { workspaceId: workspace.id, accountIds: ids });
      onDone(res.data?.connected ?? 0);
    } catch {
      setError('Could not save your choice. Please try again.');
      setSaving(false);
    }
  };

  return (
    <Dialog bare open onOpenChange={(o) => { if (!o && !saving) submit([]); }} title="Choose Google Business locations">
      <div style={{ background: '#fff', borderRadius: 20, padding: 28, width: 440, maxWidth: '92vw', boxShadow: '0 24px 64px rgba(0,0,0,0.2)' }}>
        <h3 style={{ fontSize: 17, fontWeight: 800, color: '#1E293B', marginBottom: 4 }}>Choose locations to connect</h3>
        <p style={{ fontSize: 12, color: '#64748B', marginBottom: 16 }}>
          Pick the Google Business Profiles you want to post to from eWork Social. You can disconnect any of them later.
          {remaining !== null ? ` Your plan has room for ${Math.max(0, remaining)} more account(s).` : ''}
        </p>
        {error && <p style={{ fontSize: 12, color: '#DC2626', marginBottom: 12 }}>{error}</p>}
        {items === null && !error && <p style={{ fontSize: 13, color: '#64748B' }}>Loading…</p>}
        {items !== null && items.length === 0 && <p style={{ fontSize: 13, color: '#64748B' }}>No locations waiting. Connect again to refresh the list.</p>}
        <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(items || []).map((i) => {
            const on = picked.includes(i.id);
            const blocked = !on && full;
            return (
              <label key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', border: `1.5px solid ${on ? '#1E8E5A' : '#E2E8F0'}`, borderRadius: 12, background: on ? '#F0FDF4' : '#fff', opacity: blocked ? 0.5 : 1, cursor: blocked ? 'not-allowed' : 'pointer' }}>
                <input type="checkbox" checked={on} disabled={blocked || saving} onChange={() => toggle(i.id)} />
                <span style={{ fontSize: 13, fontWeight: 600, color: '#1E293B' }}>{i.accountName}</span>
              </label>
            );
          })}
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          <button onClick={() => submit([])} disabled={saving} style={{ flex: 1, padding: 11, borderRadius: 12, border: '1.5px solid #E2E8F0', background: '#F8FAFC', color: '#64748B', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
            Cancel
          </button>
          <button onClick={() => submit(picked)} disabled={saving || picked.length === 0} style={{ flex: 2, padding: 11, borderRadius: 12, border: 'none', background: saving || picked.length === 0 ? '#E2E8F0' : '#1E8E5A', color: saving || picked.length === 0 ? '#94A3B8' : '#fff', fontWeight: 800, fontSize: 13, cursor: saving || picked.length === 0 ? 'not-allowed' : 'pointer' }}>
            {saving ? 'Saving…' : `Connect ${picked.length} location${picked.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** Public profile URL for platforms where the stored name is a real handle. */
function profileUrl(platform: string, name: string): string | null {
  const h = String(name || '').replace(/^@+/, '').trim();
  if (!h) return null;
  switch (platform) {
    case 'TWITTER': return `https://x.com/${encodeURIComponent(h)}`;
    case 'BLUESKY': return `https://bsky.app/profile/${encodeURIComponent(h)}`;
    case 'INSTAGRAM': return `https://www.instagram.com/${encodeURIComponent(h)}`;
    case 'THREADS': return `https://www.threads.net/@${encodeURIComponent(h)}`;
    case 'TIKTOK': return `https://www.tiktok.com/@${encodeURIComponent(h)}`;
    default: return null;
  }
}

export default function SocialAccountsTab() {
  const { workspace, token } = useAuthStore();
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([]);
  // Real limit from the server (same source as Plan & Billing). No hardcoded number.
  const { data: planData } = usePlanLimits();
  const maxAccounts: number | null = planData?.limits?.maxSocialAccounts ?? null;
  const isUnlimited = maxAccounts !== null && maxAccounts >= 100000;
  const maxLabel = maxAccounts === null ? '...' : String(maxAccounts);
  const [loading, setLoading] = useState(true);
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [pendingDisconnect, setPendingDisconnect] = useState<{ id: string; name: string } | null>(null);
  const [resyncing, setResyncing] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [showBlueskyModal, setShowBlueskyModal] = useState(false);
  const [showTwitterModal, setShowTwitterModal] = useState(false);
  const [showGbpPick, setShowGbpPick] = useState(false);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const loadAccounts = useCallback(async () => {
    if (!workspace?.id || !token) return;
    setLoading(true);
    try {
      const res = await api.get(`/social/accounts?workspaceId=${workspace.id}`);
      setAccounts(res.data);
    } catch (err) {
      console.error('Failed to load accounts:', err);
    } finally {
      setLoading(false);
    }
  }, [workspace?.id, token]);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const success = params.get('success');
    const error = params.get('error');
    if (params.get('gbp') === 'pick') {
      setShowGbpPick(true);
      window.history.replaceState({}, '', window.location.pathname + '?tab=social');
      return;
    }
    if (success === 'connected') {
      showToast('success', '✅ Account connected! Your mentions will appear in the Engagement Hub shortly.');
      window.history.replaceState({}, '', window.location.pathname + '?tab=social');
      setTimeout(() => loadAccounts(), 2000);
    } else if (error === 'cancelled') {
      showToast('error', 'Connection was cancelled.');
      window.history.replaceState({}, '', window.location.pathname + '?tab=social');
    } else if (error === 'no_pages') {
      showToast('error', '⚠️ No Pages found. Make sure you have the Administrator role on the pages you want to connect.');
      window.history.replaceState({}, '', window.location.pathname + '?tab=social');
    } else if (error === 'no_locations') {
      showToast('error', 'No Google Business Profile found on that Google account. Sign in with the account that manages your business.');
      window.history.replaceState({}, '', window.location.pathname + '?tab=social');
    } else if (error === 'gbp_error') {
      showToast('error', 'Google could not complete the request. Please try again in a few minutes.');
      window.history.replaceState({}, '', window.location.pathname + '?tab=social');
    } else if (error === 'failed') {
      showToast('error', '❌ Connection failed. Please try again.');
      window.history.replaceState({}, '', window.location.pathname + '?tab=social');
    }
  }, [loadAccounts]);

  const handleConnectLinkedInOrg = async () => {
    if (!workspace?.id || !token) return;
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/social/linkedin-org/auth-url?workspaceId=${workspace.id}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (res.ok) {
        const { url } = await res.json();
        window.location.href = url;
      } else {
        showToast('error', 'Could not start LinkedIn Company Pages connection. Try again.');
      }
    } catch {
      showToast('error', 'Network error. Please try again.');
    }
  };

  const handleConnect = async (platformId: string) => {
    if (!workspace?.id || !token) return;
    if (platformId === 'bluesky') { setShowBlueskyModal(true); return; }
    if (platformId === 'twitter') { setShowTwitterModal(true); return; }
    if (!['facebook', 'instagram', 'linkedin', 'tiktok', 'youtube', 'threads', 'google-business'].includes(platformId)) return;
    try {
      const authUrlEndpoint = 
        platformId === 'linkedin' ? 'linkedin/auth-url' :
        platformId === 'tiktok' ? 'tiktok/auth-url' :
        platformId === 'youtube' ? 'youtube/auth-url' :
        platformId === 'google-business' ? 'gbp/auth-url' :
        platformId === 'threads' ? 'threads/auth-url' :
        'facebook/auth-url';
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/social/${authUrlEndpoint}?workspaceId=${workspace.id}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        const { url } = await res.json();
        window.location.href = url;
      } else {
        showToast('error', 'We could not start the connection just now. Please try again in a moment, and contact support if it keeps happening.');
      }
    } catch (err) {
      showToast('error', 'Network error. Please try again.');
    }
  };

  const handleDisconnect = async (accountId: string, accountName: string) => {
    if (!workspace?.id || !token) return;
    setDisconnecting(accountId);
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/social/accounts/${accountId}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ workspaceId: workspace.id }),
        }
      );
      if (res.ok) {
        setAccounts(prev => prev.filter(a => a.id !== accountId));
        showToast('success', `Disconnected ${accountName}`);
      }
    } catch (err) {
      showToast('error', 'Failed to disconnect. Try again.');
    } finally {
      setDisconnecting(null);
      setPendingDisconnect(null);
    }
  };

  const handleResyncWebhooks = async () => {
    if (!workspace?.id) return;
    setResyncing(true);
    try {
      const res = await api.post('/social/resync-webhooks', { workspaceId: workspace.id });
      const ok = res.data?.resynced?.filter((r: any) => r.ok).length ?? 0;
      showToast('success', `Resynced ${ok} Meta account(s). New comments & DMs will now flow to the Engagement Hub.`);
    } catch {
      showToast('error', 'Could not resync webhooks. Try again.');
    } finally {
      setResyncing(false);
    }
  };

  const getConnectedAccount = (apiPlatform: string) =>
    accounts.find(a => a.platform === apiPlatform);

  return (
    <div className="space-y-8 relative">

      {/* Toast */}
      {toast && (
        <div className={`fixed top-6 right-6 z-50 flex items-center gap-3 px-5 py-3 rounded-xl shadow-lg text-sm font-medium ${
          toast.type === 'success' ? 'bg-green-600 text-white' : 'bg-red-600 text-white'
        }`}>
          {toast.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          {toast.message}
        </div>
      )}

      {/* Connected count bar */}
      <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex items-center justify-between">
        <div>
          <p className="font-semibold text-blue-800">
            {loading ? '...' : accounts.length}{isUnlimited ? '' : ` of ${maxLabel}`} accounts connected
          </p>
          <p className="text-blue-600 text-sm mt-0.5">{isUnlimited ? 'Your current plan includes unlimited social accounts' : `Your current plan allows up to ${maxLabel} social accounts`}</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleResyncWebhooks}
            disabled={resyncing}
            title="Re-subscribe connected Facebook & Instagram accounts to comment/message webhooks"
            className="text-xs font-semibold text-blue-700 hover:bg-blue-100 px-3 py-2 rounded-lg transition disabled:opacity-50"
          >
            {resyncing ? 'Resyncing…' : 'Resync webhooks'}
          </button>
          <button onClick={loadAccounts} className="p-2 text-blue-500 hover:text-blue-700 hover:bg-blue-100 rounded-lg transition" title="Refresh">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <div className="w-32 h-2 bg-blue-200 rounded-full overflow-hidden">
            <div className="h-full bg-blue-600 rounded-full transition-all" style={{ width: `${maxAccounts && !isUnlimited ? Math.min(100, (accounts.length / maxAccounts) * 100) : 0}%` }} />
          </div>
        </div>
      </div>

      {/* Platforms by phase */}
      {[1, 3].map(phase => (
        <div key={phase}>
          <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-4">{phaseLabels[phase]}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {platforms.filter(p => (phase === 3 ? p.phase >= 3 : p.phase === phase)).map(platform => {
              const account = getConnectedAccount(platform.apiPlatform);
              const isConnected = !!account;
              const isLocked = phase > 1;
              const colors = platformColors[platform.apiPlatform] || platformColors.default;
              const isDisconnecting = disconnecting === account?.id;
              // Google Business can hold several locations, so its card lists them all.
              const isMulti = platform.apiPlatform === 'GOOGLE_BUSINESS';
              const locs = isMulti ? accounts.filter(a => a.platform === 'GOOGLE_BUSINESS') : [];

              return (
                <div key={platform.id} className={`border rounded-xl p-5 transition-all ${isConnected ? `${colors.border} ${colors.bg}` : 'border-slate-200 bg-white'}`}>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <PlatformIcon platform={platform.apiPlatform} size="lg" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-semibold text-slate-800">{platform.name}</p>
                          {isConnected && <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />}
                        </div>
                        <p className="text-slate-500 text-xs mt-0.5">{platform.description}</p>
                        {account && isMulti && (
                          <span className={`inline-block text-xs font-medium mt-1.5 px-2 py-0.5 rounded-full ${colors.badge}`}>
                            {locs.length} location{locs.length === 1 ? '' : 's'} connected
                          </span>
                        )}
                        {account && !isMulti && (
                          <span className={`inline-block text-xs font-medium mt-1.5 px-2 py-0.5 rounded-full ${colors.badge}`}>
                            @{String(account.accountName).replace(/^@+/, '')} · {new Date(account.updatedAt).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0 ml-2">
                      {isConnected && isMulti ? (
                        <>
                          <span title={`${locs.length} connected`} className="w-7 h-7 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">{locs.length}</span>
                          <button
                            onClick={() => handleConnect(platform.id)}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white border border-emerald-300 text-emerald-700 hover:bg-emerald-50 transition"
                          >
                            <Plus className="w-3 h-3" />Add
                          </button>
                        </>
                      ) : isConnected ? (
                        <>
                          {profileUrl(platform.apiPlatform, account.accountName) && (
                            <a href={profileUrl(platform.apiPlatform, account.accountName) as string} target="_blank" rel="noopener noreferrer" title="Open profile" className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-white rounded-lg transition"><ExternalLink className="w-4 h-4" /></a>
                          )}
                          <button onClick={() => setPendingDisconnect({ id: account.id, name: account.accountName })} disabled={isDisconnecting} className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition disabled:opacity-50">
                            {isDisconnecting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => !isLocked && handleConnect(platform.id)}
                          disabled={isLocked}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${isLocked ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-blue-600 text-white hover:bg-blue-700'}`}
                        >
                          {isLocked ? '🔒 Coming Soon' : <><Plus className="w-3 h-3" />Connect</>}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Google Business: every connected location, each removable on its own */}
                  {isMulti && locs.length > 0 && (
                    <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #A7F3D0', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {locs.map(l => (
                        <div key={l.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 10px', background: '#fff', borderRadius: 10, border: '1px solid #D1FAE5' }}>
                          <span style={{ fontSize: 12, fontWeight: 600, color: '#1E293B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.accountName}</span>
                          <button
                            onClick={() => setPendingDisconnect({ id: l.id, name: l.accountName })}
                            title="Disconnect this location"
                            className="p-1 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition flex-shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* LinkedIn Company Pages — second OAuth app (Community Management API) */}
                  {platform.id === 'linkedin' && (
                    <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div>
                        <p style={{ fontSize: 12, fontWeight: 600, color: '#1E293B' }}>Company Pages</p>
                        <p style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                          {accounts.filter(a => a.platform === 'LINKEDIN' && a.accountId?.startsWith('urn:li:')).length > 0
                            ? `${accounts.filter(a => a.platform === 'LINKEDIN' && a.accountId?.startsWith('urn:li:')).length} page(s) connected`
                            : 'Connect your agency & brand pages'}
                        </p>
                      </div>
                      <button
                        onClick={handleConnectLinkedInOrg}
                        style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', borderRadius: 8, border: '1.5px solid #0077B5', background: 'transparent', color: '#0077B5', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                      >
                        <Plus size={11} />
                        Connect Pages
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <p className="text-sm text-slate-500">
        Missing a platform? <a href="mailto:support@eworksocial.com?subject=Platform%20request" className="text-blue-600 font-medium hover:underline">Tell us which one</a> and we will consider it.
      </p>

      {showBlueskyModal && (
        <BlueskyConnectModal
          onClose={() => setShowBlueskyModal(false)}
          onConnected={() => { loadAccounts(); showToast('success', '🦋 Bluesky connected successfully!'); }}
        />
      )}

      {showTwitterModal && (
        <TwitterConnectModal
          onClose={() => setShowTwitterModal(false)}
        />
      )}

      {showGbpPick && (
        <GbpPickModal
          remaining={maxAccounts === null || isUnlimited ? null : Math.max(0, maxAccounts - accounts.length)}
          onClose={() => setShowGbpPick(false)}
          onDone={(n) => {
            setShowGbpPick(false);
            loadAccounts();
            if (n > 0) showToast('success', `✅ ${n} Google Business location(s) connected.`);
          }}
        />
      )}

      {/* Disconnect confirmation — disconnecting stops publishing and needs re-auth */}
      <ConfirmDialog
        open={!!pendingDisconnect}
        onOpenChange={(o) => { if (!o) setPendingDisconnect(null); }}
        title={pendingDisconnect ? `Disconnect ${pendingDisconnect.name}?` : 'Disconnect account?'}
        description="Scheduled posts to this account will stop publishing until you reconnect."
        confirmLabel="Disconnect"
        cancelLabel="Keep connected"
        destructive
        isLoading={!!disconnecting}
        onConfirm={() => {
          if (pendingDisconnect) handleDisconnect(pendingDisconnect.id, pendingDisconnect.name);
        }}
      />
    </div>
  );
}
