// API de test : base jetable « medqueue_e2e », remplie à neuf à chaque lancement.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../../backend/', import.meta.url));
const python =
  ['.venv/Scripts/python.exe', '.venv/bin/python'].map((p) => cwd + p).find(existsSync) ?? 'python';
const admin =
  process.env.ADMIN_DATABASE_URL ??
  'postgresql+psycopg://postgres:postgres@127.0.0.1:55432/postgres';
const env = {
  ...process.env,
  PYTHONUTF8: '1',
  ADMIN_DATABASE_URL: admin,
  DATABASE_URL: admin.replace(/\/[^/]*$/, '/medqueue_e2e'),
  FRONTEND_ORIGINS: 'http://localhost:5191',
  EXTERNAL_APIS_ENABLED: 'false',
};
const run = (...args) => {
  const { status } = spawnSync(python, args, { cwd, env, stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
};

const recreate = `
import os, sqlalchemy as sa
e = sa.create_engine(os.environ["ADMIN_DATABASE_URL"], isolation_level="AUTOCOMMIT")
with e.connect() as c:
    c.execute(sa.text("DROP DATABASE IF EXISTS medqueue_e2e WITH (FORCE)"))
    c.execute(sa.text("CREATE DATABASE medqueue_e2e"))
`;
run('-c', recreate);
run('-m', 'alembic', 'upgrade', 'head');
run('seed.py');
const server = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--port', '8011'], {
  cwd,
  env,
  stdio: 'inherit',
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill());
server.on('exit', (code) => process.exit(code ?? 0));
