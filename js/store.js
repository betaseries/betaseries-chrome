// Stockage : chrome.storage.local, partagé entre le popup et le service worker.
//
// Clés :
//   session  { token, id, login, avatar }
//   options  voir DEFAULT_OPTIONS
//   prefs    { favorites: {showId: true}, markers: {showId: 'red'|'green'|'blue'},
//              collapsed: {showId: true} }
//   cache    { <clé de vue>: données de la dernière réponse } (affichage instantané)

const DEFAULT_OPTIONS = {
  badge: 'unseen',           // unseen | not_downloaded | none
  episodesPerShow: 3,        // épisodes non vus affichés par série
  askRating: true,           // proposer une note après « vu »
  showDownloaded: false,     // bouton « récupéré »
  showSpecials: false,       // épisodes spéciaux (saison 0)
  compact: false,            // liste « Mes épisodes » resserrée
  refreshMinutes: 30,        // rafraîchissement du badge
};

const Store = {
  async get(key, fallback) {
    const items = await chrome.storage.local.get(key);
    return items[key] === undefined ? fallback : items[key];
  },

  set(key, value) {
    return chrome.storage.local.set({ [key]: value });
  },

  remove(keys) {
    return chrome.storage.local.remove(keys);
  },

  async options() {
    return { ...DEFAULT_OPTIONS, ...(await this.get('options', {})) };
  },

  async prefs() {
    const p = await this.get('prefs', {});
    return { favorites: {}, markers: {}, collapsed: {}, ...p };
  },

  async cached(key) {
    const cache = await this.get('cache', {});
    return cache[key];
  },

  async putCache(key, data) {
    const cache = await this.get('cache', {});
    cache[key] = data;
    return this.set('cache', cache);
  },
};
