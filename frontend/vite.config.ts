import { readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// L'aperçu local reçoit les mêmes en-têtes de sécurité qu'en ligne : les tests les vérifient.
interface Header {
  key: string;
  value: string;
}
const online = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
  headers: { headers: Header[] }[];
};
const headers = Object.fromEntries(
  (online.headers[0]?.headers ?? []).map(({ key, value }) => [
    key,
    value.replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:*"),
  ]),
);

export default defineConfig({ plugins: [react(), tailwindcss()], preview: { headers } });
