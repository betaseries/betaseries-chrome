// Popup : routeur, vues et actions.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const App = {
  session: null,
  options: null,
  prefs: null,
  stack: [],          // historique de navigation [{ view, params }]
  nav: 0,             // incrémenté à chaque navigation : ignore les réponses périmées

  async init() {
    document.documentElement.lang = LANG;
    this.translateStatic();
    await migrateLegacyData();

    this.session = await Store.get('session');
    this.options = await Store.options();
    document.body.classList.toggle('compact', !!this.options.compact);
    this.prefs = await Store.prefs();
    Api.token = this.session && this.session.token;

    this.bind();
    if (this.session && this.session.token) {
      this.go('episodes', {}, { root: true });
      this.checkNotifications();
      if (!this.session.id) this.completeSession();
    } else {
      this.go('login', {}, { root: true });
    }
  },

  translateStatic() {
    $$('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    $$('[data-i18n-title]').forEach((el) => {
      el.title = t(el.dataset.i18nTitle);
      el.setAttribute('aria-label', el.title);
    });
  },

  // Session migrée d'une ancienne version : récupérer l'id du membre.
  async completeSession() {
    try {
      const data = await Api.get('members/infos', { summary: true });
      this.session = { ...this.session, id: data.member.id, login: data.member.login, avatar: data.member.avatar };
      await Store.set('session', this.session);
    } catch (e) {
      this.handleError(e);
    }
  },

  // ------------------------------------------------------------------
  // Navigation
  // ------------------------------------------------------------------
  go(view, params = {}, { root = false, replace = false } = {}) {
    if (root) this.stack = [];
    else if (replace) this.stack.pop();
    this.stack.push({ view, params });
    this.show();
  },

  back() {
    if (this.stack.length > 1) {
      this.stack.pop();
      this.show();
    }
  },

  async show() {
    const { view, params } = this.stack[this.stack.length - 1];
    const def = VIEWS[view];
    const nav = ++this.nav;
    const logged = !!(this.session && this.session.token);

    document.body.dataset.view = view;
    document.body.classList.toggle('logged', logged);
    $('#back').hidden = this.stack.length < 2;
    $('#title').textContent = typeof def.title === 'function' ? def.title(params) : t(def.title);
    $$('#tabs [data-tab]').forEach((el) => el.classList.toggle('active', el.dataset.tab === (def.tab || view)));
    $('#menu').hidden = true;

    const content = $('#content');
    content.scrollTop = 0;
    const ctx = {
      params,
      current: () => nav === this.nav,
      render: (h) => { if (nav === this.nav) content.innerHTML = String(h); },
      setTitle: (s) => { if (nav === this.nav) $('#title').textContent = s; },
    };
    try {
      await def.load(ctx);
    } catch (e) {
      if (ctx.current()) this.handleError(e, ctx);
    }
  },

  refresh() {
    const btn = $('#refresh');
    btn.classList.add('spin');
    setTimeout(() => btn.classList.remove('spin'), 700);
    this.show();
    this.checkNotifications();
  },

  // Charge des données avec affichage immédiat du cache, puis rafraîchit.
  async cachedLoad(ctx, key, fetcher, render) {
    const cached = await Store.cached(key);
    if (cached !== undefined) render(cached);
    else ctx.render(loader());

    const data = await fetcher();
    await Store.putCache(key, data);
    if (ctx.current()) render(data);
    return data;
  },

  handleError(e, ctx) {
    if (e && e.unauthorized) {
      this.logout(t('session_expired'));
      return;
    }
    console.error(e);
    const msg = e && e.message === 'network' ? t('network_error') : (e && e.message) || t('error');
    if (ctx) ctx.render(empty('error', msg));
    else toast(msg, 'error');
  },

  async logout(message) {
    if (this.session && this.session.token && !message) {
      Api.post('members/destroy').catch(() => {});
    }
    this.session = null;
    Api.token = null;
    await Store.remove(['session', 'cache']);
    Badge.render('?', '#9aa5b1');
    this.go('login', { message }, { root: true });
  },

  async checkNotifications() {
    try {
      const data = await Api.get('members/notifications', { number: 20 });
      const unseen = (data.notifications || []).some((n) => !n.seen);
      $('#notifications').classList.toggle('dot', unseen);
    } catch (e) {
      // Pas bloquant.
    }
  },

  async savePrefs() {
    await Store.set('prefs', this.prefs);
  },

  // ------------------------------------------------------------------
  // Événements
  // ------------------------------------------------------------------
  bind() {
    $('#back').addEventListener('click', () => this.back());
    $('#refresh').addEventListener('click', () => this.refresh());
    $('#search').addEventListener('click', () => this.go('search'));
    $('#notifications').addEventListener('click', () => this.go('notifications'));
    $('#more').addEventListener('click', (e) => {
      e.stopPropagation();
      $('#menu').hidden = !$('#menu').hidden;
    });
    $('#logo').addEventListener('click', () => openTab(SITE_URL));
    // Connexion menée par le service worker : entrer dès que la session arrive.
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.session) return;
      const session = changes.session.newValue;
      if (session && session.token && !(this.session && this.session.token)) {
        this.session = session;
        Api.token = session.token;
        this.go('episodes', {}, { root: true });
        this.checkNotifications();
      }
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#menu')) $('#menu').hidden = true;
    });

    document.body.addEventListener('click', (e) => {
      const ext = e.target.closest('a[data-external], a[href^="http"]');
      if (ext) {
        e.preventDefault();
        openTab(ext.href);
        return;
      }
      const go = e.target.closest('[data-go]');
      if (go) {
        e.preventDefault();
        const params = { ...go.dataset };
        delete params.go;
        this.go(go.dataset.go, params, { root: go.hasAttribute('data-root') });
        return;
      }
      const act = e.target.closest('[data-action]');
      if (act && ACTIONS[act.dataset.action]) {
        e.preventDefault();
        e.stopPropagation();
        Promise.resolve(ACTIONS[act.dataset.action](act, e)).catch((err) => this.handleError(err));
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) this.back();
    });
  },
};

