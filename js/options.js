// Page d'options : chaque modification est enregistrée immédiatement.
(async () => {
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });

  const fill = (name, values, label) => {
    const select = document.querySelector(`[name=${name}]`);
    for (const v of values) select.add(new Option(label(v), v));
  };
  fill('refreshMinutes', [15, 30, 60, 120, 240], (n) => t('opt_minutes', { n }));
  fill('episodesPerShow', [1, 2, 3, 5, 10], String);

  const options = await Store.options();
  const status = document.getElementById('status');
  for (const el of document.querySelectorAll('[name]')) {
    if (el.type === 'checkbox') el.checked = !!options[el.name];
    else el.value = String(options[el.name]);

    el.addEventListener('change', async () => {
      const current = await Store.options();
      current[el.name] = el.type === 'checkbox' ? el.checked : el.hasAttribute('data-number') ? Number(el.value) : el.value;
      await Store.set('options', current);
      await Store.remove('cache');
      status.textContent = t('opt_saved');
      setTimeout(() => { status.textContent = ''; }, 1500);
    });
  }

  const session = await Store.get('session');
  document.getElementById('account').textContent = session && session.login
    ? t('opt_logged_as', { login: session.login })
    : t('opt_not_logged');
  document.getElementById('version').textContent = `v${chrome.runtime.getManifest().version}`;

  document.getElementById('clear-cache').addEventListener('click', async () => {
    await Store.remove('cache');
    status.textContent = t('opt_cache_cleared');
  });
})();
