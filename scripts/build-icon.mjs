/**
 * Régénère depuis icon.svg toutes les images de distribution :
 * icon.png et icons/ (Linux), icon.ico (Windows), icon.icns (macOS), et les
 * illustrations de l'installateur Windows. À relancer si le logo change.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';

const resources = path.resolve(import.meta.dirname, '../electron/resources');
const at = (...parts) => path.join(resources, ...parts);
const profile = mkdtempSync(path.join(os.tmpdir(), 'pa-icon-'));
const headless = process.platform === 'linux' ? ['--ozone-platform=headless', '--disable-gpu'] : [];
const app = await _electron.launch({
  executablePath: createRequire(import.meta.url)('electron'),
  args: [path.resolve(resources, '../..'), ...headless, `--user-data-dir=${profile}`],
});

/** Image DIB 32 bits d'une entrée ICO : lignes de bas en haut, puis masque vide. */
function iconBitmap(pixels, size) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const rows = Array.from({ length: size }, (_, i) => pixels.subarray((size - 1 - i) * size * 4, (size - i) * size * 4));
  return Buffer.concat([header, ...rows, Buffer.alloc(Math.ceil(size / 32) * 4 * size)]);
}

function ico(entries) {
  const head = Buffer.alloc(6 + 16 * entries.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(entries.length, 4);
  let offset = head.length;
  entries.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head[at] = head[at + 1] = size % 256;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...entries.map(({ data }) => data)]);
}

function icns(entries) {
  const chunks = entries.map(([type, data]) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  });
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(8 + chunks.reduce((sum, chunk) => sum + chunk.length, 0), 4);
  return Buffer.concat([head, ...chunks]);
}

/** BMP 24 bits, seul format accepté par NSIS. */
function bmp(pixels, width, height) {
  const stride = Math.ceil((width * 3) / 4) * 4;
  const out = Buffer.alloc(54 + stride * height);
  out.write('BM', 0, 'ascii');
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(stride * height, 34);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      pixels.copy(out, 54 + (height - 1 - y) * stride + x * 3, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  }
  return out;
}

try {
  const page = await app.firstWindow();
  await page.getByRole('navigation').waitFor();
  const svg = readFileSync(at('icon.svg'), 'utf8').replace(/<!--.*?-->\s*/s, '');
  const shot = async (width, height, build, argument) => {
    await page.setViewportSize({ width, height });
    await page.evaluate(build, { svg, width, height, argument });
    return page.screenshot({ omitBackground: true });
  };
  const logo = ({ svg: source, width }) => {
    document.documentElement.replaceChildren(document.createElement('body'));
    for (const element of [document.documentElement, document.body]) {
      element.style.cssText = 'margin:0;background:transparent;overflow:hidden';
    }
    document.body.innerHTML = source;
    document.querySelector('svg').style.cssText = `display:block;width:${width}px;height:${width}px`;
  };
  /** Pixels BVRA sans prémultiplication. */
  const pixelsOf = async (png) => {
    const raw = Buffer.from(
      await app.evaluate(({ nativeImage }, data) => nativeImage.createFromBuffer(Buffer.from(data, 'base64')).toBitmap().toString('base64'), png.toString('base64')),
      'base64'
    );
    for (let i = 0; i < raw.length; i += 4) {
      const alpha = raw[i + 3];
      if (alpha > 0 && alpha < 255) for (let c = i; c < i + 3; c += 1) raw[c] = Math.min(255, Math.round((raw[c] * 255) / alpha));
    }
    return raw;
  };

  const png = {};
  for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256, 512, 1024]) png[size] = await shot(size, size, logo);
  writeFileSync(at('icon.png'), png[1024]);
  mkdirSync(at('icons'), { recursive: true });
  for (const size of [16, 32, 48, 64, 128, 256, 512]) writeFileSync(at('icons', `${size}x${size}.png`), png[size]);

  const small = [];
  for (const size of [16, 20, 24, 32, 40, 48, 64, 128]) small.push({ size, data: iconBitmap(await pixelsOf(png[size]), size) });
  writeFileSync(at('icon.ico'), ico([...small, { size: 256, data: png[256] }]));
  writeFileSync(
    at('icon.icns'),
    icns([['ic11', png[32]], ['ic12', png[64]], ['ic07', png[128]], ['ic13', png[256]], ['ic08', png[256]], ['ic14', png[512]], ['ic09', png[512]], ['ic10', png[1024]]])
  );

  // Installateur Windows : bandeau latéral (accueil et fin) et en-tête des pages.
  const panel = ({ svg: source, argument }) => {
    document.body.innerHTML = argument;
    document.body.style.cssText = 'margin:0;overflow:hidden;font-family:"Plus Jakarta Sans Variable",sans-serif;color:#0F172A';
    document.querySelector('[data-logo]').innerHTML = source;
    for (const element of document.querySelectorAll('[data-style]')) element.style.cssText = element.dataset.style;
    document.querySelector('svg').style.cssText = 'display:block;width:100%';
  };
  const sidebar = await shot(164, 314, panel, `<div data-style="width:164px;height:314px;background:#F4F5F7;text-align:center;box-sizing:border-box;padding-top:78px">
    <div data-logo data-style="width:84px;margin:0 auto 14px"></div>
    <div data-style="font-size:16px;font-weight:700">Project Archive</div>
    <div data-style="font-size:10px;font-weight:600;letter-spacing:1px;color:#2563EB;margin-top:96px">RAUV SOCIETY</div></div>`);
  const header = await shot(150, 57, panel, `<div data-style="width:150px;height:57px;background:#FFFFFF;box-sizing:border-box;padding:6px 6px 6px 99px">
    <div data-logo data-style="width:45px"></div></div>`);
  writeFileSync(at('installer-sidebar.bmp'), bmp(await pixelsOf(sidebar), 164, 314));
  writeFileSync(at('installer-header.bmp'), bmp(await pixelsOf(header), 150, 57));
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}
