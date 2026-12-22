// Made from src/ by scripts/build.mjs. Don't edit this copy; run "npm run build".
(function () {
'use strict';
var mods = {};
mods["crypto"] = (function () {
// Random ids, hashes, and sealing the Meta access tokens, with WebCrypto, so the same
// code runs in Node and in the browser demo.
const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

const ABC = 'abcdefghijklmnopqrstuvwxyz0123456789';
/** A random id such as acc_k3j9x2m1q8w4. */
function newId(prefix, n = 12) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  return prefix + Array.from(a, (b) => ABC[b % 36]).join('');
}
/** A long random secret, as URL-safe base64. */
function newSecret(n = 32) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  let s = '';
  for (const b of a) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Hex(text) { return hex(await subtle().digest('SHA-256', enc.encode(String(text)))); }

async function hmacHex(secret, text) {
  const key = await subtle().importKey('raw', enc.encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await subtle().sign('HMAC', key, enc.encode(String(text))));
}

const b64 = (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Seals and opens account secrets (the Meta access token) with AES-256-GCM. */
async function sealer(secret) {
  const raw = await subtle().digest('SHA-256', enc.encode(`doorman-tokens:${secret}`));
  const key = await subtle().importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  return {
    async seal(obj) {
      const iv = new Uint8Array(12);
      globalThis.crypto.getRandomValues(iv);
      const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
      return `v1.${b64(iv)}.${b64(new Uint8Array(ct))}`;
    },
    async open(sealed) {
      const [v, iv, ct] = String(sealed ?? '').split('.');
      if (v !== 'v1') throw new Error('This token is in a format Doorman doesn\'t know.');
      try {
        const pt = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(ct));
        return JSON.parse(new TextDecoder().decode(pt));
      } catch { throw new Error('Doorman couldn\'t open a saved token. Was DOORMAN_SECRET changed?'); }
    },
  };
}

return { newId, newSecret, sha256Hex, hmacHex, sealer };
})();
mods["http"] = (function () {
// JSON over HTTP for Meta: waits and tries again when a platform
// says to slow down, and turns errors into plain words.

class SourceError extends Error {
  constructor(message, { status = 502, code = 'SOURCE', retryable = false } = {}) { super(message); this.status = status; this.code = code; this.retryable = retryable; }
}

async function request(f, url, { method = 'GET', headers = {}, body, label = 'The platform', tries = 3, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), explain = () => '', raw = false } = {}) {
  for (let i = 0; ; i++) {
    let res;
    try { res = await f(url, { method, headers, body }); } catch (e) {
      if (i < tries - 1) { await sleep(1000 * (i + 1)); continue; }
      throw new SourceError(`Couldn't reach ${label}: ${e.message}`, { code: 'NETWORK', retryable: true });
    }
    if ((res.status === 429 || res.status === 503) && i < tries - 1) {
      await sleep(Math.min(Number(res.headers.get('retry-after')) || 2 ** i * 2, 60) * 1000);
      continue;
    }
    const text = await res.text();
    if (raw && res.ok) return text;
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (res.ok) return data;
    const err = Array.isArray(data) ? data[0]?.error : data?.error;
    const msg = (typeof err === 'string' ? err : err?.message) ?? data?.error_description ?? '';
    const own = explain(res.status, data, msg);
    if (own) throw new SourceError(own, { status: res.status === 401 ? 401 : 502, code: res.status === 401 ? 'AUTH' : 'SOURCE' });
    if (res.status === 401) throw new SourceError(`${label} didn't accept the sign-in. Connect it again under Connections.`, { status: 401, code: 'AUTH' });
    throw new SourceError(`${label} said: ${res.status}${msg ? ` ${msg}` : ''}`, { retryable: res.status >= 500 });
  }
}

return { SourceError, request };
})();
mods["rules"] = (function () {
// Sorting a comment: a scam, spam, abuse, a question, or fine. Plain rules you can read and
// change, not a guess from a model, so you can always see why something was hidden.

const norm = (s) => String(s ?? '').toLowerCase().replace(/[’']/g, "'").normalize('NFKC');
// Look-alike digits used to dodge filters: f0llow, fr33, b1tcoin.
const unleet = (s) => s.replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/\$/g, 's');

const KINDS = { scam: 'Scam', spam: 'Spam', abuse: 'Abuse', question: 'Question', keep: 'Fine' };

const DEFAULT_RULES = {
  scam: { action: 'hide', words: ['dm me', 'message me', 'whatsapp me', 'telegram', 'crypto', 'bitcoin', 'forex', 'invest', 'turn $', 'earn $', 'per day', '/day', 'giveaway', 'you won', 'you\'ve won', 'claim your', 'claim at', 'winner', 'cash app', 'sugar daddy', 'verify your account', 'account will be disabled', 'copyright violation'] },
  spam: { action: 'hide', words: ['follow for follow', 'followforfollow', 'follow4follow', 'free followers', 'buy followers', 'cheap followers', 'link in bio', 'check my page', 'check out my page', 'promote it on', 'dm for promo', 'collab?', 'onlyfans', 'adult content'] },
  abuse: { action: 'hide', words: ['idiot', 'stupid', 'moron', 'garbage', 'trash brand', 'scum', 'kill yourself', 'kys', 'retard', 'f*ck you', 'fuck you', 'shut up'] },
  links: { action: 'hide', on: true },
  question: { action: 'suggest' },
};

const QWORDS = /^(do|does|did|is|are|can|could|will|would|when|where|what|which|how|why|who|any|have|has|should)\b/;

/** What a comment is, and why. rules is the brand's rules; brandHandles are the brand's own accounts. */
function classify(text, rules = DEFAULT_RULES, { brandHandles = [] } = {}) {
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
function suggest(text, replies = []) {
  const t = norm(text);
  let best = null, score = 0;
  for (const r of replies) {
    const n = (r.keywords ?? []).filter((k) => k && t.includes(norm(k))).length;
    if (n > score) { best = r; score = n; }
  }
  return best;
}

const DEFAULT_REPLIES = [
  { id: 'returns', title: 'Returns and exchanges', keywords: ['return', 'exchange', 'refund', 'swap'], text: 'You can return or exchange unworn items within 30 days. Start it from the link in your order email.' },
  { id: 'order', title: 'Where\'s my order', keywords: ['my order', 'where is', 'where\'s', 'tracking', 'hasn\'t arrived', 'not arrived', 'still waiting'], text: 'Sorry for the wait! Please send us a DM with your order number and we\'ll check on it right away.' },
  { id: 'shipping', title: 'Shipping', keywords: ['ship', 'shipping', 'deliver', 'delivery', 'canada', 'international', 'how long'], text: 'We ship to the US and Canada. Orders go out in 1 to 2 business days, and the checkout shows the delivery time for your address.' },
  { id: 'sizing', title: 'Sizing', keywords: ['size', 'sizing', 'fit', 'run small', 'run large', 'runs small', 'between sizes', 'measurements'], text: 'It runs true to size. If you\'re between sizes, most people size up for a relaxed fit. The size guide is on each product page.' },
  { id: 'stock', title: 'Restocks', keywords: ['restock', 'back in stock', 'sold out', 'available in', 'colour', 'color', 'navy', 'when will'], text: 'We restock most colours every few weeks. Tap "Notify me" on the product page and we\'ll email you when it\'s back.' },
];

return { KINDS, DEFAULT_RULES, classify, suggest, DEFAULT_REPLIES };
})();
mods["store"] = (function () {
// Your rules, saved replies, the Meta connection, and the comments Doorman has seen, kept in
// one JSON file (or in memory, for the demo).
const { DEFAULT_RULES, DEFAULT_REPLIES } = mods["rules"];

class InputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const defaultSettings = () => ({ brand: 'Your brand', handles: [], rules: JSON.parse(JSON.stringify(DEFAULT_RULES)), replies: JSON.parse(JSON.stringify(DEFAULT_REPLIES)), days: 30 });

class Store {
  constructor({ now = () => Date.now(), persist = null } = {}) {
    this.now = now;
    this.persist = persist;
    const saved = persist?.load() ?? null;
    this.data = { version: 1, settings: defaultSettings(), connection: null, posts: [], comments: [], logs: [], lastCheck: null, ...(saved ?? {}) };
  }
  save() { this.persist?.save(this.data); }
  iso() { return new Date(this.now()).toISOString(); }
  get settings() { return this.data.settings; }
  comment(id) { const c = this.data.comments.find((x) => x.id === id); if (!c) throw new InputError('That comment isn\'t here any more.', 404); return c; }
  log(level, text) {
    this.data.logs.unshift({ at: this.iso(), level, text: String(text).slice(0, 500) });
    if (this.data.logs.length > 500) this.data.logs.length = 500;
    this.save();
  }
}

/** Keeps the store in doorman.json in a folder. Writes are gathered for a second. */
async function fileStore(dir, opts = {}) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'doorman.json');
  let timer = null, latest = null;
  const flush = () => { if (!latest) return; const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(latest), { mode: 0o600 }); fs.renameSync(tmp, file); latest = null; clearTimeout(timer); timer = null; };
  const store = new Store({ ...opts, persist: {
    load: () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } },
    save: (d) => { latest = d; if (!timer) { timer = setTimeout(flush, 1000); timer.unref?.(); } },
  } });
  store.flush = flush;
  return store;
}

