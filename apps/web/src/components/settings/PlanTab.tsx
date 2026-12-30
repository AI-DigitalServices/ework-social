'use client';

import { useState, useEffect } from 'react';
import { Check, Zap, Loader, ChevronDown } from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import api from '@/lib/api';
import PlanUsageMeter from '@/components/billing/PlanUsageMeter';
import { useCurrencyStore, CURRENCY_SYMBOLS, PLAN_PRICES, Currency } from '@/store/currency.store';
import { useCurrencyDetect } from '@/hooks/useCurrencyDetect';
import { useFxRates } from '@/hooks/useFxRates';
import { FxRates, USD_PRICES, convertUsd, formatAmount } from '@/lib/fx';

const CURRENCIES: Currency[] = ['NGN', 'USD', 'KES', 'ZAR', 'GHS'];

type Tier = 'starter' | 'growth' | 'agency';

// NGN and USD are real prices. KES, ZAR and GHS are approximations of the USD
// price at today's rate: customers in those countries are billed in USD.
const priceFor = (tier: Tier, currency: Currency, rates: FxRates): string => {
  if (currency === 'NGN' || currency === 'USD') return PLAN_PRICES[tier][currency];
  const local = convertUsd(USD_PRICES[tier], currency, rates);
  if (local === null) return PLAN_PRICES[tier][currency];
  return `≈ ${formatAmount(currency === 'KES' ? 'KSh ' : CURRENCY_SYMBOLS[currency], local)}`;
};

const periodFor = (tier: Tier, currency: Currency): string =>
  currency === 'NGN' || currency === 'USD' ? '/month' : `/month · billed $${USD_PRICES[tier]} USD`;

const getPlans = (currency: Currency, rates: FxRates) => [
  {
    name: 'Free Trial',
    price: '0',
    displayPrice: `${CURRENCY_SYMBOLS[currency]}0`,
    period: '7 days',
    planCode: null,
    color: 'border-slate-200',
    features: ['Growth plan features for 7 days', '30 social accounts', '2,000 posts', '1 workspace', '5 team members', '3 AI Agent runs'],
  },
  {
    name: 'Starter',
    price: priceFor('starter', currency, rates),
    displayPrice: priceFor('starter', currency, rates),
    period: periodFor('starter', currency),
    planCode: process.env.NEXT_PUBLIC_PAYSTACK_STARTER_PLAN,
    color: 'border-blue-200',
    badge: 'Most Popular',
    badgeColor: 'bg-blue-600',
    features: ['10 social accounts', '3 platforms', '200 posts/month', 'Basic CRM', 'Remove watermark', '30-day analytics', 'Basic AI captions'],
  },
  {
    name: 'Growth',
    price: priceFor('growth', currency, rates),
    displayPrice: priceFor('growth', currency, rates),
    period: periodFor('growth', currency),
    planCode: process.env.NEXT_PUBLIC_PAYSTACK_GROWTH_PLAN,
    color: 'border-green-200',
    badge: 'Best Value',
    badgeColor: 'bg-green-600',
    features: ['30 social accounts', '6 platforms', '2,000 posts/month', 'Full CRM + pipeline', '5 team members', 'Per-platform editor', '6-month analytics', 'Advanced auto-responder'],
  },
  {
    name: 'Agency Pro',
    price: priceFor('agency', currency, rates),
    displayPrice: priceFor('agency', currency, rates),
    period: periodFor('agency', currency),
    planCode: process.env.NEXT_PUBLIC_PAYSTACK_AGENCY_PRO_PLAN,
    color: 'border-purple-200',
    badge: 'For Agencies',
    badgeColor: 'bg-purple-600',
    features: ['100 social accounts', 'All 9 platforms', '10,000 posts/month', 'Unlimited clients', '15 team members', 'White-label dashboard', '12-month analytics', 'Full rules engine', 'API access', 'Priority support'],
  },
];