// ----------------------------------------------------------------------
// Composants
// ----------------------------------------------------------------------
function loader() {
  return html`<div class="loader"><span></span><span></span><span></span></div>`;
}

function empty(kind, title, sub = '', action = '') {
  const art = { done: 'check', error: 'close', none: 'tv' }[kind] || 'tv';
  return html`<div class="empty ${kind}">
    <div class="empty-icon">${icon(art)}</div>
    <p class="empty-title">${title}</p>
    ${sub ? html`<p class="empty-sub">${sub}</p>` : ''}
    ${action}
  </div>`;
}

// Affiche d'une série : l'URL fournie, sinon l'endpoint pictures/shows de l'API
// (redirection vers l'image redimensionnée).
function showPoster(showId, w = 68, h = 100) {
  return showId ? `${API_URL}/pictures/shows?key=${API_KEY}&v=3.0&id=${showId}&width=${w}&height=${h}` : null;
}

function poster(url, cls = 'poster', showId = null) {
  url = url || showPoster(showId);
  return url
    ? html`<img class="${cls}" src="${url}" alt="" loading="lazy">`
    : html`<div class="${cls} poster-empty">${icon('tv')}</div>`;
}

function avatar(url, name, cls = 'avatar') {
  return url
    ? html`<img class="${cls}" src="${url}" alt="" loading="lazy">`
    : html`<div class="${cls} avatar-empty">${(name || '?').charAt(0).toUpperCase()}</div>`;
}

function stars(mean) {
  const n = Math.round((mean || 0) * 2) / 2;
  return html`<span class="stars" title="${(mean || 0).toFixed(1)} / 5">${[1, 2, 3, 4, 5].map((i) =>
    html`<span class="${i <= n ? 'on' : i - 0.5 === n ? 'half' : ''}">${icon('star')}</span>`)}</span>`;
}

