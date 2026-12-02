#!/usr/bin/env node
/*
 * Render any hand-drawn-toon canvas page to MP4 (silent) or to PNG stills.
 * The page must define window.renderFrame(f) that draws video frame f onto a
 * <canvas id="c">. Frames are deterministic (seeded boil), so re-renders match.
 *
 *   node render.mjs examples/emperor-duel.html out/duel.mp4 --frames 240 --fps 24
 *   node render.mjs examples/emperor-duel.html out/stills --stills 0,40,96
 *   add --clean to render the plain geometric version for comparison
 *
 * Needs Playwright + Chromium and ffmpeg (same as the naah / yeah renderers).
 * Browser path: CHROMIUM_PATH, else /opt/pw-browsers/chromium*, else Playwright's own.
 */
import { createRequire } from 'module';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const require = createRequire(import.meta.url);
function loadPlaywright() {
  const tries = ['playwright', '/opt/npm-tools/node_modules/playwright', ...(process.env.NODE_PATH || '').split(':').filter(Boolean).map(p => path.join(p, 'playwright'))];
  for (const t of tries) { try { return require(t); } catch { /* next */ } }
  throw new Error('Playwright not found. Run: npm install playwright && npx playwright install chromium');
}
function chromiumPath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const base = '/opt/pw-browsers';
  if (!fs.existsSync(base)) return undefined;
  for (const d of fs.readdirSync(base).filter(d => /^chromium-\d+/.test(d))) {
    for (const exe of ['chrome-linux/chrome', 'chrome-linux64/chrome']) { const p = path.join(base, d, exe); if (fs.existsSync(p)) return p; }
  }
  return undefined;
}

const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const [page, out] = args;
if (!page || !out) { console.error('usage: node render.mjs <page.html> <out.mp4|outdir> [--frames N] [--fps 24] [--stills a,b,c] [--clean]'); process.exit(1); }
const fps = +flag('--fps', 24), frames = +flag('--frames', fps * 10), stills = flag('--stills'), clean = args.includes('--clean');

const { chromium } = loadPlaywright();
const browser = await chromium.launch({ executablePath: chromiumPath(), args: ['--no-sandbox'] });
const tab = await browser.newPage();
await tab.addInitScript(() => { window.__RENDER__ = true; });
await tab.goto('file://' + path.resolve(page));
const size = await tab.evaluate(() => { const c = document.getElementById('c'); return [c.width, c.height]; });
const grab = async f => {
  const url = await tab.evaluate(([f, clean]) => { window.renderFrame(f, clean); return document.getElementById('c').toDataURL('image/png'); }, [f, clean]);
  return Buffer.from(url.split(',')[1], 'base64');
};

if (stills) {
  fs.mkdirSync(out, { recursive: true });
  for (const f of stills.split(',').map(Number)) fs.writeFileSync(path.join(out, `frame_${String(f).padStart(5, '0')}.png`), await grab(f));
  console.log(`wrote ${stills.split(',').length} stills to ${out}`);
} else {
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-s', `${size[0]}x${size[1]}`, out], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let f = 0; f < frames; f++) {
    const buf = await grab(f);
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await new Promise((res, rej) => ff.on('close', c => c === 0 ? res() : rej(new Error('ffmpeg exited ' + c))));
  console.log(`wrote ${out} (${frames} frames @ ${fps} fps, ${size[0]}x${size[1]})`);
}
await browser.close();