export default function PlanTab() {
  useCurrencyDetect();
  const { user, workspace } = useAuthStore();
  const { currency, setCurrency } = useCurrencyStore();
  const [currentPlan, setCurrentPlan] = useState('FREE');
  const [lifetime, setLifetime] = useState(false); // AppSumo lifetime plan: not a recurring subscription
  const [loading, setLoading] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState('');
  const [showCurrencyMenu, setShowCurrencyMenu] = useState(false);

  const fx = useFxRates();
  const plans = getPlans(currency, fx.rates);

  useEffect(() => {
    if (workspace?.id) loadSubscription();
  }, [workspace?.id]);

  const loadSubscription = async () => {
    try {
      const res = await api.get(`/billing/subscription?workspaceId=${workspace!.id}`);
      if (res.data?.plan) setCurrentPlan(res.data.plan);
      setLifetime(res.data?.provider === 'appsumo' && res.data?.billingInterval === 'LIFETIME');
    } catch {}
  };

  const handleCurrencyChange = (c: Currency) => {
    setCurrency(c);
    localStorage.setItem('ework_currency', c);
    setShowCurrencyMenu(false);
  };

  // Region-aware billing: African currencies use Paystack; international (USD)
  // uses Lemon Squeezy (Merchant of Record — accepts card + PayPal, handles tax).
  const TIER_BY_NAME: Record<string, string> = {
    'Starter': 'STARTER',
    'Growth': 'GROWTH',
    'Agency Pro': 'AGENCY_PRO',
  };

  const handleUpgrade = async (planCode: string, planName: string) => {
    setCheckoutError('');
    setLoading(planName);
    try {
      // Only Naira goes through Paystack. Every other display currency (USD, KES,
      // ZAR, GHS) is billed in US dollars through the international checkout.
      if (currency !== 'NGN') {
        const tier = TIER_BY_NAME[planName];
        if (!tier) throw new Error('This plan is not available for international checkout.');
        // Provider (PayPal / Lemon Squeezy) is chosen server-side so it can be
        // switched without a frontend deploy — see INTERNATIONAL_PROVIDER.
        const res = await api.post('/billing/international/checkout', {
          tier,
          interval: 'MONTHLY',
          workspaceId: workspace!.id,
        });
        if (res.data?.url) window.location.href = res.data.url;
      } else {
        const res = await api.post('/billing/checkout', {
          priceId: planCode,
          workspaceId: workspace!.id,
          userId: user!.id,
          currency,
        });
        if (res.data?.url) window.location.href = res.data.url;
      }
    } catch (err: any) {
      setCheckoutError(err.response?.data?.message || err.message || 'Checkout failed. Please try again.');
    } finally {
      setLoading(null);
    }
  };

  const isCurrentPlan = (planName: string) => {
    if (planName === 'Free Trial' && currentPlan === 'FREE') return true;
    if (planName === 'Starter' && currentPlan === 'STARTER') return true;
    if (planName === 'Growth' && currentPlan === 'GROWTH') return true;
    if (planName === 'Agency Pro' && currentPlan === 'AGENCY_PRO') return true;
    return false;
  };

  // AppSumo lifetime buyers hold a one-time lifetime plan: no prices, renewals or upgrade buttons.
  if (lifetime) {
    const planLabel = currentPlan === 'AGENCY_PRO' ? 'Agency Pro' : currentPlan.charAt(0) + currentPlan.slice(1).toLowerCase();
    const included = plans.find((p) => p.name === planLabel)?.features ?? [];
    return (
      <div>
        <div className="bg-green-50 border border-green-200 rounded-xl p-4 mb-8 flex items-center gap-3">
          <Check className="w-5 h-5 text-green-600 shrink-0" />
          <div>
            <p className="font-semibold text-green-800">{planLabel} Plan &middot; Lifetime (AppSumo)</p>
            <p className="text-green-600 text-sm">One-time purchase. No renewals, no recurring billing and nothing to cancel.</p>
          </div>
        </div>

        <PlanUsageMeter lifetime />

        <div className="bg-white rounded-xl border border-slate-200 p-6 mt-6">
          <h3 className="font-bold text-slate-800 mb-3">Your lifetime plan includes</h3>
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-2 mb-5">
            {included.map((feature) => (
              <li key={feature} className="flex items-start gap-2 text-sm text-slate-600">
                <Check className="w-4 h-4 text-green-500 mt-0.5 shrink-0" />
                {feature}
              </li>
            ))}
          </ul>
          <p className="text-sm text-slate-500">
            The AI Agent includes a small number of runs each month. For more, add your own Claude key in Settings, Integrations.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Currency selector */}
      <div className="flex items-center justify-between mb-6">
        <p className="text-sm text-slate-500">
          {currency === 'NGN'
            ? 'Billed in Naira through Paystack.'
            : currency === 'USD'
              ? 'Billed in US dollars at checkout.'
              : (
                <>
                  Local prices are approximate and update daily. You are billed in US dollars at checkout.{' '}
                  <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer" className="underline">
                    Rates By Exchange Rate API
                  </a>
                </>
              )}
        </p>
        <div className="relative">
          <button
            onClick={() => setShowCurrencyMenu(!showCurrencyMenu)}
            className="flex items-center gap-2 px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
          >
            {CURRENCY_SYMBOLS[currency]} {currency}
            <ChevronDown className="w-4 h-4 text-slate-400" />
          </button>
          {showCurrencyMenu && (
            <div className="absolute right-0 mt-1 w-36 bg-white border border-slate-200 rounded-xl shadow-lg z-10 overflow-hidden">
              {CURRENCIES.map(c => (
                <button key={c} onClick={() => handleCurrencyChange(c)}
                  className={`w-full px-4 py-2.5 text-sm text-left hover:bg-slate-50 transition flex items-center gap-2 ${currency === c ? 'text-blue-600 font-semibold bg-blue-50' : 'text-slate-700'}`}>
                  {CURRENCY_SYMBOLS[c]} {c}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {checkoutError && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 mb-6 text-sm">{checkoutError}</div>
      )}

      {currentPlan === 'FREE' && (
        <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4 mb-8 flex items-center gap-3">
          <Zap className="w-5 h-5 text-yellow-600 shrink-0" />
          <div>
            <p className="font-semibold text-yellow-800">You're on the Free Trial</p>
            <p className="text-yellow-600 text-sm">You have Growth plan features until your trial ends. Upgrade to keep posting after that.</p>
          </div>
        </div>
      )}

      {currentPlan !== 'FREE' && (
        <div className="bg-green-50 border border-green-200 rounded-xl p-4 mb-8 flex items-center gap-3">
          <Check className="w-5 h-5 text-green-600 shrink-0" />
          <div>
            <p className="font-semibold text-green-800">Active {currentPlan} subscription</p>
            <p className="text-green-600 text-sm">Thank you for subscribing to eWork Social!</p>
          </div>
        </div>
      )}

      <PlanUsageMeter />

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
        {plans.map((plan) => {
          const isCurrent = isCurrentPlan(plan.name);
          const isLoadingThis = loading === plan.name;
          return (
            <div key={plan.name} className={`relative bg-white rounded-xl p-6 border-2 shadow-sm ${isCurrent ? 'border-blue-500' : plan.color}`}>
              {plan.badge && (
                <span className={`absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1 ${plan.badgeColor} text-white text-xs font-bold rounded-full whitespace-nowrap`}>
                  {plan.badge}
                </span>
              )}
              {isCurrent && (
                <span className="absolute -top-3 right-4 px-3 py-1 bg-blue-500 text-white text-xs font-bold rounded-full">Current</span>
              )}
              <h3 className="font-bold text-slate-800 text-lg">{plan.name}</h3>
              <div className="flex items-baseline gap-1 my-3">
                <span className="text-3xl font-bold text-slate-800">{plan.displayPrice}</span>
                <span className="text-slate-500 text-sm">{plan.period}</span>
              </div>
              <ul className="space-y-2 mb-6">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2 text-sm text-slate-600">
                    <Check className="w-4 h-4 text-green-500 mt-0.5 shrink-0" />
                    {feature}
                  </li>
                ))}
              </ul>
              <button
                onClick={() => { if (plan.planCode && !isCurrent && !isLoadingThis) handleUpgrade(plan.planCode, plan.name); }}
                disabled={isCurrent || !plan.planCode || isLoadingThis}
                className={`w-full py-2.5 rounded-lg text-sm font-medium transition flex items-center justify-center gap-2 ${
                  isCurrent ? 'bg-slate-100 text-slate-400 cursor-default'
                  : !plan.planCode ? 'bg-slate-100 text-slate-400 cursor-default'
                  : isLoadingThis ? 'bg-blue-400 text-white cursor-wait'
                  : 'bg-blue-600 text-white hover:bg-blue-700'
                }`}
              >
                {isLoadingThis ? <><Loader className="w-4 h-4 animate-spin" /> Redirecting...</>
                  : isCurrent ? 'Current Plan'
                  : !plan.planCode ? 'Free Trial'
                  : `Upgrade to ${plan.name}`}
              </button>
            </div>
          );
        })}
      </div>

      <p className="text-xs text-slate-400 mt-6 text-center">
        * Non-NGN prices are indicative. Paystack charges in NGN. All plans auto-renew monthly. Cancel anytime.
      </p>
    </div>
  );
}
