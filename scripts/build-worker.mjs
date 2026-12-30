// Compile le worker Rust et le dépose dans electron/resources/binaries/<système>.
// Usage : node scripts/build-worker.mjs [--target <triplet>] [--debug]
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { WINDOWS_TARGET, windowsCrossEnv } from './windows-cross.mjs';

const args = process.argv.slice(2);
const target = args.includes('--target') ? args[args.indexOf('--target') + 1] : null;
const profile = args.includes('--debug') ? 'debug' : 'release';
const platform = !target
  ? process.platform
  : target.includes('windows') ? 'win32' : target.includes('apple') ? 'darwin' : 'linux';
const windows = platform === 'win32';
const root = path.resolve(import.meta.dirname, '..');

const env = target === WINDOWS_TARGET && process.platform !== 'win32' ? windowsCrossEnv() : { ...process.env };

const cargo = ['build', '--locked', '-p', 'archive-worker'];
if (profile === 'release') cargo.push('--release');
if (target) cargo.push('--target', target);
execFileSync('cargo', cargo, { cwd: root, env, stdio: 'inherit' });

const name = windows ? 'archive-worker.exe' : 'archive-worker';
const source = path.join(env.CARGO_TARGET_DIR ?? path.join(root, 'target'), target ?? '', profile, name);
const directory = path.join(root, 'electron/resources/binaries', platform);
rmSync(directory, { recursive: true, force: true });
mkdirSync(directory, { recursive: true });
copyFileSync(source, path.join(directory, name));
if (!windows) chmodSync(path.join(directory, name), 0o755);
console.log(`Worker ${profile} installé : ${path.relative(root, path.join(directory, name))}`);
