// Build, sign and publish a release that installed copies can update to.
//
//   node tools/release.cjs "What changed, one or two sentences."
//
// Before running: bump "version" in src-tauri/tauri.conf.json (and Cargo.toml, package.json to match),
// commit, and push. The script then:
//   1. builds the installer, signed with the private key in %USERPROFILE%\.tauri\aqw-companion.key
//      (never put that key in the repo; without it you can't ship updates to installed copies),
//   2. writes latest.json, which the app's Check for updates reads,
//   3. creates the GitHub release vX.Y.Z with the installer, its signature and latest.json,
//   4. copies the installer into build/.
const fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const REPO = 'jaysix06/aqw-companion';
const KEY = path.join(os.homedir(), '.tauri', 'aqw-companion.key');
const notes = process.argv[2];
// Only npx needs a shell on Windows (it's a .cmd); git and gh run directly so arguments with spaces stay whole.
const shell = cmd => cmd === 'npx' && process.platform === 'win32';
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: shell(cmd), ...opts });
const out = (cmd, args) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const fail = msg => { console.error('release: ' + msg); process.exit(1); };

if (!notes) fail('give the release notes: node tools/release.cjs "What changed."');
if (!fs.existsSync(KEY)) fail(`no signing key at ${KEY}`);
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8')).version;
const tag = 'v' + version;
const cargo = fs.readFileSync(path.join(ROOT, 'src-tauri', 'Cargo.toml'), 'utf8').match(/^version = "(.+)"/m)?.[1];
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
if (cargo !== version || pkg !== version) fail(`versions differ: tauri.conf.json ${version}, Cargo.toml ${cargo}, package.json ${pkg}`);
if (out('git', ['status', '--porcelain'])) fail('commit your changes first');
if (out('git', ['rev-parse', 'HEAD']) !== out('git', ['rev-parse', '@{u}'])) fail('push your commits first');
try { out('gh', ['release', 'view', tag, '--repo', REPO]); fail(`${tag} is already released: bump the version`); } catch { /* not released yet */ }

console.log(`Building ${tag}…`);
run('npx', ['tauri', 'build'], { env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY: KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '' } });

const nsis = path.join(ROOT, 'src-tauri', 'target', 'release', 'bundle', 'nsis');
const built = path.join(nsis, `AQW Companion_${version}_x64-setup.exe`);
if (!fs.existsSync(built) || !fs.existsSync(built + '.sig')) fail('the build made no signed installer');
// GitHub turns spaces in asset names into dots, so publish under a name without them.
const name = `AQW-Companion_${version}_x64-setup.exe`;
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'aqwc-release-'));
const asset = path.join(stage, name);
fs.copyFileSync(built, asset);
fs.copyFileSync(built + '.sig', asset + '.sig');
const latest = {
  version, notes, pub_date: new Date().toISOString(),
  platforms: { 'windows-x86_64': {
    signature: fs.readFileSync(built + '.sig', 'utf8').trim(),
    url: `https://github.com/${REPO}/releases/download/${tag}/${name}`,
  } },
};
fs.writeFileSync(path.join(stage, 'latest.json'), JSON.stringify(latest, null, 2) + '\n');

console.log(`Publishing ${tag}…`);
run('gh', ['release', 'create', tag, asset, asset + '.sig', path.join(stage, 'latest.json'),
  '--repo', REPO, '--title', `AQW Companion ${version}`, '--notes', `${notes}\n\nDownload **${name}** and run it. Installed copies can update from Settings > About > Check for updates.`]);

fs.copyFileSync(built, path.join(ROOT, 'build', `AQW Companion_${version}_x64-setup.exe`));
fs.rmSync(stage, { recursive: true, force: true });
console.log(`Released ${tag}: https://github.com/${REPO}/releases/tag/${tag}`);
