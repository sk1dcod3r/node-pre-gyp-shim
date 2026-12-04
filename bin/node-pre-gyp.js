#!/usr/bin/env node
'use strict';
const { install } = require('../index.js');

const [cmd, ...args] = process.argv.slice(2);

if (cmd !== 'install') {
  console.error(`[node-pre-gyp-shim] unsupported command: ${cmd || '(none)'} (only "install" is supported)`);
  process.exit(1);
}

install(args).catch((err) => {
  console.error('[node-pre-gyp-shim]', err && err.message ? err.message : err);
  process.exit(1);
});
