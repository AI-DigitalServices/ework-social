import { parseCaptureBody, spamReason } from './capture-parse.util';

const p = (body: any) => parseCaptureBody(body);

describe('spamReason v2', () => {
  const real = { name: 'Ada', email: 'ada@acme.com', message: 'Service interest: AI Automation | hello https://acme.com' };

  it('requires text inside the message, case-insensitively', () => {
    expect(spamReason(p(real), { requiredText: ['Service interest:'] })).toBeNull();
    expect(spamReason(p({ ...real, message: 'cheap seo for you' }), { requiredText: ['service interest:'] })).toMatch(/required text/);
    expect(spamReason(p({ name: 'A', email: 'a@b.co' }), { requiredText: ['service interest:'] })).toMatch(/required text/);
  });

  it('catches a blank service with a blocked word', () => {
    const blank = { ...real, message: 'Service interest: | buy now' };
    expect(spamReason(p(blank), { requiredText: ['service interest:'], blockedKeywords: ['service interest: |'] })).toBe('blocked word');
    expect(spamReason(p(real), { requiredText: ['service interest:'], blockedKeywords: ['service interest: |'] })).toBeNull();
  });

  it('accepts first and last name for a required name', () => {
    expect(spamReason(p({ first_name: 'Ada', last_name: 'L', email: 'a@b.co' }), { requiredFields: ['name'] })).toBeNull();
    expect(spamReason(p({ email: 'a@b.co' }), { requiredFields: ['name'] })).toMatch(/required field/);
  });

  it('reports the reason without any visitor data', () => {
    expect(spamReason(p({ ...real, email: 'x@mail.ru' }), { blockedDomains: ['mail.ru'] })).toBe('blocked email domain');
  });
});
