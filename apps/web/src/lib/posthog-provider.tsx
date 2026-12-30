'use client';

import { useEffect } from 'react';
import posthog from 'posthog-js';
import { PostHogProvider as PHProvider } from 'posthog-js/react';

/** Called by CookieConsent once the visitor accepts analytics. Safe to call more than once. */
let started = false;
export function startPostHog() {
  if (started || typeof window === 'undefined' || !process.env.NEXT_PUBLIC_POSTHOG_KEY) return;
  started = true;
  posthog.init(process.env.NEXT_PUBLIC_POSTHOG_KEY, {
    api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com',
    person_profiles: 'identified_only',
    capture_pageview: true,
    autocapture: false, // deliberate events only — avoids burning free tier fast
  });
}

export function PostHogProvider({ children }: { children: React.ReactNode }) {
  return <PHProvider client={posthog}>{children}</PHProvider>;
}
