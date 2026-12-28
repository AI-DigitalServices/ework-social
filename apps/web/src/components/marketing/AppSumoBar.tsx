'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { APPSUMO_LIVE, APPSUMO_URL } from '@/lib/appsumo';

const KEY = 'ews-appsumo-bar-dismissed';

/** Marketing pages only: home, pricing and the blog. Never the app, login or signup. */
function isMarketingPath(p: string | null) {
  if (!p) return false;
  return p === '/' || p === '/pricing' || p === '/blog' || p.startsWith('/blog/');
}

export default function AppSumoBar() {
  const pathname = usePathname();
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      setShow(localStorage.getItem(KEY) !== '1');
    } catch {
      setShow(true);
    }
  }, []);

  const visible = APPSUMO_LIVE && show && isMarketingPath(pathname);
  const barRef = useRef<HTMLDivElement | null>(null);
  const [barH, setBarH] = useState(0);

  // Publish the bar height so fixed navs can sit below it (also wraps to 2+ lines on phones).
  useEffect(() => {
    const root = document.documentElement;
    const el = barRef.current;
    if (!visible || !el) { root.style.setProperty('--ews-bar-h', '0px'); setBarH(0); return; }
    const apply = () => { const h = el.offsetHeight; setBarH(h); root.style.setProperty('--ews-bar-h', h + 'px'); };
    apply();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(apply) : null;
    ro?.observe(el);
    window.addEventListener('resize', apply);
    return () => { ro?.disconnect(); window.removeEventListener('resize', apply); root.style.setProperty('--ews-bar-h', '0px'); };
  }, [visible]);

  if (!visible) return null;

  const dismiss = () => {
    setShow(false);
    try { localStorage.setItem(KEY, '1'); } catch {}
  };

  return (
    <>
    <div aria-hidden style={{ height: barH }} />
    <div
      ref={barRef}
      role="region"
      aria-label="AppSumo launch deal"
      style={{
        background: 'linear-gradient(90deg,#0b1226,#1e3a8a)',
        color: '#E0E7FF',
        fontFamily: "'Inter', sans-serif",
        fontSize: 14,
        padding: '10px 44px 10px 16px',
        textAlign: 'center',
        position: 'fixed',
        top: 0, left: 0, right: 0, zIndex: 200,
        lineHeight: 1.5,
      }}
    >
      <span style={{ marginRight: 10 }}>eWork Social is live on AppSumo with a launch lifetime deal.</span>
      <a
        href={APPSUMO_URL}
        target="_blank"
        rel="noopener"
        style={{ color: '#fff', fontWeight: 700, textDecoration: 'underline', whiteSpace: 'nowrap' }}
      >
        See the deal →
      </a>
      <button
        onClick={dismiss}
        aria-label="Dismiss"
        style={{
          position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
          background: 'transparent', border: 'none', color: '#93C5FD', fontSize: 20,
          cursor: 'pointer', padding: '4px 10px', lineHeight: 1,
        }}
      >
        ×
      </button>
    </div>
    </>
  );
}
