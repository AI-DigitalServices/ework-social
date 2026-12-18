import {
  buildGbpPostPayload,
  gbpLocationPath,
  isGbpEnabled,
  isGbpLocationPath,
  pickGbpImage,
  GBP_SUMMARY_MAX,
} from './google-business.util';

describe('google-business.util', () => {
  it('joins account and location into the v4 path', () => {
    expect(gbpLocationPath('accounts/123', 'locations/456')).toBe('accounts/123/locations/456');
    expect(gbpLocationPath('accounts/123/', '/locations/456')).toBe('accounts/123/locations/456');
    expect(gbpLocationPath('accounts/123', '456')).toBe('accounts/123/locations/456');
  });

  it('recognises a valid location path only', () => {
    expect(isGbpLocationPath('accounts/1/locations/2')).toBe(true);
    expect(isGbpLocationPath('locations/2')).toBe(false);
    expect(isGbpLocationPath('')).toBe(false);
  });

  it('picks the first jpg/png and ignores video', () => {
    expect(pickGbpImage(['https://x/v.mp4', 'https://x/a.PNG?t=1', 'https://x/b.jpg'])).toBe('https://x/a.PNG?t=1');
    expect(pickGbpImage(['https://x/v.mp4'])).toBeUndefined();
    expect(pickGbpImage(undefined)).toBeUndefined();
  });

  it('builds a STANDARD payload with an optional photo', () => {
    expect(buildGbpPostPayload('  Hello  ')).toEqual({
      languageCode: 'en',
      topicType: 'STANDARD',
      summary: 'Hello',
    });
    expect(buildGbpPostPayload('Hi', ['https://x/a.jpg']).media).toEqual([
      { mediaFormat: 'PHOTO', sourceUrl: 'https://x/a.jpg' },
    ]);
  });

  it('rejects empty and over-long text', () => {
    expect(() => buildGbpPostPayload('   ')).toThrow(/needs some text/);
    expect(() => buildGbpPostPayload('a'.repeat(GBP_SUMMARY_MAX + 1))).toThrow(/limited to 1500/);
    expect(() => buildGbpPostPayload('a'.repeat(GBP_SUMMARY_MAX))).not.toThrow();
  });

  it('only enables on the literal true', () => {
    expect(isGbpEnabled('true')).toBe(true);
    expect(isGbpEnabled(' TRUE ')).toBe(true);
    expect(isGbpEnabled(undefined)).toBe(false);
    expect(isGbpEnabled('1')).toBe(false);
  });
});
