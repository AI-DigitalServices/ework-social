'use client';

import { useState, useEffect, useRef } from 'react';
import { X, Calendar, Send, FileText, Clock, Zap, CheckCircle, Copy, Lock, ImagePlus, Trash2, Film, Sparkles, FolderOpen, Smartphone } from 'lucide-react';
import AiCaptionDrawer from '@/components/scheduler/AiCaptionDrawer';
import { createPostAction, publishNowAction } from '@/actions/scheduler.actions';
import { useAuthStore } from '@/store/auth.store';
import PlatformIcon from '@/components/ui/PlatformIcon';
import { usePlanLimits } from '@/hooks/usePlanLimits';
import { uploadMedia } from '@/lib/supabase';
import AssetPickerModal from '@/components/creative-hub/AssetPickerModal';
import { useRouter } from 'next/navigation';

const platformLimits: Record<string, { limit: number; label: string }> = {
  TWITTER:   { limit: 280,   label: 'Twitter/X' },
  INSTAGRAM: { limit: 2200,  label: 'Instagram' },
  FACEBOOK:  { limit: 63206, label: 'Facebook' },
  LINKEDIN:  { limit: 3000,  label: 'LinkedIn' },
  TIKTOK:    { limit: 2200,  label: 'TikTok' },
  YOUTUBE:   { limit: 5000,  label: 'YouTube' },
  THREADS:   { limit: 500,   label: 'Threads' },
  BLUESKY:   { limit: 300,   label: 'Bluesky' },
  GOOGLE_BUSINESS: { limit: 1500, label: 'Google Business' },
};

/* ── Google Business post checks (Google's photo guidelines + posts policy) ── */
type GbpMediaIssue = { level: 'block' | 'note'; msg: string };
const GBP_REGULATED = /\b(alcohol|beer|wine|vodka|whisk(?:e)?y|tobacco|cigarettes?|vape|casino|betting|gambling|forex|firearms?|fireworks|cannabis|prescription|loans?)\b/i;

const hasPhoneNumber = (text: string) =>
  (text.match(/\+?\d[\d\s().-]{7,}\d/g) || []).some((m) => m.replace(/\D/g, '').length >= 9);

