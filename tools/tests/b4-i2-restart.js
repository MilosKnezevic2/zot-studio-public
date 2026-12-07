// b4-i2: runs on the profile left by b4-i-look (b4-bg.bat b4-i2-restart - b4-i-look): the theme survives an app restart.
// ---
(async () => {
  await B.boot();
  const out = [];
  out.push(T.ok('profile of the previous run', /app-b4-i-look/.test(B.profile), B.profile));
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  out.push(T.ok('after a full restart the app starts in the chosen theme (Ember)', localStorage.getItem('zs.themeId') === 'ember' && css('--accent') === '#ff8a4c' && css('--bg') === '#100d0b' && document.documentElement.dataset.theme === 'dark', `${localStorage.getItem('zs.themeId')} ${css('--accent')} ${css('--bg')}`));
  out.push(T.ok('sidebar and chat are painted in it', getComputedStyle(T.q('.side')).backgroundColor !== 'rgba(0, 0, 0, 0)' && getComputedStyle(document.body).color !== ''));
  await B.open('Appearance');
  out.push(T.ok('Settings marks Ember as current', T.q('.zs-win .theme.on .theme-n').textContent.trim() === 'Ember'));
  const st = await B.json(B.state);
  out.push('   where the theme is stored: the window\'s own storage (zs.themeId); in studio-state.json: ' + (JSON.stringify(st).includes('ember') ? 'yes' : 'no'));
  await B.close();
  out.push(T.health('restart'));
  return B.out([...out, T.sum()]);
})()
