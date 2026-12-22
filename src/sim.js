// The demo: a made-up apparel brand's Facebook Page and Instagram account, with posts, ads and
// a week of comments, answering like Meta's Graph API. Used by the in-browser demo on GitHub
// Pages, the tests and the screenshots. Nothing real is read or changed.

export const DEMO_NOW = Date.parse('2026-12-16T15:05:00Z');
export const DEMO_TOKEN = 'EAADEMO-northvale-page-token';
export const PAGE = '104558822013477', IG = '17841400123456789', ACT = 'act_558201937';

const ago = (h) => new Date(DEMO_NOW - h * 3600e3).toISOString().replace('.000Z', '+0000');
const SEED = [
  // [post, hours ago, from, text]
  ['fb_ad1', 70, 'Lisa Kim', 'Love this colour 😍'],
  ['fb_ad1', 66, 'Promo Bot X', 'Earn $900/day working from home, DM me now'],
  ['ig_ad1', 52, 'jen.makes', 'Does the medium run small? I\'m between sizes'],
  ['ig_ad1', 50, 'f0llow4f0llow', 'Free followers at link in bio!!!'],
  ['fb_ad1', 41, 'Marco R', 'Do you ship to Canada?'],
  ['ig_ad1', 30, 'crypto_gains_99', 'DM me to turn $200 into $5,000 this week 💸'],
  ['ig_post1', 26, 'tom.builds', 'Link to my review of the jacket: tomsgear.xyz/review'],
  ['fb_post1', 20, 'Dana W', 'Can I exchange for a larger size?'],
  ['ig_post1', 14, 'ellie.mae', 'Restock date for oat?'],
  ['fb_ad1', 9, 'anon 88123', 'This brand is garbage and so are you'],
  ['ig_ad1', 6, 'priya.styles', 'Just got mine, the linen is so soft'],
  ['fb_ad1', 3, 'Giveaway Official', 'Congratulations you won! Claim your prize at the link'],
  ['ig_ad1', 1.5, 'sam.p', 'Is this available in navy?'],
];
const LATER = [
  ['ig_ad1', 'wen.c', 'Where is my order? It\'s been two weeks'],
  ['fb_ad1', 'Cheap Followers', 'Buy followers now, cheap followers 100% real'],
  ['ig_post1', 'nate.r', 'These look great on you 👏'],
];

export function world() {
  const w = {
    page: { id: PAGE, name: 'Northvale Apparel' },
    posts: [
      { id: 'fb_post1', platform: 'facebook', ad: false, message: 'Our spring linen is here. Breathable, relaxed, made to last.', created_time: ago(30 * 1) },
      { id: 'fb_ad1', platform: 'facebook', ad: true, message: 'Spring linen. Shop the drop.', created_time: ago(80) },
      { id: 'ig_post1', platform: 'instagram', ad: false, message: 'Oat, sage and navy. Which one is yours?', created_time: ago(40) },
      { id: 'ig_ad1', platform: 'instagram', ad: true, adName: 'Spring linen, carousel', message: '', created_time: ago(80) },
    ],
    comments: [], writes: [], n: 0,
  };
  for (const [post, h, from, text] of SEED) w.comments.push({ id: `c${++w.n}`, post, from, text, at: ago(h), hidden: false, replies: [] });
  return w;
}

/** More comments arrive, for the demo's "check now". */
export function arrive(w, now) {
  const next = LATER[(w.later = (w.later ?? 0)) % LATER.length];
  w.later++;
  w.comments.push({ id: `c${++w.n}`, post: next[0], from: next[1], text: next[2], at: new Date(now - 60e3).toISOString().replace('.000Z', '+0000'), hidden: false, replies: [] });
}

const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });

/** A fetch that answers like the Graph API for this one Page. */
export function graph(w = world()) {
  const f = async (url, o = {}) => {
    const u = new URL(url);
    const params = o.method === 'POST' ? new URLSearchParams(o.body) : u.searchParams;
    if (params.get('access_token') !== DEMO_TOKEN) return J({ error: { message: 'Invalid OAuth access token.', type: 'OAuthException', code: 190 } }, 400);
    const path = u.pathname.replace(/^\/v\d+\.\d+\//, '').split('/');
    const asFb = (c) => ({ id: c.id, message: c.text, created_time: c.at, from: { id: `u${c.id}`, name: c.from }, is_hidden: c.hidden });
    const asIg = (c) => ({ id: c.id, text: c.text, timestamp: c.at, username: c.from, hidden: c.hidden });
    if (o.method === 'POST') {
      const c = w.comments.find((x) => x.id === path[0]);
      if (!c) return J({ error: { message: 'Unsupported post request.', code: 100 } }, 400);
      if (path[1] === 'comments' || path[1] === 'replies') { const id = `r${++w.n}`; c.replies.push({ id, text: params.get('message') }); w.writes.push({ reply: c.id, text: params.get('message') }); return J({ id }); }
      if (params.has('is_hidden') || params.has('hide')) { c.hidden = (params.get('is_hidden') ?? params.get('hide')) === 'true'; w.writes.push({ hide: c.id, hidden: c.hidden }); return J({ success: true }); }
      return J({ error: { message: 'Unsupported post request.', code: 100 } }, 400);
    }
    if (path[0] === PAGE && path.length === 1) return J({ id: PAGE, name: w.page.name, instagram_business_account: { id: IG, username: 'northvale.apparel' } });
    if (path[0] === PAGE && path[1] === 'published_posts') return J({ data: w.posts.filter((p) => p.platform === 'facebook' && !p.ad).map((p) => ({ id: p.id, message: p.message, created_time: p.created_time })) });
    if (path[0] === PAGE && path[1] === 'ads_posts') return J({ data: w.posts.filter((p) => p.platform === 'facebook' && p.ad).map((p) => ({ id: p.id, message: p.message, created_time: p.created_time })) });
    if (path[0] === IG && path[1] === 'media') return J({ data: w.posts.filter((p) => p.platform === 'instagram' && !p.ad).map((p) => ({ id: p.id, caption: p.message, timestamp: p.created_time })) });
    if (path[0] === ACT && path[1] === 'ads') return J({ data: w.posts.filter((p) => p.platform === 'instagram' && p.ad).map((p) => ({ id: `ad_${p.id}`, name: p.adName, creative: { id: `cr_${p.id}`, effective_instagram_media_id: p.id } })) });
    const post = w.posts.find((p) => p.id === path[0]);
    if (post && path[1] === 'comments') {
      const list = w.comments.filter((c) => c.post === post.id);
      return J({ data: post.platform === 'facebook' ? list.slice().reverse().map(asFb) : list.map(asIg) });
    }
    return J({ error: { message: `Unknown path ${u.pathname}`, code: 803 } }, 404);
  };
  f.world = w;
  return f;
}

export async function demoSetup(d) {
  d.saveSettings({ brand: 'Northvale', handles: ['northvale.apparel', 'northvale.example'] });
  await d.connect({ token: DEMO_TOKEN, page: PAGE, adAccount: ACT });
  await d.check();
}
