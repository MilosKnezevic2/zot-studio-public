// a21: the window controls (minimize, maximize, close) are drawn by Windows in one flat colour, the --bg of the theme
// (themes.js swatch[0], sent through win:theme). The header under them must show exactly that colour in every theme,
// without a gradient, or the controls look like a separate block. One reload per theme (the theme is read at start).
// ---
(async () => {
  await T.until(() => T.q('.hdr'), 15000);
  localStorage.removeItem('a21.counts');
  localStorage.setItem('zs.themeId', 'graphite');
  return 'theme set';
})()
// ---
'reload'
// ---
(async () => {
  T.check = (id, hex) => {
    const el = document.elementFromPoint(innerWidth - 70, 20), hdr = el && el.closest('.hdr'), cs = hdr ? getComputedStyle(hdr) : null;
    const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
    return T.ok(id + ': under the window controls is the header, flat, in the controls colour ' + hex, !!hdr && cs.backgroundImage === 'none' && cs.backgroundColor === rgb, 'el=' + (el && el.className) + ' bg=' + (cs && cs.backgroundColor) + ' img=' + (cs && cs.backgroundImage.slice(0, 60)));
  };
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(300);
  const out = [];
  T.want = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase();
  out.push(T.ok('graphite: the theme is on', localStorage.getItem('zs.themeId') === 'graphite' && document.documentElement.dataset.skin === 'graphite'));
  await T.sleep(200);
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  out.push(T.ok(ov.color + ' was sent to the window controls', String(ov.color).toLowerCase() === T.want, JSON.stringify(ov)));
  out.push(T.check('graphite', '#070a16'));
  localStorage.setItem('zs.themeId', 'midnight');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  T.check = (id, hex) => {
    const el = document.elementFromPoint(innerWidth - 70, 20), hdr = el && el.closest('.hdr'), cs = hdr ? getComputedStyle(hdr) : null;
    const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
    return T.ok(id + ': under the window controls is the header, flat, in the controls colour ' + hex, !!hdr && cs.backgroundImage === 'none' && cs.backgroundColor === rgb, 'el=' + (el && el.className) + ' bg=' + (cs && cs.backgroundColor) + ' img=' + (cs && cs.backgroundImage.slice(0, 60)));
  };
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(300);
  const out = [];
  T.want = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase();
  out.push(T.ok('midnight: the theme is on', localStorage.getItem('zs.themeId') === 'midnight' && document.documentElement.dataset.skin === 'midnight'));
  await T.sleep(200);
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  out.push(T.ok(ov.color + ' was sent to the window controls', String(ov.color).toLowerCase() === T.want, JSON.stringify(ov)));
  out.push(T.check('midnight', '#0a0d14'));
  localStorage.setItem('zs.themeId', 'ember');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  T.check = (id, hex) => {
    const el = document.elementFromPoint(innerWidth - 70, 20), hdr = el && el.closest('.hdr'), cs = hdr ? getComputedStyle(hdr) : null;
    const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
    return T.ok(id + ': under the window controls is the header, flat, in the controls colour ' + hex, !!hdr && cs.backgroundImage === 'none' && cs.backgroundColor === rgb, 'el=' + (el && el.className) + ' bg=' + (cs && cs.backgroundColor) + ' img=' + (cs && cs.backgroundImage.slice(0, 60)));
  };
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(300);
  const out = [];
  T.want = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase();
  out.push(T.ok('ember: the theme is on', localStorage.getItem('zs.themeId') === 'ember' && document.documentElement.dataset.skin === 'ember'));
  await T.sleep(200);
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  out.push(T.ok(ov.color + ' was sent to the window controls', String(ov.color).toLowerCase() === T.want, JSON.stringify(ov)));
  out.push(T.check('ember', '#100d0b'));
  localStorage.setItem('zs.themeId', 'aurora');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  T.check = (id, hex) => {
    const el = document.elementFromPoint(innerWidth - 70, 20), hdr = el && el.closest('.hdr'), cs = hdr ? getComputedStyle(hdr) : null;
    const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
    return T.ok(id + ': under the window controls is the header, flat, in the controls colour ' + hex, !!hdr && cs.backgroundImage === 'none' && cs.backgroundColor === rgb, 'el=' + (el && el.className) + ' bg=' + (cs && cs.backgroundColor) + ' img=' + (cs && cs.backgroundImage.slice(0, 60)));
  };
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(300);
  const out = [];
  T.want = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase();
  out.push(T.ok('aurora: the theme is on', localStorage.getItem('zs.themeId') === 'aurora' && document.documentElement.dataset.skin === 'aurora'));
  await T.sleep(200);
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  out.push(T.ok(ov.color + ' was sent to the window controls', String(ov.color).toLowerCase() === T.want, JSON.stringify(ov)));
  out.push(T.check('aurora', '#0c0b13'));
  localStorage.setItem('zs.themeId', 'deepsea');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  T.check = (id, hex) => {
    const el = document.elementFromPoint(innerWidth - 70, 20), hdr = el && el.closest('.hdr'), cs = hdr ? getComputedStyle(hdr) : null;
    const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
    return T.ok(id + ': under the window controls is the header, flat, in the controls colour ' + hex, !!hdr && cs.backgroundImage === 'none' && cs.backgroundColor === rgb, 'el=' + (el && el.className) + ' bg=' + (cs && cs.backgroundColor) + ' img=' + (cs && cs.backgroundImage.slice(0, 60)));
  };
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(300);
  const out = [];
  T.want = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase();
  out.push(T.ok('deepsea: the theme is on', localStorage.getItem('zs.themeId') === 'deepsea' && document.documentElement.dataset.skin === 'deepsea'));
  await T.sleep(200);
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  out.push(T.ok(ov.color + ' was sent to the window controls', String(ov.color).toLowerCase() === T.want, JSON.stringify(ov)));
  out.push(T.check('deepsea', '#081012'));
  localStorage.setItem('zs.themeId', 'mono');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  T.check = (id, hex) => {
    const el = document.elementFromPoint(innerWidth - 70, 20), hdr = el && el.closest('.hdr'), cs = hdr ? getComputedStyle(hdr) : null;
    const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
    return T.ok(id + ': under the window controls is the header, flat, in the controls colour ' + hex, !!hdr && cs.backgroundImage === 'none' && cs.backgroundColor === rgb, 'el=' + (el && el.className) + ' bg=' + (cs && cs.backgroundColor) + ' img=' + (cs && cs.backgroundImage.slice(0, 60)));
  };
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(300);
  const out = [];
  T.want = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase();
  out.push(T.ok('mono: the theme is on', localStorage.getItem('zs.themeId') === 'mono' && document.documentElement.dataset.skin === 'mono'));
  await T.sleep(200);
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  out.push(T.ok(ov.color + ' was sent to the window controls', String(ov.color).toLowerCase() === T.want, JSON.stringify(ov)));
  out.push(T.check('mono', '#0c0c0c'));
  localStorage.setItem('zs.themeId', 'paper');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  T.check = (id, hex) => {
    const el = document.elementFromPoint(innerWidth - 70, 20), hdr = el && el.closest('.hdr'), cs = hdr ? getComputedStyle(hdr) : null;
    const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
    return T.ok(id + ': under the window controls is the header, flat, in the controls colour ' + hex, !!hdr && cs.backgroundImage === 'none' && cs.backgroundColor === rgb, 'el=' + (el && el.className) + ' bg=' + (cs && cs.backgroundColor) + ' img=' + (cs && cs.backgroundImage.slice(0, 60)));
  };
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(300);
  const out = [];
  T.want = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase();
  out.push(T.ok('paper: the theme is on', localStorage.getItem('zs.themeId') === 'paper' && document.documentElement.dataset.skin === 'paper'));
  await T.sleep(200);
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  out.push(T.ok(ov.color + ' was sent to the window controls', String(ov.color).toLowerCase() === T.want, JSON.stringify(ov)));
  out.push(T.check('paper', '#f5f7fc'));
  localStorage.setItem('zs.themeId', 'sky');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  T.check = (id, hex) => {
    const el = document.elementFromPoint(innerWidth - 70, 20), hdr = el && el.closest('.hdr'), cs = hdr ? getComputedStyle(hdr) : null;
    const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
    return T.ok(id + ': under the window controls is the header, flat, in the controls colour ' + hex, !!hdr && cs.backgroundImage === 'none' && cs.backgroundColor === rgb, 'el=' + (el && el.className) + ' bg=' + (cs && cs.backgroundColor) + ' img=' + (cs && cs.backgroundImage.slice(0, 60)));
  };
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(300);
  const out = [];
  T.want = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase();
  out.push(T.ok('sky: the theme is on', localStorage.getItem('zs.themeId') === 'sky' && document.documentElement.dataset.skin === 'sky'));
  await T.sleep(200);
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  out.push(T.ok(ov.color + ' was sent to the window controls', String(ov.color).toLowerCase() === T.want, JSON.stringify(ov)));
  out.push(T.check('sky', '#f4f7fb'));
  localStorage.setItem('zs.themeId', 'sand');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  T.check = (id, hex) => {
    const el = document.elementFromPoint(innerWidth - 70, 20), hdr = el && el.closest('.hdr'), cs = hdr ? getComputedStyle(hdr) : null;
    const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
    return T.ok(id + ': under the window controls is the header, flat, in the controls colour ' + hex, !!hdr && cs.backgroundImage === 'none' && cs.backgroundColor === rgb, 'el=' + (el && el.className) + ' bg=' + (cs && cs.backgroundColor) + ' img=' + (cs && cs.backgroundImage.slice(0, 60)));
  };
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(300);
  const out = [];
  T.want = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase();
  out.push(T.ok('sand: the theme is on', localStorage.getItem('zs.themeId') === 'sand' && document.documentElement.dataset.skin === 'sand'));
  await T.sleep(200);
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  out.push(T.ok(ov.color + ' was sent to the window controls', String(ov.color).toLowerCase() === T.want, JSON.stringify(ov)));
  out.push(T.check('sand', '#f6f2ea'));
  out.push(T.health('last theme'));
  localStorage.setItem('zs.themeId', 'graphite');
  return out.join('\n') + '\n' + T.sum();
})()