return { InputError, defaultSettings, Store, fileStore };
})();
mods["meta"] = (function () {
// Facebook Page and Instagram comments through Meta's Graph API: the posts and ads to watch,
// their comments, and hiding, showing and replying. Nothing is ever deleted.
const { request, SourceError } = mods["http"];

const GRAPH_VERSION = 'v25.0';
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
async function check(f, token, pageId) {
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
async function posts(f, token, conn, { days = 30, now = Date.now() } = {}) {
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
async function comments(f, token, post, after) {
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

async function setHidden(f, token, platform, id, hidden) {
  const c = client(f, token);
  return platform === 'facebook' ? c.post(id, { is_hidden: String(hidden) }) : c.post(id, { hide: String(hidden) });
}

async function reply(f, token, platform, id, message) {
  const c = client(f, token);
  return platform === 'facebook' ? c.post(`${id}/comments`, { message }) : c.post(`${id}/replies`, { message });
}

return { GRAPH_VERSION, check, posts, comments, setHidden, reply };
})();
mods["core"] = (function () {
// Doorman: the Meta connection, checking new comments, hiding what your rules say to hide,
// the inbox of questions with suggested replies, restoring, and the dashboard's routes
// (shared by the server and the in-browser demo).
const { newId, sealer } = mods["crypto"];
const { InputError } = mods["store"];
const { classify, suggest, KINDS } = mods["rules"];
const meta = mods["meta"];

const clean = (s, max = 120) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const words = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[,\n]/)).map((w) => clean(w, 60).toLowerCase()).filter(Boolean).slice(0, 200);
const ACTIONS = ['hide', 'flag', 'keep'];
const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;

class Doorman {
  constructor({ store, now = () => Date.now(), log = () => {}, fetch: f = globalThis.fetch }) {
    Object.assign(this, { store, now, logger: log, fetch: f });
    this.running = false;
  }
  static async create(opts) { const d = new Doorman(opts); d.box = await sealer(opts.secret); return d; }
  get settings() { return this.store.settings; }
  get data() { return this.store.data; }
  log(level, text) { this.store.log(level, text); this.logger(level, text); }
  async token() { const c = this.data.connection; if (!c?.token) throw new InputError('Connect your Facebook Page first, under Connections.'); return (await this.box.open(c.token)).v; }

  /* ------------------------------------------------------------ settings and connection */
  saveSettings(b) {
    const s = this.settings;
    if ('brand' in b) s.brand = clean(b.brand, 80) || 'Your brand';
    if ('handles' in b) s.handles = words(b.handles).map((h) => h.replace(/^@/, '')).slice(0, 20);
    if ('days' in b) { const n = Number(b.days); if (!(n >= 3 && n <= 90)) throw new InputError('Watch posts from the last 3 to 90 days.'); s.days = n; }
    if (b.rules) {
      for (const k of ['scam', 'spam', 'abuse']) {
        const r = b.rules[k];
        if (!r) continue;
        if (!ACTIONS.includes(r.action)) throw new InputError('Each kind of comment is hidden, flagged for you, or left alone.');
        s.rules[k] = { action: r.action, words: words(r.words ?? s.rules[k].words) };
      }
      if (b.rules.links) s.rules.links = { action: 'hide', on: Boolean(b.rules.links.on) };
    }
    if (b.replies) {
      s.replies = b.replies.slice(0, 40).map((r, i) => {
        const text = String(r.text ?? '').trim().slice(0, 1000);
        if (!text) throw new InputError(`Saved reply ${i + 1} needs words.`);
        return { id: clean(r.id, 30) || newId('rp_'), title: clean(r.title, 60) || `Reply ${i + 1}`, keywords: words(r.keywords), text };
      });
    }
    this.store.save();
  }
  async connect(b) {
    const token = String(b.token ?? '').trim();
    const pageId = String(b.page ?? '').replace(/[^\d]/g, '');
    if (!token) throw new InputError('Paste a Page access token.');
    if (!pageId) throw new InputError('Give the Facebook Page ID (a number, in the Page\'s About section).');
    const adAccount = clean(b.adAccount, 40);
    if (adAccount && !/^act_\d{5,20}$/.test(adAccount)) throw new InputError('Write the ad account like act_1234567890, or leave it empty.');
    let who;
    try { who = await meta.check(this.fetch, token, pageId); } catch (e) { throw new InputError(e.message); }
    this.data.connection = { token: await this.box.seal({ v: token }), ...who, adAccount: adAccount || null, at: this.store.iso() };
    this.store.save();
    this.log('ok', `Connected ${who.page.name}${who.instagram ? ` and @${who.instagram.username}` : ''}.`);
    return this.data.connection;
  }
  disconnect() { this.data.connection = null; this.data.posts = []; this.store.save(); }

  /* ------------------------------------------------------------ checking */
  /** Looks for new comments on every watched post, and acts on them. */
  async check() {
    if (this.running) return { skipped: true };
    const conn = this.data.connection;
    if (!conn) return { skipped: true };
    this.running = true;
    const r = { new: 0, hidden: 0, questions: 0, errors: 0 };
    try {
      const token = await this.token();
      const list = await meta.posts(this.fetch, token, conn, { days: this.settings.days, now: this.now() });
      const known = new Map(this.data.posts.map((p) => [p.id, p]));
      this.data.posts = list.map((p) => ({ ...p, lastAt: known.get(p.id)?.lastAt ?? null }));
      for (const p of this.data.posts) {
        let found;
        try { found = await meta.comments(this.fetch, token, p, p.lastAt); } catch (e) { r.errors++; this.log('warn', `Couldn't read comments on "${p.label}": ${e.message}`); continue; }
        for (const x of found) {
          if (this.data.comments.some((c) => c.id === x.id)) continue;
          p.lastAt = x.at;
          await this.take(p, x, r);
        }
      }
      this.data.lastCheck = { at: this.store.iso(), ...r };
      this.data.connection.error = null;
    } catch (e) {
      this.data.connection.error = e.message;
      this.log('warn', `Couldn't check comments: ${e.message}`);
      r.error = e.message;
    } finally {
      this.running = false;
      if (this.data.comments.length > 20000) this.data.comments.length = 20000;
      this.store.save();
    }
    return r;
  }
  async take(p, x, r) {
    const s = this.settings;
    const own = s.handles.includes(String(x.from).toLowerCase().replace(/^@/, '')) || (this.data.connection?.page?.name && x.from === this.data.connection.page.name);
    const k = own ? { kind: 'keep', reason: 'Your own account' } : classify(x.text, s.rules, { brandHandles: s.handles });
    const c = { id: x.id, platform: p.platform, post: p.id, postLabel: p.label, ad: p.ad, from: x.from, text: x.text.slice(0, 2000), at: x.at, kind: k.kind, reason: k.reason, status: 'open', suggestion: null, history: [] };
    r.new++;
    if (x.hidden) { c.status = 'hidden'; c.hiddenBy = 'someone on Meta'; }
    else if (['scam', 'spam', 'abuse'].includes(k.kind)) {
      const action = k.reason === 'Has a link to another site' ? (s.rules.links?.on === false ? 'keep' : 'hide') : s.rules[k.kind]?.action ?? 'flag';
      if (action === 'hide') {
        try { await meta.setHidden(this.fetch, await this.token(), p.platform, x.id, true); c.status = 'hidden'; c.hiddenBy = 'Doorman'; c.history.push({ at: this.store.iso(), what: `Hidden: ${KINDS[k.kind].toLowerCase()}. ${k.reason}.` }); r.hidden++; this.log('ok', `Hid ${KINDS[k.kind].toLowerCase()} from ${clean(x.from, 60)} on "${p.label}": ${k.reason}.`); } catch (e) { c.status = 'open'; c.error = `Couldn't hide it: ${e.message}`; }
      } else if (action === 'keep') c.status = 'fine';
    } else if (k.kind === 'question') {
      const sg = suggest(x.text, s.replies);
      c.suggestion = sg ? { id: sg.id, title: sg.title, text: sg.text } : null;
      r.questions++;
    } else c.status = 'fine';
    this.data.comments.unshift(c);
  }

  /* ------------------------------------------------------------ acting on one comment */
  async hide(id) {
    const c = this.store.comment(id);
    if (c.status === 'hidden') return c;
    await this.setHidden(c, true);
    Object.assign(c, { status: 'hidden', hiddenBy: 'you', error: null });
    this.log('ok', `You hid a comment from ${c.from}.`);
    c.history.push({ at: this.store.iso(), what: 'Hidden by you.' });
    this.store.save();
    return c;
  }
  async restore(id) {
    const c = this.store.comment(id);
    if (c.status !== 'hidden') throw new InputError('That comment isn\'t hidden.');
    await this.setHidden(c, false);
    Object.assign(c, { status: c.kind === 'question' ? 'open' : 'fine', hiddenBy: null, restored: true });
    this.log('ok', `You showed ${c.from}'s comment again.`);
    c.history.push({ at: this.store.iso(), what: 'Shown again by you.' });
    this.store.save();
    return c;
  }
  async setHidden(c, hidden) {
    const t = await this.token();
    try { await meta.setHidden(this.fetch, t, c.platform, c.id, hidden); } catch (e) { throw new InputError(`Meta didn't take it: ${e.message}`, 502); }
  }
  async reply(id, text) {
    const c = this.store.comment(id);
    const msg = String(text ?? '').trim().slice(0, 2000);
    if (!msg) throw new InputError('Write the reply.');
    const token = await this.token();
    let res;
    try { res = await meta.reply(this.fetch, token, c.platform, c.id, msg); } catch (e) { throw new InputError(`Meta didn't take the reply: ${e.message}`, 502); }
    Object.assign(c, { status: 'answered', reply: { text: msg, at: this.store.iso(), id: res?.id ?? null } });
    c.history.push({ at: this.store.iso(), what: 'Replied.' });
    this.log('ok', `You replied to ${c.from} on "${c.postLabel}".`);
    this.store.save();
    return c;
  }
  dismiss(id) {
    const c = this.store.comment(id);
    if (c.status === 'hidden') throw new InputError('Show it again first, if it should stay.');
    c.status = 'fine';
    c.history.push({ at: this.store.iso(), what: 'Marked as no reply needed.' });
    this.store.save();
  }

  /* ------------------------------------------------------------ state */
  stats() {
    const since = this.now() - 7 * 86400e3;
    const week = this.data.comments.filter((c) => Date.parse(c.at) >= since);
    const by = (k) => week.filter((c) => c.kind === k).length;
    return { week: week.length, hidden: week.filter((c) => c.status === 'hidden').length, scam: by('scam'), spam: by('spam'), abuse: by('abuse'), questions: by('question'), answered: week.filter((c) => c.status === 'answered').length, waiting: this.data.comments.filter((c) => c.kind === 'question' && c.status === 'open').length };
  }
  state() {
    const c = this.data.connection;
    return {
      settings: this.settings, kinds: KINDS,
      connection: c ? { page: c.page, instagram: c.instagram, adAccount: c.adAccount, at: c.at, error: c.error ?? null } : null,
      posts: this.data.posts, comments: this.data.comments.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 1500), lastCheck: this.data.lastCheck, stats: this.stats(), logs: this.data.logs.slice(0, 200),
    };
  }
}

/** The dashboard's routes. */
async function dashboard(d, method, path, body = {}) {
  let m;
  const ok = (data, status = 200) => ({ status, data });
  const st = (extra = {}) => ok({ ...d.state(), ...extra });
  try {
    if (path === '/api/state' && method === 'GET') return st();
    if (path === '/api/settings' && method === 'POST') { d.saveSettings(body); return st({ message: 'Saved. New comments follow these rules from now on.' }); }
    if (path === '/api/connection' && method === 'POST') { const c = await d.connect(body); return st({ message: `Connected ${c.page.name}${c.instagram ? ` and @${c.instagram.username}` : ' (no Instagram account is linked to this Page)'}.` }); }
    if (path === '/api/connection' && method === 'DELETE') { d.disconnect(); return st({ message: 'Disconnected. Nothing on Facebook or Instagram changed.' }); }
    if (path === '/api/check' && method === 'POST') {
      const r = await d.check();
      if (r.error) return { status: 502, data: { ...d.state(), error: r.error } };
      return st({ message: r.skipped ? 'Connect your Page first.' : r.new === 0 ? 'No new comments.' : `${n(r.new, 'new comment')}: ${r.hidden} hidden, ${n(r.questions, 'question')}.` });
    }
    if ((m = path.match(/^\/api\/comments\/([\w.-]+)\/(hide|restore|reply|dismiss)$/)) && method === 'POST') {
      if (m[2] === 'hide') { await d.hide(m[1]); return st({ message: 'Hidden from everyone else on the post. You can show it again.' }); }
      if (m[2] === 'restore') { await d.restore(m[1]); return st({ message: 'Shown again.' }); }
      if (m[2] === 'reply') { await d.reply(m[1], body.text); return st({ message: 'Reply posted.' }); }
      d.dismiss(m[1]); return st({ message: 'Done.' });
    }
    return null;
  } catch (e) {
    if (e instanceof InputError) return { status: e.status ?? 400, data: { error: e.message } };
    throw e;
  }
}

return { Doorman, dashboard };
})();
mods["sim"] = (function () {
// The demo: a made-up apparel brand's Facebook Page and Instagram account, with posts, ads and
// a week of comments, answering like Meta's Graph API. Used by the in-browser demo on GitHub
// Pages, the tests and the screenshots. Nothing real is read or changed.

const DEMO_NOW = Date.parse('2026-12-16T15:05:00Z');
const DEMO_TOKEN = 'EAADEMO-northvale-page-token';
const PAGE = '104558822013477', IG = '17841400123456789', ACT = 'act_558201937';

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

function world() {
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
function arrive(w, now) {
  const next = LATER[(w.later = (w.later ?? 0)) % LATER.length];
  w.later++;
  w.comments.push({ id: `c${++w.n}`, post: next[0], from: next[1], text: next[2], at: new Date(now - 60e3).toISOString().replace('.000Z', '+0000'), hidden: false, replies: [] });
}

const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });

/** A fetch that answers like the Graph API for this one Page. */
function graph(w = world()) {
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

async function demoSetup(d) {
  d.saveSettings({ brand: 'Northvale', handles: ['northvale.apparel', 'northvale.example'] });
  await d.connect({ token: DEMO_TOKEN, page: PAGE, adAccount: ACT });
  await d.check();
}

return { DEMO_NOW, DEMO_TOKEN, PAGE, world, arrive, graph, demoSetup };
})();
window.DoormanEngine = mods;
})();
