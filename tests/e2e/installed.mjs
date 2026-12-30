/**
 * Installe chaque paquet du système courant, contrôle son identité, essaie
 * l'application installée, puis la désinstalle. Réservé aux machines jetables
 * (GitHub Actions, conteneur) : il modifie le système.
 * Usage : node tests/e2e/installed.mjs <dossier des paquets> [arguments de l'application…]
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (!process.env.CI) throw new Error('Ce contrôle installe des paquets : définir CI=1 sur une machine jetable.');
const [folder, ...appArguments] = process.argv.slice(2);
const packages = readdirSync(folder).map((name) => path.resolve(folder, name));
const find = (suffix) => {
  const found = packages.find((file) => file.endsWith(suffix));
  assert.ok(found, `paquet ${suffix} absent`);
  return found;
};
const PUBLISHER = 'RAUV SOCIETY';
const { version } = JSON.parse(readFileSync(path.join(import.meta.dirname, '../../package.json'), 'utf8'));
const run = (command, args, options = {}) => execFileSync(command, args, { encoding: 'utf8', ...options });
const tryApp = (executable) => {
  assert.ok(existsSync(executable), executable);
  run(process.execPath, [path.join(import.meta.dirname, 'packaged.mjs'), executable, ...appArguments], { stdio: 'inherit' });
};

if (process.platform === 'linux') {
  const sudo = process.getuid() === 0 ? [] : ['sudo'];
  const root = (...args) => run([...sudo, ...args][0], [...sudo, ...args].slice(1), { stdio: 'inherit' });
  root('apt-get', 'install', '-y', '--no-install-recommends', find('.deb'));
  const field = (name) => run('dpkg-query', ['-W', `-f=\${${name}}`, 'project-archive']);
  assert.equal(field('Version'), version);
  assert.match(field('Maintainer'), new RegExp(`^${PUBLISHER}`));
  const desktop = readFileSync('/usr/share/applications/project-archive.desktop', 'utf8');
  for (const line of ['Name=Project Archive', 'Icon=project-archive', 'Comment[en]=', 'Comment[fr]=', 'Comment[mg]=']) assert.ok(desktop.includes(line), line);
  // L'icône installée est exactement celle du projet.
  assert.deepEqual(
    readFileSync('/usr/share/icons/hicolor/256x256/apps/project-archive.png'),
    readFileSync(path.join(import.meta.dirname, '../../electron/resources/icons/256x256.png'))
  );
  tryApp('/usr/bin/project-archive');
  root('apt-get', 'remove', '-y', 'project-archive');
  assert.equal(existsSync('/usr/bin/project-archive'), false);
  assert.equal(existsSync('/usr/share/applications/project-archive.desktop'), false);
  console.log('ok - deb : installation, identité, icône, essai, désinstallation');
} else if (process.platform === 'win32') {
  const powershell = (script) => run('powershell', ['-NoProfile', '-Command', `$ErrorActionPreference='Stop'; ${script}`]).trim();
  const entry = () =>
    JSON.parse(
      powershell(
        `$k = 'HKCU:','HKLM:' | % { "$_\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*"; "$_\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*" };` +
          `ConvertTo-Json @(Get-ItemProperty $k -ErrorAction SilentlyContinue | ? DisplayName -like 'Project Archive*' | select DisplayName,DisplayVersion,Publisher,UninstallString)`
      ) || '[]'
    );
  const shortcuts = () =>
    powershell(
      `(Get-ChildItem "$env:APPDATA\\Microsoft\\Windows\\Start Menu","$env:ProgramData\\Microsoft\\Windows\\Start Menu" -Recurse -Filter 'Project Archive.lnk' | % { (New-Object -ComObject WScript.Shell).CreateShortcut($_.FullName).TargetPath }) -join '|'`
    ).split('|').filter(Boolean);
  const check = (kind) => {
    const [found] = entry();
    assert.ok(found, `${kind} : entrée de désinstallation`);
    // Un MSI porte toujours quatre nombres : 1.0.0 devient 1.0.0.0.
    assert.equal(found.DisplayVersion, kind === 'msi' ? `${version}.0` : version);
    assert.equal(found.Publisher, PUBLISHER);
    const [executable] = shortcuts();
    assert.ok(executable, `${kind} : raccourci du menu Démarrer`);
    const info = JSON.parse(powershell(`(Get-Item '${executable}').VersionInfo | select CompanyName,ProductName,LegalCopyright | ConvertTo-Json`));
    assert.equal(info.CompanyName, PUBLISHER);
    assert.equal(info.ProductName, 'Project Archive');
    assert.match(info.LegalCopyright, /RAUV SOCIETY/);
    tryApp(executable);
    return { executable, uninstall: found.UninstallString };
  };
  const gone = async (executable, kind) => {
    for (let i = 0; i < 60 && (existsSync(executable) || entry().length > 0); i += 1) await new Promise((r) => setTimeout(r, 1000));
    assert.equal(existsSync(executable), false, `${kind} : fichiers retirés`);
    assert.equal(entry().length, 0, `${kind} : entrée retirée`);
    console.log(`ok - ${kind} : installation, identité, raccourci, essai, désinstallation`);
  };
  run(find('-setup.exe'), ['/S']);
  const setup = check('setup');
  run(path.join(path.dirname(setup.executable), 'Uninstall Project Archive.exe'), ['/S']);
  await gone(setup.executable, 'setup');
  run('msiexec', ['/i', find('.msi'), '/qn', '/norestart']);
  const msi = check('msi');
  run('msiexec', ['/x', find('.msi'), '/qn', '/norestart']);
  await gone(msi.executable, 'msi');
} else {
  const work = mkdtempSync(path.join(os.tmpdir(), 'pa-dmg-'));
  const identity = (bundle) => {
    const plist = JSON.parse(run('plutil', ['-convert', 'json', '-o', '-', path.join(bundle, 'Contents/Info.plist')]));
    assert.equal(plist.CFBundleShortVersionString, version);
    assert.equal(plist.CFBundleIdentifier, 'com.rauvsociety.project-archive');
    assert.match(plist.NSHumanReadableCopyright, /RAUV SOCIETY/);
    assert.ok(existsSync(path.join(bundle, 'Contents/Resources', plist.CFBundleIconFile)));
    tryApp(path.join(bundle, 'Contents/MacOS/Project Archive'));
  };
  run('hdiutil', ['attach', find('.dmg'), '-nobrowse', '-readonly', '-mountpoint', path.join(work, 'volume')]);
  try {
    run('ditto', [path.join(work, 'volume/Project Archive.app'), path.join(work, 'Project Archive.app')]);
  } finally {
    run('hdiutil', ['detach', path.join(work, 'volume')]);
  }
  identity(path.join(work, 'Project Archive.app'));
  rmSync(work, { recursive: true, force: true });
  console.log('ok - dmg : copie, identité, icône, essai');
  run('sudo', ['installer', '-pkg', find('.pkg'), '-target', '/'], { stdio: 'inherit' });
  identity('/Applications/Project Archive.app');
  run('sudo', ['rm', '-rf', '/Applications/Project Archive.app']);
  console.log('ok - pkg : installation, identité, icône, essai, retrait');
}
