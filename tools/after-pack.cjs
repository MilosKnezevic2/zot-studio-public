// electron-builder afterPack hook (package.json build.afterPack): flips the Electron fuses of the packaged exe.
// - EnableEmbeddedAsarIntegrityValidation + OnlyLoadAppFromAsar: the exe checks app.asar against the hash that
//   electron-builder writes into it ("updating asar integrity executable resource") and loads the app from nowhere
//   else, so a changed app.asar is refused at start.
// - EnableNodeOptionsEnvironmentVariable, EnableNodeCliInspectArguments off: NODE_OPTIONS and --inspect cannot inject
//   code into Studio.
// - RunAsNode stays on: on a PC without Node the zot extension runs through this exe with ELECTRON_RUN_AS_NODE=1
//   (extensionDir() in awareness.cjs, checked by tools/tests/ext-nonode.mjs).
// Every other fuse (EnableCookieEncryption included) keeps Electron's default. Checked by tools/tests/fuses-check.mjs.
const path = require('path');
const fs = require('fs');

const FUSES = {
  EnableEmbeddedAsarIntegrityValidation: true,
  OnlyLoadAppFromAsar: true,
  EnableNodeOptionsEnvironmentVariable: false,
  EnableNodeCliInspectArguments: false,
  RunAsNode: true,
};

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') throw new Error(`after-pack: no fuse setup for ${context.electronPlatformName}`);
  const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  if (!fs.existsSync(exe)) throw new Error(`after-pack: no exe at ${exe}`);
  // @electron/fuses is an ES module.
  const { flipFuses, FuseVersion, FuseV1Options } = await import('@electron/fuses');
  const config = { version: FuseVersion.V1 };
  for (const [name, on] of Object.entries(FUSES)) {
    if (FuseV1Options[name] === undefined) throw new Error(`after-pack: unknown fuse ${name}`);
    config[FuseV1Options[name]] = on;
  }
  const n = await flipFuses(exe, config);
  if (n !== 1) throw new Error(`after-pack: expected one fuse wire in ${exe}, found ${n}`);
  console.log(`  • fuses set  ${Object.entries(FUSES).map(([k, v]) => `${k}=${v ? 'on' : 'off'}`).join(' ')}  exe=${exe}`);
};
