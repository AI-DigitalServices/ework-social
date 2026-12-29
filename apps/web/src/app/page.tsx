'use client';
import { Calendar, Users, BarChart3, MessageSquareReply, CreditCard, Globe, Zap, Shield, CheckCircle, ArrowRight, Star, Sparkles, Brain, ImagePlus, Workflow } from 'lucide-react';
import PlatformIcon from '@/components/ui/PlatformIcon';
import { useState } from 'react';
import { joinWaitlistAction, getWaitlistCountAction } from '@/actions/waitlist.actions';

function FaqItem({ question, answer }: { question: string; answer: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ borderBottom: '1px solid var(--h-line)' }}>
      <button
        onClick={() => setOpen(!open)}
        style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '22px 0', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', gap: 16 }}
      >
        <span style={{ color: 'var(--h-h2)', fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>{question}</span>
        <span style={{ color: 'var(--h-t6)', fontSize: 20, flexShrink: 0, transition: 'transform 0.2s', transform: open ? 'rotate(45deg)' : 'rotate(0deg)' }}>+</span>
      </button>
      {open && (
        <p style={{ color: 'var(--h-t5)', fontSize: 15, lineHeight: 1.8, paddingBottom: 22, marginTop: -8 }}>{answer}</p>
      )}
    </div>
  );
}


import { useEffect } from 'react';
import { useFxRates } from '@/hooks/useFxRates';
import { landingPrice } from '@/lib/fx';
import { Sun, Moon } from 'lucide-react';

const CURRENCIES = [
  { code: 'USD', symbol: '$', flag: '🇺🇸', label: 'USD', rates: { starter: 5, growth: 12, pro: 29 } },
  { code: 'NGN', symbol: '₦', flag: '🇳🇬', label: 'NGN', rates: { starter: 5000, growth: 12000, pro: 29000 } },
  { code: 'KES', symbol: 'KSh', flag: '🇰🇪', label: 'KES', rates: { starter: 650, growth: 1560, pro: 3770 } },
  { code: 'ZAR', symbol: 'R', flag: '🇿🇦', label: 'ZAR', rates: { starter: 92, growth: 220, pro: 532 } },
  { code: 'GHS', symbol: '₵', flag: '🇬🇭', label: 'GHS', rates: { starter: 78, growth: 187, pro: 452 } },
  { code: 'GBP', symbol: '£', flag: '🇬🇧', label: 'GBP', rates: { starter: 4, growth: 9, pro: 22 } },
  { code: 'EUR', symbol: '€', flag: '🇪🇺', label: 'EUR', rates: { starter: 5, growth: 11, pro: 27 } },
];

function formatPrice(symbol: string, amount: number) {
  if (amount >= 1000) return `${symbol}${amount.toLocaleString()}`;
  return `${symbol}${amount}`;
}

