// Facebook Page and Instagram comments through Meta's Graph API: the posts and ads to watch,
// their comments, and hiding, showing and replying. Nothing is ever deleted.
import { request, SourceError } from './http.js';

export const GRAPH_VERSION = 'v25.0';
const G = `https://graph.facebook.com/${GRAPH_VERSION}`;

function explain(status, data) {
  const e = data?.error;
  if (!e) return '';
  if (e.code === 190) return 'Meta didn\'t accept the access token. It may have expired or been revoked. Connect again under Connections.';
  if (e.code === 10 || e.code === 200) return `Meta says this needs a permission the token doesn't have (${e.message}). Check the permissions under Connections.`;
  if (e.code === 4 || e.code === 17 || e.code === 32 || e.code === 613) return 'Meta says to slow down. Doorman will try again on its next check.';
  return `Meta said: ${e.message}`;
}
function client(f, token) {
  const call = (method, path, params = {}) => {
    const q = new URLSearchParams({ ...params, access_token: token });
    const url = method === 'GET' ? `${G}/${path}?${q}` : `${G}/${path}`;
    return request(f, url, { method, headers: method === 'GET' ? {} : { 'Content-Type': 'application/x-www-form-urlencoded' }, body: method === 'GET' ? undefined : q.toString(), label: 'Meta', explain });
  };
  return { get: (p, q) => call('GET', p, q), post: (p, q) => call('POST', p, q) };
}

/** Who the token belongs to, and the Page and Instagram account it can reach. */
export async function check(f, token, pageId) {
  const c = client(f, token);
  const page = await c.get(pageId, { fields: 'id,name,instagram_business_account{id,username}' });
  if (!page?.id) throw new SourceError('Meta didn\'t return that Page. Check the Page ID.');
  return { page: { id: page.id, name: page.name }, instagram: page.instagram_business_account ? { id: page.instagram_business_account.id, username: page.instagram_business_account.username } : null };
}

const since = (items, after) => items.filter((x) => !after || Date.parse(x.at) > Date.parse(after));

/**
 * The posts to watch: the Page's recent posts and ad posts, and the Instagram account's recent
 * media, plus the Instagram posts behind active ads when an ad account is given.
 */
export async function posts(f, token, conn, { days = 30, now = Date.now() } = {}) {
  const c = client(f, token);
  const from = new Date(now - days * 86400e3).toISOString();
  const out = [];
  const fb = (list, ad) => { for (const p of list?.data ?? []) if (ad || p.created_time >= from) out.push({ platform: 'facebook', id: p.id, label: (p.message ?? '').slice(0, 80) || (ad ? 'Ad post' : 'Post'), ad, url: p.permalink_url ?? null }); };
  fb(await c.get(`${conn.page.id}/published_posts`, { fields: 'id,message,created_time,permalink_url', limit: 25 }), false);
  try { fb(await c.get(`${conn.page.id}/ads_posts`, { fields: 'id,message,created_time,permalink_url', limit: 25 }), true); } catch (e) { if (!/permission/.test(e.message)) throw e; }
  if (conn.instagram) {
    const media = await c.get(`${conn.instagram.id}/media`, { fields: 'id,caption,timestamp,permalink', limit: 25 });
    for (const m of media?.data ?? []) if (m.timestamp >= from) out.push({ platform: 'instagram', id: m.id, label: (m.caption ?? '').slice(0, 80) || 'Post', ad: false, url: m.permalink ?? null });
  }
  if (conn.adAccount) {
    const ads = await c.get(`${conn.adAccount}/ads`, { fields: 'name,creative{effective_instagram_media_id,effective_object_story_id}', effective_status: '["ACTIVE"]', limit: 50 });
    for (const a of ads?.data ?? []) {
      const ig = a.creative?.effective_instagram_media_id, fbp = a.creative?.effective_object_story_id;
      if (ig && !out.some((p) => p.id === ig)) out.push({ platform: 'instagram', id: ig, label: `Ad: ${a.name}`.slice(0, 80), ad: true, url: null });
      if (fbp && !out.some((p) => p.id === fbp)) out.push({ platform: 'facebook', id: fbp, label: `Ad: ${a.name}`.slice(0, 80), ad: true, url: null });
    }
  }
  return out;
}

/** New comments on one post, oldest first. */
export async function comments(f, token, post, after) {
  const c = client(f, token);
  if (post.platform === 'facebook') {
    const r = await c.get(`${post.id}/comments`, { fields: 'id,message,created_time,from{id,name},is_hidden', filter: 'stream', order: 'reverse_chronological', limit: 100 });
    return since((r?.data ?? []).map((x) => ({ id: x.id, text: x.message ?? '', at: x.created_time, from: x.from?.name ?? 'Someone', fromId: x.from?.id ?? null, hidden: Boolean(x.is_hidden) })), after).reverse();
  }
  const r = await c.get(`${post.id}/comments`, { fields: 'id,text,timestamp,username,hidden,replies{id,text,timestamp,username,hidden}', limit: 100 });
  const flat = [];
  for (const x of r?.data ?? []) { flat.push(x); for (const y of x.replies?.data ?? []) flat.push(y); }
  return since(flat.map((x) => ({ id: x.id, text: x.text ?? '', at: x.timestamp, from: x.username ?? 'someone', fromId: null, hidden: Boolean(x.hidden) })), after).sort((a, b) => a.at.localeCompare(b.at));
}

export async function setHidden(f, token, platform, id, hidden) {
  const c = client(f, token);
  return platform === 'facebook' ? c.post(id, { is_hidden: String(hidden) }) : c.post(id, { hide: String(hidden) });
}

export async function reply(f, token, platform, id, message) {
  const c = client(f, token);
  return platform === 'facebook' ? c.post(`${id}/comments`, { message }) : c.post(`${id}/replies`, { message });
}
