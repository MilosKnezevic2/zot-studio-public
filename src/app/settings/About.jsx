// Settings, About: versions, automatic updates and diagnostics. Moved out of Settings.jsx (2026-12-11); it uses the
// shared Settings primitives exported there (only at render time, so the two modules may import each other).
import { useEffect, useState } from 'react';
import { Copy, FlaskConical, FolderOpen, RefreshCw, Terminal } from 'lucide-react';
import { I, copyText } from '../../ui/ui.jsx';
import { api, on } from '../api.js';
import { Busy, Fail, Group, Hit, Loaded, Row, Select, SwRow, useLoad, usePending, useS, useStudio } from '../Settings.jsx';

// New versions come from GitHub Releases (tools/release.bat publishes them). Studio checks every 30 minutes (Beta
// channel: every 5), downloads and checks a newer installer, and installs it by itself when it is idle or closed.
const CHANNELS = [{ v: 'stable', l: 'Stable' }, { v: 'beta', l: 'Beta (early versions)' }];
function UpdatesGroup({ version }) {
  const { say } = useS();
  const [res, setRes] = useState(null);
  const [info, setInfo] = useState(null);
  const [pend, run] = usePending();
  const stu = useStudio();
  const load = () => api('update:last').then(r => { if (r && r.ok) { setInfo(r); if (r.last) setRes(r.last); } });
  useEffect(() => { load(); const offs = [on('update:ready', load), on('update:available', load), on('update:checked', load)]; return () => offs.forEach(f => f()); }, []);
  const check = () => run('check', async () => { const r = await api('update:check'); setRes(r); });
  const install = () => run('install', async () => {
    const r = await api('update:install');
    if (r && r.ok) say(r.started ? `Installing Zot Studio ${r.version}. Studio restarts in a moment.` : `Zot Studio ${r.version} passed the check.`);
    else say((r && r.error) || 'The update could not be installed.');
  });
  const off = info && info.enabled === false;
  // Changing the channel saves the setting; the backend then checks once at once (update:checked).
  const chan = stu.v && stu.v['update.channel'] === 'beta' ? 'beta' : 'stable';
  const onBeta = /-/.test(String(version || (res && res.current) || ''));
  const chanSub = 'Beta gets new versions first. They may have bugs.' + (onBeta && chan === 'stable' ? ' You stay on this beta until a newer stable version is out.' : '');
  const status = off ? 'Updates are off when Studio runs from source. The installed app updates itself.'
    : !res ? 'Not checked yet.'
      : !res.ok ? res.error
        : res.ready ? `Version ${res.readyVersion} is downloaded. It installs by itself when nothing is running and the computer is idle, or when you close Studio.`
          : res.available && res.backingUp ? `Version ${res.latest} is downloaded. Your data is backed up first, then it can install.`
          : res.available && res.downloading ? `Downloading version ${res.latest}…`
            : res.available && res.downloadError ? res.downloadError
              : res.available ? `Version ${res.latest} is available. You have ${res.current}.`
                : `You have the newest version (${res.current}).`;
  return (
    <Group title="Updates">
      <div className="zs-card">
        <Row icon={RefreshCw} label="Automatic updates" sub={status} find="update check install version automatic github release">
          {!off && <Busy on={!!pend.check} className="btn sm" onClick={check}>Check now</Busy>}
          {res && res.ok && res.ready && <Busy on={!!pend.install} className="btn sm primary" onClick={install}>Restart now</Busy>}
        </Row>
        {info && !off && (
          <Row icon={FlaskConical} label="Update channel" sub={chanSub} find="update channel beta stable early versions">
            <Select value={chan} options={CHANNELS} label="Update channel" disabled={!stu.v || stu.busy('update.channel')} onChange={v => stu.save({ 'update.channel': v })} />
          </Row>
        )}
        <ZotUpdateRow />
      </div>
    </Group>
  );
}

