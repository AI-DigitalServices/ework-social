/**
 * Pure helpers for Google Business Profile posts. No Nest/Prisma imports so they are
 * trivially unit-testable.
 *
 * A connected location is stored as a SocialAccount whose accountId is the full
 * resource path "accounts/{accountId}/locations/{locationId}" — the exact path the
 * v4 localPosts endpoint needs.
 */

/** Google's documented limit for a post summary. */
export const GBP_SUMMARY_MAX = 1500;

/** Never connect more than this many locations in one sign-in. */
export const GBP_MAX_LOCATIONS_PER_CONNECT = 10;

export interface GbpPostPayload {
  languageCode: string;
  topicType: 'STANDARD';
  summary: string;
  media?: { mediaFormat: 'PHOTO'; sourceUrl: string }[];
}

/** Joins "accounts/123" + "locations/456" into "accounts/123/locations/456". */
export function gbpLocationPath(accountName: string, locationName: string): string {
  const acc = (accountName || '').replace(/^\/+|\/+$/g, '');
  const loc = (locationName || '').replace(/^\/+|\/+$/g, '');
  const bareLoc = loc.startsWith('locations/') ? loc : `locations/${loc}`;
  return `${acc}/${bareLoc}`;
}

export function isGbpLocationPath(value: string): boolean {
  return /^accounts\/[^/]+\/locations\/[^/]+$/.test(value || '');
}

/** First JPG/PNG image URL (Google posts take a public photo URL). Videos are ignored. */
export function pickGbpImage(mediaUrls: string[] | null | undefined): string | undefined {
  return (mediaUrls || []).find((u) => /\.(jpe?g|png)(\?.*)?$/i.test(u || ''));
}

/** Builds a STANDARD ("What's new") post. Throws a plain Error with a user-readable message. */
export function buildGbpPostPayload(
  content: string,
  mediaUrls?: string[] | null,
): GbpPostPayload {
  const summary = (content || '').trim();
  if (!summary) {
    throw new Error('A Google Business Profile post needs some text.');
  }
  if (summary.length > GBP_SUMMARY_MAX) {
    throw new Error(
      `Google Business Profile posts are limited to ${GBP_SUMMARY_MAX} characters (this one is ${summary.length}).`,
    );
  }
  const image = pickGbpImage(mediaUrls);
  return {
    languageCode: 'en',
    topicType: 'STANDARD',
    summary,
    ...(image ? { media: [{ mediaFormat: 'PHOTO' as const, sourceUrl: image }] } : {}),
  };
}

/** The feature is dormant until this env flag is switched on (after Google approves the project). */
export function isGbpEnabled(value: string | undefined): boolean {
  return (value || '').trim().toLowerCase() === 'true';
}
