'use strict';
/**
 * Minimal replacement for @mapbox/node-pre-gyp (https://github.com/sk1dcod3r/node-pre-gyp-shim).
 * Supports only what @confluentinc/kafka-javascript needs:
 *   - `node-pre-gyp install [--fallback-to-build] [--build-from-source]`
 *   - `require('@mapbox/node-pre-gyp').find(packageJsonPath)`
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const CONFIGURATION = 'Release';
// Only these files are extracted from the prebuilt tarball (regular files directly under Release/)
const ALLOWED_EXT = /\.(node|dll|so(\.\d+)*|dylib)$/i;

function log(...a) { console.log('[node-pre-gyp-shim]', ...a); }

function detectLibc() {
  if (process.platform !== 'linux') return 'unknown';
  const report = process.report && process.report.getReport && process.report.getReport();
  const glibc = report && report.header && report.header.glibcVersionRuntime;
  return glibc ? 'glibc' : 'musl';
}

function evalTemplate(tpl, vars) {
  return tpl.replace(/\{([a-z_]+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}

function getOpts(pkgDir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  const b = pkg.binary;
  if (!b) throw new Error('package.json has no "binary" section');
  const vars = {
    name: pkg.name,
    version: pkg.version,
    module_name: b.module_name,
    configuration: CONFIGURATION,
    node_abi: `node-v${process.versions.modules}`,
    platform: process.platform,
    arch: process.arch,
    libc: process.env.npm_config_libc || detectLibc(),
  };
  const modulePath = path.resolve(pkgDir, evalTemplate(b.module_path, vars));
  const packageName = evalTemplate(b.package_name, vars);
  const mirrorEnv = `npm_config_${b.module_name.replace(/-/g, '_')}_binary_host_mirror`;
  let host = process.env[mirrorEnv] || process.env.NODE_PRE_GYP_SHIM_HOST || b.host;
  if (!host.endsWith('/')) host += '/';
  let remote = evalTemplate(b.remote_path || '', vars).replace(/^\.?\/+/, '');
  if (remote && !remote.endsWith('/')) remote += '/';
  return {
    pkgDir,
    modulePath,
    moduleFile: path.join(modulePath, `${b.module_name}.node`),
    url: host + remote + packageName,
  };
}

function find(packageJsonPath) {
  return getOpts(path.dirname(path.resolve(packageJsonPath))).moduleFile;
}

async function download(url, dest) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

async function extract(file, buildDir) {
  const tar = require('tar');
  fs.mkdirSync(buildDir, { recursive: true });
  let count = 0;
  await tar.x({
    file,
    cwd: buildDir,
    strict: true,
    // Regular files only, directly under Release/, with an allowed extension.
    // Symlinks, hardlinks, directories and nested paths are all skipped.
    filter: (p, entry) => {
      const ok = entry.type === 'File' && /^Release\/[^/\\]+$/.test(p) && ALLOWED_EXT.test(p);
      if (ok) count++;
      return ok;
    },
  });
  return count;
}

function buildFromSource(pkgDir) {
  const gyp = process.env.npm_config_node_gyp; // provided by npm during lifecycle scripts
  const [cmd, args] = gyp
    ? [process.execPath, [gyp, 'rebuild']]
    : [process.platform === 'win32' ? 'npx.cmd' : 'npx', ['--yes', 'node-gyp', 'rebuild']];
  log('building from source:', cmd, args.join(' '));
  const r = spawnSync(cmd, args, { cwd: pkgDir, stdio: 'inherit', shell: process.platform === 'win32' && !gyp });
  if (r.status !== 0) throw new Error(`node-gyp rebuild failed (exit ${r.status})`);
}

async function install(argv, pkgDir = process.cwd()) {
  const fromSource = argv.some((a) => a === '--build-from-source' || a.startsWith('--build-from-source='))
    || process.env.npm_config_build_from_source === 'true';
  const fallback = argv.includes('--fallback-to-build');
  const opts = getOpts(pkgDir);

  if (fromSource) return buildFromSource(pkgDir);

  if (fs.existsSync(opts.moduleFile) && process.env.NODE_PRE_GYP_SHIM_FORCE !== '1') {
    log('binary already present:', opts.moduleFile);
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'npg-shim-'));
  const tgz = path.join(tmp, 'binary.tar.gz');
  try {
    log('GET', opts.url);
    await download(opts.url, tgz);
    const n = await extract(tgz, path.dirname(opts.modulePath));
    if (!fs.existsSync(opts.moduleFile)) throw new Error(`extracted ${n} files but ${opts.moduleFile} is missing`);
    log(`installed ${n} file(s) into`, opts.modulePath);
  } catch (err) {
    log('prebuilt binary failed:', err.message);
    if (!fallback) throw err;
    buildFromSource(pkgDir);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

module.exports = { find, install, getOpts };