export default function LandingPage() {
  const [scrollY, setScrollY] = useState(0);
  const [isVisible, setIsVisible] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [lightMode, setLightMode] = useState(false);

  // Light / dark: remembered on this device. Dark is the default. Removed on leaving the page.
  useEffect(() => {
    let saved = false;
    try { saved = localStorage.getItem('ews-home-theme') === 'light'; } catch {}
    setLightMode(saved);
    document.documentElement.setAttribute('data-home-theme', saved ? 'light' : 'dark');
    return () => document.documentElement.removeAttribute('data-home-theme');
  }, []);

  function toggleTheme() {
    const next = !lightMode;
    setLightMode(next);
    document.documentElement.setAttribute('data-home-theme', next ? 'light' : 'dark');
    try { localStorage.setItem('ews-home-theme', next ? 'light' : 'dark'); } catch {}
  }

  const themeButton = (extra: string) => (
    <button type="button" onClick={toggleTheme} className={`theme-btn ${extra}`} aria-label={lightMode ? 'Switch to dark mode' : 'Switch to light mode'} title={lightMode ? 'Dark mode' : 'Light mode'}>
      {lightMode ? <Moon size={18} aria-hidden="true" /> : <Sun size={18} aria-hidden="true" />}
    </button>
  );
  const [currency, setCurrency] = useState(CURRENCIES[0]);
  const [showCurrencyMenu, setShowCurrencyMenu] = useState(false);
  const fx = useFxRates();

  // Waitlist state
  const [waitlistName, setWaitlistName] = useState('');
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistLoading, setWaitlistLoading] = useState(false);
  const [waitlistSuccess, setWaitlistSuccess] = useState<{ position: number } | null>(null);
  const [waitlistError, setWaitlistError] = useState('');
  const [waitlistCount, setWaitlistCount] = useState(0);

  async function handleWaitlistSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!waitlistEmail) return;
    setWaitlistLoading(true);
    setWaitlistError('');
    try {
      const res = await joinWaitlistAction({ email: waitlistEmail, name: waitlistName, source: 'landing_page' });
      setWaitlistSuccess({ position: res.position });
    } catch (err: any) {
      setWaitlistError(err?.response?.data?.message || 'Something went wrong. Please try again.');
    } finally {
      setWaitlistLoading(false);
    }
  }

  useEffect(() => {
    setIsVisible(true);
    const handleScroll = () => setScrollY(window.scrollY);
    window.addEventListener('scroll', handleScroll);
    // Fetch live waitlist count
    getWaitlistCountAction().then(setWaitlistCount).catch(() => {});

    // Auto-detect currency from IP geolocation
    fetch('/geo-country', { cache: 'no-store' })
      .then(r => r.json())
      .then(data => {
        const country = data.country;
        if (country === 'NG') setCurrency(CURRENCIES[1]);
        else if (country === 'KE') setCurrency(CURRENCIES[2]);
        else if (country === 'ZA') setCurrency(CURRENCIES[3]);
        else if (country === 'GH') setCurrency(CURRENCIES[4]);
        else if (country === 'GB') setCurrency(CURRENCIES[5]);
        else if (['DE','FR','ES','IT','NL','BE','AT','PT'].includes(country)) setCurrency(CURRENCIES[6]);
      })
      .catch(() => {}); // fallback to USD

    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const plans = [
    { name: 'Free Trial', price: '0', isFree: true, period: '7 days', popular: false, features: ['5 social accounts', '50 posts/month', '1 workspace', 'Basic CRM', 'Watermark on posts'], cta: 'Start free' },
    { name: 'Starter', priceKey: 'starter' as const, period: '/month', popular: false, features: ['10 social accounts', '200 posts/month', 'CRM & pipeline', '30-day analytics', '20 AI captions/month', '25 AI replies/month', 'No watermark'], cta: 'Get Starter' },
    { name: 'Growth', priceKey: 'growth' as const, period: '/month', popular: true, features: ['30 social accounts', '2,000 posts/month', '5 team members', 'Client Approval Portal', 'Twitter/X access', 'Bulk scheduling', '100 AI captions/month', 'AI CRM Insights'], cta: 'Get Growth' },
    { name: 'Agency Pro', priceKey: 'pro' as const, period: '/month', popular: false, features: ['100 social accounts', 'Unlimited posts', '15 team members', 'Unlimited AI captions', 'AI Agent: 100 runs a month (unlimited with your own Claude key)', 'White-label dashboard', 'Full API access', 'Full auto-responder'], cta: 'Get Agency Pro' },
  ];

  return (
    <div style={{ fontFamily: "'Inter', sans-serif", background: 'var(--h-bg)', color: 'var(--h-w)' }}>
      {/* Applies a saved light theme before first paint, so it does not flash dark. */}
      <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('ews-home-theme')==='light')document.documentElement.setAttribute('data-home-theme','light')}catch(e){}" }} />
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=Libre+Baskerville:ital,wght@0,700;1,700&display=swap');
        :root { --h-bg: #080C14; --h-bg2: #070B12; --h-card: #0C1524; --h-pop: #0A1830; --h-line: #1A2840; --h-line2: #111827; --h-h: #F0F6FF; --h-h2: #E8F0FA; --h-t1: #C8D8EC; --h-t2: #CBD5E1; --h-t3: #8BA0BC; --h-t4: #8FA8C0; --h-t5: #6B8299; --h-t6: #4A6080; --h-t7: #2A3A52; --h-t8: #3A5070; --h-dot: #1E2D42; --h-b1: #4D8FE8; --h-b2: #7EB3F7; --h-b3: #93C5FD; --h-b4: #60A5FA; --h-okbg: #064E3B; --h-glass: rgba(255,255,255,0.02); --h-nav: rgba(8,12,20,0.96); --h-menu: rgba(8,12,20,0.98); --h-sh6: rgba(0,0,0,0.6); --h-sh5: rgba(0,0,0,0.5); --h-sh4: rgba(0,0,0,0.4); --h-w: #FFFFFF; --h-ok: #10B981; --h-err: #EF4444; --h-badge: #34D399; --h-tk3B82F6: #3B82F6; --h-tkFB923C: #FB923C; --h-tkA78BFA: #A78BFA; --h-tkF472B6: #F472B6; --h-tk10B981: #10B981; --h-tkF59E0B: #F59E0B; --h-tk34D399: #34D399; --h-tk818CF8: #818CF8; }
        :root[data-home-theme="light"] { --h-bg: #EEF2F7; --h-bg2: #E5EBF3; --h-card: #F7F9FC; --h-pop: #E1EBFB; --h-line: #CAD5E2; --h-line2: #CAD5E2; --h-h: #0F172A; --h-h2: #1E293B; --h-t1: #334155; --h-t2: #334155; --h-t3: #475A72; --h-t4: #475A72; --h-t5: #4A5C73; --h-t6: #51617A; --h-t7: #556680; --h-t8: #475A72; --h-dot: #B4C2D4; --h-b1: #1D4ED8; --h-b2: #1D4ED8; --h-b3: #1D4ED8; --h-b4: #1D4ED8; --h-okbg: #D1FAE5; --h-glass: #F7F9FC; --h-nav: rgba(238,242,247,0.95); --h-menu: rgba(238,242,247,0.98); --h-sh6: rgba(15,23,42,0.14); --h-sh5: rgba(15,23,42,0.14); --h-sh4: rgba(15,23,42,0.10); --h-w: #0F172A; --h-ok: #036B4F; --h-err: #B91C1C; --h-badge: #036B4F; --h-tk3B82F6: #1D4ED8; --h-tkFB923C: #B03A0B; --h-tkA78BFA: #7C3AED; --h-tkF472B6: #BE185D; --h-tk10B981: #036B4F; --h-tkF59E0B: #96460A; --h-tk34D399: #0B5F58; --h-tk818CF8: #4F46E5; }
        .theme-btn { width: 44px; height: 44px; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; background: transparent; border: 1px solid var(--h-line); border-radius: 10px; color: var(--h-t3); cursor: pointer; transition: all 0.2s; }
        .theme-btn:hover { color: var(--h-w); border-color: #2563EB; }
        .theme-btn:focus-visible { outline: 2px solid #2563EB; outline-offset: 2px; }
        .theme-btn.on-mobile { display: none; margin-left: auto; margin-right: 4px; }
        @media (max-width: 860px) { .theme-btn.on-mobile { display: inline-flex; } }
        * { margin: 0; padding: 0; box-sizing: border-box; }
        ::-webkit-scrollbar { width: 4px; }
        ::-webkit-scrollbar-track { background: var(--h-bg); }
        ::-webkit-scrollbar-thumb { background: #2563EB; border-radius: 2px; }
        .btn-primary { background: #2563EB; color: white; padding: 14px 28px; border-radius: 8px; font-size: 15px; font-weight: 600; border: none; cursor: pointer; text-decoration: none; display: inline-block; transition: all 0.2s; font-family: 'Inter', sans-serif; }
        .btn-primary:hover { background: #1D4ED8; transform: translateY(-1px); box-shadow: 0 8px 24px rgba(37,99,235,0.35); }
        .btn-outline { background: transparent; color: var(--h-t2); padding: 14px 28px; border-radius: 8px; font-size: 15px; font-weight: 600; border: 1px solid var(--h-t7); text-decoration: none; display: inline-block; transition: all 0.2s; font-family: 'Inter', sans-serif; }
        .btn-outline:hover { border-color: var(--h-ok); color: var(--h-ok); background: rgba(16,185,129,0.08); box-shadow: 0 0 0 1px var(--h-ok); }
        .nav-link { color: var(--h-t3); text-decoration: none; font-size: 14px; font-weight: 500; transition: color 0.2s; }
        .nav-link:hover { color: var(--h-w); }
        .nav-links-desktop { display: flex; align-items: center; gap: 36px; }
        .nav-burger { display: none; }
        .mobile-menu { display: none; }
        @media (max-width: 860px) {
          .nav-links-desktop { display: none; }
          .nav-burger { display: flex; }
          .mobile-menu.open { display: flex; }
        }
        .site-nav { padding: 0 48px; }
        .section-pad { padding-left: 48px; padding-right: 48px; }
        .grid-2col { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; align-items: center; }
        .grid-4col { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
        .hero-inner { padding: 0 48px; }
        @media (max-width: 768px) {
          .site-nav { padding: 0 16px !important; }
          .section-pad { padding-left: 16px !important; padding-right: 16px !important; }
          .grid-2col { grid-template-columns: 1fr !important; gap: 32px !important; }
          .grid-4col { grid-template-columns: 1fr 1fr !important; gap: 10px !important; }
          .hero-inner { padding: 0 20px !important; }
        }
        @media (max-width: 480px) {
          .grid-4col { grid-template-columns: 1fr !important; }
        }
        @media (max-width: 640px) {
          .site-nav { padding: 0 16px !important; }
        }
        @media (max-width: 768px) {
          footer .grid-4col { row-gap: 28px !important; }
          footer a { min-height: 44px; display: flex; align-items: center; }
        }
        @media (max-width: 768px) {
          .section-pad { padding-top: 56px !important; padding-bottom: 56px !important; }
          .m-pad { padding: 56px 20px !important; }
          .m-scroll { display: flex !important; overflow-x: auto; scroll-snap-type: x mandatory; gap: 14px !important; padding-bottom: 12px; -webkit-overflow-scrolling: touch; scrollbar-width: none; }
          .m-scroll::-webkit-scrollbar { display: none; }
          .m-scroll > * { flex: 0 0 84%; scroll-snap-align: start; }
          .m-two { grid-template-columns: 1fr 1fr !important; }
          .feature-card { padding: 24px !important; }
          .pricing-card { padding: 26px !important; }
        }
        .feature-card { background: var(--h-card); border: 1px solid var(--h-line); border-radius: 16px; padding: 32px; transition: all 0.3s; }
        .feature-card:hover { border-color: rgba(37,99,235,0.5); transform: translateY(-4px); box-shadow: 0 20px 40px var(--h-sh4); }
        .pricing-card { background: var(--h-card); border: 1px solid var(--h-line); border-radius: 20px; padding: 36px; transition: all 0.3s; position: relative; }
        .pricing-card.popular { border-color: #2563EB; background: var(--h-pop); }
        .pricing-card:hover { transform: translateY(-4px); }
        .check-item { display: flex; align-items: center; gap: 10px; color: var(--h-t3); font-size: 14px; margin-bottom: 12px; font-weight: 400; }
        .platform-pill { background: var(--h-card); border: 1px solid var(--h-line); border-radius: 100px; padding: 10px 18px; font-size: 14px; font-weight: 500; color: var(--h-t1); display: inline-flex; align-items: center; gap: 10px; transition: all 0.2s; }
        .platform-pill:hover { border-color: #2563EB; color: var(--h-w); }
        .ticker-wrap { overflow: hidden; }
        .ticker { display: flex; gap: 0; animation: ticker 28s linear infinite; white-space: nowrap; }
        @keyframes ticker { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
        .section-label { font-size: 11px; font-weight: 700; letter-spacing: 3px; text-transform: uppercase; color: var(--h-b1); margin-bottom: 14px; display: block; }
        .grid-bg { background-image: linear-gradient(rgba(37,99,235,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(37,99,235,0.04) 1px, transparent 1px); background-size: 64px 64px; }
        .fade-in { opacity: 0; transform: translateY(24px); transition: opacity 0.7s ease, transform 0.7s ease; }
        .fade-in.show { opacity: 1; transform: translateY(0); }
        .currency-btn { background: var(--h-card); border: 1px solid var(--h-line); color: var(--h-t1); padding: 8px 14px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s; font-family: 'Inter', sans-serif; position: relative; }
        .currency-btn:hover { border-color: #2563EB; color: var(--h-w); }
        .currency-menu { position: absolute; top: calc(100% + 8px); right: 0; background: var(--h-card); border: 1px solid var(--h-line); border-radius: 12px; padding: 8px; min-width: 180px; z-index: 200; box-shadow: 0 16px 40px var(--h-sh5); }
        .currency-option { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-radius: 8px; cursor: pointer; font-size: 13px; font-weight: 500; color: var(--h-t3); transition: all 0.15s; }
        .currency-option:hover { background: var(--h-line); color: var(--h-w); }
        .currency-option.active { background: rgba(37,99,235,0.2); color: var(--h-b2); }
        .dash-preview { background: var(--h-card); border: 1px solid var(--h-line); border-radius: 20px; overflow: hidden; box-shadow: 0 48px 96px var(--h-sh6); }
        .africa-badge { background: linear-gradient(135deg, rgba(16,185,129,0.15), rgba(37,99,235,0.15)); border: 1px solid rgba(16,185,129,0.3); color: var(--h-badge); font-size: 13px; font-weight: 600; padding: 10px 20px; border-radius: 12px; display: inline-flex; align-items: center; gap: 8px; }
      `}</style>

      {/* NAV */}
      <nav className="site-nav" style={{ position: 'fixed', top: 'var(--ews-bar-h, 0px)', left: 0, right: 0, zIndex: 100, background: scrollY > 40 ? 'var(--h-nav)' : 'transparent', backdropFilter: scrollY > 40 ? 'blur(16px)' : 'none', borderBottom: scrollY > 40 ? '1px solid var(--h-line)' : 'none', transition: 'all 0.3s' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 68 }}>
          <a href="/" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }}>
            <img src="/icon.png" alt="eWork Social" style={{ width: 34, height: 34, borderRadius: 8, objectFit: 'cover' }} />
            <span style={{ fontFamily: 'Libre Baskerville, serif', fontWeight: 700, fontSize: 18, color: 'var(--h-w)', letterSpacing: '-0.5px' }}>eWork Social</span>
          </a>
          <div className="nav-links-desktop">
            <a href="#features" className="nav-link">Features</a>
            <a href="#platforms" className="nav-link">Platforms</a>
            <a href="#pricing" className="nav-link">Pricing</a>
            <a href="/blog" className="nav-link">Blog</a>
            {themeButton('')}
            <a href="/login" className="nav-link">Sign in</a>
            <a href="/register" className="btn-primary" style={{ padding: '10px 22px', fontSize: 14 }}>Start Automating</a>
          </div>

          {themeButton('on-mobile')}

          {/* Mobile burger button */}
          <button
            className="nav-burger"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle menu"
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              padding: 8, flexDirection: 'column', gap: 5,
              alignItems: 'center', justifyContent: 'center',
            }}
          >
            <span style={{ display: 'block', width: 22, height: 2, background: 'var(--h-w)', borderRadius: 2, transition: 'all 0.2s', transform: mobileMenuOpen ? 'translateY(7px) rotate(45deg)' : 'none' }} />
            <span style={{ display: 'block', width: 22, height: 2, background: 'var(--h-w)', borderRadius: 2, transition: 'all 0.2s', opacity: mobileMenuOpen ? 0 : 1 }} />
            <span style={{ display: 'block', width: 22, height: 2, background: 'var(--h-w)', borderRadius: 2, transition: 'all 0.2s', transform: mobileMenuOpen ? 'translateY(-7px) rotate(-45deg)' : 'none' }} />
          </button>
        </div>

        {/* Mobile dropdown menu */}
        <div
          className={`mobile-menu ${mobileMenuOpen ? 'open' : ''}`}
          style={{
            flexDirection: 'column', gap: 4, padding: '16px 24px 24px',
            background: 'var(--h-menu)', borderTop: '1px solid var(--h-line)',
            backdropFilter: 'blur(16px)',
          }}
        >
          <a href="#features" className="nav-link" style={{ padding: '12px 0' }} onClick={() => setMobileMenuOpen(false)}>Features</a>
          <a href="#platforms" className="nav-link" style={{ padding: '12px 0' }} onClick={() => setMobileMenuOpen(false)}>Platforms</a>
          <a href="#pricing" className="nav-link" style={{ padding: '12px 0' }} onClick={() => setMobileMenuOpen(false)}>Pricing</a>
          <a href="/blog" className="nav-link" style={{ padding: '12px 0' }} onClick={() => setMobileMenuOpen(false)}>Blog</a>
          <a href="/login" className="nav-link" style={{ padding: '12px 0' }} onClick={() => setMobileMenuOpen(false)}>Sign in</a>
          <a href="/register" className="btn-primary" style={{ padding: '12px 22px', fontSize: 14, textAlign: 'center', marginTop: 8 }} onClick={() => setMobileMenuOpen(false)}>Start Automating</a>
        </div>
      </nav>

      {/* HERO */}
      <section className="grid-bg" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', paddingTop: 110, position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', width: 700, height: 700, borderRadius: '50%', filter: 'blur(130px)', background: 'radial-gradient(circle, #2563EB, #1E3A8A)', opacity: 0.12, top: -150, left: '50%', transform: 'translateX(-50%)', pointerEvents: 'none' }} />
        <div className="hero-inner" style={{ maxWidth: 1200, margin: '0 auto', width: '100%', textAlign: 'center' }}>

          <div className={`fade-in ${isVisible ? 'show' : ''}`} style={{ transitionDelay: '0.1s', marginBottom: 32 }}>
            <h1 style={{ fontFamily: 'Libre Baskerville, serif', fontSize: 'clamp(46px, 7vw, 84px)', fontWeight: 700, lineHeight: 1.05, letterSpacing: '-2px', color: 'var(--h-w)', marginBottom: 0 }}>
              Your Social Media,<br />
              on <span style={{ color: '#3B82F6', fontStyle: 'italic' }}>Autopilot</span>.
            </h1>
          </div>

          <div className={`fade-in ${isVisible ? 'show' : ''}`} style={{ transitionDelay: '0.25s', marginBottom: 32 }}>
            <p style={{ fontSize: 19, color: 'var(--h-t3)', lineHeight: 1.6, fontWeight: 400, maxWidth: 560, margin: '0 auto' }}>
              An AI agent drafts your campaigns in your brand voice. You approve every post.
            </p>
          </div>

          <div className={`fade-in ${isVisible ? 'show' : ''}`} style={{ transitionDelay: '0.35s', display: 'flex', gap: 16, justifyContent: 'center', flexWrap: 'wrap', marginBottom: 18 }}>
            <a href="/register" className="btn-primary" style={{ fontSize: 16, padding: '16px 36px' }}>Start Automating →</a>
            <a href="/login" className="btn-outline" style={{ fontSize: 16, padding: '16px 36px' }}>Sign in to dashboard</a>
          </div>

          <div className={`fade-in ${isVisible ? 'show' : ''}`} style={{ transitionDelay: '0.45s', marginBottom: 72 }}>
            <p style={{ color: 'var(--h-t6)', fontSize: 13, fontWeight: 500 }}>No credit card required · 7-day free trial · Cancel anytime</p>
          </div>

          {/* Dashboard Preview */}
          <div className={`fade-in ${isVisible ? 'show' : ''}`} style={{ transitionDelay: '0.55s' }}>
            <div className="dash-preview">
              <div style={{ background: 'var(--h-bg2)', borderBottom: '1px solid var(--h-line)', padding: '14px 22px', display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ width: 11, height: 11, borderRadius: '50%', background: '#FF5F57' }} />
                <div style={{ width: 11, height: 11, borderRadius: '50%', background: '#FFBD2E' }} />
                <div style={{ width: 11, height: 11, borderRadius: '50%', background: '#28C840' }} />
                <span style={{ marginLeft: 14, fontSize: 12, color: 'var(--h-t6)', fontWeight: 500 }}>app.eworksocial.com/dashboard</span>
              </div>
              {/* Real product screenshot — AI Agent */}
              <img
                src="/marketing/hero-agent.png"
                alt="eWork Social AI Agent — proposing on-brand drafts for a campaign"
                loading="eager"
                style={{ display: 'block', width: '100%', height: 'auto' }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* TICKER */}
      <div style={{ borderTop: '1px solid var(--h-line)', borderBottom: '1px solid var(--h-line)', padding: '22px 0', overflow: 'hidden', background: 'var(--h-bg2)' }}>
        <div className="ticker-wrap">
          <div className="ticker">
            {[
              { Icon: Sparkles, label: 'AI Agent', color: 'var(--h-tk3B82F6)' },
              { Icon: Zap, label: 'Autopilot', color: 'var(--h-tkFB923C)' },
              { Icon: Brain, label: 'Brand Brain', color: 'var(--h-tkA78BFA)' },
              { Icon: ImagePlus, label: 'AI Creative Studio', color: 'var(--h-tkF472B6)' },
              { Icon: Calendar, label: '9-Platform Publishing', color: 'var(--h-tk10B981)' },
              { Icon: MessageSquareReply, label: 'Engagement Hub', color: 'var(--h-tkF59E0B)' },
              { Icon: Workflow, label: 'Zapier / Make / n8n', color: 'var(--h-tk34D399)' },
              { Icon: Shield, label: 'Multi-Tenant Security', color: 'var(--h-tk818CF8)' },
              { Icon: Sparkles, label: 'AI Agent', color: 'var(--h-tk3B82F6)' },
              { Icon: Zap, label: 'Autopilot', color: 'var(--h-tkFB923C)' },
              { Icon: Brain, label: 'Brand Brain', color: 'var(--h-tkA78BFA)' },
              { Icon: ImagePlus, label: 'AI Creative Studio', color: 'var(--h-tkF472B6)' },
              { Icon: Calendar, label: '9-Platform Publishing', color: 'var(--h-tk10B981)' },
              { Icon: MessageSquareReply, label: 'Engagement Hub', color: 'var(--h-tkF59E0B)' },
              { Icon: Workflow, label: 'Zapier / Make / n8n', color: 'var(--h-tk34D399)' },
              { Icon: Shield, label: 'Multi-Tenant Security', color: 'var(--h-tk818CF8)' },
            ].map((item, i) => (
              <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 9, padding: '0 30px', fontSize: 15, fontWeight: 600, color: item.color }}>
                <item.Icon size={16} style={{ flexShrink: 0 }} />
                {item.label}
                <span style={{ color: 'var(--h-dot)', marginLeft: 6, fontSize: 12 }}>◆</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* FEATURES */}
      <section id="features" className="section-pad" style={{ paddingTop: 110, paddingBottom: 110, maxWidth: 1200, margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: 72 }}>
          <span className="section-label">Features</span>
          <h2 style={{ fontFamily: 'Libre Baskerville, serif', fontSize: 'clamp(32px, 5vw, 54px)', fontWeight: 700, letterSpacing: '-1.5px', lineHeight: 1.1, color: 'var(--h-h)' }}>
            An AI teammate,<br />not just another tool
          </h2>
          <p style={{ color: 'var(--h-t5)', fontSize: 17, marginTop: 18, fontWeight: 400 }}>The AI does the heavy lifting. You stay in control of every post.</p>
        </div>
        <div className="m-scroll" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 24 }}>
          {[
            { Icon: Sparkles, title: 'AI Agent & Autopilot', desc: 'Give it a campaign brief and it proposes a whole week of on-brand posts — grounded in your analytics, inbox, and clients. Put it on Autopilot and it runs itself on a schedule. Nothing publishes without your approval.', color: '#3B82F6' },
            { Icon: Brain, title: 'Brand Brain', desc: 'The agent learns your voice from your own published posts and clients, so every draft sounds like your brand — not generic AI. Semantic memory that gets sharper over time.', color: '#8B5CF6' },
            { Icon: ImagePlus, title: 'AI Creative Studio', desc: 'Describe an image and get it in seconds (OpenAI + Google Gemini), saved to a searchable, auto-tagged asset library. The agent can even create matching visuals for its own drafts.', color: '#EC4899' },
            { Icon: Calendar, title: 'Publish to 9 Platforms', desc: 'Schedule and publish across Instagram, Facebook, LinkedIn, TikTok, YouTube, X, Threads, Bluesky and Google Business Profile — from one dashboard, with bulk scheduling and a calendar view.', color: '#10B981' },
            { Icon: MessageSquareReply, title: 'Engagement Hub', desc: 'Every DM and comment across platforms in one inbox, with AI reply suggestions and a keyword auto-responder that updates your CRM automatically.', color: '#F59E0B' },
            { Icon: Workflow, title: 'Automation & Integrations', desc: 'Bring your own AI key (OpenAI/Gemini/Voyage), and connect Zapier, Make, or n8n via signed webhooks to wire eWork into your whole stack. White-label on Agency Pro.', color: '#14B8A6' },
          ].map((f, i) => (
            <div key={i} className="feature-card">
              <div style={{ width: 52, height: 52, background: `${f.color}18`, border: `1px solid ${f.color}30`, borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 22 }}><f.Icon size={24} color={f.color} /></div>
              <h3 style={{ fontSize: 18, fontWeight: 700, marginBottom: 12, color: 'var(--h-h2)', letterSpacing: '-0.3px' }}>{f.title}</h3>
              <p style={{ color: 'var(--h-t5)', fontSize: 15, lineHeight: 1.75, fontWeight: 400 }}>{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* AI SECTION */}
      <section className="m-pad" style={{ padding: '110px 48px', background: 'var(--h-bg2)', borderTop: '1px solid var(--h-line)', borderBottom: '1px solid var(--h-line)' }}>
        <div style={{ maxWidth: 1000, margin: '0 auto', textAlign: 'center' }}>
          <span className="section-label">The AI OS</span>
          <h2 style={{ fontFamily: 'Libre Baskerville, serif', fontSize: 'clamp(32px, 5vw, 54px)', fontWeight: 700, letterSpacing: '-1.5px', lineHeight: 1.1, color: 'var(--h-h)', marginBottom: 18 }}>
            An AI that does the work.<br />Not a chatbot bolted on top.
          </h2>
          <p style={{ color: 'var(--h-t5)', fontSize: 17, lineHeight: 1.8, maxWidth: 660, margin: '0 auto 64px', fontWeight: 400 }}>
            eWork Social is built around an AI agent that researches, plans, writes, and creates — powered by Claude, with a full audit trail and a kill switch. It proposes; you approve. Always.
          </p>

          <div className="m-scroll" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 24, textAlign: 'left' as const, marginBottom: 40 }}>
            <div style={{ background: 'var(--h-glass)', border: '1px solid var(--h-line)', borderRadius: 16, padding: 28 }}>
              <h3 style={{ fontSize: 17, fontWeight: 700, color: 'var(--h-h2)', marginBottom: 10 }}>It plans campaigns, not just captions</h3>
              <p style={{ color: 'var(--h-t5)', fontSize: 14.5, lineHeight: 1.7 }}>Give the agent a goal and a brief. It checks your analytics, reads your inbox, looks up the client&apos;s CRM stage, and proposes a full multi-day series — each post ready to approve and schedule.</p>
            </div>
            <div style={{ background: 'var(--h-glass)', border: '1px solid var(--h-line)', borderRadius: 16, padding: 28 }}>
              <h3 style={{ fontSize: 17, fontWeight: 700, color: 'var(--h-h2)', marginBottom: 10 }}>It sounds like your brand</h3>
              <p style={{ color: 'var(--h-t5)', fontSize: 14.5, lineHeight: 1.7 }}>The Brand Brain learns your voice from what you&apos;ve already published, so drafts read like you — and it pulls real assets from your Creative Hub or generates new visuals to match.</p>
            </div>
            <div style={{ background: 'var(--h-glass)', border: '1px solid var(--h-line)', borderRadius: 16, padding: 28 }}>
              <h3 style={{ fontSize: 17, fontWeight: 700, color: 'var(--h-h2)', marginBottom: 10 }}>You stay in control</h3>
              <p style={{ color: 'var(--h-t5)', fontSize: 14.5, lineHeight: 1.7 }}>Every run is logged, nothing publishes on its own, and one switch pauses the agent instantly. Run it manually, or put it on Autopilot — either way, you approve before anything goes out.</p>
            </div>
          </div>

          <p style={{ color: 'var(--h-t6)', fontSize: 13, fontWeight: 500 }}>
            Powered by Claude, built by Anthropic — working inside an agent we built specifically for social media. Bring your own AI key if you prefer.
          </p>
        </div>
      </section>

      {/* SEE IT IN ACTION */}
      <section className="section-pad" style={{ paddingTop: 100, paddingBottom: 100, maxWidth: 1000, margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: 40 }}>
          <span className="section-label">See it in action</span>
          <h2 style={{ fontFamily: 'Libre Baskerville, serif', fontSize: 'clamp(28px, 4vw, 46px)', fontWeight: 700, letterSpacing: '-1px', color: 'var(--h-h)' }}>
            The AI Agent &amp; Creative Studio, live
          </h2>
          <p style={{ color: 'var(--h-t5)', fontSize: 16, marginTop: 14 }}>Watch a campaign go from brief to on-brand drafts and generated visuals.</p>
        </div>
        <div style={{ borderRadius: 20, overflow: 'hidden', border: '1px solid var(--h-line)', boxShadow: '0 48px 96px var(--h-sh6)' }}>
          <video
            src="/marketing/demo.mp4"
            poster="/marketing/demo-poster.jpg"
            controls
            muted
            playsInline
            preload="metadata"
            style={{ display: 'block', width: '100%', height: 'auto', background: 'var(--h-bg2)' }}
          />
        </div>
      </section>

      {/* PLATFORMS */}
      <section id="platforms" className="section-pad" style={{ paddingTop: 90, paddingBottom: 90, background: 'var(--h-bg2)', borderTop: '1px solid var(--h-line)', borderBottom: '1px solid var(--h-line)' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto', textAlign: 'center' }}>
          <span className="section-label">Platforms</span>
          <h2 style={{ fontFamily: 'Libre Baskerville, serif', fontSize: 'clamp(28px, 4vw, 46px)', fontWeight: 700, letterSpacing: '-1px', marginBottom: 16, color: 'var(--h-h)' }}>Post everywhere at once</h2>
          <p style={{ color: 'var(--h-t5)', fontSize: 16, marginBottom: 52, fontWeight: 400 }}>Connect all your social accounts and manage them from one place</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, justifyContent: 'center' }}>
            {[
              { platform: 'LINKEDIN',  name: 'LinkedIn',  status: 'Live',        textColor: 'var(--h-ok)', bgColor: 'var(--h-okbg)' },
              { platform: 'TIKTOK',   name: 'TikTok',    status: 'Live',        textColor: 'var(--h-ok)', bgColor: 'var(--h-okbg)' },
              { platform: 'BLUESKY',  name: 'Bluesky',   status: 'Live',        textColor: 'var(--h-ok)', bgColor: 'var(--h-okbg)' },
              { platform: 'YOUTUBE',  name: 'YouTube',   status: 'Live',        textColor: 'var(--h-ok)', bgColor: 'var(--h-okbg)' },
              { platform: 'TWITTER',  name: 'Twitter/X', status: 'Live',        textColor: 'var(--h-ok)', bgColor: 'var(--h-okbg)' },
              { platform: 'FACEBOOK', name: 'Facebook',  status: 'Live',        textColor: 'var(--h-ok)', bgColor: 'var(--h-okbg)' },
              { platform: 'INSTAGRAM',name: 'Instagram', status: 'Live',        textColor: 'var(--h-ok)', bgColor: 'var(--h-okbg)' },
              { platform: 'THREADS',  name: 'Threads',   status: 'Live',        textColor: 'var(--h-ok)', bgColor: 'var(--h-okbg)' },
              { platform: 'GOOGLE_BUSINESS', name: 'Google Business Profile', status: 'Live',        textColor: 'var(--h-ok)', bgColor: 'var(--h-okbg)' },
              { platform: 'PINTEREST',name: 'Pinterest', status: 'Coming Soon', textColor: 'var(--h-t5)', bgColor: 'var(--h-line)' },
              { platform: 'WHATSAPP', name: 'WhatsApp',  status: 'Coming Soon', textColor: 'var(--h-t5)', bgColor: 'var(--h-line)' },
            ].map((p, i) => (
              <div key={i} className="platform-pill">
                <PlatformIcon platform={p.platform} size="sm" glow />
                <span style={{ fontSize: 15, fontWeight: 600 }}>{p.name}</span>
                <span style={{ fontSize: 11, padding: '3px 9px', borderRadius: 5, background: p.bgColor, color: p.textColor, fontWeight: 700 }}>{p.status}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* PRICING */}
      <section id="pricing" className="section-pad" style={{ paddingTop: 110, paddingBottom: 110, maxWidth: 1200, margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: 56 }}>
          <span className="section-label">Pricing</span>
          <h2 style={{ fontFamily: 'Libre Baskerville, serif', fontSize: 'clamp(32px, 5vw, 54px)', fontWeight: 700, letterSpacing: '-1.5px', color: 'var(--h-h)' }}>
            Simple, transparent pricing
          </h2>
          <p style={{ color: 'var(--h-t5)', fontSize: 17, marginTop: 14, fontWeight: 400, marginBottom: 32 }}>Start free. Scale as you grow. No surprises.</p>

          {/* Currency Switcher */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, position: 'relative' }}>
            <span style={{ color: 'var(--h-t5)', fontSize: 13, fontWeight: 500 }}>Show prices in:</span>
            <div style={{ position: 'relative' }}>
              <button className="currency-btn" onClick={() => setShowCurrencyMenu(!showCurrencyMenu)}>
                <span>{currency.flag}</span>
                <span>{currency.code}</span>
                <span style={{ fontSize: 10, marginLeft: 2 }}>▾</span>
              </button>
              {showCurrencyMenu && (
                <div className="currency-menu">
                  {CURRENCIES.map((c) => (
                    <div key={c.code} className={`currency-option ${currency.code === c.code ? 'active' : ''}`} onClick={() => { setCurrency(c); setShowCurrencyMenu(false); }}>
                      <span style={{ fontSize: 16 }}>{c.flag}</span>
                      <span style={{ fontWeight: 600 }}>{c.code}</span>
                      <span style={{ color: 'var(--h-t6)', marginLeft: 'auto' }}>{c.symbol}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(255px, 1fr))', gap: 24 }}>
          {plans.map((plan, i) => {
            const displayPrice = plan.isFree
              ? `${currency.symbol}0`
              : formatPrice(
                  currency.symbol,
                  landingPrice(currency.code, currency.rates[plan.priceKey!], CURRENCIES[0].rates[plan.priceKey!], fx.rates),
                );
            return (
              <div key={i} className={`pricing-card ${plan.popular ? 'popular' : ''}`}>
                {plan.popular && <div style={{ position: 'absolute', top: -13, left: '50%', transform: 'translateX(-50%)', background: '#2563EB', color: '#fff', fontSize: 11, fontWeight: 700, padding: '4px 16px', borderRadius: 100, whiteSpace: 'nowrap' as const, letterSpacing: '0.5px' }}>MOST POPULAR</div>}
                <p style={{ fontSize: 13, color: 'var(--h-t5)', fontWeight: 700, marginBottom: 10, letterSpacing: '1px', textTransform: 'uppercase' as const }}>{plan.name}</p>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginBottom: 4 }}>
                  <span style={{ fontSize: 38, fontWeight: 800, color: 'var(--h-h)', letterSpacing: '-1.5px', fontFamily: 'Libre Baskerville, serif' }}>{displayPrice}</span>
                  <span style={{ color: 'var(--h-t6)', fontSize: 14, fontWeight: 500 }}>{plan.period}</span>
                </div>
                <p style={{ fontSize: 11, color: 'var(--h-t6)', marginBottom: 4, fontWeight: 500 }}>{currency.code === 'NGN' ? 'Billed in NGN' : currency.code === 'USD' ? 'Billed in USD' : '≈ local price · billed in USD'}</p>
                <div style={{ borderTop: '1px solid var(--h-line)', margin: '20px 0' }} />
                {plan.features.map((f, j) => (
                  <div key={j} className="check-item">
                    <div style={{ width: 19, height: 19, background: 'rgba(37,99,235,0.2)', border: '1px solid rgba(37,99,235,0.3)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#3B82F6', fontSize: 10, flexShrink: 0, fontWeight: 700 }}>✓</div>
                    <span style={{ color: 'var(--h-t3)' }}>{f}</span>
                  </div>
                ))}
                <a href="/register" className={plan.popular ? 'btn-primary' : 'btn-outline'} style={{ display: 'block', textAlign: 'center' as const, marginTop: 28, width: '100%', padding: '14px' }}>{plan.cta}</a>
              </div>
            );
          })}
        </div>
        <div style={{ textAlign: 'center', marginTop: 36 }}>
          <a href="/pricing" className="btn-outline" style={{ display: 'inline-block', padding: '13px 26px' }}>
            Compare all plans & Enterprise →
          </a>
        </div>
        <p style={{ textAlign: 'center', color: 'var(--h-t6)', fontSize: 12, marginTop: 24, fontWeight: 500 }}>
          * Local prices are approximate and update daily. Customers in Nigeria pay in Naira; everyone else is billed in US dollars at checkout. <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--h-t5)', textDecoration: 'underline' }}>Rates By Exchange Rate API</a>
        </p>
      </section>

      {/* BUILT FOR EVERYONE SECTION */}
      <section className="section-pad" style={{ paddingTop: 80, paddingBottom: 80, background: 'var(--h-bg2)', borderTop: '1px solid var(--h-line)' }}>
        <div style={{ maxWidth: 900, margin: '0 auto' }}>
          <div className="grid-2col">
            <div>
              <div className="africa-badge" style={{ marginBottom: 24, display: 'inline-flex' }}>
                <Globe size={14} style={{ marginRight: 6 }} /> Built for Everyone, Everywhere
              </div>
              <h2 style={{ fontFamily: 'Libre Baskerville, serif', fontSize: 'clamp(28px, 4vw, 42px)', fontWeight: 700, letterSpacing: '-1px', color: 'var(--h-h)', marginBottom: 20, lineHeight: 1.2 }}>
                Built for how<br />modern agencies work
              </h2>
              <p style={{ color: 'var(--h-t5)', fontSize: 16, lineHeight: 1.8, fontWeight: 400 }}>
                eWork Social works for agencies, freelancers, and in-house teams anywhere in the world — with multi-currency billing, local payment options, timezone-aware scheduling, and no limits on where you operate.
              </p>
            </div>
            <div className="grid-4col">
              {[
                { icon: '💳', label: 'Multi-Currency', desc: 'USD, NGN, KES, GHS, ZAR & more', color: '#10B981' },
                { icon: '🕐', label: 'Timezone Aware', desc: 'Auto-detects your region', color: '#3B82F6' },
                { icon: '👥', label: 'Team Collaboration', desc: 'Roles, workspaces & permissions', color: '#F59E0B' },
                { icon: '🌐', label: 'No Geographic Limits', desc: 'Works in every country', color: '#8B5CF6' },
              ].map((item, i) => (
                <div key={i} style={{ background: 'var(--h-card)', border: '1px solid var(--h-line)', borderRadius: 14, padding: '20px 18px' }}>
                  <div style={{ fontSize: 24, marginBottom: 10 }}>{item.icon}</div>
                  <p style={{ fontSize: 14, fontWeight: 700, color: 'var(--h-h2)', marginBottom: 4 }}>{item.label}</p>
                  <p style={{ fontSize: 12, color: 'var(--h-t6)', fontWeight: 400 }}>{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>


      {/* TESTIMONIALS */}
      <section className="section-pad" style={{ paddingTop: 100, paddingBottom: 100, background: 'var(--h-bg2)', borderTop: '1px solid var(--h-line)' }}>
        <div style={{ maxWidth: 1100, margin: '0 auto' }}>
          <div style={{ textAlign: 'center', marginBottom: 64 }}>
            <span className="section-label">Early Feedback</span>
            <h2 style={{ fontFamily: 'Libre Baskerville, serif', fontSize: 'clamp(28px, 4vw, 42px)', fontWeight: 700, letterSpacing: '-1px', color: 'var(--h-h)', marginBottom: 16 }}>
              What agencies are saying
            </h2>
            <p style={{ color: 'var(--h-t5)', fontSize: 16, maxWidth: 520, margin: '0 auto' }}>
              Real feedback from our early users and founding community members.
            </p>
          </div>
          <div className="m-scroll" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 24 }}>
            {[
              {
                quote: "This is exactly what agencies need. The CRM + scheduler combo in one tool is a game changer for managing multiple clients.",
                name: "Agency Owner",
                title: "Digital Marketing Agency, New York",
                initials: "AO",
                color: "#2563EB",
              },
              {
                quote: "Finally a tool that handles scheduling, CRM and analytics in one place. I switched from three separate tools and haven't looked back.",
                name: "Social Media Manager",
                title: "Creative Agency, London",
                initials: "SM",
                color: "#7C3AED",
              },
              {
                quote: "The automated follow-up emails and CRM pipeline save me hours every week. I set it once and it keeps my leads warm automatically.",
                name: "Freelance Strategist",
                title: "Digital Consultant, Toronto",
                initials: "FS",
                color: "#059669",
              },
            ].map((t, i) => (
              <div key={i} style={{ background: 'var(--h-card)', border: '1px solid var(--h-line)', borderRadius: 20, padding: '32px 28px', display: 'flex', flexDirection: 'column', gap: 24 }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  {[...Array(5)].map((_, j) => (
                    <span key={j} style={{ color: '#F59E0B', fontSize: 16 }}>★</span>
                  ))}
                </div>
                <p style={{ color: 'var(--h-t4)', fontSize: 15, lineHeight: 1.75, fontStyle: 'italic', flex: 1 }}>"{t.quote}"</p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ width: 42, height: 42, background: t.color, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 700, fontSize: 14, flexShrink: 0 }}>{t.initials}</div>
                  <div>
                    <p style={{ color: 'var(--h-h2)', fontWeight: 600, fontSize: 14 }}>{t.name}</p>
                    <p style={{ color: 'var(--h-t6)', fontSize: 12 }}>{t.title}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <p style={{ textAlign: 'center', color: 'var(--h-t7)', fontSize: 13, marginTop: 40 }}>
            🔒 Early users — names anonymized for privacy
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section className="m-pad" style={{ padding: '100px 48px', borderTop: '1px solid var(--h-line)' }}>
        <div style={{ maxWidth: 780, margin: '0 auto' }}>
          <div style={{ textAlign: 'center', marginBottom: 64 }}>
            <span className="section-label">FAQ</span>
            <h2 style={{ fontFamily: 'Libre Baskerville, serif', fontSize: 'clamp(28px, 4vw, 42px)', fontWeight: 700, letterSpacing: '-1px', color: 'var(--h-h)', marginBottom: 16 }}>
              Frequently asked questions
            </h2>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {[
              {
                q: "What social media platforms does eWork Social support?",
                a: "Facebook, Instagram, LinkedIn, TikTok, YouTube, Threads, Bluesky, X (Twitter) and Google Business Profile are all live. X and Google Business Profile are available on the Growth plan and above. Pinterest and WhatsApp are coming soon.",
              },
              {
                q: "Can I manage multiple clients from one account?",
                a: "Yes! eWork Social is built specifically for agencies managing multiple clients. Each workspace supports multiple social accounts, clients, and team members depending on your plan.",
              },
              {
                q: "How does the 7-day free trial work?",
                a: "You get everything in the Growth plan for 7 days — no credit card required. After 7 days, you choose a plan or stay on the free tier with limited features.",
              },
              {
                q: "Can I invite my team members?",
                a: "Absolutely! You can invite team members with specific roles (Admin, Editor, Viewer). They'll receive an email invite and get access to your workspace dashboard.",
              },
              {
                q: "What payment methods are accepted?",
                a: "We support multiple payment methods including cards, bank transfers, and local options depending on your region. Pricing is shown in your local currency as an approximation, auto-detected from your location. Customers in Nigeria pay in Naira; everyone else is billed in US dollars.",
              },
              {
                q: "What is the CRM pipeline automation?",
                a: "When a lead moves to a new stage in your pipeline (e.g. Lead → Proposal), eWork Social automatically sends a personalized email to that contact. You write the template once, we handle the rest.",
              },
              {
                q: "Can I cancel my subscription anytime?",
                a: "Yes, you can cancel at any time from your Settings page. You'll retain access until the end of your billing period with no hidden fees.",
              },
              {
                q: "Is my data secure?",
                a: "Yes. We use industry-standard encryption, secure JWT authentication, and your data is stored on enterprise-grade infrastructure. You can delete your account and all data at any time.",
              },
            ].map((item, i) => (
              <FaqItem key={i} question={item.q} answer={item.a} />
            ))}
          </div>
        </div>
      </section>

      {/* FOUNDING MEMBER WAITLIST */}
      <section id="waitlist" className="m-pad" style={{ padding: '110px 48px', borderTop: '1px solid var(--h-line)', background: 'linear-gradient(180deg, var(--h-bg) 0%, var(--h-bg2) 100%)' }}>
        <div style={{ maxWidth: 720, margin: '0 auto' }}>
          {/* Header */}
          <div style={{ textAlign: 'center', marginBottom: 52 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'rgba(37,99,235,0.12)', border: '1px solid rgba(37,99,235,0.3)', borderRadius: 24, padding: '6px 16px', marginBottom: 20 }}>
              <span style={{ fontSize: 14 }}>🏆</span>
              <span style={{ color: 'var(--h-b4)', fontSize: 13, fontWeight: 600, letterSpacing: '0.5px' }}>FOUNDING MEMBER OFFER</span>
            </div>
            <h2 style={{ fontFamily: 'Libre Baskerville, serif', fontSize: 'clamp(30px, 5vw, 48px)', fontWeight: 700, letterSpacing: '-1px', color: 'var(--h-h)', marginBottom: 16, lineHeight: 1.2 }}>
              Join early. Pay less. Forever.
            </h2>
            <p style={{ color: 'var(--h-t5)', fontSize: 17, lineHeight: 1.75, maxWidth: 560, margin: '0 auto' }}>
              eWork Social is live, and founding spots are still open. Claim one of 50 to lock in 50% off Agency Pro, forever, and help shape what we build next.
            </p>
          </div>

          {/* Spots counter bar */}
          <div style={{ background: 'var(--h-card)', border: '1px solid var(--h-line)', borderRadius: 16, padding: '20px 28px', marginBottom: 36, display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ color: 'var(--h-b3)', fontSize: 13, fontWeight: 600 }}>Founding spots claimed</span>
                <span style={{ color: 'var(--h-b4)', fontSize: 13, fontWeight: 700 }}>50 total</span>
              </div>
              <div style={{ height: 6, background: 'var(--h-line)', borderRadius: 3, overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${Math.min((waitlistCount / 50) * 100, 100)}%`, background: 'linear-gradient(90deg, #2563EB, var(--h-b4))', borderRadius: 3, transition: 'width 1s ease' }} />
              </div>
            </div>
            <div style={{ textAlign: 'center', flexShrink: 0 }}>
              <div style={{ color: 'var(--h-h)', fontSize: 28, fontWeight: 800, lineHeight: 1 }}>{Math.max(50 - waitlistCount, 0)}</div>
              <div style={{ color: 'var(--h-t6)', fontSize: 12, marginTop: 2 }}>spots left</div>
            </div>
          </div>

          {/* Perks list */}
          <div className="m-two" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 40 }}>
            {[
              { icon: '💰', title: '50% off Agency Pro, forever', desc: 'Locked in at founding price' },
              { icon: '🚀', title: 'Help shape the product', desc: 'Your feedback guides what we build' },
              { icon: '🏅', title: 'Founding Member badge', desc: 'On your workspace profile' },
              { icon: '📞', title: 'Direct founder access', desc: 'WhatsApp & email support' },
            ].map((perk, i) => (
              <div key={i} style={{ background: 'var(--h-card)', border: '1px solid var(--h-line)', borderRadius: 12, padding: '18px 20px', display: 'flex', alignItems: 'flex-start', gap: 14 }}>
                <span style={{ fontSize: 22, flexShrink: 0 }}>{perk.icon}</span>
                <div>
                  <div style={{ color: 'var(--h-h2)', fontSize: 14, fontWeight: 600, marginBottom: 2 }}>{perk.title}</div>
                  <div style={{ color: 'var(--h-t6)', fontSize: 12 }}>{perk.desc}</div>
                </div>
              </div>
            ))}
          </div>

          {/* Form / Success state */}
          {waitlistSuccess ? (
            <div style={{ background: 'linear-gradient(135deg, rgba(16,185,129,0.1), rgba(37,99,235,0.1))', border: '1px solid rgba(16,185,129,0.3)', borderRadius: 20, padding: '44px 40px', textAlign: 'center' }}>
              <div style={{ fontSize: 52, marginBottom: 16 }}>🎉</div>
              <h3 style={{ color: 'var(--h-h)', fontSize: 24, fontWeight: 700, marginBottom: 10 }}>You&apos;re Founding Member #{waitlistSuccess.position}!</h3>
              <p style={{ color: 'var(--h-t5)', fontSize: 15, lineHeight: 1.7, maxWidth: 460, margin: '0 auto 20px' }}>
                We&apos;ve sent a confirmation to your inbox with all your Founding Member perks. We&apos;ll be in touch with the next step.
              </p>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: 8, padding: '8px 16px', marginBottom: 28 }}>
                <span style={{ color: 'var(--h-ok)', fontSize: 13, fontWeight: 600 }}>✓ Check your email for confirmation</span>
              </div>
              <p style={{ color: 'var(--h-t6)', fontSize: 13, marginBottom: 14 }}>Know someone who&apos;d love this? Share the offer 👇</p>
              <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
                <a
                  href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(`I just became eWork Social Founding Member #${waitlistSuccess.position} 🎉\n\nAn all-in-one social media management platform for agencies, creators & brands.\n\n50% off Agency Pro for founding members → https://www.eworksocial.com #SocialMediaManagement`)}`}
                  target="_blank" rel="noopener noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: '#000', color: '#fff', fontSize: 13, fontWeight: 600, padding: '10px 20px', borderRadius: 8, textDecoration: 'none' }}
                >
                  𝕏 Share on X
                </a>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`I just became an eWork Social Founding Member 🎉 — it's an all-in-one social media management platform for agencies, creators & brands. Founding members get 50% off Agency Pro: https://www.eworksocial.com`)}`}
                  target="_blank" rel="noopener noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: '#25D366', color: '#fff', fontSize: 13, fontWeight: 600, padding: '10px 20px', borderRadius: 8, textDecoration: 'none' }}
                >
                  💬 Share on WhatsApp
                </a>
                <a
                  href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent('https://www.eworksocial.com')}`}
                  target="_blank" rel="noopener noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: '#0A66C2', color: '#fff', fontSize: 13, fontWeight: 600, padding: '10px 20px', borderRadius: 8, textDecoration: 'none' }}
                >
                  💼 Share on LinkedIn
                </a>
              </div>
            </div>
          ) : (
            <form onSubmit={handleWaitlistSubmit} style={{ background: 'var(--h-card)', border: '1px solid var(--h-line)', borderRadius: 20, padding: '36px 40px' }}>
              <p style={{ color: 'var(--h-b3)', fontSize: 13, fontWeight: 600, letterSpacing: '0.5px', marginBottom: 20 }}>CLAIM YOUR SPOT</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
                <div>
                  <label style={{ color: 'var(--h-t5)', fontSize: 13, fontWeight: 500, display: 'block', marginBottom: 6 }}>First name (optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Chidi"
                    value={waitlistName}
                    onChange={e => setWaitlistName(e.target.value)}
                    style={{ width: '100%', background: 'var(--h-bg)', border: '1px solid var(--h-line)', borderRadius: 10, padding: '12px 16px', color: 'var(--h-h2)', fontSize: 15, outline: 'none', fontFamily: 'Inter, sans-serif' }}
                  />
                </div>
                <div>
                  <label style={{ color: 'var(--h-t5)', fontSize: 13, fontWeight: 500, display: 'block', marginBottom: 6 }}>Work email <span style={{ color: 'var(--h-err)' }}>*</span></label>
                  <input
                    type="email"
                    placeholder="you@agency.com"
                    value={waitlistEmail}
                    onChange={e => setWaitlistEmail(e.target.value)}
                    required
                    style={{ width: '100%', background: 'var(--h-bg)', border: '1px solid var(--h-line)', borderRadius: 10, padding: '12px 16px', color: 'var(--h-h2)', fontSize: 15, outline: 'none', fontFamily: 'Inter, sans-serif' }}
                  />
                </div>
              </div>
              {waitlistError && (
                <p style={{ color: 'var(--h-err)', fontSize: 13, marginBottom: 12 }}>{waitlistError}</p>
              )}
              <button
                type="submit"
                disabled={waitlistLoading || !waitlistEmail}
                className="btn-primary"
                style={{ width: '100%', padding: '15px', fontSize: 16, fontWeight: 700, marginTop: 4, opacity: waitlistLoading || !waitlistEmail ? 0.6 : 1, cursor: waitlistLoading || !waitlistEmail ? 'not-allowed' : 'pointer' }}
              >
                {waitlistLoading ? 'Securing your spot...' : '🏆 Claim Founding Member Spot →'}
              </button>
              <p style={{ color: 'var(--h-t7)', fontSize: 12, textAlign: 'center', marginTop: 14 }}>No spam. No credit card needed to claim your spot.</p>
            </form>
          )}
        </div>
      </section>

      {/* CTA */}
      <section className="m-pad" style={{ padding: '90px 48px', borderTop: '1px solid var(--h-line)' }}>
        <div style={{ maxWidth: 680, margin: '0 auto', textAlign: 'center' }}>
          <img src="/icon.png" alt="eWork Social" style={{ width: 68, height: 68, borderRadius: 18, objectFit: 'cover', margin: '0 auto 28px', display: 'block', boxShadow: '0 12px 32px rgba(37,99,235,0.4)' }} />
          <h2 style={{ fontFamily: 'Libre Baskerville, serif', fontSize: 'clamp(32px, 5vw, 50px)', fontWeight: 700, letterSpacing: '-1.5px', marginBottom: 18, color: 'var(--h-h)' }}>
            Ready to scale your agency?
          </h2>
          <p style={{ color: 'var(--h-t5)', fontSize: 17, marginBottom: 44, lineHeight: 1.75, fontWeight: 400 }}>
            Join agencies, creators, and brands worldwide managing their social media with eWork Social. Start your free 7-day trial — no credit card needed.
          </p>
          <a href="/register" className="btn-primary" style={{ fontSize: 16, padding: '17px 44px' }}>Start Automating →</a>
        </div>
      </section>

      {/* FOOTER */}
      <footer style={{ borderTop: '1px solid var(--h-line)', padding: '64px 48px 32px', background: 'var(--h-bg2)' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 1fr 1fr 1fr', gap: 40, marginBottom: 56 }} className="grid-4col">
            <div>
              <a href="/" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', marginBottom: 14 }}>
                <img src="/icon.png" alt="eWork Social" style={{ width: 32, height: 32, borderRadius: 8, objectFit: 'cover' }} />
                <span style={{ fontFamily: 'Libre Baskerville, serif', fontWeight: 700, fontSize: 17, letterSpacing: '-0.3px', color: 'var(--h-w)' }}>eWork Social</span>
              </a>
              <p style={{ color: 'var(--h-t5)', fontSize: 13.5, lineHeight: 1.7, marginBottom: 24, maxWidth: 280 }}>
                The all-in-one social media management platform built for agencies, consultants, and creators who manage multiple clients.
              </p>
              <p style={{ color: 'var(--h-t6)', fontSize: 11, fontWeight: 700, letterSpacing: '1.5px', marginBottom: 14 }}>QUESTIONS? REACH US DIRECTLY</p>
              <div style={{ display: 'flex', flexDirection: 'column' as const, gap: 10 }}>
                <a href="https://calendly.com/aiservices-agent/30min" target="_blank" rel="noopener noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'var(--h-t3)', fontSize: 13.5 }}>
                  <span style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(37,99,235,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flexShrink: 0 }}>📅</span>
                  Schedule a discovery call
                </a>
                <a href="mailto:info@eworksocial.com" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'var(--h-t3)', fontSize: 13.5 }}>
                  <span style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(16,185,129,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flexShrink: 0 }}>✉️</span>
                  info@eworksocial.com
                </a>
                <a href="https://www.linkedin.com/in/oshapi-bernard/" target="_blank" rel="noopener noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'var(--h-t3)', fontSize: 13.5 }}>
                  <span style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(96,165,250,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flexShrink: 0 }}>💼</span>
                  Connect on LinkedIn
                </a>
                <a href="https://wa.me/2349080112000" target="_blank" rel="noopener noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'var(--h-t3)', fontSize: 13.5 }}>
                  <span style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(34,197,94,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flexShrink: 0 }}>💬</span>
                  WhatsApp — +234 908 011 2000
                </a>
              </div>
            </div>

            <div>
              <p style={{ color: 'var(--h-t6)', fontSize: 11, fontWeight: 700, letterSpacing: '1.5px', textTransform: 'uppercase' as const, marginBottom: 16 }}>Platform</p>
              <div style={{ display: 'flex', flexDirection: 'column' as const, gap: 10 }}>
                <a href="/#features" style={{ color: 'var(--h-t3)', fontSize: 13.5, textDecoration: 'none' }}>Features</a>
                <a href="/#pricing" style={{ color: 'var(--h-t3)', fontSize: 13.5, textDecoration: 'none' }}>Pricing</a>
                <a href="/#platforms" style={{ color: 'var(--h-t3)', fontSize: 13.5, textDecoration: 'none' }}>Platforms</a>
                <a href="/blog" style={{ color: 'var(--h-t3)', fontSize: 13.5, textDecoration: 'none' }}>Blog</a>
                <a href="/register" style={{ color: 'var(--h-t3)', fontSize: 13.5, textDecoration: 'none' }}>Start Free Trial</a>
              </div>
            </div>

            <div>
              <p style={{ color: 'var(--h-t6)', fontSize: 11, fontWeight: 700, letterSpacing: '1.5px', textTransform: 'uppercase' as const, marginBottom: 16 }}>Partners</p>
              <div style={{ display: 'flex', flexDirection: 'column' as const, gap: 10 }}>
                <a href="https://www.eworksocial.com/partners.html" style={{ color: 'var(--h-t3)', fontSize: 13.5, textDecoration: 'none' }}>Growth Partner Network</a>
                <a href="https://www.eworksocial.com/partners.html#faq" style={{ color: 'var(--h-t3)', fontSize: 13.5, textDecoration: 'none' }}>Partner FAQ</a>
              </div>
            </div>

            <div>
              <p style={{ color: 'var(--h-t6)', fontSize: 11, fontWeight: 700, letterSpacing: '1.5px', textTransform: 'uppercase' as const, marginBottom: 16 }}>Company</p>
              <div style={{ display: 'flex', flexDirection: 'column' as const, gap: 10 }}>
                <a href="/privacy" style={{ color: 'var(--h-t3)', fontSize: 13.5, textDecoration: 'none' }}>Privacy Policy</a>
                <a href="/terms" style={{ color: 'var(--h-t3)', fontSize: 13.5, textDecoration: 'none' }}>Terms of Service</a>
                <a href="/login" style={{ color: 'var(--h-t3)', fontSize: 13.5, textDecoration: 'none' }}>Sign In</a>
              </div>
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--h-line2)', paddingTop: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' as const, gap: 12 }}>
            <p style={{ color: 'var(--h-t7)', fontSize: 12.5 }}>© 2026 eWork Social · Built for agencies, everywhere.</p>
            <p style={{ color: 'var(--h-t7)', fontSize: 12 }}>A product of <strong style={{ color: 'var(--h-t8)' }}>Jben Logistics</strong> · RC: 1940369 · Lagos, Nigeria</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