function toast(message, kind = '') {
  const el = $('#toast');
  el.textContent = message;
  el.className = `show ${kind}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.className = ''; }, 2200);
}

function openTab(url) {
  chrome.tabs.create({ url, active: true });
}

const MARKERS = ['', 'red', 'green', 'blue'];

// ----------------------------------------------------------------------
// Vues
// ----------------------------------------------------------------------
const VIEWS = {
  login: {
    title: 'sign_in',
    async load(ctx) {
      const authError = await Store.get('authError');
      if (authError) Store.remove('authError');
      const message = ctx.params.message || (authError ? t(`auth_${authError}`) : '');

      ctx.render(html`
        <div class="login">
          <div class="login-logo"><img src="img/logo.svg" alt=""></div>
          <h2>${t('sign_in_title')}</h2>
          <p class="muted">${t('sign_in_sub')}</p>
          ${message ? html`<p class="alert">${message}</p>` : ''}
          <button class="btn primary" id="login-btn" type="button">${t('sign_in_with')}</button>
          <p class="muted small">${t('sign_in_help')}</p>
          <p class="login-links">
            <span>${t('no_account')} <a href="${SITE_URL}/inscription">${t('create_account')}</a></span>
          </p>
        </div>`);

      $('#login-btn').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = t('signing_in');
        // Le popup sera sans doute fermé avant la réponse : la suite se joue
        // dans onSessionChange quand il reste ouvert, ou au prochain affichage.
        const res = await chrome.runtime.sendMessage({ type: 'login' }).catch(() => ({ ok: false, error: 'failed' }));
        if (!res.ok && $('#login-btn')) {
          btn.disabled = false;
          btn.textContent = t('sign_in_with');
          if (res.error !== 'cancelled') App.go('login', { message: t(`auth_${res.error}`) }, { replace: true });
          Store.remove('authError');
        }
      });
    },
  },

  episodes: {
    title: 'my_episodes',
    async load(ctx) {
      const opts = App.options;
      await App.cachedLoad(ctx, 'episodes',
        () => Api.get('episodes/list', { limit: opts.episodesPerShow, specials: opts.showSpecials }),
        (data) => renderEpisodes(ctx, data));
    },
  },

  planning: {
    title: 'planning',
    async load(ctx) {
      await App.cachedLoad(ctx, 'planning', () => Api.get('planning/member'), (data) => {
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const episodes = (data.episodes || []).filter((e) => dayDiff(parseDate(e.date)) >= -3);
        if (!episodes.length) return ctx.render(empty('none', t('no_planning')));
        const days = {};
        for (const e of episodes) (days[e.date] = days[e.date] || []).push(e);
        ctx.render(html`<div class="planning">${Object.keys(days).sort().map((day) => html`
          <section class="day ${dayDiff(parseDate(day)) === 0 ? 'today' : ''}">
            <h3>${formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
            ${days[day].map((e) => html`
              <a class="row" href="#" data-go="episode" data-id="${e.id}">
                ${poster(e.show.poster, 'thumb', e.show.id)}
                <span class="row-main">
                  <span class="row-title">${e.show.title}</span>
                  <span class="row-sub"><b>${e.code}</b> · ${e.title}</span>
                </span>
                ${e.user && e.user.seen ? html`<span class="seen-mark" title="${t('watched')}">${icon('check')}</span>` : ''}
              </a>`)}
          </section>`)}</div>`);
      });
    },
  },

  shows: {
    title: (p) => (p.login ? p.login : t('my_shows')),
    tab: 'shows',
    async load(ctx) {
      const id = ctx.params.member || App.session.id;
      await App.cachedLoad(ctx, `shows.${id}`,
        async () => {
          // L'API limite à 199 séries par page.
          const shows = [];
          for (let offset = 0; offset < 5000; offset += 199) {
            const page = await Api.get('shows/member', { id, order: 'alphabetical', limit: 199, offset, summary: true });
            shows.push(...(page.shows || []));
            if (!page.shows || page.shows.length < 199) break;
          }
          return { shows };
        },
        (data) => {
          const shows = data.shows || [];
          if (!shows.length) return ctx.render(empty('none', t('no_results')));
          ctx.render(html`
            <div class="toolbar"><label class="filter">${icon('search')}<input id="filter" placeholder="${t('filter_placeholder')}" type="search"></label>
              <span class="muted small">${t('shows_count', { n: shows.length })}</span></div>
            <div class="show-grid">${shows.map((s) => html`
              <a class="tile" href="#" data-go="show" data-id="${s.id}" data-name="${s.title.toLowerCase()}">
                ${poster(s.images && s.images.poster, 'tile-poster')}
                <span class="tile-title">${s.title}</span>
              </a>`)}</div>`);
          bindFilter('.tile', (el) => el.dataset.name);
        });
    },
  },

  activity: {
    title: 'activity',
    async load(ctx) {
      await App.cachedLoad(ctx, 'activity', () => Api.get('timeline/friends', { nbpp: 30 }), (data) => {
        const events = data.events || [];
        if (!events.length) return ctx.render(empty('none', t('no_activity')));
        ctx.render(html`<div class="feed">${events.map((ev) => html`
          <div class="feed-item">
            <a href="#" data-go="member" data-id="${ev.user_id}">${avatar(ev.user_picture, ev.user)}</a>
            <div class="feed-body">
              <p><a href="#" data-go="member" data-id="${ev.user_id}" class="strong">${ev.user}</a> ${safeApiHtml(ev.html)}</p>
              <span class="muted small">${formatAgo(ev.date)}</span>
            </div>
          </div>`)}</div>`);
      });
    },
  },

  notifications: {
    title: 'notifications',
    tab: 'none',
    async load(ctx) {
      await App.cachedLoad(ctx, 'notifications', () => Api.get('members/notifications', { number: 30 }), (data) => {
        const list = (data.notifications || []).sort((a, b) => String(b.date).localeCompare(String(a.date)));
        $('#notifications').classList.remove('dot');
        if (!list.length) return ctx.render(empty('none', t('no_notifications')));
        ctx.render(html`<div class="feed">${list.map((n) => {
          const p = n.payload || {};
          return html`<div class="feed-item ${n.seen ? '' : 'unread'}">
            ${p.user_picture ? avatar(p.user_picture, p.user) : poster(p.picture, 'thumb')}
            <div class="feed-body">
              <p>${safeApiHtml(n.html || esc(n.text))}</p>
              <span class="muted small">${formatAgo(n.date)}</span>
            </div>
          </div>`;
        })}</div>`);
      });
    },
  },

  search: {
    title: 'search',
    tab: 'none',
    async load(ctx) {
      ctx.render(html`
        <div class="toolbar"><label class="filter big">${icon('search')}<input id="q" placeholder="${t('search_placeholder')}" type="search" autofocus></label></div>
        <div id="results"></div>`);
      const input = $('#q');
      input.focus();
      let timer;
      input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => runSearch(ctx, input.value.trim()), 250);
      });
    },
  },

  show: {
    title: 'show_page',
    tab: 'none',
    async load(ctx) {
      ctx.render(loader());
      const { show } = await Api.get('shows/display', { id: ctx.params.id });
      if (!ctx.current()) return;
      ctx.setTitle(show.title);
      const user = show.user || {};
      const genres = Object.values(show.genres || {}).slice(0, 3).join(', ');
      const seasons = await Api.get('shows/seasons', { id: show.id }).catch(() => ({ seasons: [] }));
      if (!ctx.current()) return;
      ctx.render(html`
        <div class="hero" style="--img:url('${show.images && (show.images.show || show.images.banner) || ''}')">
          ${poster(show.images && show.images.poster, 'hero-poster')}
          <div class="hero-text">
            <h2>${show.title}</h2>
            <p class="muted small">${[show.creation, show.network, t('seasons_count', { n: Number(show.seasons) })].filter(Boolean).join(' · ')}</p>
            <p class="muted small">${genres}</p>
            <p>${stars(show.notes && show.notes.mean)} <span class="muted small">${(show.notes.total || 0).toLocaleString(LANG)}</span></p>
          </div>
        </div>
        ${show.in_account ? html`<div class="progress"><span style="width:${Math.min(100, user.status || 0)}%"></span></div>` : ''}
        <div class="actions">
          ${show.in_account
            ? html`<button class="btn" data-action="show-remove" data-id="${show.id}" data-title="${show.title}">${icon('minus')}${t('remove_show')}</button>
                   <button class="btn" data-action="show-archive" data-id="${show.id}" data-archived="${user.archived ? 1 : 0}">${icon('archive')}${user.archived ? t('unarchive') : t('archive')}</button>`
            : html`<button class="btn primary" data-action="show-add" data-id="${show.id}">${icon('plus')}${t('add_show')}</button>`}
          <a class="btn ghost" href="${show.resource_url}">${icon('external')}${t('on_site')}</a>
        </div>
        <p class="description clamp">${show.description}</p>
        <h3 class="section-title">${t('episodes')}</h3>
        <div class="list">${(seasons.seasons || []).filter((s) => s.number > 0 || App.options.showSpecials).map((s) => html`
          <a class="row" href="#" data-go="season" data-show="${show.id}" data-season="${s.number}" data-title="${show.title}">
            ${poster(s.image, 'thumb wide')}
            <span class="row-main">
              <span class="row-title">${s.number ? t('season', { n: s.number }) : t('specials')}</span>
              <span class="row-sub">${t('episodes_count', { n: s.episodes })}</span>
            </span>
            ${s.seen ? html`<span class="seen-mark">${icon('check')}</span>` : icon('right', 'muted')}
          </a>`)}</div>`);
      $('.description').addEventListener('click', (e) => e.currentTarget.classList.toggle('clamp'));
    },
  },

  season: {
    title: (p) => `${p.title} · ${p.season === '0' ? t('specials') : t('season', { n: p.season })}`,
    tab: 'none',
    async load(ctx) {
      ctx.render(loader());
      const data = await Api.get('shows/episodes', { id: ctx.params.show, season: ctx.params.season });
      ctx.render(html`<div class="list episodes-list">${(data.episodes || []).map((e) => episodeRow(e, { showTitle: ctx.params.title, toggle: true }))}</div>`);
    },
  },

  episode: {
    title: 'episodes',
    tab: 'none',
    async load(ctx) {
      ctx.render(loader());
      const { episode: e } = await Api.get('episodes/display', { id: ctx.params.id });
      if (!ctx.current()) return;
      ctx.setTitle(`${e.show.title} · ${e.code}`);
      const u = e.user || {};
      ctx.render(html`
        <div class="episode-head">
          <a href="#" data-go="show" data-id="${e.show.id}">${poster(e.show.poster || showPoster(e.show.id, 128, 192), 'hero-poster small')}</a>
          <div>
            <p class="muted small"><a href="#" data-go="show" data-id="${e.show.id}">${e.show.title}</a> · ${e.code}</p>
            <h2>${e.title}</h2>
            <p class="muted small">${formatDay(e.date, { day: 'numeric', month: 'long', year: 'numeric' })}${e.length ? ` · ${e.length} min` : ''}</p>
            <p>${stars(e.note && e.note.mean)} <span class="muted small">${(e.note && e.note.total || 0).toLocaleString(LANG)}</span></p>
          </div>
        </div>
        <div class="actions">
          <button class="btn ${u.seen ? 'success' : 'primary'}" data-action="episode-watch" data-id="${e.id}" data-seen="${u.seen ? 1 : 0}">
            ${icon('check')}${u.seen ? t('watched') : t('mark_watched')}</button>
          ${App.options.showDownloaded ? html`<button class="btn ${u.downloaded ? 'success' : ''}" data-action="episode-download" data-id="${e.id}" data-downloaded="${u.downloaded ? 1 : 0}">${icon('download')}${u.downloaded ? t('downloaded') : t('not_downloaded')}</button>` : ''}
          <button class="btn ghost" data-go="comments" data-id="${e.id}" data-title="${e.show.title} ${e.code}">${icon('comment')}${t('comments_count', { n: e.comments || 0 })}</button>
        </div>
        ${u.seen ? html`<div class="rate-line"><span>${t('rate')}</span>${rater(e.id, e.note && e.note.user)}</div>` : ''}
        <p class="description">${e.description}</p>
        <a class="btn ghost block" href="${e.resource_url}">${icon('external')}${t('on_site')}</a>`);
    },
  },

  comments: {
    title: (p) => p.title || t('comments'),
    tab: 'none',
    async load(ctx) {
      ctx.render(loader());
      const data = await Api.get('comments/comments', { type: 'episode', id: ctx.params.id, nbpp: 50, order: 'desc' });
      const list = data.comments || [];
      ctx.render(html`
        <form class="comment-form" id="comment-form">
          <textarea name="text" placeholder="${t('write_comment')}" rows="2" required></textarea>
          <button class="btn primary" type="submit">${t('send')}</button>
        </form>
        ${list.length ? html`<div class="feed">${list.map((c) => html`
          <div class="feed-item">
            <a href="#" data-go="member" data-id="${c.user_id}">${avatar(c.avatar, c.login)}</a>
            <div class="feed-body">
              <p><a href="#" data-go="member" data-id="${c.user_id}" class="strong">${c.login}</a>
                ${c.user_note ? stars(c.user_note) : ''} <span class="muted small">${formatAgo(c.date)}</span></p>
              <p class="comment-text">${c.text}</p>
            </div>
          </div>`)}</div>` : empty('none', t('no_comments'))}`);
      $('#comment-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const text = e.target.text.value.trim();
        if (!text) return;
        e.target.querySelector('button').disabled = true;
        try {
          await Api.post('comments/comment', { type: 'episode', id: ctx.params.id, text });
          App.show();
        } catch (err) {
          App.handleError(err);
          e.target.querySelector('button').disabled = false;
        }
      });
    },
  },

  member: {
    title: 'profile',
    tab: 'none',
    async load(ctx) {
      ctx.render(loader());
      const params = ctx.params.id ? { id: ctx.params.id } : {};
      const { member: m } = await Api.get('members/infos', { ...params, summary: true });
      if (!ctx.current()) return;
      const me = !ctx.params.id || Number(ctx.params.id) === App.session.id;
      ctx.setTitle(me ? t('profile') : m.login);
      const s = m.stats || {};
      const days = Math.round((s.time_on_tv || 0) / 1440);
      ctx.render(html`
        <div class="profile" style="--img:url('${m.profile_banner || ''}')">
          ${avatar(m.avatar, m.login, 'avatar big')}
          <h2>${m.login}</h2>
          <p class="muted small">${s.member_since_days ? t('member_since', { n: s.member_since_days }) : ''}${m.xp ? ` · ${m.xp.toLocaleString(LANG)} XP` : ''}</p>
          ${me ? '' : html`<button class="btn ${m.in_account ? '' : 'primary'}" data-action="friend" data-id="${m.id}" data-friend="${m.in_account ? 1 : 0}">
            ${icon(m.in_account ? 'minus' : 'plus')}${m.in_account ? t('remove_friend') : t('add_friend')}</button>`}
        </div>
        <div class="stats">
          <div><b>${(s.episodes || 0).toLocaleString(LANG)}</b><span>${t('stats_episodes')}</span></div>
          <a href="#" data-go="shows" data-member="${m.id}" data-login="${m.login}"><b>${(s.shows || 0).toLocaleString(LANG)}</b><span>${t('stats_shows')}</span></a>
          <div><b>${t('days_short', { n: days })}</b><span>${t('stats_time')}</span></div>
          <div><b>${(s.friends || 0).toLocaleString(LANG)}</b><span>${t('friends_count', { n: s.friends || 0 }).replace(/^[\d\s  .,]+/, '')}</span></div>
        </div>
        <a class="btn ghost block" href="${SITE_URL}/membre/${encodeURIComponent(m.login)}">${icon('external')}${t('on_site')}</a>`);
    },
  },
};

// ----------------------------------------------------------------------
// Mes épisodes
// ----------------------------------------------------------------------
function showSlug(show) {
  const url = show.unseen && show.unseen[0] && show.unseen[0].resource_url;
  const m = url && url.match(/\/episode\/([^/]+)\//);
  return m ? m[1] : null;
}

function renderEpisodes(ctx, data) {
  const shows = (data.shows || []).filter((s) => s.unseen && s.unseen.length);
  adoptLegacyPrefs(shows);
  if (!shows.length) {
    return ctx.render(empty('done', t('nothing_to_watch'), t('nothing_to_watch_sub'),
      html`<button class="btn primary" data-go="search">${icon('search')}${t('find_show')}</button>`));
  }

  const { favorites, markers, collapsed } = App.prefs;
  shows.sort((a, b) => (!!favorites[b.id] - !!favorites[a.id]) || a.title.localeCompare(b.title, LANG));
  const total = shows.reduce((n, s) => n + (s.remaining || 0), 0);

  const filterValue = $('#filter') ? $('#filter').value : '';
  ctx.render(html`
    <div class="toolbar">
      <label class="filter">${icon('search')}<input id="filter" placeholder="${t('filter_placeholder')}" type="search" value="${filterValue}"></label>
      <span class="muted small">${t('remaining', { n: total })}</span>
    </div>
    <div class="shows">${shows.map((s) => {
      const p = s.unseen[0].show || {};
      const fav = !!favorites[s.id];
      const marker = markers[s.id] || '';
      const closed = !!collapsed[s.id];
      return html`
      <section class="show-group ${closed ? 'collapsed' : ''}" data-show="${s.id}" data-name="${s.title.toLowerCase()}">
        <header class="show-head">
          <a href="#" data-go="show" data-id="${s.id}">${poster(p.poster, 'thumb', s.id)}</a>
          <div class="show-info">
            <a href="#" class="show-title" data-go="show" data-id="${s.id}">${s.title}</a>
            <div class="show-meta">
              <button class="count marker-${marker}" data-action="marker" title="${t('marker')}">${s.remaining}</button>
              ${p.progress !== undefined ? html`<span class="mini-progress"><span style="width:${p.progress}%"></span></span>` : ''}
            </div>
          </div>
          <button class="icon-btn fav ${fav ? 'on' : ''}" data-action="favorite" title="${fav ? t('favorite_remove') : t('favorite_add')}">${icon('star')}</button>
          <button class="icon-btn chevron" data-action="collapse" title="${t('collapse')}">${icon('chevron')}</button>
        </header>
        <div class="list episodes-list">${s.unseen.map((e) => episodeRow(e, { showTitle: s.title }))}</div>
      </section>`;
    })}</div>`);

  bindFilter('.show-group', (el) => el.dataset.name);
}

function episodeRow(e, { showTitle, toggle = false }) {
  const u = e.user || {};
  const future = e.date && dayDiff(parseDate(e.date)) > 0;
  return html`
    <div class="episode ${u.seen ? 'seen' : ''} ${future ? 'future' : ''}" data-id="${e.id}">
      <button class="check" data-action="${toggle ? 'toggle-watch' : 'watch'}" title="${u.seen ? t('mark_unwatched') : t('mark_watched')}" ${future && !u.seen ? 'disabled' : ''}>${icon('check')}</button>
      <div class="episode-main">
        <a href="#" class="episode-title" data-go="episode" data-id="${e.id}"><b>${e.code}</b> ${e.title}</a>
        <span class="muted small">${formatDay(e.date)}</span>
      </div>
      <div class="episode-tools">
        <button class="icon-btn" data-action="copy" data-text="${showTitle} ${e.code}" title="${t('copy', { text: `${showTitle} ${e.code}` })}">${icon('copy')}</button>
        ${App.options.showDownloaded ? html`<button class="icon-btn ${u.downloaded ? 'on' : ''}" data-action="download" title="${u.downloaded ? t('downloaded') : t('not_downloaded')}">${icon('download')}</button>` : ''}
        <button class="icon-btn" data-go="comments" data-id="${e.id}" data-title="${showTitle} ${e.code}" title="${t('comments_count', { n: e.comments || 0 })}">${icon('comment')}${e.comments ? html`<small>${e.comments}</small>` : ''}</button>
      </div>
    </div>`;
}

function rater(id, current = 0) {
  return html`<span class="rater" data-id="${id}">${[1, 2, 3, 4, 5].map((n) =>
    html`<button class="${n <= current ? 'on' : ''}" data-action="rate" data-note="${n}" title="${n}/5">${icon('star')}</button>`)}</span>`;
}

function bindFilter(selector, nameOf) {
  const input = $('#filter');
  if (!input) return;
  const apply = () => {
    const q = normalize(input.value);
    $$(selector).forEach((el) => { el.hidden = q && !normalize(nameOf(el)).includes(q); });
  };
  input.addEventListener('input', apply);
  apply();
}

function normalize(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

async function runSearch(ctx, q) {
  const box = $('#results');
  if (!box) return;
  if (q.length < 2) { box.innerHTML = ''; return; }
  box.innerHTML = String(loader());
  const [shows, members] = await Promise.all([
    Api.get('shows/search', { title: q, nbpp: 12 }).catch(() => ({ shows: [] })),
    Api.get('members/search', { login: q, limit: 5 }).catch(() => ({ users: [] })),
  ]);
  if (!ctx.current() || $('#q').value.trim() !== q) return;
  const s = (shows.shows || []).sort((a, b) => (b.followers || 0) - (a.followers || 0)).slice(0, 8);
  const m = members.users || [];
  box.innerHTML = String(!s.length && !m.length ? empty('none', t('no_results')) : html`
    ${s.length ? html`<h3 class="section-title">${t('shows')}</h3><div class="list">${s.map((x) => html`
      <a class="row" href="#" data-go="show" data-id="${x.id}">
        ${poster(x.images && x.images.poster, 'thumb', x.id)}
        <span class="row-main"><span class="row-title">${x.title}</span>
        <span class="row-sub">${[x.creation, t('seasons_count', { n: Number(x.seasons) || 0 })].filter(Boolean).join(' · ')}</span></span>
        ${x.in_account ? html`<span class="seen-mark">${icon('check')}</span>` : ''}
      </a>`)}</div>` : ''}
    ${m.length ? html`<h3 class="section-title">${t('members')}</h3><div class="list">${m.map((x) => html`
      <a class="row" href="#" data-go="member" data-id="${x.id}">
        ${avatar(x.avatar, x.login)}
        <span class="row-main"><span class="row-title">${x.login}</span><span class="row-sub">${(x.xp || 0).toLocaleString(LANG)} XP</span></span>
      </a>`)}</div>` : ''}`);
}

// ----------------------------------------------------------------------
// Actions
// ----------------------------------------------------------------------
const ACTIONS = {
  async watch(btn) {
    const row = btn.closest('.episode');
    const group = btn.closest('.show-group');
    const id = row.dataset.id;
    // Marquer un épisode marque aussi les précédents (bulk).
    const rows = $$('.episode', group);
    const upto = rows.slice(0, rows.indexOf(row) + 1);
    upto.forEach((r) => r.classList.add('seen', 'leaving'));

    await Api.post('episodes/watched', { id, bulk: true });
    const count = $('.count', group);
    count.textContent = Math.max(0, Number(count.textContent) - upto.length);

    if (App.options.askRating) {
      const rate = document.createElement('div');
      rate.className = 'rate-line inline';
      rate.innerHTML = String(html`<span>${t('rate')}</span>${rater(id)}<button class="link" data-action="rate-skip">${t('skip')}</button>`);
      row.after(rate);
    }
    setTimeout(() => upto.forEach((r) => r.remove()), 350);
    Badge.refresh();
    if (!App.options.askRating) setTimeout(() => App.show(), 400);
  },

  async rate(btn) {
    const box = btn.closest('.rater');
    const note = Number(btn.dataset.note);
    $$('button', box).forEach((b) => b.classList.toggle('on', Number(b.dataset.note) <= note));
    await Api.post('episodes/note', { id: box.dataset.id, note });
    toast('★'.repeat(note));
    const line = btn.closest('.rate-line.inline');
    if (line) { line.remove(); App.show(); }
  },

  'rate-skip'(btn) {
    btn.closest('.rate-line').remove();
    App.show();
  },

  async 'toggle-watch'(btn) {
    const row = btn.closest('.episode');
    const seen = row.classList.contains('seen');
    row.classList.toggle('seen', !seen);
    if (seen) await Api.del('episodes/watched', { id: row.dataset.id });
    else await Api.post('episodes/watched', { id: row.dataset.id, bulk: false });
    Badge.refresh();
  },

  async 'episode-watch'(btn) {
    const seen = btn.dataset.seen === '1';
    btn.disabled = true;
    if (seen) await Api.del('episodes/watched', { id: btn.dataset.id });
    else await Api.post('episodes/watched', { id: btn.dataset.id, bulk: true });
    Badge.refresh();
    App.show();
  },

  async download(btn) {
    const id = btn.closest('.episode').dataset.id;
    const on = btn.classList.toggle('on');
    if (on) await Api.post('episodes/downloaded', { id });
    else await Api.del('episodes/downloaded', { id });
    Badge.refresh();
  },

  async 'episode-download'(btn) {
    const on = btn.dataset.downloaded === '1';
    if (on) await Api.del('episodes/downloaded', { id: btn.dataset.id });
    else await Api.post('episodes/downloaded', { id: btn.dataset.id });
    App.show();
  },

  async copy(btn) {
    await navigator.clipboard.writeText(btn.dataset.text);
    toast(t('copied'));
  },

  async favorite(btn) {
    const id = btn.closest('.show-group').dataset.show;
    if (App.prefs.favorites[id]) delete App.prefs.favorites[id];
    else App.prefs.favorites[id] = true;
    await App.savePrefs();
    App.show();
  },

  async marker(btn) {
    const id = btn.closest('.show-group').dataset.show;
    const next = MARKERS[(MARKERS.indexOf(App.prefs.markers[id] || '') + 1) % MARKERS.length];
    if (next) App.prefs.markers[id] = next;
    else delete App.prefs.markers[id];
    btn.className = `count marker-${next}`;
    await App.savePrefs();
  },

  async collapse(btn) {
    const group = btn.closest('.show-group');
    const id = group.dataset.show;
    const closed = group.classList.toggle('collapsed');
    if (closed) App.prefs.collapsed[id] = true;
    else delete App.prefs.collapsed[id];
    await App.savePrefs();
  },

  async 'show-add'(btn) {
    btn.disabled = true;
    await Api.post('shows/show', { id: btn.dataset.id });
    await Store.remove('cache');
    Badge.refresh();
    App.show();
  },

  async 'show-remove'(btn) {
    if (!confirm(t('confirm_remove_show', { title: btn.dataset.title }))) return;
    btn.disabled = true;
    await Api.del('shows/show', { id: btn.dataset.id });
    await Store.remove('cache');
    Badge.refresh();
    App.show();
  },

  async 'show-archive'(btn) {
    btn.disabled = true;
    if (btn.dataset.archived === '1') await Api.del('shows/archive', { id: btn.dataset.id });
    else await Api.post('shows/archive', { id: btn.dataset.id });
    await Store.remove('cache');
    Badge.refresh();
    App.show();
  },

  async friend(btn) {
    btn.disabled = true;
    if (btn.dataset.friend === '1') await Api.del('friends/friend', { id: btn.dataset.id });
    else await Api.post('friends/friend', { id: btn.dataset.id });
    App.show();
  },

  options() { chrome.runtime.openOptionsPage(); },
  logout() { App.logout(); },
};

// ----------------------------------------------------------------------
// Reprise des données des versions 1.x (ChromeSeries)
// ----------------------------------------------------------------------
// 1.2.4 (MV2) : localStorage du popup, valeurs JSON en chaînes.
// 1.2.5 (MV3, Kaspou) : mêmes clés dans chrome.storage.local, valeurs JSON.
// Favoris, repères et séries repliées y sont indexés par slug de série : on les
// garde dans `legacyPrefs` et on les convertit en ids au premier affichage.
async function migrateLegacyData() {
  if (await Store.get('migrated')) return;

  const all = await chrome.storage.local.get(null);
  const read = (key) => {
    if (all[key] !== undefined) return all[key];
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  };

  const oldSession = read('session');
  const legacy = { favorites: {}, markers: {}, collapsed: {} };
  if (oldSession && oldSession.login) {
    const shows = read(`member.${oldSession.login}.shows`) || {};
    for (const [slug, s] of Object.entries(shows)) {
      if (s && s.favorite) legacy.favorites[slug] = true;
      if (s && s.hidden) legacy.collapsed[slug] = true;
    }
  }
  Object.assign(legacy.markers, read('show_markers') || {});

  const oldOptions = read('options') || {};
  const keep = { session: null, options: {}, legacyPrefs: legacy, migrated: true };
  if (oldSession && oldSession.token) keep.session = { token: oldSession.token, login: oldSession.login };
  if (oldOptions.nbr_episodes_per_serie) keep.options.episodesPerShow = Math.min(10, Number(oldOptions.nbr_episodes_per_serie) || 3);
  if (oldOptions.enable_ratings === false) keep.options.askRating = false;

  await chrome.storage.local.clear();
  if (!keep.session) delete keep.session;
  await chrome.storage.local.set(keep);
  try { localStorage.clear(); } catch (e) { /* rien */ }
}

function adoptLegacyPrefs(shows) {
  Store.get('legacyPrefs').then(async (legacy) => {
    if (!legacy) return;
    let changed = false;
    for (const s of shows) {
      const slug = showSlug(s);
      if (!slug) continue;
      for (const k of ['favorites', 'markers', 'collapsed']) {
        if (legacy[k] && legacy[k][slug] !== undefined) {
          App.prefs[k][s.id] = legacy[k][slug];
          delete legacy[k][slug];
          changed = true;
        }
      }
    }
    if (changed) {
      await App.savePrefs();
      await Store.set('legacyPrefs', legacy);
      App.show();
    }
  });
}

App.init();
