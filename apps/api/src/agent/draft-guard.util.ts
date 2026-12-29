// Finds text an AI draft left for a human to fill in, in any language.
// Ordinary labels such as [NEW] or [VIDEO], and [text](link), are allowed.
const LABELS = new Set([
  'new', 'video', 'photo', 'update', 'updated', 'giveaway', 'thread', 'ad', 'sponsored', 'live', 'watch', 'read',
  'poll', 'free', 'sale', 'event', 'breaking', 'hiring', 'novo', 'nova', 'nuevo', 'nueva', 'nouveau', 'sorteio', 'sorteo',
]);

/** Returns the first unfinished piece of text, or null when the draft is complete. */
export function findUnfinishedText(content: string): string | null {
  for (const m of content.matchAll(/\[([^[\]\n]{2,120})\](?!\()/g)) {
    const inner = m[1].trim().toLowerCase();
    if (/\p{L}|_/u.test(inner) && !LABELS.has(inner)) return m[0];
  }
  const curly = content.match(/\{\{[^{}\n]{1,80}\}\}/);
  if (curly) return curly[0];
  const blank = content.match(/(?:^|[\s$€£₦:])_{2,}(?=$|[\s.,!?;:%)])/m);
  if (blank) return blank[0].trim();
  const note = content.match(/\((?:a |à )?(?:confirmar|confirmer|to confirm|tbc|tbd)\b[^()\n]{0,120}\)/i);
  return note ? note[0] : null;
}