// zot itself is updated in the background too (electron/services/zotupdate.cjs). One line says where it stands.
function zotLine(z) {
  if (!z) return 'Studio installs new zot versions by itself.';
  if (!z.enabled) return 'Off when Studio runs from source. The installed app keeps zot up to date.';
  if (!z.on) return 'Off. zot stays at the version you have.';
  if (z.state === 'error' || z.state === 'unsupported') return z.error;
  if (z.state === 'downloading') return `Downloading zot ${z.latest}…`;
  if (z.state === 'waiting') return `zot ${z.latest} is ready. It is installed as soon as no chat is working.`;
  const at = z.last && z.last.version === z.version && Date.parse(z.last.at);
  if (z.state === 'current') return `You have the newest zot (${z.version})${at ? `, updated on ${new Date(at).toLocaleDateString()}` : ''}.`;
  return 'Studio installs new zot versions by itself when no chat is working.';
}
function ZotUpdateRow() {
  const stu = useStudio();
  const [z, setZ] = useState(null);
  const on1 = !stu.v || stu.v['zot.autoUpdate'] !== false;
  useEffect(() => {
    let alive = true;
    const load = () => api('zotUpdate:status').then(r => { if (alive && r && r.ok) setZ(r); });
    load();
    // The state changes in the background while this page is open; the answer comes from memory.
    const t = setInterval(load, 2000), off = on('zotUpdate:done', load);
    return () => { alive = false; clearInterval(t); off(); };
  }, [on1]);
  return <SwRow icon={Terminal} label="Keep zot up to date" sub={zotLine(z)} find="zot update version automatic cli" on={on1} disabled={!stu.v || stu.busy('zot.autoUpdate')} onChange={v => stu.save({ 'zot.autoUpdate': v })} />;
}

export function AboutSection() {
  const { say } = useS();
  const st = useLoad(() => api('app:info'));
  const [pend, run] = usePending();
  const pick = () => run('pick', async () => {
    const r = await api('app:pickZot');
    if (r && r.ok) { say('zot location saved'); await st.reload(true); } else if (r && r.error) say(r.error);
  });
  const logs = () => run('logs', async () => { const r = await api('cfg:openFolder', { which: 'logs' }); if (r && r.ok === false) say(r.error || 'The folder could not be opened.'); });
  return (
    <Loaded st={st} label="Reading versions…" lines={4}>
      {(a) => {
        const found = a.zotFound !== false && !!a.zotVersion;
        const info = [`Zot Studio ${a.version || 'unknown'}`, `zot ${found ? a.zotVersion : 'not found'} at ${a.zotPath || 'unknown'}`, `Platform: ${a.platform || 'unknown'}`, a.zotHome ? `ZOT_HOME: ${a.zotHome}` : '', a.userData ? `Studio data: ${a.userData}` : ''].filter(Boolean).join('\n');
        return (
          <>
            <Group title="Versions">
              <Hit find="zot studio version about" className="zs-card zs-about">
                <span className="zs-about-mark">z</span>
                <div className="zs-about-t"><b>Zot Studio {a.version}</b><span>Desktop app for the zot coding agent. zot stands for zero-overhead-tool.</span></div>
              </Hit>
              {!found && <Fail warn title="zot was not found" error="Studio cannot start chats without zot. Choose where zot is installed, or install it from www.zot.sh." onRetry={() => st.reload(false)} />}
              <div className="zs-card">
                <Row icon={Terminal} label={found ? `zot ${a.zotVersion}${a.zotSupported === false ? `, older than the tested version (${a.zotMin})` : ''}` : 'zot'} sub={<span className="zs-mono">{a.zotPath || 'No location saved'}</span>} find="zot cli version path location zot.exe">
                  {a.zotPath && <button type="button" className="ibtn sm" aria-label="Copy path" title="Copy path" onClick={() => copyText(a.zotPath, 'Path copied')}><I i={Copy} s={14} /></button>}
                  <Busy on={!!pend.pick} className="btn sm" icon={FolderOpen} onClick={pick}>Change zot location</Busy>
                </Row>
              </div>
            </Group>
            <UpdatesGroup version={a.version} />
            <Group title="Diagnostics">
              <div className="zs-card">
                <Row icon={Copy} label="Copy system info" sub="Versions and paths, useful when you ask for help. Contains no secrets." find="diagnostics"><button type="button" className="btn sm" onClick={() => copyText(info, 'System info copied')}>Copy</button></Row>
                <Row icon={FolderOpen} label="Open logs folder" sub="Studio's own log files." find="logs"><Busy on={!!pend.logs} className="btn sm" onClick={logs}>Open</Busy></Row>
              </div>
            </Group>
          </>
        );
      }}
    </Loaded>
  );
}
