/* Doorman's dashboard: the inbox of questions with suggested replies, what was hidden and
   why, rules, saved replies and the Meta connection. On GitHub Pages (or with #demo) it runs
   a demo: the same code, with a made-up apparel brand's Facebook Page and Instagram account.
   Nothing real is read or changed. */
(function () {
  'use strict';
  var E = window.DoormanEngine;
  if (location.hash.indexOf('#demo') === 0) { try { sessionStorage.setItem('doorman-demo', '1'); } catch (e) { /* private mode */ } history.replaceState(null, '', location.pathname + '#/'); }
  var DEMO = location.hostname.endsWith('github.io') || location.protocol === 'file:' || (function () { try { return sessionStorage.getItem('doorman-demo') === '1'; } catch (e) { return false; } })();
  var S = null, D = null, G = null;
  var ui = { busy: false, tab: 'questions', drafts: {} };
  var PLAT = { facebook: 'Facebook', instagram: 'Instagram' };
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'text') n.textContent = v; else if (k === 'class') n.className = v; else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if (k === 'value') n.value = v; else if (k === 'checked' || k === 'disabled' || k === 'selected') n[k] = Boolean(v); else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) { if (c !== null && c !== undefined && c !== false) n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c); });
    return n;
  }
  function toast(t) { var x = $('toast'); x.textContent = t; x.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { x.hidden = true; }, 6500); }
  function head(title, acts) { return el('div', { class: 'head' }, [el('h1', { text: title }), el('div', { class: 'acts' }, acts || [])]); }
  function field(label, input, hint) { return el('label', {}, [label, hint ? el('span', { class: 'hint', text: hint }) : null, input]); }
  function ago(iso) { if (!iso) return 'never'; var base = DEMO ? E.sim.DEMO_NOW : Date.now(); var s = Math.round((base - Date.parse(iso)) / 1000); if (s < 60) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; return Math.round(s / 86400) + ' d ago'; }

  async function call(method, path, body) {
    var r;
    if (DEMO) {
      r = await E.core.dashboard(D, method, path, body || {});
      if (!r) r = { status: 404, data: { error: 'Not found.' } };
      r = JSON.parse(JSON.stringify(r));
    } else {
      var res = await fetch(path, { method: method, credentials: 'same-origin', headers: Object.assign({ 'X-Doorman': '1' }, body !== undefined ? { 'Content-Type': 'application/json' } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
      var data = {};
      try { data = await res.json(); } catch (e) { /* not JSON */ }
      if (res.status === 401) { showLogin(); throw new Error(data.error || 'Please sign in.'); }
      r = { status: res.status, data: data };
    }
    if (r.data.comments) S = r.data;
    if (r.status >= 400) throw new Error(r.data.error || 'Something went wrong. Try again.');
    return r.data;
  }
  async function act(method, path, body, done) {
    if (ui.busy) return null;
    ui.busy = true;
    try { var r = await call(method, path, body); var msg = typeof done === 'function' ? done(r) : done || r.message; if (msg) toast(msg); return r; } catch (e) { toast(e.message); return null; } finally { ui.busy = false; render(); }
  }
  async function demoSetup() {
    G = E.sim.graph();
    var store = new E.store.Store({ now: function () { return E.sim.DEMO_NOW; } });
    D = await E.core.Doorman.create({ store: store, now: function () { return E.sim.DEMO_NOW; }, secret: 'demo-secret', fetch: G });
    await E.sim.demoSetup(D);
    S = D.state();
  }

  function render() {
    if (!S) return;
    $('shell').hidden = false;
    $('demo-bar').hidden = !DEMO;
    var v = (location.hash.replace(/^#\/?/, '').split('?')[0] || 'inbox').split('/');
    document.querySelectorAll('[data-nav]').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-nav') === v[0]); });
    var main = $('main');
    var keep = document.activeElement && main.contains(document.activeElement) ? document.activeElement.id : null;
    main.textContent = '';
    main.appendChild(v[0] === 'rules' ? rulesPage() : v[0] === 'replies' ? repliesPage() : v[0] === 'connections' ? connectionsPage() : v[0] === 'logs' ? logsPage() : inboxPage());
    if (keep && $(keep)) $(keep).focus();
  }

  function card(c) {
    var draft = ui.drafts[c.id] !== undefined ? ui.drafts[c.id] : c.suggestion ? c.suggestion.text : '';
    var box = el('textarea', { id: 'reply-' + c.id, rows: 3, value: draft, placeholder: 'Write a reply', oninput: function () { ui.drafts[c.id] = box.value; } });
    var acts = [];
    if (c.status === 'hidden') acts.push(el('button', { class: 'btn small', type: 'button', text: 'Show again', onclick: function () { act('POST', '/api/comments/' + encodeURIComponent(c.id) + '/restore', {}); } }));
    else {
      if (c.kind === 'question' && c.status === 'open') acts.push(el('button', { class: 'btn small primary', type: 'button', text: 'Post reply', onclick: function () { act('POST', '/api/comments/' + encodeURIComponent(c.id) + '/reply', { text: box.value }, function (r) { delete ui.drafts[c.id]; return r.message; }); } }), el('button', { class: 'btn small', type: 'button', text: 'No reply needed', onclick: function () { act('POST', '/api/comments/' + encodeURIComponent(c.id) + '/dismiss', {}); } }));
      if (c.status === 'open' && c.kind !== 'question') acts.push(el('button', { class: 'btn small', type: 'button', text: 'It\'s fine', onclick: function () { act('POST', '/api/comments/' + encodeURIComponent(c.id) + '/dismiss', {}); } }));
      acts.push(el('button', { class: 'btn small danger', type: 'button', text: 'Hide', onclick: function () { act('POST', '/api/comments/' + encodeURIComponent(c.id) + '/hide', {}); } }));
    }
    return el('div', { class: 'cmt ' + c.kind + ' ' + c.status }, [
      el('div', { class: 'cmt-top' }, [
        el('span', { class: 'plat ' + c.platform, text: c.platform === 'facebook' ? 'FB' : 'IG', title: PLAT[c.platform] }),
        el('b', { text: c.from }), el('span', { class: 'meta', text: ago(c.at) + ' · on ' + (c.ad ? 'ad ' : '') + '"' + c.postLabel.replace(/^Ad: /, '') + '"' }),
        el('span', { class: 'kind ' + c.kind, text: S.kinds[c.kind] }),
      ]),
      el('p', { class: 'text', text: c.text }),
      c.status === 'hidden' ? el('p', { class: 'meta', text: 'Hidden by ' + c.hiddenBy + (c.reason ? '. ' + c.reason + '.' : '.') }) : c.reason && c.kind !== 'question' ? el('p', { class: 'meta', text: c.reason + '.' }) : null,
      c.error ? el('p', { class: 'bad-text', text: c.error }) : null,
      c.status === 'answered' && c.reply ? el('p', { class: 'answer' }, [el('b', { text: 'You replied: ' }), c.reply.text]) : null,
      c.kind === 'question' && c.status === 'open' ? el('div', { class: 'stack' }, [c.suggestion ? el('span', { class: 'meta', text: 'Suggested: ' + c.suggestion.title }) : el('span', { class: 'meta', text: 'No saved reply fits. Write one.' }), box]) : null,
      acts.length ? el('div', { class: 'acts' }, acts) : null,
    ]);
  }
  function inboxPage() {
    var st = S.stats;
    var tabs = [['questions', 'Questions', S.comments.filter(function (c) { return c.kind === 'question' && c.status === 'open'; })], ['flagged', 'Flagged for you', S.comments.filter(function (c) { return c.kind !== 'question' && c.status === 'open'; })], ['hidden', 'Hidden', S.comments.filter(function (c) { return c.status === 'hidden'; })], ['all', 'All', S.comments]];
    var cur = tabs.filter(function (t) { return t[0] === ui.tab; })[0] || tabs[0];
    return el('div', {}, [
      head('Inbox', [el('span', { class: 'meta', text: S.lastCheck ? 'Checked ' + ago(S.lastCheck.at) + '. Doorman checks every 5 minutes.' : '' }), DEMO ? el('button', { class: 'btn', type: 'button', text: 'New comments arrive (demo)', onclick: function () { E.sim.arrive(G.world, E.sim.DEMO_NOW); act('POST', '/api/check', {}); } }) : el('button', { class: 'btn', type: 'button', text: 'Check now', onclick: function () { act('POST', '/api/check', {}); } })]),
      !S.connection ? el('div', { class: 'card warn' }, ['Doorman isn\'t watching anything yet. ', el('a', { href: '#/connections', text: 'Connect your Facebook Page' }), '.']) : S.connection.error ? el('div', { class: 'card error-box', text: S.connection.error }) : null,
      el('div', { class: 'figures card' }, [
        el('div', {}, [el('b', { text: String(st.waiting) }), el('span', { text: 'Questions waiting' })]),
        el('div', {}, [el('b', { text: String(st.hidden) }), el('span', { text: 'Hidden this week' })]),
        el('div', {}, [el('b', { text: st.scam + ' / ' + st.spam + ' / ' + st.abuse }), el('span', { text: 'Scams / spam / abuse' })]),
        el('div', {}, [el('b', { text: String(st.answered) }), el('span', { text: 'Answered this week' })]),
      ]),
      el('div', { class: 'tabs', role: 'tablist' }, tabs.map(function (t) { return el('button', { type: 'button', role: 'tab', 'aria-selected': t[0] === cur[0] ? 'true' : 'false', class: t[0] === cur[0] ? 'on' : '', text: t[1] + ' (' + t[2].length + ')', onclick: function () { ui.tab = t[0]; render(); } }); })),
      el('div', { class: 'inbox-grid' }, [
        el('div', { class: 'cmts' }, cur[2].length ? cur[2].slice(0, 200).map(card) : [el('div', { class: 'card meta', text: cur[0] === 'questions' ? 'No questions waiting.' : 'Nothing here.' })]),
        cur[0] === 'questions' ? recentHidden() : null,
      ]),
    ]);
  }

  function recentHidden() {
    var list = S.comments.filter(function (c) { return c.status === 'hidden'; }).slice(0, 5);
    var short = function (t) { return t.length > 32 ? t.slice(0, 31) + '…' : t; };
    return el('aside', { class: 'card side-list' }, [el('h2', { text: 'Hidden for you' })].concat(list.length ? list.map(function (c) {
      return el('div', { class: 'mini' }, [el('div', { class: 'row' }, [el('b', { text: c.from }), el('span', { class: 'kind ' + c.kind, text: S.kinds[c.kind] })]), el('span', { class: 'meta', text: short(c.text) }), el('button', { class: 'link', type: 'button', text: 'Show again', onclick: function () { act('POST', '/api/comments/' + encodeURIComponent(c.id) + '/restore', {}); } })]);
    }) : [el('p', { class: 'meta', text: 'Nothing hidden yet.' })]));
  }

  function rulesPage() {
    var r = S.settings.rules;
    var rows = ['scam', 'spam', 'abuse'].map(function (k) {
      var action = el('select', {}, [['hide', 'Hide it'], ['flag', 'Show it to me first'], ['keep', 'Leave it']].map(function (o) { return el('option', { value: o[0], selected: r[k].action === o[0], text: o[1] }); }));
      var words = el('textarea', { rows: 3, value: r[k].words.join(', ') });
      return { k: k, action: action, words: words, node: el('div', { class: 'card stack' }, [el('h2', { text: S.kinds[k] }), field('When a comment looks like ' + S.kinds[k].toLowerCase(), action), field('Words and phrases', words, 'Comma-separated. Look-alike spellings such as f0llow are caught too.')]) };
    });
    var links = el('input', { type: 'checkbox', checked: r.links.on !== false });
    var handles = el('input', { value: S.settings.handles.join(', '), placeholder: 'yourbrand, yourbrand.com' });
    return el('div', {}, [head('Rules'),
      el('p', { class: 'meta', text: 'Doorman checks the words in each new comment against these lists. It never deletes anything: hidden comments can be shown again, and the person who wrote one isn\'t told.' }),
    ].concat(rows.map(function (x) { return x.node; })).concat([
      el('div', { class: 'card stack' }, [el('h2', { text: 'Links and your own accounts' }), el('label', { class: 'check' }, [links, 'Hide comments with links to other websites']), field('Your own accounts and website', handles, 'Comments from these, and links to them, are never hidden.')]),
      el('div', {}, [el('button', { class: 'btn primary', type: 'button', text: 'Save the rules', onclick: function () { var body = { handles: handles.value, rules: { links: { on: links.checked } } }; rows.forEach(function (x) { body.rules[x.k] = { action: x.action.value, words: x.words.value }; }); act('POST', '/api/settings', body); } })]),
    ]));
  }

  function repliesPage() {
    var rows = S.settings.replies.map(function (r) { return replyRow(r); });
    var list = el('div', { class: 'stack wide' }, rows.map(function (x) { return x.node; }));
    return el('div', {}, [head('Saved replies'), el('p', { class: 'meta', text: 'When a question has these keywords, Doorman suggests the reply. Nothing is posted until you press Post reply.' }), list,
      el('div', { class: 'acts' }, [el('button', { class: 'btn', type: 'button', text: 'Add a reply', onclick: function () { var x = replyRow({ title: '', keywords: [], text: '' }); rows.push(x); list.appendChild(x.node); } }), el('button', { class: 'btn primary', type: 'button', text: 'Save', onclick: function () { act('POST', '/api/settings', { replies: rows.filter(function (x) { return x.alive(); }).map(function (x) { return x.value(); }) }); } })]),
    ]);
  }
  function replyRow(r) {
    var title = el('input', { value: r.title, placeholder: 'Name, such as Sizing' }), kw = el('input', { value: r.keywords.join(', '), placeholder: 'Keywords, such as size, fit, runs small' }), text = el('textarea', { rows: 3, value: r.text, placeholder: 'The reply' });
    var dead = false;
    var node = el('div', { class: 'card stack' }, [el('div', { class: 'two-col' }, [title, kw]), text, el('div', {}, [el('button', { class: 'btn small danger', type: 'button', text: 'Remove', onclick: function () { dead = true; node.remove(); } })])]);
    return { node: node, alive: function () { return !dead; }, value: function () { return { id: r.id, title: title.value, keywords: kw.value, text: text.value }; } };
  }

  function connectionsPage() {
    var c = S.connection;
    var token = el('input', { type: 'password', autocomplete: 'off', placeholder: c ? 'Connected. Paste a new token to change it.' : 'Page access token' }), page = el('input', { value: c ? c.page.id : '', placeholder: 'Page ID, such as 104558822013477' }), ad = el('input', { value: c && c.adAccount ? c.adAccount : '', placeholder: 'act_1234567890 (optional)' });
    var days = el('input', { value: String(S.settings.days), class: 'w90' });
    return el('div', {}, [head('Connections'),
      el('form', { class: 'card stack', onsubmit: function (e) { e.preventDefault(); if (DEMO) { toast('In the demo, Northvale\'s Page is connected already.'); return; } act('POST', '/api/connection', { token: token.value, page: page.value, adAccount: ad.value }, function (r) { token.value = ''; return r.message; }); } }, [
        el('div', { class: 'row' }, [el('h2', { text: 'Facebook Page and Instagram' }), c ? el('span', { class: 'kind keep', text: 'Connected: ' + c.page.name + (c.instagram ? ' and @' + c.instagram.username : '') }) : el('span', { class: 'kind abuse', text: 'Not connected' })]),
        el('p', { class: 'meta', text: 'In Meta Business Settings, make a system user, give it your Page (and ad account), and make a token for your app with pages_show_list, pages_read_engagement, pages_read_user_content, pages_manage_engagement, instagram_basic, instagram_manage_comments and, for ads, ads_read. Then use it to get the Page\'s access token. The Instagram account must be a business or creator account linked to the Page.' }),
        el('div', { class: 'two-col' }, [field('Page access token', token), field('Page ID', page)]),
        field('Ad account, to watch Instagram ads too', ad, 'Optional. Facebook ad posts are found through the Page.'),
        el('div', { class: 'acts' }, [el('button', { class: 'btn primary', type: 'submit', text: c ? 'Connect again' : 'Connect' }), c ? el('button', { class: 'btn danger', type: 'button', text: 'Disconnect', onclick: function () { act('DELETE', '/api/connection'); } }) : null]),
      ]),
      el('form', { class: 'card stack', onsubmit: function (e) { e.preventDefault(); act('POST', '/api/settings', { days: Number(days.value) }); } }, [el('h2', { text: 'What Doorman watches' }), el('div', { class: 'inline' }, ['Posts from the last', days, 'days, and every ad that\'s running']), el('div', {}, [el('button', { class: 'btn', type: 'submit', text: 'Save' })]),
        S.posts.length ? el('ul', { class: 'plain' }, S.posts.map(function (p) { return el('li', {}, [el('span', { class: 'plat ' + p.platform, text: p.platform === 'facebook' ? 'FB' : 'IG' }), ' ', p.ad ? el('b', { text: 'Ad: ' }) : null, p.label.replace(/^Ad: /, '')]); })) : el('p', { class: 'meta', text: 'Nothing yet. Press Check now on the inbox.' })]),
    ]);
  }
  function logsPage() {
    return el('div', {}, [head('Logs'), el('div', { class: 'card table-wrap' }, [S.logs.length ? el('table', {}, [el('tbody', {}, S.logs.map(function (l) { return el('tr', {}, [el('td', { class: 'meta', text: ago(l.at) }), el('td', { text: l.text })]); }))]) : el('p', { class: 'meta', text: 'Nothing yet.' })])]);
  }

  function showLogin() { $('shell').hidden = true; $('login').hidden = false; $('login-password').focus(); }
  $('login-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Doorman': '1' }, body: JSON.stringify({ password: $('login-password').value }) });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) { $('login-error').textContent = data.error || 'That didn\'t work.'; return; }
    $('login').hidden = true;
    start();
  });
  window.addEventListener('hashchange', function () { render(); $('main').focus(); });
  async function start() {
    try { if (DEMO) await demoSetup(); else await call('GET', '/api/state'); render(); } catch (e) { if (!$('login').hidden) return; toast(e.message); }
  }
  start();
})();
