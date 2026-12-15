// Badge de l'icône : nombre d'épisodes à voir (ou non récupérés).
// Utilisé par le service worker et, après une action, par le popup.

const Badge = {
  async refresh() {
    const session = await Store.get('session');
    if (!session || !session.token) {
      return this.render('?', '#9aa5b1');
    }

    const options = await Store.options();
    if (options.badge === 'none') {
      return this.render('', '#4e9fe1');
    }

    Api.token = session.token;
    try {
      const data = await Api.get('episodes/list', {
        limit: options.badge === 'not_downloaded' ? 100 : 1,
        specials: options.showSpecials,
      });
      let count = 0;
      for (const show of data.shows || []) {
        if (options.badge === 'not_downloaded') {
          count += (show.unseen || []).filter((e) => !(e.user && e.user.downloaded)).length;
        } else {
          count += show.remaining || 0;
        }
      }
      await Store.putCache('badge', count);
      return this.render(count ? String(count) : '', '#4e9fe1');
    } catch (e) {
      if (e.unauthorized) {
        await Store.remove('session');
        return this.render('?', '#9aa5b1');
      }
      // Hors ligne : garder la dernière valeur connue.
    }
  },

  render(text, color) {
    chrome.action.setBadgeBackgroundColor({ color });
    if (chrome.action.setBadgeTextColor) chrome.action.setBadgeTextColor({ color: '#ffffff' });
    return chrome.action.setBadgeText({ text });
  },
};
