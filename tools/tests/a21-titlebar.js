// a21: the window controls (minimize, maximize, close) belong to the header. Windows draws them over the page without a
// background of their own (main.cjs overlayFor), exactly as high as the header without its bottom line, so the header's
// colour and that line run on under them to the edge of the window. One reload per theme (the theme is read at start).
// At the end, in a light theme: the picture views that lie over the header keep the controls readable and their own
// close button out from under them.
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
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(500);
  const id = 'graphite', hex = '#070a16', out = [];
  const hdr = T.q('.hdr'), cs = getComputedStyle(hdr), box = hdr.getBoundingClientRect();
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  const wco = navigator.windowControlsOverlay, area = wco ? wco.getTitlebarAreaRect() : {};
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [hi, lo] = [lum(hex), lum(String(ov.symbolColor))].sort((a, b) => b - a), contrast = (hi + 0.05) / (lo + 0.05);
  const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
  const under = [2, 20, 45, 47].map(y => document.elementFromPoint(innerWidth - 70, y));
  out.push(T.ok(id + ': the theme is on', localStorage.getItem('zs.themeId') === id && document.documentElement.dataset.skin === id));
  out.push(T.ok(id + ': the window controls have no background of their own', ov.color === '#00000000', JSON.stringify(ov)));
  out.push(T.ok(id + ': they are as high as the header without its line', ov.height === hdr.clientHeight && area.height === hdr.clientHeight, 'sent=' + ov.height + ' drawn=' + area.height + ' header=' + hdr.clientHeight + '+' + (box.height - hdr.clientHeight)));
  out.push(T.ok(id + ': the header with its line lies under them, to the edge of the window', under.every(e => e === hdr) && box.top === 0 && box.right === innerWidth && box.height === hdr.clientHeight + 1 && cs.borderBottomStyle === 'solid' && cs.backgroundColor === rgb,
    'under=' + under.map(e => e && e.className) + ' right=' + box.right + '/' + innerWidth + ' height=' + box.height + ' line=' + cs.borderBottomStyle + ' bg=' + cs.backgroundColor));
  const tools = T.q('.hdr-tools').getBoundingClientRect();
  out.push(T.ok(id + ': the header buttons end just before them', area.width < innerWidth && Math.abs(area.x + area.width - tools.right - 14) <= 1, 'tools end ' + tools.right + ', controls start ' + (area.x + area.width)));
  out.push(T.ok(id + ': their symbols are readable on it', contrast >= 4.5, contrast.toFixed(1)));
  localStorage.setItem('zs.themeId', 'midnight');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(500);
  const id = 'midnight', hex = '#0a0d14', out = [];
  const hdr = T.q('.hdr'), cs = getComputedStyle(hdr), box = hdr.getBoundingClientRect();
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  const wco = navigator.windowControlsOverlay, area = wco ? wco.getTitlebarAreaRect() : {};
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [hi, lo] = [lum(hex), lum(String(ov.symbolColor))].sort((a, b) => b - a), contrast = (hi + 0.05) / (lo + 0.05);
  const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
  const under = [2, 20, 45, 47].map(y => document.elementFromPoint(innerWidth - 70, y));
  out.push(T.ok(id + ': the theme is on', localStorage.getItem('zs.themeId') === id && document.documentElement.dataset.skin === id));
  out.push(T.ok(id + ': the window controls have no background of their own', ov.color === '#00000000', JSON.stringify(ov)));
  out.push(T.ok(id + ': they are as high as the header without its line', ov.height === hdr.clientHeight && area.height === hdr.clientHeight, 'sent=' + ov.height + ' drawn=' + area.height + ' header=' + hdr.clientHeight + '+' + (box.height - hdr.clientHeight)));
  out.push(T.ok(id + ': the header with its line lies under them, to the edge of the window', under.every(e => e === hdr) && box.top === 0 && box.right === innerWidth && box.height === hdr.clientHeight + 1 && cs.borderBottomStyle === 'solid' && cs.backgroundColor === rgb,
    'under=' + under.map(e => e && e.className) + ' right=' + box.right + '/' + innerWidth + ' height=' + box.height + ' line=' + cs.borderBottomStyle + ' bg=' + cs.backgroundColor));
  const tools = T.q('.hdr-tools').getBoundingClientRect();
  out.push(T.ok(id + ': the header buttons end just before them', area.width < innerWidth && Math.abs(area.x + area.width - tools.right - 14) <= 1, 'tools end ' + tools.right + ', controls start ' + (area.x + area.width)));
  out.push(T.ok(id + ': their symbols are readable on it', contrast >= 4.5, contrast.toFixed(1)));
  localStorage.setItem('zs.themeId', 'ember');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(500);
  const id = 'ember', hex = '#100d0b', out = [];
  const hdr = T.q('.hdr'), cs = getComputedStyle(hdr), box = hdr.getBoundingClientRect();
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  const wco = navigator.windowControlsOverlay, area = wco ? wco.getTitlebarAreaRect() : {};
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [hi, lo] = [lum(hex), lum(String(ov.symbolColor))].sort((a, b) => b - a), contrast = (hi + 0.05) / (lo + 0.05);
  const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
  const under = [2, 20, 45, 47].map(y => document.elementFromPoint(innerWidth - 70, y));
  out.push(T.ok(id + ': the theme is on', localStorage.getItem('zs.themeId') === id && document.documentElement.dataset.skin === id));
  out.push(T.ok(id + ': the window controls have no background of their own', ov.color === '#00000000', JSON.stringify(ov)));
  out.push(T.ok(id + ': they are as high as the header without its line', ov.height === hdr.clientHeight && area.height === hdr.clientHeight, 'sent=' + ov.height + ' drawn=' + area.height + ' header=' + hdr.clientHeight + '+' + (box.height - hdr.clientHeight)));
  out.push(T.ok(id + ': the header with its line lies under them, to the edge of the window', under.every(e => e === hdr) && box.top === 0 && box.right === innerWidth && box.height === hdr.clientHeight + 1 && cs.borderBottomStyle === 'solid' && cs.backgroundColor === rgb,
    'under=' + under.map(e => e && e.className) + ' right=' + box.right + '/' + innerWidth + ' height=' + box.height + ' line=' + cs.borderBottomStyle + ' bg=' + cs.backgroundColor));
  const tools = T.q('.hdr-tools').getBoundingClientRect();
  out.push(T.ok(id + ': the header buttons end just before them', area.width < innerWidth && Math.abs(area.x + area.width - tools.right - 14) <= 1, 'tools end ' + tools.right + ', controls start ' + (area.x + area.width)));
  out.push(T.ok(id + ': their symbols are readable on it', contrast >= 4.5, contrast.toFixed(1)));
  localStorage.setItem('zs.themeId', 'aurora');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(500);
  const id = 'aurora', hex = '#0c0b13', out = [];
  const hdr = T.q('.hdr'), cs = getComputedStyle(hdr), box = hdr.getBoundingClientRect();
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  const wco = navigator.windowControlsOverlay, area = wco ? wco.getTitlebarAreaRect() : {};
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [hi, lo] = [lum(hex), lum(String(ov.symbolColor))].sort((a, b) => b - a), contrast = (hi + 0.05) / (lo + 0.05);
  const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
  const under = [2, 20, 45, 47].map(y => document.elementFromPoint(innerWidth - 70, y));
  out.push(T.ok(id + ': the theme is on', localStorage.getItem('zs.themeId') === id && document.documentElement.dataset.skin === id));
  out.push(T.ok(id + ': the window controls have no background of their own', ov.color === '#00000000', JSON.stringify(ov)));
  out.push(T.ok(id + ': they are as high as the header without its line', ov.height === hdr.clientHeight && area.height === hdr.clientHeight, 'sent=' + ov.height + ' drawn=' + area.height + ' header=' + hdr.clientHeight + '+' + (box.height - hdr.clientHeight)));
  out.push(T.ok(id + ': the header with its line lies under them, to the edge of the window', under.every(e => e === hdr) && box.top === 0 && box.right === innerWidth && box.height === hdr.clientHeight + 1 && cs.borderBottomStyle === 'solid' && cs.backgroundColor === rgb,
    'under=' + under.map(e => e && e.className) + ' right=' + box.right + '/' + innerWidth + ' height=' + box.height + ' line=' + cs.borderBottomStyle + ' bg=' + cs.backgroundColor));
  const tools = T.q('.hdr-tools').getBoundingClientRect();
  out.push(T.ok(id + ': the header buttons end just before them', area.width < innerWidth && Math.abs(area.x + area.width - tools.right - 14) <= 1, 'tools end ' + tools.right + ', controls start ' + (area.x + area.width)));
  out.push(T.ok(id + ': their symbols are readable on it', contrast >= 4.5, contrast.toFixed(1)));
  localStorage.setItem('zs.themeId', 'deepsea');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(500);
  const id = 'deepsea', hex = '#081012', out = [];
  const hdr = T.q('.hdr'), cs = getComputedStyle(hdr), box = hdr.getBoundingClientRect();
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  const wco = navigator.windowControlsOverlay, area = wco ? wco.getTitlebarAreaRect() : {};
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [hi, lo] = [lum(hex), lum(String(ov.symbolColor))].sort((a, b) => b - a), contrast = (hi + 0.05) / (lo + 0.05);
  const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
  const under = [2, 20, 45, 47].map(y => document.elementFromPoint(innerWidth - 70, y));
  out.push(T.ok(id + ': the theme is on', localStorage.getItem('zs.themeId') === id && document.documentElement.dataset.skin === id));
  out.push(T.ok(id + ': the window controls have no background of their own', ov.color === '#00000000', JSON.stringify(ov)));
  out.push(T.ok(id + ': they are as high as the header without its line', ov.height === hdr.clientHeight && area.height === hdr.clientHeight, 'sent=' + ov.height + ' drawn=' + area.height + ' header=' + hdr.clientHeight + '+' + (box.height - hdr.clientHeight)));
  out.push(T.ok(id + ': the header with its line lies under them, to the edge of the window', under.every(e => e === hdr) && box.top === 0 && box.right === innerWidth && box.height === hdr.clientHeight + 1 && cs.borderBottomStyle === 'solid' && cs.backgroundColor === rgb,
    'under=' + under.map(e => e && e.className) + ' right=' + box.right + '/' + innerWidth + ' height=' + box.height + ' line=' + cs.borderBottomStyle + ' bg=' + cs.backgroundColor));
  const tools = T.q('.hdr-tools').getBoundingClientRect();
  out.push(T.ok(id + ': the header buttons end just before them', area.width < innerWidth && Math.abs(area.x + area.width - tools.right - 14) <= 1, 'tools end ' + tools.right + ', controls start ' + (area.x + area.width)));
  out.push(T.ok(id + ': their symbols are readable on it', contrast >= 4.5, contrast.toFixed(1)));
  localStorage.setItem('zs.themeId', 'mono');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(500);
  const id = 'mono', hex = '#0c0c0c', out = [];
  const hdr = T.q('.hdr'), cs = getComputedStyle(hdr), box = hdr.getBoundingClientRect();
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  const wco = navigator.windowControlsOverlay, area = wco ? wco.getTitlebarAreaRect() : {};
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [hi, lo] = [lum(hex), lum(String(ov.symbolColor))].sort((a, b) => b - a), contrast = (hi + 0.05) / (lo + 0.05);
  const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
  const under = [2, 20, 45, 47].map(y => document.elementFromPoint(innerWidth - 70, y));
  out.push(T.ok(id + ': the theme is on', localStorage.getItem('zs.themeId') === id && document.documentElement.dataset.skin === id));
  out.push(T.ok(id + ': the window controls have no background of their own', ov.color === '#00000000', JSON.stringify(ov)));
  out.push(T.ok(id + ': they are as high as the header without its line', ov.height === hdr.clientHeight && area.height === hdr.clientHeight, 'sent=' + ov.height + ' drawn=' + area.height + ' header=' + hdr.clientHeight + '+' + (box.height - hdr.clientHeight)));
  out.push(T.ok(id + ': the header with its line lies under them, to the edge of the window', under.every(e => e === hdr) && box.top === 0 && box.right === innerWidth && box.height === hdr.clientHeight + 1 && cs.borderBottomStyle === 'solid' && cs.backgroundColor === rgb,
    'under=' + under.map(e => e && e.className) + ' right=' + box.right + '/' + innerWidth + ' height=' + box.height + ' line=' + cs.borderBottomStyle + ' bg=' + cs.backgroundColor));
  const tools = T.q('.hdr-tools').getBoundingClientRect();
  out.push(T.ok(id + ': the header buttons end just before them', area.width < innerWidth && Math.abs(area.x + area.width - tools.right - 14) <= 1, 'tools end ' + tools.right + ', controls start ' + (area.x + area.width)));
  out.push(T.ok(id + ': their symbols are readable on it', contrast >= 4.5, contrast.toFixed(1)));
  localStorage.setItem('zs.themeId', 'paper');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(500);
  const id = 'paper', hex = '#f5f7fc', out = [];
  const hdr = T.q('.hdr'), cs = getComputedStyle(hdr), box = hdr.getBoundingClientRect();
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  const wco = navigator.windowControlsOverlay, area = wco ? wco.getTitlebarAreaRect() : {};
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [hi, lo] = [lum(hex), lum(String(ov.symbolColor))].sort((a, b) => b - a), contrast = (hi + 0.05) / (lo + 0.05);
  const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
  const under = [2, 20, 45, 47].map(y => document.elementFromPoint(innerWidth - 70, y));
  out.push(T.ok(id + ': the theme is on', localStorage.getItem('zs.themeId') === id && document.documentElement.dataset.skin === id));
  out.push(T.ok(id + ': the window controls have no background of their own', ov.color === '#00000000', JSON.stringify(ov)));
  out.push(T.ok(id + ': they are as high as the header without its line', ov.height === hdr.clientHeight && area.height === hdr.clientHeight, 'sent=' + ov.height + ' drawn=' + area.height + ' header=' + hdr.clientHeight + '+' + (box.height - hdr.clientHeight)));
  out.push(T.ok(id + ': the header with its line lies under them, to the edge of the window', under.every(e => e === hdr) && box.top === 0 && box.right === innerWidth && box.height === hdr.clientHeight + 1 && cs.borderBottomStyle === 'solid' && cs.backgroundColor === rgb,
    'under=' + under.map(e => e && e.className) + ' right=' + box.right + '/' + innerWidth + ' height=' + box.height + ' line=' + cs.borderBottomStyle + ' bg=' + cs.backgroundColor));
  const tools = T.q('.hdr-tools').getBoundingClientRect();
  out.push(T.ok(id + ': the header buttons end just before them', area.width < innerWidth && Math.abs(area.x + area.width - tools.right - 14) <= 1, 'tools end ' + tools.right + ', controls start ' + (area.x + area.width)));
  out.push(T.ok(id + ': their symbols are readable on it', contrast >= 4.5, contrast.toFixed(1)));
  localStorage.setItem('zs.themeId', 'sky');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(500);
  const id = 'sky', hex = '#f4f7fb', out = [];
  const hdr = T.q('.hdr'), cs = getComputedStyle(hdr), box = hdr.getBoundingClientRect();
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  const wco = navigator.windowControlsOverlay, area = wco ? wco.getTitlebarAreaRect() : {};
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [hi, lo] = [lum(hex), lum(String(ov.symbolColor))].sort((a, b) => b - a), contrast = (hi + 0.05) / (lo + 0.05);
  const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
  const under = [2, 20, 45, 47].map(y => document.elementFromPoint(innerWidth - 70, y));
  out.push(T.ok(id + ': the theme is on', localStorage.getItem('zs.themeId') === id && document.documentElement.dataset.skin === id));
  out.push(T.ok(id + ': the window controls have no background of their own', ov.color === '#00000000', JSON.stringify(ov)));
  out.push(T.ok(id + ': they are as high as the header without its line', ov.height === hdr.clientHeight && area.height === hdr.clientHeight, 'sent=' + ov.height + ' drawn=' + area.height + ' header=' + hdr.clientHeight + '+' + (box.height - hdr.clientHeight)));
  out.push(T.ok(id + ': the header with its line lies under them, to the edge of the window', under.every(e => e === hdr) && box.top === 0 && box.right === innerWidth && box.height === hdr.clientHeight + 1 && cs.borderBottomStyle === 'solid' && cs.backgroundColor === rgb,
    'under=' + under.map(e => e && e.className) + ' right=' + box.right + '/' + innerWidth + ' height=' + box.height + ' line=' + cs.borderBottomStyle + ' bg=' + cs.backgroundColor));
  const tools = T.q('.hdr-tools').getBoundingClientRect();
  out.push(T.ok(id + ': the header buttons end just before them', area.width < innerWidth && Math.abs(area.x + area.width - tools.right - 14) <= 1, 'tools end ' + tools.right + ', controls start ' + (area.x + area.width)));
  out.push(T.ok(id + ': their symbols are readable on it', contrast >= 4.5, contrast.toFixed(1)));
  localStorage.setItem('zs.themeId', 'sand');
  localStorage.setItem('a21.counts', JSON.stringify({ n: T.n, fails: T.fails }));
  return out.join('\n');
})()
// ---
'reload'
// ---
(async () => {
  try { const c = JSON.parse(localStorage.getItem('a21.counts') || '{}'); T.n += c.n || 0; T.fails += c.fails || 0; } catch { /* first */ }
  await T.until(() => T.q('.hdr'), 15000);
  await T.sleep(500);
  const id = 'sand', hex = '#f6f2ea', out = [];
  const hdr = T.q('.hdr'), cs = getComputedStyle(hdr), box = hdr.getBoundingClientRect();
  const ov = (await window.zot.invoke('test:stateInfo', {})).overlay || {};
  const wco = navigator.windowControlsOverlay, area = wco ? wco.getTitlebarAreaRect() : {};
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [hi, lo] = [lum(hex), lum(String(ov.symbolColor))].sort((a, b) => b - a), contrast = (hi + 0.05) / (lo + 0.05);
  const rgb = 'rgb(' + [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)).join(', ') + ')';
  const under = [2, 20, 45, 47].map(y => document.elementFromPoint(innerWidth - 70, y));
  out.push(T.ok(id + ': the theme is on', localStorage.getItem('zs.themeId') === id && document.documentElement.dataset.skin === id));
  out.push(T.ok(id + ': the window controls have no background of their own', ov.color === '#00000000', JSON.stringify(ov)));
  out.push(T.ok(id + ': they are as high as the header without its line', ov.height === hdr.clientHeight && area.height === hdr.clientHeight, 'sent=' + ov.height + ' drawn=' + area.height + ' header=' + hdr.clientHeight + '+' + (box.height - hdr.clientHeight)));
  out.push(T.ok(id + ': the header with its line lies under them, to the edge of the window', under.every(e => e === hdr) && box.top === 0 && box.right === innerWidth && box.height === hdr.clientHeight + 1 && cs.borderBottomStyle === 'solid' && cs.backgroundColor === rgb,
    'under=' + under.map(e => e && e.className) + ' right=' + box.right + '/' + innerWidth + ' height=' + box.height + ' line=' + cs.borderBottomStyle + ' bg=' + cs.backgroundColor));
  const tools = T.q('.hdr-tools').getBoundingClientRect();
  out.push(T.ok(id + ': the header buttons end just before them', area.width < innerWidth && Math.abs(area.x + area.width - tools.right - 14) <= 1, 'tools end ' + tools.right + ', controls start ' + (area.x + area.width)));
  out.push(T.ok(id + ': their symbols are readable on it', contrast >= 4.5, contrast.toFixed(1)));
  localStorage.setItem('zs.themeId', 'graphite');
  return out.join('\n');
})()
// ---
(async () => {
  // A real picture, pasted and sent, opened from the chat and from the media library.
  const out = [], c = Object.assign(document.createElement('canvas'), { width: 1600, height: 1200 });
  const g = c.getContext('2d'); g.fillStyle = '#3a7'; g.fillRect(0, 0, 1600, 1200);
  const dt = new DataTransfer();
  dt.items.add(new File([await new Promise(r => c.toBlob(r, 'image/png'))], 'green.png', { type: 'image/png' }));
  T.q('.composer textarea').dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
  await T.until(() => T.q('.composer img'), 8000);
  T.type('.composer textarea', 'Look at this picture');
  await T.sleep(100);
  T.click('.composer .send');
  const pic = await T.until(() => T.q('.u-pic'), 15000);
  out.push(T.ok('the sent picture is in the chat', !!pic));
  T.click(pic);
  const lb = await T.until(() => T.q('.lightbox'), 4000);
  await T.sleep(400);
  const im = lb && T.q('img', lb).getBoundingClientRect(), bg = lb ? getComputedStyle(lb).backgroundImage : '';
  out.push(T.ok('picture from the chat: the title bar strip is only dimmed like behind a dialog, the picture starts below it', !!lb && /48px/.test(bg) && im.height > 100 && im.top >= 48, 'top=' + (im && im.top) + ' h=' + (im && im.height) + ' bg=' + bg));
  return out.join('\n');
})()
// ---
(async () => {
  const out = [];
  T.click('.lightbox');
  await T.until(() => !T.q('.lightbox'), 3000);
  await T.until(() => !T.q('.composer.running'), 20000);
  T.click('.media-btn');
  const card = await T.until(() => T.q('.md-card'), 10000);
  T.click(card);
  const x = await T.until(() => T.q('.md-lb [aria-label="Close preview"]'), 4000);
  await T.sleep(300);
  const r = x && x.getBoundingClientRect(), hit = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  out.push(T.ok('picture in the media library: its close button is below the window controls', !!r && r.top >= 48 && !!hit && x.contains(hit), 'top=' + (r && r.top)));
  return out.join('\n');
})()
// ---
(async () => {
  T.click('.md-lb [aria-label="Close preview"]');
  await T.sleep(300);
  return [T.ok('and it closes the picture', !T.q('.md-lb')), T.health('end')].join('\n') + '\n' + T.sum();
})()
