// Client minimal de l'API BetaSeries v3, partagé entre le popup, la page
// d'options et le service worker.

const API_URL = 'https://api.betaseries.com';
const API_KEY = '6db16a6ffab9';
const SITE_URL = 'https://www.betaseries.com';

class ApiError extends Error {
  constructor(message, code, status) {
    super(message);
    this.code = code;
    this.status = status;
  }

  // Jeton expiré ou révoqué : le membre doit se reconnecter.
  get unauthorized() {
    return this.status === 401 || this.code === 2001;
  }
}

const Api = {
  token: null,

  async request(method, path, params = {}) {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) query.set(k, typeof v === 'boolean' ? (v ? 'true' : 'false') : String(v));
    }

    const headers = {
      'X-BetaSeries-Key': API_KEY,
      'X-BetaSeries-Version': '3.0',
      Accept: 'application/json',
    };
    if (this.token) headers['X-BetaSeries-Token'] = this.token;

    let url = `${API_URL}/${path}`;
    let body;
    if (method === 'GET' || method === 'DELETE') {
      const qs = query.toString();
      if (qs) url += `?${qs}`;
    } else {
      body = query.toString();
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    }

    let res;
    try {
      res = await fetch(url, { method, headers, body });
    } catch (e) {
      throw new ApiError('network', 0, 0);
    }

    let data = null;
    try {
      data = await res.json();
    } catch (e) {
      // Réponse vide ou non JSON.
    }

    const err = data && Array.isArray(data.errors) && data.errors[0];
    if (!res.ok || err) {
      throw new ApiError(err ? err.text : `HTTP ${res.status}`, err ? err.code : 0, res.status);
    }
    return data;
  },

  get(path, params) { return this.request('GET', path, params); },
  post(path, params) { return this.request('POST', path, params); },
  del(path, params) { return this.request('DELETE', path, params); },
};
