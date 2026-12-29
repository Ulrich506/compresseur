// Compile le worker Rust et le dépose dans electron/resources/binaries.
// Usage : node scripts/build-worker.mjs [--target <triplet>] [--debug]
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const target = args.includes('--target') ? args[args.indexOf('--target') + 1] : null;
const profile = args.includes('--debug') ? 'debug' : 'release';
const windows = target ? target.includes('windows') : process.platform === 'win32';
const root = path.resolve(import.meta.dirname, '..');

// Chaîne facultative, locale au projet, pour la compilation croisée.
const local = path.join(root, '.toolchain');
const env = { ...process.env };
if (target && existsSync(path.join(local, 'cargo/bin/cargo'))) {
  env.RUSTUP_HOME = path.join(local, 'rustup');
  env.CARGO_HOME = path.join(local, 'cargo');
  env.PATH = [path.join(local, 'cargo/bin'), path.join(local, 'mingw/usr/bin'), env.PATH].join(path.delimiter);
}

const cargo = ['build', '--locked', '-p', 'archive-worker'];
if (profile === 'release') cargo.push('--release');
if (target) cargo.push('--target', target);
execFileSync('cargo', cargo, { cwd: root, env, stdio: 'inherit' });

const name = windows ? 'archive-worker.exe' : 'archive-worker';
const source = path.join(env.CARGO_TARGET_DIR ?? path.join(root, 'target'), target ?? '', profile, name);
const directory = path.join(root, 'electron/resources/binaries');
rmSync(directory, { recursive: true, force: true });
mkdirSync(directory, { recursive: true });
copyFileSync(source, path.join(directory, name));
if (!windows) chmodSync(path.join(directory, name), 0o755);
console.log(`Worker ${profile} installé : ${path.relative(root, path.join(directory, name))}`);
