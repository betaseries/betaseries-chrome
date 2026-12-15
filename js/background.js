// Service worker : rafraîchit le badge périodiquement.
importScripts('api.js', 'store.js', 'badge.js');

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
