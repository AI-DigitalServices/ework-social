import { breaksSpamRules, parseCaptureBody } from './capture-parse.util';

const p = (body: any) => parseCaptureBody(body);

describe('breaksSpamRules', () => {
  const real = { name: 'Ada', email: 'ada@acme.com', service: 'Social media', message: 'See https://acme.com please' };

  it('passes a normal submission with no rules', () => {
    expect(breaksSpamRules(p(real), {})).toBe(false);
  });

  it('requires a field and treats a missing or blank one as spam', () => {
    expect(breaksSpamRules(p(real), { requiredFields: ['service'] })).toBe(false);
    expect(breaksSpamRules(p({ ...real, service: undefined }), { requiredFields: ['service'] })).toBe(true);
    expect(breaksSpamRules(p({ ...real, service: '   ' }), { requiredFields: ['Service'] })).toBe(true);
  });

  it('counts common names as the same field', () => {
    expect(breaksSpamRules(p({ 'your-email': 'a@b.co', name: 'A' }), { requiredFields: ['email'] })).toBe(false);
    expect(breaksSpamRules(p({ name: 'A' }), { requiredFields: ['email'] })).toBe(true);
  });

  it('blocks email domains, subdomains and exact addresses only', () => {
    const rules = { blockedDomains: ['mail.ru', '@bad.org', 'bot@x.com'] };
    expect(breaksSpamRules(p({ email: 'a@mail.ru' }), rules)).toBe(true);
    expect(breaksSpamRules(p({ email: 'a@in.mail.ru' }), rules)).toBe(true);
    expect(breaksSpamRules(p({ email: 'a@notmail.ru' }), rules)).toBe(false);
    expect(breaksSpamRules(p({ email: 'a@bad.org' }), rules)).toBe(true);
    expect(breaksSpamRules(p({ email: 'bot@x.com' }), rules)).toBe(true);
    expect(breaksSpamRules(p({ email: 'human@x.com' }), rules)).toBe(false);
  });

  it('blocks words case-insensitively and never blocks a link by itself', () => {
    expect(breaksSpamRules(p({ ...real, message: 'Win at CASINO now' }), { blockedKeywords: ['casino'] })).toBe(true);
    expect(breaksSpamRules(p(real), { blockedKeywords: ['casino'] })).toBe(false);
  });
});
