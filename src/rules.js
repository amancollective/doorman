// Sorting a comment: a scam, spam, abuse, a question, or fine. Plain rules you can read and
// change, not a guess from a model, so you can always see why something was hidden.

const norm = (s) => String(s ?? '').toLowerCase().replace(/[’']/g, "'").normalize('NFKC');
// Look-alike digits used to dodge filters: f0llow, fr33, b1tcoin.
const unleet = (s) => s.replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/\$/g, 's');

export const KINDS = { scam: 'Scam', spam: 'Spam', abuse: 'Abuse', question: 'Question', keep: 'Fine' };

export const DEFAULT_RULES = {
  scam: { action: 'hide', words: ['dm me', 'message me', 'whatsapp me', 'telegram', 'crypto', 'bitcoin', 'forex', 'invest', 'turn $', 'earn $', 'per day', '/day', 'giveaway', 'you won', 'you\'ve won', 'claim your', 'claim at', 'winner', 'cash app', 'sugar daddy', 'verify your account', 'account will be disabled', 'copyright violation'] },
  spam: { action: 'hide', words: ['follow for follow', 'followforfollow', 'follow4follow', 'free followers', 'buy followers', 'cheap followers', 'link in bio', 'check my page', 'check out my page', 'promote it on', 'dm for promo', 'collab?', 'onlyfans', 'adult content'] },
  abuse: { action: 'hide', words: ['idiot', 'stupid', 'moron', 'garbage', 'trash brand', 'scum', 'kill yourself', 'kys', 'retard', 'f*ck you', 'fuck you', 'shut up'] },
  links: { action: 'hide', on: true },
  question: { action: 'suggest' },
};

const QWORDS = /^(do|does|did|is|are|can|could|will|would|when|where|what|which|how|why|who|any|have|has|should)\b/;

/** What a comment is, and why. rules is the brand's rules; brandHandles are the brand's own accounts. */
export function classify(text, rules = DEFAULT_RULES, { brandHandles = [] } = {}) {
  const raw = norm(text);
  const t = unleet(raw);
  const hit = (list) => (list ?? []).find((w) => { const x = norm(w); return x && (raw.includes(x) || t.includes(unleet(x))); });
  let w;
  if ((w = hit(rules.scam?.words))) return { kind: 'scam', reason: `Says "${w}"` };
  if ((w = hit(rules.abuse?.words))) return { kind: 'abuse', reason: `Says "${w}"` };
  if ((w = hit(rules.spam?.words))) return { kind: 'spam', reason: `Says "${w}"` };
  const link = raw.match(/\bhttps?:\/\/\S+|\bwww\.\S+|\b[\w-]+\.(com|net|org|io|co|xyz|top|shop|link|ly|me)\b(\/\S*)?/);
  if (rules.links?.on !== false && link && !brandHandles.some((h) => h && link[0].includes(norm(h)))) return { kind: 'spam', reason: 'Has a link to another site' };
  const mentions = raw.match(/@[\w.]+/g) ?? [];
  if (mentions.length >= 4) return { kind: 'spam', reason: 'Tags many accounts' };
  if (/(.)\1{9,}/.test(raw) || /([!?$])\1{5,}/.test(raw)) return { kind: 'spam', reason: 'Repeated characters' };
  if (raw.includes('?') || QWORDS.test(raw.trim())) return { kind: 'question', reason: raw.includes('?') ? 'Asks a question' : 'Starts like a question' };
  return { kind: 'keep', reason: '' };
}

/** A saved reply that fits a question, by its keywords. */
export function suggest(text, replies = []) {
  const t = norm(text);
  let best = null, score = 0;
  for (const r of replies) {
    const n = (r.keywords ?? []).filter((k) => k && t.includes(norm(k))).length;
    if (n > score) { best = r; score = n; }
  }
  return best;
}

export const DEFAULT_REPLIES = [
  { id: 'returns', title: 'Returns and exchanges', keywords: ['return', 'exchange', 'refund', 'swap'], text: 'You can return or exchange unworn items within 30 days. Start it from the link in your order email.' },
  { id: 'order', title: 'Where\'s my order', keywords: ['my order', 'where is', 'where\'s', 'tracking', 'hasn\'t arrived', 'not arrived', 'still waiting'], text: 'Sorry for the wait! Please send us a DM with your order number and we\'ll check on it right away.' },
  { id: 'shipping', title: 'Shipping', keywords: ['ship', 'shipping', 'deliver', 'delivery', 'canada', 'international', 'how long'], text: 'We ship to the US and Canada. Orders go out in 1 to 2 business days, and the checkout shows the delivery time for your address.' },
  { id: 'sizing', title: 'Sizing', keywords: ['size', 'sizing', 'fit', 'run small', 'run large', 'runs small', 'between sizes', 'measurements'], text: 'It runs true to size. If you\'re between sizes, most people size up for a relaxed fit. The size guide is on each product page.' },
  { id: 'stock', title: 'Restocks', keywords: ['restock', 'back in stock', 'sold out', 'available in', 'colour', 'color', 'navy', 'when will'], text: 'We restock most colours every few weeks. Tap "Notify me" on the product page and we\'ll email you when it\'s back.' },
];
