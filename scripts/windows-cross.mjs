// Compilation croisée Linux → Windows (x86_64-pc-windows-gnu).
// `node scripts/windows-cross.mjs` lance la suite Rust compilée pour Windows, sous Wine.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const WINDOWS_TARGET = 'x86_64-pc-windows-gnu';
const root = path.resolve(import.meta.dirname, '..');

/** Environnement de compilation. Emploie `.toolchain/` si ce dossier existe. */
export function windowsCrossEnv() {
  const env = { ...process.env };
  const local = path.join(root, '.toolchain');
  if (existsSync(path.join(local, 'cargo/bin/cargo'))) {
    env.RUSTUP_HOME = path.join(local, 'rustup');
    env.CARGO_HOME = path.join(local, 'cargo');
    env.RUSTUP_TOOLCHAIN ??= '1.93.1';
    env.PATH = [path.join(local, 'cargo/bin'), path.join(local, 'bin'), env.PATH].join(path.delimiter);
  }

  // Le script de compilation d'unrar_sys se règle sur le système hôte. Depuis
  // Linux, il oublie donc `isnt.cpp` et deux bibliothèques Windows, et UnRAR
  // cherche `PowrProf.h` et `Wbemidl.h` avec une casse que MinGW n'emploie pas.
  const work = path.join(env.CARGO_TARGET_DIR ?? path.join(root, 'target'), 'windows-cross');
  const include = path.join(work, 'include');
  mkdirSync(include, { recursive: true });
  for (const name of ['PowrProf.h', 'Wbemidl.h']) writeFileSync(path.join(include, name), `#include <${name.toLowerCase()}>\n`);
  const metadata = JSON.parse(
    execFileSync('cargo', ['metadata', '--format-version', '1', '--locked'], { cwd: root, env, maxBuffer: 1 << 28, encoding: 'utf8' })
  );
  const unrar = path.join(path.dirname(metadata.packages.find((p) => p.name === 'unrar_sys').manifest_path), 'vendor/unrar');
  const object = path.join(work, 'isnt.o');
  const flags = ['-std=c++14', '-O2', '-DRARDLL', '-DRAR_SMP', `-I${include}`];
  execFileSync('x86_64-w64-mingw32-g++', [...flags, '-w', '-c', path.join(unrar, 'isnt.cpp'), '-o', object], { env, stdio: 'inherit' });

  // Dans une bibliothèque, l'objet n'est lié qu'aux programmes qui en ont besoin.
  const library = path.join(work, 'libisnt.a');
  rmSync(library, { force: true });
  execFileSync('x86_64-w64-mingw32-ar', ['rcs', library, object], { env, stdio: 'inherit' });

  // unrar_sys demande pthread sans préciser « statique » : la version statique
  // est placée seule dans un dossier consulté en premier.
  const libraries = path.join(work, 'lib');
  mkdirSync(libraries, { recursive: true });
  const pthread = execFileSync('x86_64-w64-mingw32-gcc', ['-print-file-name=libpthread.a'], { env, encoding: 'utf8' }).trim();
  copyFileSync(pthread, path.join(libraries, 'libpthread.a'));

  env.CXXFLAGS_x86_64_pc_windows_gnu = `-I${include}`;
  // Un seul exécutable, sans DLL du compilateur à distribuer à côté.
  const link = ['-static', library, '-lpowrprof', '-lshell32', '-lshlwapi', '-lole32', '-loleaut32', '-lwbemuuid', '-luuid', '-lstdc++', '-lkernel32', '-ladvapi32'];
  env.CARGO_ENCODED_RUSTFLAGS = ['-Ctarget-feature=+crt-static', `-Lnative=${libraries}`, ...link.map((arg) => `-Clink-arg=${arg}`)].join('\x1f');
  return env;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = { WINEDEBUG: '-all', CARGO_TARGET_X86_64_PC_WINDOWS_GNU_RUNNER: 'wine', ...windowsCrossEnv() };
  execFileSync('cargo', ['test', '--workspace', '--locked', '--no-fail-fast', '--target', WINDOWS_TARGET, ...process.argv.slice(2)], {
    cwd: root, env, stdio: 'inherit',
  });
}
