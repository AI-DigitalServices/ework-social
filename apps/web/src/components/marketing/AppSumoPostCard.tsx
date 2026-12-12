import { APPSUMO_LIVE, APPSUMO_URL } from '@/lib/appsumo';

/** End-of-article card. Renders nothing while APPSUMO_LIVE is false. */
export default function AppSumoPostCard() {
  if (!APPSUMO_LIVE) return null;
  return (
    <div style={{ marginTop: 56, padding: '28px 32px', background: '#0C1524', border: '1px solid #1E3A5F', borderRadius: 16 }}>
      <a href={APPSUMO_URL} target="_blank" rel="noopener" style={{ display: 'block', marginBottom: 22 }}>
        <img
          src="/appsumo-deal.png"
          alt="eWork Social on AppSumo: let AI write your social posts, you approve"
          width={1216}
          height={640}
          loading="lazy"
          style={{ width: '100%', height: 'auto', borderRadius: 12, display: 'block' }}
        />
      </a>
      <p style={{ color: '#60A5FA', fontSize: 12, fontWeight: 700, letterSpacing: 0.6, margin: '0 0 8px', textTransform: 'uppercase' }}>
        Launch deal
      </p>
      <h3 style={{ color: '#F0F6FF', fontSize: 20, fontWeight: 700, margin: '0 0 10px', fontFamily: 'Georgia, serif' }}>
        Prefer to skip the monthly plan?
      </h3>
      <p style={{ color: '#94A3B8', fontSize: 15, lineHeight: 1.7, margin: '0 0 18px' }}>
        eWork Social is live on AppSumo with a lifetime deal. An AI agent plans a week of on-brand posts, clients approve in one click, and nothing publishes without your approval.
      </p>
      <a
        href={APPSUMO_URL}
        target="_blank"
        rel="noopener"
        style={{ display: 'inline-block', background: '#2563EB', color: '#fff', padding: '12px 24px', borderRadius: 10, textDecoration: 'none', fontWeight: 700, fontSize: 14 }}
      >
        See the lifetime deal on AppSumo →
      </a>
    </div>
  );
}
