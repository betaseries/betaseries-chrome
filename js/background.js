// Service Worker compatible avec Manifest V3
// Import des modules nécessaires (chemins relatifs à js/background.js)
importScripts('functions.js', 'database.js', 'badge.js', '../lib/date.js');

// Configuration de l'API
var API_CONFIG = {
	url_api: "https://api.betaseries.com",
	site_url: "https://www.betaseries.com",
	key: "6db16a6ffab9"
};

function apiToken() {
	var session = DB.get('session', null);
	return session && session.token ? '&token=' + session.token : '';
}

// Fonction pour faire des requêtes fetch
function apiRequest(category, params) {
	var url = API_CONFIG.url_api + category + '.json';
	var data = 'key=' + API_CONFIG.key + (params || '') + apiToken();

	return fetch(url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/x-www-form-urlencoded'
		},
		body: data
	}).then(function(response) {
		if (!response.ok) {
			throw new Error('HTTP error! status: ' + response.status);
		}
		return response.json();
	});
}

function refreshBadge() {
	try {
		Badge.display();
	} catch (e) {
		console.error('Badge display failed:', e);
	}
}

// Fonction pour rechercher les notifications
function searchNotifications() {
	var session = DB.get('session', null);
	if (!session || !session.login) {
		return Promise.resolve();
	}

	var login = session.login;

	return apiRequest('/members/notifications', '').then(function(data) {
		var root = data && data.root;
		if (!root || !root.notifications) {
			refreshBadge();
			return;
		}

		var old_notifs = DB.get('member.' + login + '.notifs', []);
		var new_notifs = Fx.formatNotifications(root.notifications);
		var n = Fx.concatNotifications(old_notifs, new_notifs);
		DB.set('member.' + login + '.notifs', Fx.sortNotifications(n));
		Badge.set('new_notifications', Fx.checkNotifications());
	}).catch(function(error) {
		console.error('searchNotifications failed:', error);
		refreshBadge();
	});
}

// Fonction pour rechercher les épisodes
function searchEpisodes() {
	return apiRequest('/members/episodes/all', '').then(function(data) {
		var root = data && data.root;
		if (!root || !Array.isArray(root.episodes)) {
			refreshBadge();
			return;
		}

		var episodes = root.episodes;
		var time = Math.floor(new Date().getTime() / 1000);
		var today = date('Y.m.d');
		var last_checked = DB.get('new_episodes_checked', null);
		DB.set('new_episodes_checked', today);

		var total_episodes = 0;
		var downloaded_episodes = 0;
		var new_episodes = 0;
		var first_check = !last_checked || last_checked < today;

		for (var i = 0; i < episodes.length; i++) {
			var episode = episodes[i];
			if (first_check && (time - episode.date < 2 * 24 * 3600)) {
				new_episodes++;
			}
			if (episode.downloaded !== "1") {
				downloaded_episodes++;
			}
			total_episodes++;
		}

		Badge.set('total_episodes', total_episodes);
		Badge.set('downloaded_episodes', downloaded_episodes);
		if (first_check) {
			Badge.set('new_episodes', new_episodes);
		}
	}).catch(function(error) {
		console.error('searchEpisodes failed:', error);
		refreshBadge();
	});
}

// Écouteur d'alarmes
chrome.alarms.onAlarm.addListener(function(alarm) {
	DB.ready().then(function() {
		if (!Fx.logged()) {
			return null;
		}

		if (alarm.name === 'search_episodes') {
			var last_checked = DB.get('new_episodes_checked', null);
			if (!last_checked || last_checked < date('Y.m.d')) {
				return searchEpisodes();
			}
		}

		if (alarm.name === 'search_notifications') {
			var options = DB.get('options', {}) || {};
			if (options.period_search_notifications > 0) {
				return searchNotifications();
			}
		}

		return null;
	}).catch(function(error) {
		console.error('Alarm handler failed:', error);
	});
});

// Créer les alarmes manquantes à chaque démarrage du service worker.
// `chrome.alarms.get` évite de réinitialiser un compte à rebours déjà actif.
Fx.ensureAlarm('search_episodes', function() {
	Fx.search_episodes();
});

DB.ready().then(function() {
	Fx.ensureAlarm('search_notifications', function() {
		Fx.search_notifications();
	});
}).catch(function(error) {
	console.error('DB init failed:', error);
});

chrome.runtime.onStartup.addListener(function() {
	DB.ready().then(function() {
		Fx.ensureAlarm('search_episodes', function() {
			Fx.search_episodes();
		});
		Fx.ensureAlarm('search_notifications', function() {
			Fx.search_notifications();
		});
	});
});

self.addEventListener('install', function() {
	console.log('Service Worker installed');
});

self.addEventListener('activate', function() {
	console.log('Service Worker activated');
});
