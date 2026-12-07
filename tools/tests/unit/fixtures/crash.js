// Fake dev script that fails at once (devserver.test.mjs, fixture b).
console.log('starting up');
console.error('Error: Config file site.config.js is broken');
process.exit(1);
