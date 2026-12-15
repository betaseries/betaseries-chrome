// Stockage partagé entre le popup, la page d'options et le service worker.
// L'API reste SYNCHRONE : `_data` (miroir en mémoire) fait foi, les écritures
// sont propagées vers chrome.storage.local par micro-tâche et répercutées dans
// les autres contextes via chrome.storage.onChanged.
//
// `DB.ready()` doit être résolu avant le premier accès (voir popup.js,
// options.js et background.js).

var DB;

DB = {
	_data: Object.create(null),
	_pendingSet: null,
	_pendingRemove: null,
	_scheduled: false,
	_ready: null,
	_useLocal: false,

	_hasStorage: function() {
		return typeof chrome !== 'undefined' && !!chrome.storage && !!chrome.storage.local;
	},

	// ------------------------------------------------------------------
	// Cycle de vie
	// ------------------------------------------------------------------
	ready: function() {
		if (!this._ready) {
			this._ready = this._load();
		}
		return this._ready;
	},

	_load: function() {
		var self = this;

		if (!self._hasStorage()) {
			self._useLocal = typeof localStorage !== 'undefined';
			self._hydrateFromLocalStorage();
			self._schedule();
			return Promise.resolve(self);
		}

		return new Promise(function(resolve) {
			chrome.storage.local.get(null, function(items) {
				var data = Object.create(null);
				var key;

				if (!(chrome.runtime && chrome.runtime.lastError)) {
					for (key in items) {
						data[key] = JSON.stringify(items[key]);
					}
				}

				if (Object.keys(data).length === 0) {
					// Premier lancement après la migration MV3 : reprendre les
					// données historiques conservées dans localStorage.
					self._hydrateFromLocalStorage();
					// `_hydrateFromLocalStorage` remplit aussi la file d'écriture
					// : sans cela la session ne serait jamais vue par le SW.
					self._schedule();
				} else {
					self._data = data;
				}

				// Jamais initialisé (popup jamais ouvert) : poser les défauts
				// pour que le service worker dispose des mêmes options.
				if (!self.get('options') && typeof Fx !== 'undefined') {
					self.init();
				}

				resolve(self);
			});
		});
	},

	_hydrateFromLocalStorage: function() {
		if (typeof localStorage === 'undefined') {
			return;
		}
		try {
			for (var i = 0; i < localStorage.length; i++) {
				var key = localStorage.key(i);
				var raw = key ? localStorage.getItem(key) : null;
				if (raw == null || (key in this._data)) {
					continue;
				}

				this._data[key] = raw;

				// Répliquer dans la file d'écriture pour que la valeur soit
				// propagée vers chrome.storage.local.
				var value;
				try {
					value = JSON.parse(raw);
				} catch (e) {
					value = undefined;
				}
				if (value !== undefined) {
					if (!this._pendingSet) {
						this._pendingSet = {};
					}
					this._pendingSet[key] = value;
				}
			}
		} catch (e) {
			// localStorage indisponible : on reste en mémoire seule.
		}
	},

	// ------------------------------------------------------------------
	// API publique (synchrone)
	// ------------------------------------------------------------------
	init: function() {
		var badge, options, version;

		badge = {};
		options = {
			nbr_episodes_per_serie: 5,
			badge_notification_type: 'watched',
			dl_srt_language: 'VF',
			display_global: false,
			enable_ratings: false,
			max_height: 200,
			display_mean_note: true,
			display_copy_episode: false,
			period_search_notifications: 0,
			mark_notifs_episode_as_seen: true,
			menu_order: [
				{
					name: 'MemberTimeline',
					img_path: '../img/timeline.png',
					visible: true
				}, {
					name: 'MemberPlanning',
					img_path: '../img/planning.png',
					visible: true
				}, {
					name: 'MyEpisodes',
					img_path: '../img/episodes.png',
					visible: true
				}, {
					name: 'MemberShows',
					img_path: '../img/episodes.png',
					visible: true
				}, {
					name: 'Member',
					img_path: '../img/infos.png',
					img_style: 'margin-right: 9px;',
					visible: true
				}, {
					name: 'MemberNotifications',
					img_path: '../img/notifications2.png',
					visible: true
				}, {
					name: 'Search',
					img_path: '../img/search.png',
					visible: true
				}, {
					name: 'Options',
					img_path: '../img/options.png',
					visible: true
				}, {
					name: 'Logout',
					img_path: '../img/close.png',
					visible: true
				}
			]
		};
		this.set('badge', badge, true);
		this.set('historic', [], false);
		this.set('options', options, true);
		this.set('views', {}, true);
		Fx.verifyOptions(options);
		version = this.get('version', null);
		if (version === null) {
			return this.set('version', Fx.getVersion(), true);
		}
	},

	get: function(field, defaultValue) {
		var raw = this._data[field];
		if (raw != null && raw !== 'undefined') {
			try {
				return JSON.parse(raw);
			} catch (e) {
				return defaultValue;
			}
		}
		return defaultValue;
	},

	getAll: function() {
		return this._data;
	},

	set: function(field, value, init) {
		if (init && this._data[field]) {
			return;
		}

		var raw = JSON.stringify(value);
		if (raw === undefined) {
			// Comportement historique de localStorage : stocker la chaîne
			// "undefined" et renvoyer la valeur par défaut à la lecture.
			this._data[field] = 'undefined';
			return;
		}

		this._data[field] = raw;

		if (!this._pendingSet) {
			this._pendingSet = {};
		}
		if (this._pendingRemove) {
			delete this._pendingRemove[field];
		}
		this._pendingSet[field] = value;
		this._schedule();
	},

	size: function(key) {
		if (key != null) {
			return Math.floor(JSON.stringify(this._data[key]).length);
		}
		return Math.floor(JSON.stringify(this._data).length);
	},

	remove: function(field) {
		delete this._data[field];

		if (!this._pendingRemove) {
			this._pendingRemove = [];
		}
		if (this._pendingSet) {
			delete this._pendingSet[field];
		}
		if (this._pendingRemove.indexOf(field) < 0) {
			this._pendingRemove.push(field);
		}
		this._schedule();
	},

	removeAll: function() {
		var keys = Object.keys(this._data);

		this._data = Object.create(null);
		this._pendingSet = null;
		this._pendingRemove = keys;
		this._schedule();
	},

	restart: function() {
		this.removeAll();
		return this.init();
	},

	// ------------------------------------------------------------------
	// Persistance
	// ------------------------------------------------------------------
	_schedule: function() {
		if (this._scheduled) {
			return;
		}
		this._scheduled = true;

		var self = this;
		// Micro-tâche : toutes les écritures d'un même tour sont regroupées
		// en un seul appel, et l'appel est émis avant que la tâche courante
		// se termine (aucun risque de perte si le service worker s'arrête).
		Promise.resolve().then(function() {
			self._scheduled = false;
			self._flush();
		});
	},

	_flush: function() {
		var toSet = this._pendingSet;
		var toRemove = this._pendingRemove;

		this._pendingSet = null;
		this._pendingRemove = null;

		var hasRemove = toRemove && toRemove.length > 0;
		var hasSet = toSet && Object.keys(toSet).length > 0;

		if (!hasRemove && !hasSet) {
			return;
		}

		if (!this._hasStorage()) {
			if (this._useLocal && typeof localStorage !== 'undefined') {
				try {
					var i;
					if (hasRemove) {
						for (i = 0; i < toRemove.length; i++) {
							localStorage.removeItem(toRemove[i]);
						}
					}
					if (hasSet) {
						for (var key in toSet) {
							localStorage[key] = JSON.stringify(toSet[key]);
						}
					}
				} catch (e) {
					// localStorage indisponible : les données restent en mémoire.
				}
			}
			return;
		}

		if (hasRemove) {
			chrome.storage.local.remove(toRemove, function() {
				return chrome.runtime && chrome.runtime.lastError;
			});
		}
		if (hasSet) {
			chrome.storage.local.set(toSet, function() {
				return chrome.runtime && chrome.runtime.lastError;
			});
		}
	}
};

// Répercuter les écritures des autres contextes (popup <-> service worker).
if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
	chrome.storage.onChanged.addListener(function(changes, area) {
		if (area !== 'local') {
			return;
		}
		for (var key in changes) {
			if (changes[key].newValue === undefined) {
				delete DB._data[key];
			} else {
				DB._data[key] = JSON.stringify(changes[key].newValue);
			}
		}
	});
}
