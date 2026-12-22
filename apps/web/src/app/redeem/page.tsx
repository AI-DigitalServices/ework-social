import Link from 'next/link';

export const metadata = {
  title: 'Redeem your lifetime code | eWork Social',
  description: 'Redeem your eWork Social lifetime code in three steps.',
  robots: { index: false, follow: false },
};

const card: React.CSSProperties = { background: '#0F1A2E', border: '1px solid #1A2840', borderRadius: 16, padding: 28 };
const btn: React.CSSProperties = { display: 'inline-block', padding: '12px 22px', borderRadius: 10, fontWeight: 700, textDecoration: 'none', fontSize: 15 };

export default function RedeemLandingPage() {
  return (
    <main style={{ minHeight: '100vh', background: '#070B12', color: '#E8F0FA', padding: '64px 20px' }}>
      <div style={{ maxWidth: 640, margin: '0 auto' }}>
        <p style={{ color: '#3B82F6', fontWeight: 700, letterSpacing: 1, fontSize: 13 }}>EWORK SOCIAL</p>
        <h1 style={{ fontSize: 38, lineHeight: 1.15, margin: '8px 0 12px', fontWeight: 800 }}>Redeem your code</h1>
        <p style={{ color: '#9FB3C8', fontSize: 17, lineHeight: 1.6 }}>
          Got a lifetime code from AppSumo or one of our community giveaways? It takes about a minute to turn it into a plan.
        </p>

        <div style={{ ...card, marginTop: 28 }}>
          <ol style={{ margin: 0, paddingLeft: 20, color: '#C9D6E6', fontSize: 16, lineHeight: 1.9 }}>
            <li>Create your free account (or log in if you already have one).</li>
            <li>Open the redeem page inside your dashboard.</li>
            <li>Paste your code and click Redeem. Your plan is applied instantly.</li>
          </ol>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 22 }}>
            <Link href="/register" style={{ ...btn, background: '#2563EB', color: '#fff' }}>Create account</Link>
            <Link href="/login" style={{ ...btn, background: 'transparent', color: '#E8F0FA', border: '1px solid #2A3B5A' }}>Log in</Link>
            <Link href="/dashboard/redeem" style={{ ...btn, background: 'transparent', color: '#7FB0FF', border: '1px solid #2A3B5A' }}>I am logged in: redeem now</Link>
          </div>
        </div>

        <p style={{ color: '#6B8299', fontSize: 14, marginTop: 24 }}>
          Only workspace owners and admins can redeem a code. Each code works once. Questions? Email support@eworksocial.com.
        </p>
        <p style={{ color: '#9FB3C8', fontSize: 15, marginTop: 14 }}>
          No code yet? <a href="https://appsumo.com/pl/1AerAb5LYlL" style={{ color: '#7FB0FF' }}>Get the lifetime deal on AppSumo</a>.
        </p>
      </div>
    </main>
  );
}
