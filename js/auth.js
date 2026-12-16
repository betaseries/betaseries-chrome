// Connexion OAuth 2 via betaseries.com (flux /authorize puis oauth/access_token).
//
// Le membre s'identifie sur le site, dans une fenêtre ouverte par
// chrome.identity.launchWebAuthFlow : l'extension ne voit jamais son mot de
// passe. Le site redirige vers https://<id-extension>.chromiumapp.org/?code=…,
// adresse que Chrome intercepte pour rendre le code à l'extension.
//
// Le flux tourne dans le service worker : le popup se ferme dès que la fenêtre
// de connexion prend le focus, ce qui interromprait une connexion lancée depuis
// le popup.

const Auth = {
  async login() {
    const redirectUri = chrome.identity.getRedirectURL();
    const state = crypto.randomUUID();
    const url = `${SITE_URL}/authorize?${new URLSearchParams({ client_id: API_KEY, redirect_uri: redirectUri, state })}`;

    let result;
    try {
      result = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
    } catch (e) {
      // Fenêtre fermée par le membre.
      throw new Error('cancelled');
    }

    const params = new URL(result).searchParams;
    if (params.get('error')) throw new Error(params.get('error') === 'access_denied' ? 'denied' : 'failed');
    if (params.get('state') !== state || !params.get('code')) throw new Error('failed');

    const data = await Api.post('oauth/access_token', {
      client_id: API_KEY,
      redirect_uri: redirectUri,
      code: params.get('code'),
    });
    if (!data || !data.access_token) throw new Error('failed');

    Api.token = data.access_token;
    const { member } = await Api.get('members/infos', { summary: true });
    const session = { token: data.access_token, id: member.id, login: member.login, avatar: member.avatar };
    await Store.set('session', session);
    return session;
  },
};
