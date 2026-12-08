// Turns whatever a website form posts into a clean lead. Pure, no framework imports.
// Understands the field names used by WordPress form plugins (Contact Form 7,
// Gravity Forms, Elementor, WPForms), Typeform/Webflow-style exports and plain HTML forms.

export interface ParsedCapture {
  spam: boolean;
  name?: string;
  email?: string;
  emailInvalid: boolean;
  phone?: string;
  company?: string;
  message?: string;
  extras: Array<[string, string]>;
  /** Lower-cased names of every field that arrived with a non-empty value. */
  fieldKeys: string[];
}

const ALIASES = {
  name: ['name', 'full_name', 'fullname', 'full-name', 'your-name', 'contact_name', 'contactname'],
  first: ['first_name', 'firstname', 'first-name', 'fname'],
  last: ['last_name', 'lastname', 'last-name', 'lname', 'surname'],
  email: ['email', 'e-mail', 'your-email', 'email_address', 'emailaddress', 'mail'],
  phone: ['phone', 'tel', 'telephone', 'mobile', 'your-phone', 'phone_number', 'phonenumber', 'whatsapp'],
  company: ['company', 'company_name', 'companyname', 'organization', 'organisation', 'business', 'business_name'],
  message: ['message', 'your-message', 'comments', 'comment', 'notes', 'details', 'enquiry', 'inquiry', 'description'],
};
const HONEYPOTS = ['_gotcha', '_hp', 'hp', 'bot-field', 'website_hp', 'honeypot'];
const SENSITIVE_KEY = /token|password|passwd|nonce|csrf|captcha|secret/i;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function clean(s: string, max = 5000): string {
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}

function scalar(v: any): string | undefined {
  if (v === null || v === undefined) return undefined;
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) {
    const parts = v.map(scalar).filter(Boolean) as string[];
    return parts.length ? parts.join(', ') : undefined;
  }
  if (typeof v === 'object' && 'value' in v) return scalar((v as any).value);
  return undefined;
}

function flatten(body: unknown): Map<string, string> {
  const out = new Map<string, string>();
  const add = (k: string, v: any) => {
    const key = k.trim().toLowerCase();
    if (!key || out.has(key)) return;
    const s = scalar(v);
    if (s === undefined) return;
    const t = clean(s);
    if (t) out.set(key, t);
  };
  if (!body || typeof body !== 'object') return out;
  for (const [k, v] of Object.entries(body as Record<string, any>)) {
    add(k, v);
    // Nested shapes such as fields[email] or fields: { email: { value } } -> hoist one level.
    if (v && typeof v === 'object' && !Array.isArray(v) && !('value' in v)) {
      for (const [k2, v2] of Object.entries(v)) add(k2, v2);
    }
  }
  return out;
}

function pick(map: Map<string, string>, aliases: string[]): string | undefined {
  for (const a of aliases) {
    const v = map.get(a);
    if (v) return v;
  }
  return undefined;
}

export function parseCaptureBody(body: unknown): ParsedCapture {
  const map = flatten(body);

  const spam = HONEYPOTS.some((h) => !!map.get(h));

  const first = pick(map, ALIASES.first);
  const last = pick(map, ALIASES.last);
  const name = pick(map, ALIASES.name) || [first, last].filter(Boolean).join(' ') || undefined;

  const rawEmail = pick(map, ALIASES.email);
  const lowered = rawEmail?.toLowerCase().slice(0, 254);
  const emailInvalid = !!lowered && !EMAIL_RE.test(lowered);
  const email = lowered && !emailInvalid ? lowered : undefined;

  const phone = pick(map, ALIASES.phone)?.slice(0, 50);
  const company = pick(map, ALIASES.company)?.slice(0, 200);
  const message = pick(map, ALIASES.message)?.slice(0, 4000);

  const used = new Set<string>([...Object.values(ALIASES).flat(), ...HONEYPOTS]);
  const extras: Array<[string, string]> = [];
  for (const [k, v] of map) {
    if (extras.length >= 10) break;
    if (used.has(k) || k.startsWith('_') || k.includes('.') || SENSITIVE_KEY.test(k)) continue;
    extras.push([k.slice(0, 60), v.slice(0, 200)]);
  }

  return {
    spam, name: name?.slice(0, 200), email, emailInvalid, phone, company, message, extras,
    fieldKeys: Array.from(map.keys()),
  };
}

export interface SpamRules {
  requiredFields?: string[];
  blockedDomains?: string[];
  blockedKeywords?: string[];
}

/**
 * True when a submission breaks the form's own rules. The caller treats it exactly like a honeypot
 * hit: a normal-looking success and nothing stored.
 *  - requiredFields: every listed field must arrive non-empty. Common names count as the same field
 *    (requiring "email" is satisfied by your-email, e-mail ...).
 *  - blockedDomains: an email domain (mail.ru also blocks sub.mail.ru) or a full address.
 *  - blockedKeywords: case-insensitive match in the name, company, message or any extra field.
 */
export function breaksSpamRules(p: ParsedCapture, rules: SpamRules): boolean {
  const norm = (s: string) => s.trim().toLowerCase();

  for (const raw of rules.requiredFields || []) {
    const k = norm(raw);
    if (!k) continue;
    const group = Object.values(ALIASES).find((g) => g.includes(k));
    const keys = group || [k];
    if (!keys.some((x) => p.fieldKeys.includes(x))) return true;
  }

  const email = p.email || '';
  const domain = email.split('@')[1] || '';
  for (const raw of rules.blockedDomains || []) {
    const d = norm(raw).replace(/^@/, '');
    if (!d) continue;
    if (d.includes('@')) {
      if (email === d) return true;
    } else if (domain === d || domain.endsWith('.' + d)) {
      return true;
    }
  }

  const haystack = [p.name, p.company, p.message, ...p.extras.map(([, v]) => v)]
    .filter(Boolean)
    .join('\n')
    .toLowerCase();
  for (const raw of rules.blockedKeywords || []) {
    const w = norm(raw);
    if (w && haystack.includes(w)) return true;
  }
  return false;
}
