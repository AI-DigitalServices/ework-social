// Links a new account to the partner who referred it (Tolt). Runs in the background after
// signup and never blocks or breaks the signup flow. Visitors who did not arrive through a
// partner link get no customer id back, so nothing is saved for them.
const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

export async function linkToltCustomer(email: string, accessToken: string): Promise<void> {
  try {
    if (typeof window === 'undefined') return;
    const tolt = (window as any).tolt;
    if (!tolt || typeof tolt.signup !== 'function') return; // script blocked or not loaded
    const result = await tolt.signup(email);
    const customerId = result?.customer_id;
    if (!customerId) return;
    await fetch(`${API}/affiliate/customer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ customerId }),
    });
  } catch {
    // Affiliate tracking must never get in the way of signing up.
  }
}
