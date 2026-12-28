// PostgreSQL local pour le développement et les tests, sans Docker.
//   node studio/pg.mjs start   démarre en arrière-plan
//   node studio/pg.mjs stop    arrête
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = Number(process.env.STUDIO_PG_PORT ?? 55432);
export const adminUrl = `postgresql+psycopg://postgres:postgres@127.0.0.1:${port}/postgres`;

/** PostgreSQL refuse un chemin avec un accent : on passe alors par une jonction sans accent. */
function safeRoot() {
  const here = dirname(fileURLToPath(import.meta.url));
  if (/^[\x20-\x7e]*$/.test(here)) return here;
  const link = join(homedir(), '.dz-medqueue', 'studio');
  mkdirSync(dirname(link), { recursive: true });
  // Supprime l'ancien raccourci seulement, jamais le dossier qu'il désigne.
  spawnSync('cmd', ['/c', 'rmdir', link], { stdio: 'ignore' });
  symlinkSync(here, link, 'junction');
  return link;
}

const root = safeRoot();
const data = join(root, '.pgdata');
const os = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[process.platform];
const bin = join(root, 'node_modules', '@embedded-postgres', `${os}-${process.arch}`, 'native', 'bin');

function run(name, args) {
  const r = spawnSync(join(bin, name), args, { stdio: 'ignore', windowsHide: true });
  if (r.error) throw new Error(`${name} introuvable : lancez « npm ci » dans studio/ (${r.error.code})`);
  return r.status;
}

const running = () => existsSync(join(data, 'PG_VERSION')) && run('pg_ctl', ['status', '-D', data]) === 0;
export const stopPostgres = () => run('pg_ctl', ['stop', '-D', data, '-m', 'fast', '-w']);

/** Démarre PostgreSQL s'il ne tourne pas. Renvoie la fonction qui arrête seulement ce qu'on a lancé. */
export function startPostgres() {
  if (running()) return () => {};
  if (!existsSync(join(data, 'PG_VERSION'))) {
    const password = join(root, '.pgpass');
    writeFileSync(password, 'postgres');
    const code = run('initdb', ['-D', data, '-U', 'postgres', '-A', 'scram-sha-256', `--pwfile=${password}`, '-E', 'UTF8', '--locale=C']);
    rmSync(password);
    if (code) throw new Error('initdb a échoué');
  }
  const log = join(root, '.pgdata', 'server.log');
  if (run('pg_ctl', ['start', '-D', data, '-l', log, '-w', '-o', `-p ${port} -h 127.0.0.1`]))
    throw new Error(`PostgreSQL n'a pas démarré. Voir ${log}`);
  return stopPostgres;
}

async function createDatabase(name) {
  const { default: pg } = await import('pg');
  const client = new pg.Client(adminUrl.replace('+psycopg', ''));
  await client.connect();
  const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
  if (!rowCount) await client.query(`CREATE DATABASE ${name}`);
  await client.end();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'stop') stopPostgres();
  else {
    startPostgres();
    await createDatabase('medqueue');
  }
  console.log(process.argv[2] === 'stop' ? 'PostgreSQL arrêté' : `PostgreSQL prêt sur 127.0.0.1:${port}`);
}
