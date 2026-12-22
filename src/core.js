// Doorman: the Meta connection, checking new comments, hiding what your rules say to hide,
// the inbox of questions with suggested replies, restoring, and the dashboard's routes
// (shared by the server and the in-browser demo).
import { newId, sealer } from './crypto.js';
import { InputError } from './store.js';
import { classify, suggest, KINDS } from './rules.js';
import * as meta from './meta.js';

const clean = (s, max = 120) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const words = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[,\n]/)).map((w) => clean(w, 60).toLowerCase()).filter(Boolean).slice(0, 200);
const ACTIONS = ['hide', 'flag', 'keep'];
const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;

export class Doorman {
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
export async function dashboard(d, method, path, body = {}) {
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
