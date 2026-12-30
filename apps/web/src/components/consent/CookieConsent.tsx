'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Script from 'next/script';
import { startPostHog } from '@/lib/posthog-provider';

type Choice = 'granted' | 'denied';
const COOKIE = 'ews_consent';
const OPEN_EVENT = 'ews-open-cookie-settings';
const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID;
const GA_ID = process.env.NEXT_PUBLIC_GA_ID || 'G-140RZZZGLL';
const CLARITY_ID = process.env.NEXT_PUBLIC_CLARITY_ID;
const TOLT_KEY = process.env.NEXT_PUBLIC_TOLT_KEY || 'pk_EpJ3FYpb7K2ZA6hfdqdABD1P';

/** One choice covers www. and app., so it lives in a cookie on the parent domain. */
function cookieDomain() {
  return /(^|\.)eworksocial\.com$/.test(window.location.hostname) ? '; domain=.eworksocial.com' : '';
}

function readChoice(): Choice | null {
  const m = document.cookie.match(/(?:^|;\s*)ews_consent=(granted|denied)/);
  return m ? (m[1] as Choice) : null;
}

function saveChoice(choice: Choice) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${COOKIE}=${choice}; path=/; max-age=${180 * 24 * 60 * 60}; SameSite=Lax${secure}${cookieDomain()}`;
}

/** Google Consent Mode v2. Google reads the arguments object itself, so this must not be an arrow function. */
function gtag(..._args: unknown[]) {
  const w = window as any;
  w.dataLayer = w.dataLayer || [];
  // eslint-disable-next-line prefer-rest-params
  w.dataLayer.push(arguments);
}

function consentState(value: Choice) {
  return { ad_storage: value, ad_user_data: value, ad_personalization: value, analytics_storage: value };
}

/** Remove analytics cookies already set, when someone changes from accept to reject. */
function clearAnalyticsCookies() {
  for (const part of document.cookie.split(';')) {
    const name = part.split('=')[0].trim();
    if (/^(_ga|_gid|_gcl|_clck|_clsk|ph_|tolt)/.test(name)) {
      document.cookie = `${name}=; path=/; max-age=0`;
      document.cookie = `${name}=; path=/; max-age=0; domain=.eworksocial.com`;
    }
  }
}

export function CookieSettingsLink({ style }: { style?: CSSProperties }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}
      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', ...style }}
    >
      Cookie settings
    </button>
  );
}

export default function CookieConsent() {
  const [choice, setChoice] = useState<Choice | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // Everything is denied until the visitor says yes.
    gtag('consent', 'default', consentState('denied'));
    const saved = readChoice();
    if (saved === 'granted') {
      gtag('consent', 'update', consentState('granted'));
      startPostHog();
    }
    setChoice(saved);
    setOpen(saved === null);
    const reopen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, reopen);
    return () => window.removeEventListener(OPEN_EVENT, reopen);
  }, []);

  const decide = (next: Choice) => {
    const before = choice;
    saveChoice(next);
    setOpen(false);
    if (next === before) return;
    gtag('consent', 'update', consentState(next));
    if (next === 'granted') {
      startPostHog();
      setChoice(next);
    } else {
      setChoice(next);
      if (before === 'granted') {
        clearAnalyticsCookies();
        window.location.reload(); // the tools already running stop with the page
      }
    }
  };

  const button: CSSProperties = {
    flex: '1 1 130px', minHeight: 44, borderRadius: 10, border: '1px solid #2563EB', background: '#2563EB',
    color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  };

  return (
    <>
      {choice === 'granted' && (
        <>
          {GTM_ID && (
            <Script id="gtm-script" strategy="afterInteractive">
              {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${GTM_ID}');`}
            </Script>
          )}
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
          <Script id="ga4-script" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA_ID}');`}
          </Script>
          {CLARITY_ID && (
            <Script id="clarity-script" strategy="afterInteractive">
              {`(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${CLARITY_ID}");window.clarity('consent');`}
            </Script>
          )}
          <Script id="tolt-script" src="https://files.tlt-cdn.com/v2/tlt.js" data-tolt={TOLT_KEY} strategy="afterInteractive" />
        </>
      )}
      {open && (
        <div
          role="region"
          aria-label="Cookie choices"
          style={{
            position: 'fixed', left: 16, bottom: 16, zIndex: 1000, width: 'min(400px, calc(100vw - 32px))', boxSizing: 'border-box',
            background: '#fff', color: '#0F172A', border: '1px solid #CBD5E1', borderRadius: 16, padding: 20,
            boxShadow: '0 20px 50px rgba(15,23,42,0.25)', fontFamily: "'Inter', system-ui, sans-serif",
          }}
        >
          <p style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 700 }}>Your cookie choices</p>
          <p style={{ margin: '0 0 14px', fontSize: 14, lineHeight: 1.6, color: '#475569' }}>
            We use essential cookies to run the site. With your permission, we also use analytics and marketing cookies to see
            what works. Reject them and everything still works.{' '}
            <a href="/privacy" style={{ color: '#1D4ED8', textDecoration: 'underline' }}>Privacy Policy</a>
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => decide('denied')} style={button}>Reject</button>
            <button type="button" onClick={() => decide('granted')} style={button}>Accept</button>
          </div>
        </div>
      )}
    </>
  );
}