async function checkGbpUrl(url: string): Promise<GbpMediaIssue | null> {
  if (/\.(mp4|mov|avi|webm)(\?.*)?$/i.test(url)) {
    return { level: 'note', msg: 'Google Business posts use one photo, so this video will be skipped.' };
  }
  if (!/\.(jpe?g|png)(\?.*)?$/i.test(url)) {
    return { level: 'block', msg: 'Google Business only accepts JPG or PNG images.' };
  }
  try {
    const head = await fetch(url, { method: 'HEAD' });
    const len = Number(head.headers.get('content-length') || 0);
    if (len > 0 && len < 10 * 1024) return { level: 'block', msg: 'This image is under 10 KB. Google needs 10 KB to 5 MB.' };
    if (len > 5 * 1024 * 1024) return { level: 'block', msg: 'This image is over 5 MB. Google needs 10 KB to 5 MB.' };
  } catch {
    /* size unknown (e.g. HEAD not allowed): rely on the other checks */
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const min = Math.min(img.naturalWidth, img.naturalHeight);
      if (min < 250) resolve({ level: 'block', msg: `This image is ${img.naturalWidth}×${img.naturalHeight}. Google's minimum is 250×250.` });
      else if (min < 720) resolve({ level: 'note', msg: `An image under 720×720 works but may look soft on Google.` });
      else resolve(null);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

const platformTips: Record<string, string> = {
  TWITTER:   'Keep it punchy. Use hashtags wisely. Max 280 chars.',
  INSTAGRAM: 'Use emojis, line breaks & hashtags. First 125 chars show before "more".',
  FACEBOOK:  'Conversational tone works best. Ask questions to boost engagement.',
  LINKEDIN:  'Professional tone. Start with a hook. Add value before the CTA.',
  TIKTOK:    'Casual & fun. Use trending sounds references & hashtags.',
  YOUTUBE:   'Front-load keywords. Include timestamps & links in description.',
  GOOGLE_BUSINESS: 'Short, local and useful: offers, news, new listings. Max 1,500 chars. One JPG/PNG image is used.',
};

const bestTimes: Record<string, { times: string[]; days: string; tip: string }> = {
  INSTAGRAM: { times: ['09:00', '11:00', '13:00', '19:00'], days: 'Tue – Fri', tip: '9–11am & 7–9pm your local time' },
  FACEBOOK:  { times: ['09:00', '13:00', '15:00', '20:00'], days: 'Wed – Fri', tip: '1–4pm & 8pm your local time' },
  TWITTER:   { times: ['08:00', '12:00', '17:00', '21:00'], days: 'Mon – Thu', tip: '8–10am & 5–9pm your local time' },
  LINKEDIN:  { times: ['08:00', '10:00', '17:00', '18:00'], days: 'Tue – Thu', tip: '8–10am & 5–6pm your local time' },
  TIKTOK:    { times: ['07:00', '14:00', '19:00', '21:00'], days: 'Tue – Sat', tip: '7am, 2pm & 7–9pm your local time' },
  YOUTUBE:   { times: ['14:00', '15:00', '16:00', '17:00'], days: 'Thu – Sat', tip: '2–5pm your local time' },
};

const platformColors: Record<string, string> = {
  INSTAGRAM: 'from-purple-500 to-pink-500',
  FACEBOOK:  'from-blue-600 to-blue-700',
  TWITTER:   'from-sky-400 to-sky-500',
  LINKEDIN:  'from-blue-700 to-blue-800',
  TIKTOK:    'from-slate-800 to-slate-900',
  YOUTUBE:   'from-red-500 to-red-600',
  THREADS:   'from-slate-700 to-slate-800',
};

interface Props {
  accounts: any[];
  onClose: () => void;
  onCreated: (post: any) => void;
}

export default function CreatePostModal({ accounts, onClose, onCreated }: Props) {
  const { workspace } = useAuthStore();
  const router = useRouter();
  const { data: planData } = usePlanLimits();
  const canUsePerPlatformEditor = planData?.limits?.perPlatformEditorEnabled ?? false;
  const isAtPostLimit = planData ? planData.usage.postsThisMonth >= planData.limits.maxPostsPerMonth : false;

  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>(
    accounts.length > 0 ? [accounts[0].id] : []
  );
  const [contentMap, setContentMap] = useState<Record<string, string>>({});
  const [activeTab, setActiveTab] = useState<string>(accounts[0]?.id || '');
  const [scheduledAt, setScheduledAt] = useState('');
  const [loading, setLoading] = useState(false);
  const [showBestTimes, setShowBestTimes] = useState(false);
  const [syncMode, setSyncMode] = useState(true);
  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [showAssetPicker, setShowAssetPicker] = useState(false);
  const [showAiDrawer, setShowAiDrawer] = useState(false);
  const [aspectWarnings, setAspectWarnings] = useState<string[]>([]);
  const [gbpMedia, setGbpMedia] = useState<Record<string, GbpMediaIssue>>({});
  const gbpChecked = useRef<Set<string>>(new Set());

  const selectedAccounts = accounts.filter(a => selectedAccountIds.includes(a.id));
  const instagramSelected = selectedAccounts.some(a => a.platform === 'INSTAGRAM');
  const instagramNeedsImage = instagramSelected && mediaUrls.length === 0;

  // Google Business guidance: only active when a Google Business location is selected.
  const gbpSelected = selectedAccounts.some(a => a.platform === 'GOOGLE_BUSINESS');
  const gbpText = selectedAccounts.filter(a => a.platform === 'GOOGLE_BUSINESS').map(a => contentMap[a.id] || '').join('\n');
  const gbpBlockMsgs = gbpSelected
    ? Array.from(new Set(mediaUrls.filter(u => gbpMedia[u]?.level === 'block').map(u => gbpMedia[u].msg)))
    : [];
  const gbpNotes: string[] = [];
  if (gbpSelected) {
    if (hasPhoneNumber(gbpText)) gbpNotes.push('Your text contains a phone number. Google may reject posts with a number it cannot match to this business.');
    if (GBP_REGULATED.test(gbpText)) gbpNotes.push('Posts about regulated products (alcohol, tobacco, gambling, loans and similar) can be rejected. Avoid describing the products.');
    mediaUrls.forEach(u => { if (gbpMedia[u]?.level === 'note') gbpNotes.push(gbpMedia[u].msg); });
    if (mediaUrls.filter(u => /\.(jpe?g|png)(\?.*)?$/i.test(u)).length > 1) gbpNotes.push('Only the first photo is used for Google Business posts.');
  }
  const gbpNoteList = Array.from(new Set(gbpNotes));

  useEffect(() => {
    if (!gbpSelected) return;
    mediaUrls.forEach((url) => {
      if (gbpChecked.current.has(url)) return;
      gbpChecked.current.add(url);
      checkGbpUrl(url).then((res) => { if (res) setGbpMedia((p) => ({ ...p, [url]: res })); });
    });
  }, [gbpSelected, mediaUrls]);
  const activeAccount = accounts.find(a => a.id === activeTab) || selectedAccounts[0];
  const activePlatform = activeAccount?.platform || 'INSTAGRAM';
  const activeContent = contentMap[activeTab] || '';
  const activeLimit = platformLimits[activePlatform]?.limit || 2200;
  const activeCount = activeContent.length;
  const bestTimeConfig = bestTimes[activePlatform];

  const toggleAccount = (accountId: string) => {
    const newIds = selectedAccountIds.includes(accountId)
      ? selectedAccountIds.length === 1 ? selectedAccountIds : selectedAccountIds.filter(id => id !== accountId)
      : [...selectedAccountIds, accountId];
    setSelectedAccountIds(newIds);
    if (!selectedAccountIds.includes(accountId)) setActiveTab(accountId);
  };

  const handleContentChange = (value: string) => {
    if (syncMode) {
      const newMap = { ...contentMap };
      selectedAccountIds.forEach(id => { newMap[id] = value; });
      setContentMap(newMap);
    } else {
      setContentMap(prev => ({ ...prev, [activeTab]: value }));
    }
  };

  const copyToAll = () => {
    const newMap = { ...contentMap };
    selectedAccountIds.forEach(id => { newMap[id] = activeContent; });
    setContentMap(newMap);
  };

  const checkImageAspectRatio = (file: File): Promise<string | null> => {
    return new Promise((resolve) => {
      if (file.type.startsWith('video/')) { resolve(null); return; }
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const ratio = img.width / img.height;
        URL.revokeObjectURL(objectUrl);
        if (ratio < 0.8 || ratio > 1.91) {
          resolve(`"${file.name}" is ${img.width}×${img.height} — outside Instagram's accepted range.`);
        } else { resolve(null); }
      };
      img.onerror = () => { URL.revokeObjectURL(objectUrl); resolve(null); };
      img.src = objectUrl;
    });
  };

  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setUploading(true);
    setAspectWarnings([]);
    try {
      const urls = await Promise.all(files.map(f => uploadMedia(f, workspace!.id)));
      setMediaUrls(prev => [...prev, ...urls]);
      if (instagramSelected) {
        const warnings = (await Promise.all(files.map(checkImageAspectRatio))).filter(Boolean) as string[];
        if (warnings.length > 0) setAspectWarnings(warnings);
      }
    } catch (err: any) {
      alert('Upload failed: ' + err.message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const removeMedia = (url: string) => {
    setMediaUrls(prev => prev.filter(u => u !== url));
    setAspectWarnings([]);
  };

  const applyBestTime = (time: string) => {
    const now = new Date();
    const [hours, minutes] = time.split(':');
    now.setHours(parseInt(hours), parseInt(minutes), 0);
    if (now < new Date()) now.setDate(now.getDate() + 1);
    // Local time for the datetime-local input (avoids UTC drift).
    setScheduledAt(new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16));
    setShowBestTimes(false);
  };

  const getCounterColor = (count: number, limit: number) => {
    if (count > limit) return 'text-red-500';
    if (count > limit * 0.9) return 'text-orange-500';
    if (count > limit * 0.75) return 'text-yellow-500';
    return 'text-slate-400';
  };

  const getBarColor = (count: number, limit: number) => {
    if (count > limit) return 'bg-red-500';
    if (count > limit * 0.9) return 'bg-orange-400';
    if (count > limit * 0.75) return 'bg-yellow-400';
    return 'bg-blue-500';
  };

  const anyOver = selectedAccounts.some(a => (contentMap[a.id] || '').length > (platformLimits[a.platform]?.limit || 2200));
  const anyEmpty = selectedAccounts.some(a => !(contentMap[a.id] || '').trim());

  const handleSubmit = async (status: 'DRAFT' | 'SCHEDULED' | 'PUBLISHED') => {
    if (anyOver || anyEmpty || isAtPostLimit) return;
    setLoading(true);
    try {
      if (status === 'PUBLISHED') {
        // Create as DRAFT first, then fire publish-now for each
        const posts = await Promise.all(
          selectedAccountIds.map(accountId =>
            createPostAction({
              workspaceId: workspace!.id,
              socialAccountId: accountId,
              content: contentMap[accountId] || '',
              mediaUrls,
              scheduledAt: undefined,
              status: 'DRAFT',
            })
          )
        );
        await Promise.all(posts.map(post => publishNowAction(post.id)));
        posts.forEach(post => onCreated({ ...post, status: 'PUBLISHED' }));
      } else {
        const posts = await Promise.all(
          selectedAccountIds.map(accountId =>
            createPostAction({
              workspaceId: workspace!.id,
              socialAccountId: accountId,
              content: contentMap[accountId] || '',
              mediaUrls,
              // Convert the local datetime-local value to a UTC ISO string so the
              // server schedules the exact moment the user picked (a raw local
              // string was parsed as UTC and could publish immediately).
              scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : undefined,
              status,
            })
          )
        );
        posts.forEach(post => onCreated(post));
      }
      onClose();
    } catch (err: any) {
      console.error(err);
      alert(err?.response?.data?.message || 'Failed to publish post');
    } finally {
      setLoading(false);
    }
  };

  // ── Phone Preview ─────────────────────────────────────────────────────────────
  const previewGradient = platformColors[activePlatform] ?? 'from-slate-600 to-slate-700';
  const firstMedia = mediaUrls[0];
  const isVideo = firstMedia?.match(/\.(mp4|mov|avi|webm)$/i);

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-0 md:p-4">
      {/* Wide split-panel modal */}
      <div className="compose-shell bg-white rounded-2xl shadow-2xl w-full max-w-5xl flex flex-col md:flex-row overflow-hidden" style={{ height: '95vh' }}>

        {/* ── LEFT: Composer ─────────────────────────────────────────────────── */}
        <div className="flex flex-col min-w-0 border-b md:border-b-0 md:border-r border-slate-100 overflow-y-auto" style={{ flex: "1 1 auto", minHeight: 0 }}>

          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 flex-shrink-0">
            <div>
              <h2 className="text-lg font-bold text-slate-800">Create Post</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {selectedAccountIds.length} account{selectedAccountIds.length !== 1 ? 's' : ''} selected
                {planData && (
                  <span className="ml-2">· {planData.usage.postsThisMonth}/{planData.limits.maxPostsPerMonth} posts this month</span>
                )}
              </p>
            </div>
            <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-lg transition">
              <X className="w-5 h-5 text-slate-500" />
            </button>
          </div>

          {/* Scrollable form body */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">

            {/* Post limit warning */}
            {isAtPostLimit && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-red-700">Monthly post limit reached</p>
                  <p className="text-xs text-red-600 mt-0.5">Upgrade your plan to post more this month.</p>
                </div>
                <button onClick={() => { onClose(); router.push('/dashboard/settings?tab=plan'); }}
                  className="px-3 py-1.5 bg-red-500 text-white rounded-lg text-xs font-semibold hover:bg-red-600 transition">
                  Upgrade
                </button>
              </div>
            )}

            {/* Account selector */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium text-slate-700">Post to</label>
                <div className="flex items-center gap-2">
                  <button onClick={() => setSelectedAccountIds(accounts.map(a => a.id))} className="text-xs text-blue-600 font-medium">All</button>
                  <span className="text-slate-300">·</span>
                  <button onClick={() => accounts.length > 0 && setSelectedAccountIds([accounts[0].id])} className="text-xs text-slate-500 font-medium">Clear</button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {accounts.map(account => {
                  const isSelected = selectedAccountIds.includes(account.id);
                  const limit = platformLimits[account.platform]?.limit || 2200;
                  const count = (contentMap[account.id] || '').length;
                  const isOver = count > limit;
                  return (
                    <button key={account.id}
                      onClick={() => { toggleAccount(account.id); setActiveTab(account.id); }}
                      className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-sm font-medium transition ${
                        isSelected
                          ? isOver ? 'border-red-400 bg-red-50 text-red-700' : 'border-blue-500 bg-blue-50 text-blue-700'
                          : 'border-slate-200 text-slate-600 hover:border-blue-300'
                      }`}
                    >
                      <PlatformIcon platform={account.platform} size="sm" />
                      {account.accountName}
                      {isSelected && count > 0 && (
                        <span className={`text-xs px-1.5 py-0.5 rounded-full font-bold ${isOver ? 'bg-red-200 text-red-700' : 'bg-blue-200 text-blue-700'}`}>
                          {count}
                        </span>
                      )}
                      {isSelected && <CheckCircle className={`w-3.5 h-3.5 ${isOver ? 'text-red-400' : 'text-blue-500'}`} />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sync toggle */}
            {selectedAccounts.length > 1 && (
              <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-slate-700">
                    {syncMode ? '🔗 Synced content' : '✏️ Per-platform editing'}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {syncMode ? 'All platforms share the same copy' : 'Customize content per platform'}
                  </p>
                </div>
                {canUsePerPlatformEditor ? (
                  <button
                    onClick={() => {
                      if (!syncMode) {
                        const newMap: Record<string, string> = {};
                        selectedAccountIds.forEach(id => { newMap[id] = activeContent; });
                        setContentMap(newMap);
                      }
                      setSyncMode(!syncMode);
                    }}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${syncMode ? 'bg-blue-600' : 'bg-slate-300'}`}
                  >
                    <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${syncMode ? 'translate-x-6' : 'translate-x-1'}`} />
                  </button>
                ) : (
                  <button onClick={() => { onClose(); router.push('/dashboard/settings?tab=plan'); }}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-violet-100 text-violet-700 rounded-lg text-xs font-semibold hover:bg-violet-200 transition">
                    <Lock className="w-3 h-3" /> Growth+ feature
                  </button>
                )}
              </div>
            )}

            {/* Platform tabs */}
            {selectedAccounts.length > 1 && !syncMode && canUsePerPlatformEditor && (
              <div className="flex gap-1 bg-slate-100 p-1 rounded-xl overflow-x-auto">
                {selectedAccounts.map(account => {
                  const limit = platformLimits[account.platform]?.limit || 2200;
                  const count = (contentMap[account.id] || '').length;
                  const isOver = count > limit;
                  const isEmpty = count === 0;
                  return (
                    <button key={account.id} onClick={() => setActiveTab(account.id)}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition whitespace-nowrap flex-shrink-0 ${
                        activeTab === account.id ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      <PlatformIcon platform={account.platform} size="sm" />
                      {account.accountName}
                      <span className={`w-2 h-2 rounded-full ${isOver ? 'bg-red-500' : isEmpty ? 'bg-amber-400' : 'bg-green-500'}`} />
                    </button>
                  );
                })}
              </div>
            )}

            {/* Platform tip */}
            {!syncMode && canUsePerPlatformEditor && platformTips[activePlatform] && (
              <div className="flex items-start gap-2 bg-blue-50 border border-blue-100 rounded-xl px-4 py-3">
                <PlatformIcon platform={activePlatform} size="sm" />
                <p className="text-xs text-blue-700"><strong>{activePlatform} tip:</strong> {platformTips[activePlatform]}</p>
              </div>
            )}

            {/* Content textarea */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium text-slate-700">
                  {syncMode || !canUsePerPlatformEditor ? 'Content' : `Content for ${activeAccount?.accountName}`}
                </label>
                <div className="flex items-center gap-2">
                  <button onClick={() => setShowAiDrawer(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-violet-500 to-blue-500 text-white rounded-lg text-xs font-semibold hover:opacity-90 transition">
                    <Sparkles className="w-3 h-3" /> AI Write
                  </button>
                  {!syncMode && canUsePerPlatformEditor && selectedAccounts.length > 1 && (
                    <button onClick={copyToAll} className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-blue-600 font-medium transition">
                      <Copy className="w-3 h-3" /> Copy to all
                    </button>
                  )}
                </div>
              </div>
              <div className="relative">
                <textarea
                  value={activeContent}
                  onChange={e => handleContentChange(e.target.value)}
                  rows={6}
                  disabled={isAtPostLimit}
                  placeholder={isAtPostLimit ? 'Monthly limit reached — upgrade to post more' : `Write your ${activePlatform} post here...`}
                  className={`w-full px-4 py-3 rounded-xl border focus:outline-none focus:ring-2 text-slate-900 placeholder-slate-400 bg-white resize-none transition ${
                    activeCount > activeLimit ? 'border-red-300 focus:ring-red-500' :
                    isAtPostLimit ? 'border-slate-200 bg-slate-50 cursor-not-allowed' :
                    'border-slate-200 focus:ring-blue-500'
                  }`}
                  style={{ color: '#0f172a' }}
                />
                <span className={`absolute bottom-3 right-3 text-xs font-semibold ${getCounterColor(activeCount, activeLimit)}`}>
                  {activeCount.toLocaleString()} / {activeLimit.toLocaleString()}
                </span>
              </div>
              <div className="mt-2 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div className={`h-full rounded-full transition-all duration-300 ${getBarColor(activeCount, activeLimit)}`}
                  style={{ width: `${Math.min((activeCount / activeLimit) * 100, 100)}%` }} />
              </div>
            </div>

            {/* Per-platform summary */}
            {!syncMode && canUsePerPlatformEditor && selectedAccounts.length > 1 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">All Platforms</p>
                {selectedAccounts.map(account => {
                  const limit = platformLimits[account.platform]?.limit || 2200;
                  const count = (contentMap[account.id] || '').length;
                  const isOver = count > limit;
                  const isEmpty = count === 0;
                  return (
                    <button key={account.id} onClick={() => setActiveTab(account.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border transition text-left ${
                        activeTab === account.id ? 'border-blue-300 bg-blue-50' :
                        isOver ? 'border-red-200 bg-red-50' :
                        isEmpty ? 'border-amber-200 bg-amber-50' : 'border-green-200 bg-green-50'
                      }`}
                    >
                      <PlatformIcon platform={account.platform} size="sm" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-1">
                          <p className="text-xs font-semibold text-slate-700">{account.accountName}</p>
                          <span className={`text-xs font-bold ${isOver ? 'text-red-600' : isEmpty ? 'text-amber-600' : 'text-green-600'}`}>
                            {isEmpty ? 'Empty' : isOver ? `${count - limit} over` : `${limit - count} left`}
                          </span>
                        </div>
                        <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                          <div className={`h-full rounded-full ${isOver ? 'bg-red-500' : isEmpty ? 'bg-amber-300' : 'bg-green-500'}`}
                            style={{ width: `${Math.min((count / limit) * 100, 100)}%` }} />
                        </div>
                      </div>
                      <span>{isOver ? '⚠️' : isEmpty ? '✏️' : '✅'}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Media Upload */}
            <div>
              <label className="text-sm font-medium text-slate-700 mb-2 block">Media (optional)</label>
              <div className="space-y-3">
                {mediaUrls.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {mediaUrls.map((url, i) => (
                      <div key={i} className="relative group">
                        {url.match(/\.(mp4|mov|avi|webm)$/i) ? (
                          <div className="w-20 h-20 bg-slate-100 rounded-lg flex items-center justify-center border border-slate-200">
                            <Film className="w-8 h-8 text-slate-400" />
                          </div>
                        ) : (
                          <img src={url} alt="" className="w-20 h-20 object-cover rounded-lg border border-slate-200" />
                        )}
                        <button onClick={() => removeMedia(url)}
                          className="absolute -top-2 -right-2 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <label className={`flex-1 flex items-center gap-3 px-4 py-3 border-2 border-dashed rounded-xl cursor-pointer transition ${uploading ? 'border-blue-300 bg-blue-50' : 'border-slate-200 hover:border-blue-300 hover:bg-blue-50'}`}>
                    <input type="file" accept="image/*,video/*" multiple onChange={handleMediaUpload} className="hidden" disabled={uploading} />
                    {uploading ? (
                      <><div className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" /><span className="text-sm text-blue-600 font-medium">Uploading...</span></>
                    ) : (
                      <><ImagePlus className="w-5 h-5 text-slate-400" /><span className="text-sm text-slate-500">Add images or videos</span><span className="text-xs text-slate-400 ml-auto">JPG, PNG, MP4, MOV</span></>
                    )}
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowAssetPicker(true)}
                    className="flex items-center gap-2 px-4 py-3 border-2 border-dashed border-slate-200 hover:border-blue-300 hover:bg-blue-50 rounded-xl text-sm text-slate-500 font-medium transition"
                  >
                    <FolderOpen className="w-5 h-5 text-slate-400" /> Hub
                  </button>
                </div>
              </div>
            </div>

            {showAssetPicker && (
              <AssetPickerModal
                workspaceId={workspace!.id}
                onSelect={(urls) => setMediaUrls(prev => [...prev, ...urls])}
                onClose={() => setShowAssetPicker(false)}
              />
            )}

            {/* Instagram warnings */}
            {instagramSelected && (instagramNeedsImage || aspectWarnings.length > 0) && (
              <div className="space-y-2">
                {instagramNeedsImage && (
                  <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                    <span className="text-lg">⚠️</span>
                    <div>
                      <p className="text-sm font-semibold text-amber-800">Instagram requires an image or video</p>
                      <p className="text-xs text-amber-700 mt-0.5">Add at least one image or video before scheduling.</p>
                    </div>
                  </div>
                )}
                {aspectWarnings.map((warning, i) => (
                  <div key={i} className="flex items-start gap-3 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
                    <span className="text-lg">❌</span>
                    <div>
                      <p className="text-sm font-semibold text-red-800">Unsupported aspect ratio for Instagram</p>
                      <p className="text-xs text-red-700 mt-0.5">{warning}</p>
                      <p className="text-xs text-red-500 mt-1">✅ Square 1:1 · Portrait 4:5 · Landscape 1.91:1</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Google Business guidance */}
            {gbpSelected && (gbpBlockMsgs.length > 0 || gbpNoteList.length > 0) && (
              <div className="space-y-2">
                {gbpBlockMsgs.map((msg, i) => (
                  <div key={`b${i}`} className="flex items-start gap-3 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
                    <span className="text-lg">❌</span>
                    <div>
                      <p className="text-sm font-semibold text-red-800">Google Business can't use this image</p>
                      <p className="text-xs text-red-700 mt-0.5">{msg} Remove it or choose another.</p>
                    </div>
                  </div>
                ))}
                {gbpNoteList.map((msg, i) => (
                  <div key={`n${i}`} className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                    <span className="text-lg">⚠️</span>
                    <p className="text-xs text-amber-800 mt-0.5">{msg}</p>
                  </div>
                ))}
              </div>
            )}

            {/* Schedule */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium text-slate-700">Schedule for (optional)</label>
                {bestTimeConfig && (
                  <button onClick={() => setShowBestTimes(!showBestTimes)}
                    className="flex items-center gap-1.5 text-xs font-medium text-blue-600 bg-blue-50 px-3 py-1.5 rounded-lg transition">
                    <Zap className="w-3 h-3" /> Best Times
                  </button>
                )}
              </div>
              <input type="datetime-local" value={scheduledAt} onChange={e => setScheduledAt(e.target.value)}
                className="px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900 bg-white w-full" />
              {showBestTimes && bestTimeConfig && (
                <div className="mt-3 bg-blue-50 border border-blue-200 rounded-xl p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <Clock className="w-4 h-4 text-blue-600" />
                    <p className="text-sm font-semibold text-blue-800">{activePlatform} · {bestTimeConfig.days}</p>
                  </div>
                  <p className="text-xs text-blue-600 mb-3">💡 {bestTimeConfig.tip}</p>
                  <div className="flex flex-wrap gap-2">
                    {bestTimeConfig.times.map(time => (
                      <button key={time} onClick={() => applyBestTime(time)}
                        className="flex items-center gap-1.5 px-3 py-2 bg-white border border-blue-200 text-blue-700 rounded-lg text-sm font-semibold hover:bg-blue-600 hover:text-white transition">
                        <Clock className="w-3 h-3" />{time}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="compose-footer flex items-center justify-between px-6 py-4 border-t border-slate-100 flex-shrink-0">
            <button onClick={() => handleSubmit('DRAFT')}
              disabled={loading || anyEmpty || anyOver || isAtPostLimit || instagramNeedsImage || aspectWarnings.length > 0}
              className="flex items-center gap-2 px-4 py-2.5 border border-slate-200 text-slate-600 rounded-xl text-sm font-medium hover:bg-slate-50 transition disabled:opacity-50">
              <FileText className="w-4 h-4" /> Save Draft{selectedAccountIds.length > 1 ? 's' : ''}
            </button>
            <button onClick={() => handleSubmit(scheduledAt ? 'SCHEDULED' : 'PUBLISHED')}
              disabled={loading || anyEmpty || anyOver || selectedAccountIds.length === 0 || isAtPostLimit || instagramNeedsImage || aspectWarnings.length > 0 || gbpBlockMsgs.length > 0}
              className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 text-white rounded-xl text-sm font-medium hover:bg-blue-700 transition disabled:opacity-50">
              {loading ? (
                <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Publishing...</>
              ) : scheduledAt ? (
                <><Calendar className="w-4 h-4" /> Schedule ({selectedAccountIds.length})</>
              ) : (
                <><Send className="w-4 h-4" /> Post Now ({selectedAccountIds.length})</>
              )}
            </button>
          </div>
        </div>

        {/* ── RIGHT: Live Phone Preview ───────────────────────────────────────── */}
        <div className="hidden md:flex w-80 flex-shrink-0 bg-slate-50 flex-col items-center pt-4 pb-4 px-3">
          {/* Header */}
          <div className="flex items-center gap-2 mb-3 self-start flex-shrink-0">
            <Smartphone className="w-4 h-4 text-slate-400" />
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Live Preview</p>
          </div>

          {/* Phone frame — fills remaining height */}
          <div className="flex-1 flex flex-col w-full max-w-[240px] bg-slate-900 rounded-[2.5rem] p-2 shadow-2xl ring-1 ring-slate-700 overflow-hidden">
            {/* Notch */}
            <div className="w-14 h-4 bg-slate-900 rounded-full mx-auto mb-1 flex items-center justify-center flex-shrink-0">
              <div className="w-7 h-1 bg-slate-700 rounded-full" />
            </div>
            {/* Screen — fills phone, scrolls inside */}
            <div className="flex-1 bg-white rounded-[1.8rem] overflow-hidden flex flex-col">
              {/* Platform header — fixed inside phone */}
              <div className={`bg-gradient-to-r ${previewGradient} px-3 py-2.5 flex items-center gap-2 flex-shrink-0`}>
                {activeAccount && <PlatformIcon platform={activePlatform} size="sm" />}
                <span className="text-white text-xs font-semibold truncate">
                  {activeAccount?.accountName || 'Your Account'}
                </span>
              </div>

              {/* Scrollable post content */}
              <div className="flex-1 overflow-y-auto p-3">
                {/* Avatar + name */}
                <div className="flex items-center gap-2 mb-2">
                  <div className={`w-7 h-7 rounded-full bg-gradient-to-br ${previewGradient} flex items-center justify-center flex-shrink-0`}>
                    <span className="text-white text-xs font-bold">
                      {(activeAccount?.accountName || 'U').charAt(0).toUpperCase()}
                    </span>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-800 leading-none">{activeAccount?.accountName || 'Your Account'}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">Just now</p>
                  </div>
                </div>

                {/* Media */}
                {firstMedia && !isVideo && (
                  <img src={firstMedia} alt="" className="w-full rounded-lg mb-2 object-cover" style={{ maxHeight: 140 }} />
                )}
                {firstMedia && isVideo && (
                  <div className="w-full rounded-lg mb-2 bg-slate-100 flex items-center justify-center" style={{ height: 100 }}>
                    <div className="w-10 h-10 bg-white/80 rounded-full flex items-center justify-center shadow">
                      <span style={{ fontSize: 14, marginLeft: 2 }}>▶</span>
                    </div>
                  </div>
                )}
                {mediaUrls.length > 1 && (
                  <p className="text-[10px] text-slate-400 mb-1">+{mediaUrls.length - 1} more</p>
                )}

                {/* Caption — no line clamp, expands and scrolls naturally */}
                {activeContent ? (
                  <p className="text-[11px] text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {activeContent}
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-300 italic">Your caption will appear here...</p>
                )}

                {/* Schedule badge */}
                {scheduledAt && (
                  <div className="mt-3 flex items-center gap-1 text-[10px] text-blue-500 bg-blue-50 px-2 py-1 rounded-full w-fit">
                    <Clock className="w-2.5 h-2.5" />
                    {new Date(scheduledAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </div>
                )}

                {/* Engagement row */}
                <div className="flex items-center gap-3 mt-3 pt-2 border-t border-slate-100">
                  <span className="text-[10px] text-slate-300">❤️ Like</span>
                  <span className="text-[10px] text-slate-300">💬 Comment</span>
                  <span className="text-[10px] text-slate-300">↗️ Share</span>
                </div>
              </div>
            </div>
          </div>

          {/* Platform tip */}
          {platformTips[activePlatform] && (
            <p className="mt-3 text-[10px] text-slate-400 text-center leading-relaxed flex-shrink-0 px-2">
              💡 {platformTips[activePlatform]}
            </p>
          )}
        </div>
      </div>

      {showAiDrawer && (
        <AiCaptionDrawer
          platform={activePlatform}
          currentContent={activeContent}
          onApply={(caption) => handleContentChange(caption)}
          onClose={() => setShowAiDrawer(false)}
        />
      )}
    </div>
  );
}
