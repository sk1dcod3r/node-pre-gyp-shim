# node-pre-gyp-shim

A minimal drop-in replacement for [`@mapbox/node-pre-gyp`](https://github.com/mapbox/node-pre-gyp), used through npm `overrides`.

`@mapbox/node-pre-gyp@2.0.3` depends on `tar@^7`, which has high-severity advisories fixed only in `tar@>=8.0.2`.
Overriding `tar` to v8 alone breaks node-pre-gyp, because `tar.extract()` without a `file` no longer returns a stream (`TypeError: extract needs input or file`).
This shim implements only the `install` path with `tar@^8`, so both packages can be overridden together.

Tested with `@confluentinc/kafka-javascript` 1.11.0 and 1.11.1 (Linux glibc x64 and the Windows x64 prebuilt layout).

## Usage

Add this to the **root** `package.json` of each application. npm applies `overrides` only from the root project:

```json
"overrides": {
  "@mapbox/node-pre-gyp": "git+https://github.com/sk1dcod3r/node-pre-gyp-shim.git#v2.0.3-shim.1",
  "tar": "^8.1.2"
}
```

Then reinstall from scratch so the lockfile is re-resolved:

```bash
rm -rf node_modules package-lock.json
npm install
npm ls tar @mapbox/node-pre-gyp --all
```

The expected output looks like this:

```
└─┬ @confluentinc/kafka-javascript@1.11.1
  ├─┬ @mapbox/node-pre-gyp@2.0.3-shim.1 overridden
  │ └── tar@8.1.2 deduped
  └── tar@8.1.2 overridden
```

Use the `git+https://` form, not `github:` shorthand. With the shorthand, npm writes `git+ssh://` into the lockfile, and CI without SSH keys then fails.

## What it does

`node-pre-gyp install [--fallback-to-build] [--build-from-source]`:

1. Reads the `binary` section of the calling package's `package.json` and expands `{module_name}`, `{version}`, `{node_abi}`, `{platform}`, `{arch}`, `{libc}` and `{configuration}` (always `Release`).
2. Skips the install if `<module_path>/<module_name>.node` already exists (set `NODE_PRE_GYP_SHIM_FORCE=1` to force it).
3. Downloads `<host><remote_path>/<package_name>` with Node's built-in `fetch`.
4. Extracts with `tar@^8`. Only **regular files directly under `Release/`** with a `.node`, `.dll`, `.so*` or `.dylib` extension are written. Symlinks, hardlinks, directories and nested paths are skipped.
5. If any step fails and `--fallback-to-build` is set, it runs `node-gyp rebuild`.

`require('@mapbox/node-pre-gyp').find(packageJsonPath)` returns the expected `.node` path.

`package`, `publish`, `testpackage`, `reveal` and other commands are **not** supported. Packages whose `module_path` is not `./build/{configuration}/` (for example sqlite3 or bcrypt) are not supported yet.

## Environment variables

| Variable | Purpose |
|---|---|
| `NODE_USE_ENV_PROXY=1` | Makes `fetch` honor `HTTPS_PROXY`/`NO_PROXY` (Node ≥ 22.21). Needed behind a corporate proxy. |
| `NODE_PRE_GYP_SHIM_HOST` | Overrides the binary host (an internal mirror, for example). |
| `npm_config_<module_name>_binary_host_mirror` | Same, per module (the node-pre-gyp convention). |
| `npm_config_libc` | Forces `glibc` / `musl`. |
| `npm_config_build_from_source=true` | Always builds with node-gyp. |
| `NODE_PRE_GYP_SHIM_FORCE=1` | Re-downloads even if the binary exists. |

## Requirements

- Node.js ≥ 22, because `tar@8` requires it.
- `git` must be available wherever `npm install` / `npm ci` runs. On Alpine images, add `apk add --no-cache git`.

## Releasing

Do not move existing tags. Lockfiles pin the commit, so moved tags cause confusion.

```bash
# bump "version" in package.json, e.g. 2.0.3-shim.2
git commit -am "release 2.0.3-shim.2"
git tag v2.0.3-shim.2
git push origin main --tags
```

Do not add a `prepare` script. npm would then install devDependencies on every git install.

## License

MIT
