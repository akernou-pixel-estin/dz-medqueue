import { request } from '@playwright/test';

const PEOPLE = [
  'patient',
  'sofiane',
  'yacine',
  'omar',
  'meriem',
  'houria',
  'secretaire',
  'medecin',
  'cardio',
  'medecin.akbou',
  'orthopediste',
];

/** Une seule connexion par compte, transmise aux tests par l'environnement. */
export default async function setup() {
  const api = await request.newContext({ baseURL: process.env.E2E_API });
  const tokens: Record<string, string> = {};
  for (const name of PEOPLE) {
    const r = await api.post('/auth/login', {
      data: { email: `${name}@demo.dz`, password: process.env.E2E_PASSWORD },
    });
    if (!r.ok()) throw new Error(`Connexion de ${name} : ${await r.text()}`);
    tokens[name] = ((await r.json()) as { access_token: string }).access_token;
  }
  process.env.E2E_TOKENS = JSON.stringify(tokens);
  const found = await api.get('/staff/patients?search=karim', {
    headers: { Authorization: `Bearer ${tokens.secretaire}` },
  });
  process.env.E2E_KARIM = String(((await found.json()) as { id: number }[])[0]!.id);
  await api.dispose();
}
