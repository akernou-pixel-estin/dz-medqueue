import { type Browser, type BrowserContext, type Page } from '@playwright/test';

const TILE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/** Le fond de carte vient d'OpenStreetMap : les tests ne chargent pas ses serveurs. */
export const fakeTiles = (context: BrowserContext) =>
  context.route('https://tile.openstreetmap.org/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: TILE }),
  );

/** Ouvre une page déjà connectée. La connexion par formulaire a son propre test. */
export async function as(
  browser: Browser,
  name: string,
  options: Parameters<Browser['newPage']>[0] = {},
  lang = 'fr',
  prefs: object = {},
) {
  const context = await browser.newContext({ reducedMotion: 'reduce', ...options });
  await fakeTiles(context);
  const page = await context.newPage();
  const tokens = JSON.parse(process.env.E2E_TOKENS!) as Record<string, string>;
  // La question sur la position a son propre test : ailleurs, elle est déjà passée.
  const [, claims] = tokens[name]!.split('.');
  const asked = Number(JSON.parse(Buffer.from(claims!, 'base64url').toString()).sub);
  await page.addInitScript(
    ([token, l, p]) => {
      localStorage.setItem('medqueue.token', token!);
      localStorage.setItem('medqueue.lang', l!);
      localStorage.setItem('medqueue.prefs', p!);
    },
    [tokens[name], lang, JSON.stringify({ asked, ...prefs })],
  );
  return page;
}

/** Toute erreur de console ou requête en échec inattendue est retenue. */
export function watch(page: Page) {
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(String(e)));
  return problems;
}

/** Deuxième temps du ticket : le premier jour libre, ou le énième, puis une heure. */
export async function pickHour(page: Page, options: { day?: number; last?: boolean } = {}) {
  const { day = 0, last = false } = options;
  await page.getByRole('button', { name: "Choisir le jour et l'heure" }).click();
  await page
    .getByRole('group', { name: 'Jour' })
    .getByRole('button', { disabled: false })
    .nth(day)
    .click();
  const hours = page.getByRole('button', { name: /^\d\d:\d\d$/ });
  await (last ? hours.last() : hours.first()).click();
}

const DAY = 86_400_000;
/** Le jour à Alger dans `n` jours, écrit comme dans l'API. */
export const algiersDay = (n = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers' }).format(Date.now() + n * DAY);

/** Un vendredi ou un samedi ne s'ouvre pas sans l'accord du médecin, même pour les tests. */
export async function allowToday(
  call: <T>(who: 'desk' | 'doctor', method: string, path: string, data?: unknown) => Promise<T>,
  doctorId: number,
) {
  const day = algiersDay();
  if (![5, 6].includes(new Date(day).getUTCDay())) return;
  type Answer = { days: { day: string; status: string; request: { id: number } | null }[] };
  const now = (await call<Answer>('desk', 'GET', `/staff/doctors/${doctorId}/week`)).days[0]!;
  if (now.status !== 'FERME') return;
  const body = { day, opens: '00:00', closes: '23:59' };
  const week = await call<Answer>('desk', 'POST', `/staff/doctors/${doctorId}/openings`, body);
  await call('doctor', 'PUT', `/staff/openings/${week.days[0]!.request!.id}`, { accept: true });
}

/** Un compte neuf reçoit la question sur sa position : on répond « Pas maintenant ». */
export const laterForGps = (page: Page) =>
  page.addLocatorHandler(page.getByRole('dialog', { name: 'Partager votre position ?' }), () =>
    page.getByRole('button', { name: 'Pas maintenant' }).click(),
  );
