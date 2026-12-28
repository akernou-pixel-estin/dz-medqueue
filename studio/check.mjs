// Tous les contrôles d'un projet, en parallèle.
// Usage : node studio/check.mjs <dossier contenant backend/ et/ou frontend/>
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { adminUrl, startPostgres } from './pg.mjs';

const root = resolve(process.argv[2] ?? '.');
const back = join(root, 'backend');
const front = join(root, 'frontend');
const python = [join(back, '.venv/Scripts/python.exe'), join(back, '.venv/bin/python')].find(existsSync);
const jobs = [];
const skipped = [];
const add = (name, cwd, cmd, args) => jobs.push({ name, cwd, cmd, args });

if (existsSync(back)) {
  if (!python) skipped.push('backend : environnement .venv absent');
  else {
    add('black', back, python, ['-m', 'black', '--check', '-q', '.']);
    add('ruff', back, python, ['-m', 'ruff', 'check', '.']);
    add('pytest', back, python, ['-m', 'pytest', '-q']);
    add('pip-audit', back, python, ['-m', 'pip_audit', '-r', 'requirements.txt', '--progress-spinner', 'off']);
  }
}
if (existsSync(join(front, 'package.json'))) {
  const { scripts = {} } = JSON.parse(readFileSync(join(front, 'package.json'), 'utf8'));
  for (const s of ['lint', 'format:check', 'test', 'build']) {
    if (scripts[s]) add(`front ${s}`, front, 'npm', ['run', '-s', s]);
    else skipped.push(`frontend : script « ${s} » absent`);
  }
  add('npm audit', front, 'npm', ['audit', '--audit-level=high']);
}
if (!jobs.length) {
  console.error(`Rien à contrôler dans ${root}`);
  process.exit(1);
}

const run = ({ name, cwd, cmd, args }) =>
  new Promise((done) => {
    const t = Date.now();
    let out = '';
    const p = spawn(cmd, args, { cwd, shell: cmd === 'npm', env: { ...process.env, ADMIN_DATABASE_URL: adminUrl, PYTHONUTF8: '1' } });
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('error', (e) => done({ name, ok: false, out: String(e), s: 0 }));
    p.on('close', (code) => done({ name, ok: code === 0, out, s: (Date.now() - t) / 1000 }));
  });

const stop = python ? startPostgres() : () => {};
const results = await Promise.all(jobs.map(run));
stop();
for (const r of results) {
  const last = r.out.trim().split('\n').at(-1)?.slice(0, 110) ?? '';
  console.log(`${r.ok ? 'OK   ' : 'ÉCHEC'} ${r.name.padEnd(20)} ${r.s.toFixed(1)} s  ${r.name === 'pytest' ? last : ''}`);
  if (!r.ok) console.log(r.out.trim().split('\n').slice(-40).map((l) => `      ${l}`).join('\n'));
}
skipped.forEach((s) => console.log(`NON FAIT ${s}`));
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
