// Inspection visuelle : captures + contrôles automatiques sur la page rendue.
// Options : --url --pages a,b --label v1 --baseline v0 --start "cmd" --cwd dossier --lighthouse
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
const { values: o } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:5173' },
    pages: { type: 'string', default: '/' },
    label: { type: 'string', default: 'latest' },
    baseline: { type: 'string' },
    start: { type: 'string' },
    cwd: { type: 'string', default: '.' },
    lighthouse: { type: 'boolean', default: false },
  },
});
for (const name of [o.label, o.baseline].filter(Boolean))
  if (!/^[\w-]+$/.test(name)) throw new Error(`Nom invalide : ${name}`);
if (o.label === o.baseline) throw new Error('--label et --baseline doivent être différents.');

// Navigateur déjà installé (msedge ou chrome) : aucun téléchargement.
const CHANNEL = process.env.STUDIO_BROWSER ?? (process.platform === 'win32' ? 'msedge' : 'chrome');
const SIZES = { mobile: [390, 844], tablet: [768, 1024], desktop: [1440, 900] };
const out = join(here, 'reports', o.label);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const reachable = () => fetch(o.url, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);
let server;
function stopServer() {
  if (!server?.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F']);
  else try { process.kill(-server.pid); } catch { /* déjà arrêté */ }
  server = undefined;
}

async function checkPage(page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const name = (el) => `${el.tagName.toLowerCase()} "${(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 40)}"`;
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const overflow = document.documentElement.scrollWidth > width
      ? [...document.body.querySelectorAll('*')].filter(visible)
          .filter((el) => { const r = el.getBoundingClientRect(); return r.right > width + 1 || r.left < -1; })
          .slice(0, 5).map(name)
      : null;
    const smallTargets = [...document.querySelectorAll('button, a[href], input, select, textarea, [role=button]')]
      .filter(visible)
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width < 44 || r.height < 44; })
      .map((el) => { const r = el.getBoundingClientRect(); return `${name(el)} ${Math.round(r.width)}x${Math.round(r.height)}`; });
    return { overflow, smallTargets, empty: document.body.innerText.trim().length === 0, dir: document.documentElement.dir, lang: document.documentElement.lang };
  });
}

function compare(file) {
  const before = join(here, 'reports', o.baseline, file);
  if (!existsSync(before)) return 'pas de capture précédente';
  const a = PNG.sync.read(readFileSync(before));
  const b = PNG.sync.read(readFileSync(join(out, file)));
  if (a.width !== b.width || a.height !== b.height) return `taille changée : ${a.width}x${a.height} -> ${b.width}x${b.height}`;
  const diff = new PNG({ width: a.width, height: a.height });
  const n = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.1 });
  if (n) writeFileSync(join(out, `diff-${file}`), PNG.sync.write(diff));
  return `${((100 * n) / (a.width * a.height)).toFixed(2)} % de pixels changés`;
}

const results = [];
let scores = null;
let browser;
try {
  if (o.start) {
    if (await reachable()) throw new Error(`${o.url} répond déjà : enlève --start ou libère le port.`);
    server = spawn(o.start, { cwd: resolve(o.cwd), shell: true, stdio: 'ignore', detached: process.platform !== 'win32' });
  }
  const limit = Date.now() + 60_000;
  while (!(await reachable())) {
    if (Date.now() > limit) throw new Error(`${o.url} ne répond pas après 60 s.`);
    await new Promise((r) => setTimeout(r, 400));
  }

  browser = await chromium.launch({ channel: CHANNEL });
  for (const [index, path] of o.pages.split(',').entries()) {
    for (const [size, [width, height]] of Object.entries(SIZES)) {
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
      const page = await context.newPage();
      const errors = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('response', (r) => r.status() >= 400 && errors.push(`HTTP ${r.status()} ${r.url()}`));
      page.on('requestfailed', (r) => errors.push(`Échec réseau ${r.url()}`));
      await page.goto(new URL(path, o.url).href, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      const slug = path.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'accueil';
      const file = `${index + 1}-${slug}-${size}.png`;
      await page.screenshot({ path: join(out, file), fullPage: true });
      const axe = await new AxeBuilder({ page }).analyze();
      results.push({
        path, size, file, errors, ...(await checkPage(page)),
        axe: axe.violations.map((v) => ({ id: v.id, impact: v.impact, count: v.nodes.length, help: v.help, where: v.nodes[0]?.target.join(' ') })),
        change: o.baseline ? compare(file) : undefined,
      });
      await context.close();
    }
  }
  await browser.close();

  if (o.lighthouse) {
    const { default: lighthouse } = await import('lighthouse');
    browser = await chromium.launch({ channel: CHANNEL, args: ['--remote-debugging-port=9333'] });
    const run = await lighthouse(new URL(o.pages.split(',')[0], o.url).href, { port: 9333, logLevel: 'error' });
    const { categories, audits } = run.lhr;
    scores = Object.fromEntries(Object.entries(categories).map(([k, c]) => [k, c.score === null ? null : Math.round(c.score * 100)]));
    scores.LCP = audits['largest-contentful-paint']?.displayValue;
    scores.CLS = audits['cumulative-layout-shift']?.displayValue;
  }
} finally {
  await browser?.close().catch(() => {});
  stopServer();
}

let blocking = 0;
for (const r of results) {
  const serious = r.axe.filter((v) => ['critical', 'serious'].includes(v.impact));
  const bad = [
    r.empty && 'page blanche',
    r.overflow && `débordement horizontal : ${r.overflow.join(', ') || 'élément non identifié'}`,
    r.errors.length && `console/réseau : ${r.errors.join(' | ')}`,
    ...serious.map((v) => `axe ${v.impact} ${v.id} (${v.count}) ${v.where}`),
  ].filter(Boolean);
  blocking += bad.length;
  console.log(`${bad.length ? 'ÉCHEC' : 'OK   '} ${r.file}  [${r.lang} ${r.dir || 'ltr'}]${r.change ? `  ${r.change}` : ''}`);
  bad.forEach((b) => console.log(`        ${b}`));
  if (r.smallTargets.length) console.log(`        à vérifier, cible < 44 px : ${r.smallTargets.join(', ')}`);
}
if (scores) console.log('Lighthouse :', scores);
writeFileSync(join(out, 'report.json'), JSON.stringify({ url: o.url, results, lighthouse: scores }, null, 2));
console.log(`\n${blocking} défaut(s) bloquant(s). Captures : studio/reports/${o.label}/`);
process.exitCode = blocking ? 1 : 0;
