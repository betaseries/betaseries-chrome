// Service worker : rafraîchit le badge périodiquement et mène la connexion OAuth.
importScripts('api.js', 'store.js', 'badge.js', 'auth.js');

const ALARM = 'refresh-badge';

async function ensureAlarm() {
  const options = await Store.options();
  const existing = await chrome.alarms.get(ALARM);
  if (!existing || existing.periodInMinutes !== options.refreshMinutes) {
    await chrome.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: options.refreshMinutes });
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) Badge.refresh();
});

chrome.runtime.onInstalled.addListener(() => {
  ensureAlarm();
  Badge.refresh();
});

chrome.runtime.onStartup.addListener(() => {
  ensureAlarm();
  Badge.refresh();
});

// Options modifiées ou connexion/déconnexion : remettre l'alarme et le badge à jour.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.options) ensureAlarm();
  if (changes.options || changes.session) Badge.refresh();
});

// Connexion demandée par le popup. L'erreur éventuelle est gardée en stockage
// pour que le popup, rouvert après la fermeture de la fenêtre, puisse l'afficher.
let loggingIn = null;
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'login') return false;
  if (!loggingIn) {
    loggingIn = Store.remove('authError')
      .then(() => Auth.login())
      .then(() => ({ ok: true }))
      .catch(async (e) => {
        const error = e instanceof ApiError ? (e.message === 'network' ? 'network' : 'failed') : e.message;
        if (error !== 'cancelled') await Store.set('authError', error);
        return { ok: false, error };
      })
      .finally(() => { loggingIn = null; });
  }
  loggingIn.then(sendResponse);
  return true;
});
