// Les blocages : un bouton visible qui répond « interdit », un écran sans issue.
// Tout passe par des comptes neufs. L'API prépare la situation, l'écran est testé.
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { algiersDay, allowToday, as, fakeTiles, pickHour } from './helpers';

test.describe.configure({ mode: 'default' }); // un défaut ne cache pas les suivants

const DESK = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 } };
const password = process.env.E2E_PASSWORD!;

interface Person {
  id: number;
  name: string;
  email: string;
  token: string;
}
interface Link {
  id: number;
  status: string;
  person: { id: number };
}
interface Row {
  id: number;
  code: string;
  state: string;
  doctor?: { id: number };
}
let http: APIRequestContext;
let ines: Person; // médecin
let adel: Person; // médecin
let lina: Person; // secrétaire
let nora: Person; // secrétaire
let sami: Person; // patient
let tarik: Person; // médecin, son programme du jour est déjà fini

async function call<T>(who: Person | null, method: string, path: string, data?: unknown) {
  const r = await http.fetch(path, {
    method,
    data,
    headers: who ? { Authorization: `Bearer ${who.token}` } : {},
  });
  if (!r.ok()) throw new Error(`${method} ${path} : ${r.status()} ${await r.text()}`);
  return (r.status() === 204 ? undefined : await r.json()) as T;
}

/** Le compte est créé une seule fois, même si un échec relance le processus de test. */
async function account(kind: string, first: string, phone: string, extra: object = {}) {
  const email = `${first.toLowerCase()}.blocage@test.dz`;
  let r = await http.post('/auth/login', { data: { email, password } });
  if (r.status() === 401)
    r = await http.post(`/auth/register${kind}`, {
      data: { email, password, first_name: first, last_name: 'Blocage', phone, ...extra },
    });
  if (!r.ok()) throw new Error(`Compte ${first} : ${await r.text()}`);
  const { access_token: token, user } = (await r.json()) as {
    access_token: string;
    user: { id: number; full_name: string };
  };
  const tokens = JSON.parse(process.env.E2E_TOKENS!) as Record<string, string>;
  process.env.E2E_TOKENS = JSON.stringify({ ...tokens, [first]: token });
  return { id: user.id, name: user.full_name, email, token };
}

const linksOf = (who: Person) => call<Link[]>(who, 'GET', '/staff/links');
const ask = async (secretary: Person, doctor: Person) =>
  (await call<Link[]>(secretary, 'POST', '/staff/links', { doctor_id: doctor.id })).find(
    (x) => x.person.id === doctor.id,
  )!;
const answer = (doctor: Person, link: Link, accept: boolean) =>
  call(doctor, 'PUT', `/staff/links/${link.id}`, { accept });
const join = async (secretary: Person, doctor: Person) =>
  answer(doctor, await ask(secretary, doctor), true);
const openDay = async (secretary: Person, doctor: Person) => {
  await allowToday(
    (who, method, path, data) => call(who === 'desk' ? secretary : doctor, method, path, data),
    doctor.id,
  );
  return call<Row>(secretary, 'POST', '/staff/days', {
    doctor_id: doctor.id,
    starts_at: new Date().toISOString(),
  });
};
/** La première heure libre, demandée au serveur comme le fait l'écran. */
const takeTicket = async (doctor: Person) => {
  const { days } = await call<{ days: { times: string[] }[] }>(
    sami,
    'POST',
    `/doctors/${doctor.id}/agenda`,
    { motif: 'CONTROLE' },
  );
  return call<Row>(sami, 'POST', '/tickets', {
    doctor_id: doctor.id,
    at: days.flatMap((d) => d.times)[0],
    motif: 'CONTROLE',
    description: 'Contrôle habituel',
    symptoms: [],
    has_vehicle: true,
    danger_checked: false,
  });
};

/** Chaque test part de rien : ni rattachement, ni journée ouverte. */
async function clean() {
  for (const x of [...(await linksOf(lina)), ...(await linksOf(nora))])
    await call(x.id ? await owner(x) : lina, 'DELETE', `/staff/links/${x.id}`);
  for (const doctor of [ines, adel]) {
    const days = await call<Row[]>(doctor, 'GET', '/staff/days');
    if (!days.length) continue;
    await join(nora, doctor);
    for (const d of days) await call(nora, 'POST', `/staff/days/${d.id}/close`, { force: true });
    for (const x of await linksOf(nora)) await call(nora, 'DELETE', `/staff/links/${x.id}`);
  }
}
const owner = async (link: Link) =>
  (await linksOf(lina)).some((x) => x.id === link.id) ? lina : nora;

/** Toute réponse d'erreur de l'API pendant le parcours. */
function refusals(page: Page) {
  const seen: string[] = [];
  page.on('response', (r) => {
    if (r.url().startsWith(process.env.E2E_API!) && r.status() >= 400)
      seen.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`);
  });
  page.on('pageerror', (e) => seen.push(String(e)));
  return seen;
}

async function login(page: Page, who: Person) {
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
}

test.beforeAll(async ({ playwright }) => {
  http = await playwright.request.newContext({ baseURL: process.env.E2E_API });
  const [specialties, communes] = await Promise.all([
    call<{ id: number; name_fr: string }[]>(null, 'GET', '/specialties'),
    call<{ id: number }[]>(null, 'GET', '/communes?wilaya=31'),
  ]);
  const doctor = {
    specialty_id: specialties.find((s) => s.name_fr.startsWith('Rhumato'))!.id,
    order_number: '31/4321',
    practice: {
      name: 'Cabinet Blocage',
      address: '1 rue du Test',
      commune_id: communes[0]!.id,
      phone: '041112233',
    },
  };
  ines = await account('/doctor', 'Hiba', '0561100001', doctor);
  adel = await account('/doctor', 'Adel', '0561100002', doctor);
  tarik = await account('/doctor', 'Tarik', '0550990077', doctor);
  lina = await account('/secretary', 'Lina', '0561100003');
  nora = await account('/secretary', 'Nora', '0561100004');
  sami = await account('', 'Sami', '0561100005', { birth_date: '1980-01-01' });
});
test.beforeEach(clean);
test.afterAll(async () => {
  await clean();
  await http.dispose();
});

test('comptes neufs : aucune page du menu ne refuse, et chacun sait quoi faire', async ({
  browser,
}) => {
  const [desk, doctor] = await Promise.all([as(browser, 'Lina', DESK), as(browser, 'Hiba', DESK)]);
  const seen = [refusals(desk), refusals(doctor)];
  for (const [page, first, extra] of [
    [desk, 'Vos médecins', ['/patients', '/bilan', '/reglages', '/profil']],
    [doctor, /journée n'est pas encore/, ['/reglages', '/profil']],
  ] as const) {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: first })).toBeVisible();
    const menu = page.getByRole('navigation').getByRole('link');
    for (const link of await menu.all()) {
      await link.click();
      await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
    }
    for (const path of [...extra, '/notifications', '/notifications/99999999']) {
      await page.goto(path);
      await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
    }
    await expect(page.getByRole('heading', { name: 'Notifications' }).first()).toBeVisible();
  }
  await doctor.goto('/');
  await doctor.getByRole('link', { name: 'Voir mon secrétariat' }).click();
  await expect(doctor.getByText(/Votre secrétaire crée son compte/)).toBeVisible();
  expect(seen.flat()).toEqual([]);
  for (const p of [desk, doctor]) await p.context().close();
});

test('une demande refusée peut être refaite', async ({ browser }) => {
  await answer(ines, await ask(lina, ines), false);
  const desk = await as(browser, 'Lina', DESK);
  const seen = refusals(desk);
  await desk.goto('/');
  await expect(desk.getByText('Refusée', { exact: true })).toBeVisible();
  await desk.getByLabel(/Nom, spécialité/).fill('Hiba Blocage');
  const reply = desk.waitForResponse(
    (r) => r.url().endsWith('/staff/links') && r.request().method() === 'POST',
  );
  await desk
    .getByRole('listitem')
    .filter({ hasText: ines.name })
    .getByRole('button', { name: 'Demander à le rejoindre' })
    .click();
  expect((await reply).status(), 'la nouvelle demande est acceptée par le serveur').toBe(201);
  await expect(desk.getByText('En attente de réponse').first()).toBeVisible();
  expect(seen).toEqual([]);
  await desk.context().close();
});

test('le médecin répond à une demande retirée ou déjà traitée : il n’est pas coincé', async ({
  browser,
}) => {
  const doctor = await as(browser, 'Hiba', DESK);
  const accept = doctor.getByRole('button', { name: 'Accepter' });
  for (const gone of ['retirée', 'traitée']) {
    const link = await ask(lina, ines);
    await doctor.goto('/notifications');
    await doctor
      .getByRole('main')
      .getByRole('link', { name: /Demande de secrétaire/ })
      .first()
      .click();
    await expect(accept).toBeVisible();
    if (gone === 'retirée') await call(lina, 'DELETE', `/staff/links/${link.id}`);
    else await answer(ines, link, true);
    // S'il clique avant la relecture, il lit pourquoi, puis le bouton disparaît.
    await accept.click();
    await expect(accept).toBeHidden({ timeout: 12_000 });
    await expect(doctor.getByRole('link', { name: 'Voir mon secrétariat' })).toBeVisible();
  }
  await doctor.context().close();
});

test('deux médecins : la notification ouvre la fiche dans la bonne file', async ({ browser }) => {
  await join(lina, ines);
  await join(lina, adel);
  await openDay(lina, ines);
  const desk = await as(browser, 'Lina', DESK);
  const seen = refusals(desk);
  await desk.goto('/');
  // Elle ouvre la seconde journée depuis l'écran de la première.
  await desk.getByRole('button', { name: `Ouvrir la journée de ${adel.name}` }).click();
  await desk.getByRole('button', { name: 'Ouvrir la journée', exact: true }).click();
  const tab = (who: Person) => desk.getByRole('button', { name: who.name, exact: true });
  await expect(tab(adel)).toHaveAttribute('aria-pressed', 'true');
  await tab(ines).click();
  const ticket = await takeTicket(adel);
  await call(sami, 'POST', `/tickets/${ticket.id}/on-my-way`);
  await desk.getByRole('button', { name: /Sami Blocage/ }).click({ timeout: 15_000 });
  await expect(desk.getByRole('complementary')).toContainText('Sami Blocage');
  await desk.getByRole('button', { name: /arriv/i }).last().click();
  await expect(desk.getByRole('button', { name: 'Pas encore arrivé' })).toBeVisible();
  expect(seen).toEqual([]);
  await expect(tab(adel)).toHaveAttribute('aria-pressed', 'true');
  await desk.context().close();
});

test('séparation pendant une journée ouverte : la file n’est pas perdue', async ({ browser }) => {
  await join(lina, ines);
  await openDay(lina, ines);
  await takeTicket(ines);
  const [desk, doctor] = await Promise.all([as(browser, 'Lina', DESK), as(browser, 'Hiba', DESK)]);
  await desk.goto('/');
  await expect(desk.getByRole('button', { name: /Sami Blocage/ }).first()).toBeVisible();
  const seen = refusals(doctor);
  await doctor.goto('/cabinet');
  await doctor.getByRole('button', { name: 'Ne plus travailler ensemble' }).click();
  await doctor.getByRole('dialog').getByRole('button', { name: 'Ne plus travailler' }).click();
  await expect(doctor.getByText(/Personne pour le moment/)).toBeVisible();
  // La secrétaire retrouve seule la page où choisir un médecin.
  await expect(desk.getByRole('heading', { name: 'Vos médecins' })).toBeVisible({
    timeout: 15_000,
  });
  // Le médecin a encore sa file, et l'écran lui dit comment en sortir.
  await doctor.getByRole('link', { name: 'Consultation' }).click();
  await expect(doctor.getByText(/Aucune secrétaire ne tient encore/)).toBeVisible();
  await expect(doctor.getByText('Sami Blocage').first()).toBeVisible();
  // Une autre secrétaire reprend la journée et la clôture.
  await join(nora, ines);
  const next = await as(browser, 'Nora', DESK);
  seen.push(...refusals(next));
  await next.goto('/');
  await next.getByRole('button', { name: 'Clôturer', exact: true }).click();
  await next.getByRole('dialog').getByRole('button', { name: 'Clôturer la journée' }).click();
  await expect(next.getByRole('heading', { name: 'Bonjour Nora' })).toBeVisible();
  expect(seen).toEqual([]);
  for (const p of [desk, doctor, next]) await p.context().close();
});

test('un patient qui a déjà un ticket n’est pas envoyé vers un refus', async ({ browser }) => {
  await join(lina, ines);
  await openDay(lina, ines);
  await takeTicket(ines);
  const page = await as(browser, 'Sami', PHONE);
  const seen = refusals(page);
  await page.goto('/medecins');
  await page.getByLabel('Nom ou spécialité').fill('Hiba Blocage');
  await expect(page.getByRole('link', { name: `Appeler ${ines.name}` })).toBeVisible();
  await expect(page.getByRole('link', { name: /Voir mon ticket/ })).toBeVisible();
  // Il peut en vouloir un autre : l'écran dit ce qu'il a, et ce qui reste possible.
  await page.getByRole('link', { name: new RegExp(`Prendre un ticket.*${ines.name}`) }).click();
  await expect(page.getByText(/déjà un ticket chez ce médecin/)).toBeVisible();
  await page.getByLabel(/Contrôle/).check();
  await page.getByLabel('Autre chose, avec vos mots').fill('Encore un contrôle');
  await page.getByRole('radio', { name: 'Oui' }).check();
  await page.getByRole('button', { name: /Choisir le jour/ }).click();
  await expect(page.getByText(/Vous avez déjà votre ticket/)).toBeVisible();
  expect(seen).toEqual([]);
  await page.context().close();
});

test('journée close : le patient et la secrétaire gardent une issue', async ({ browser }) => {
  await join(lina, ines);
  const day = await openDay(lina, ines);
  const ticket = await takeTicket(ines);
  await call(sami, 'POST', `/tickets/${ticket.id}/on-my-way`);
  const [desk, page] = await Promise.all([as(browser, 'Lina', DESK), as(browser, 'Sami', PHONE)]);
  const seen = [refusals(desk), refusals(page)];
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Je ne viens plus' })).toBeVisible();
  await call(lina, 'POST', `/staff/days/${day.id}/close`, { force: true });
  await expect(page.getByText(/clôturé/).first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Je ne viens plus' })).toBeHidden();
  // Le lien de la notification mène encore quelque part.
  await desk.goto('/notifications');
  await desk
    .getByRole('main')
    .getByRole('link', { name: /Sami Blocage/ })
    .first()
    .click();
  const open = desk.getByRole('button', { name: 'Ouvrir la fiche du patient' });
  await expect(open).toBeVisible();
  await open.click();
  await expect(desk.getByRole('heading', { name: /Sami Blocage/ })).toBeVisible();
  expect(seen.flat()).toEqual([]);
  for (const p of [desk, page]) await p.context().close();
});

test('un médecin sans programme : il règle sa semaine, et le patient peut choisir', async ({
  browser,
}) => {
  const [doctor, page] = await Promise.all([as(browser, 'Hiba', DESK), as(browser, 'Sami', PHONE)]);
  const seen = [refusals(doctor), refusals(page)];
  await call(ines, 'PUT', `/staff/doctors/${ines.id}/week`, { hours: [] });
  await page.goto('/medecins');
  await page.getByLabel('Nom ou spécialité').fill('Hiba Blocage');
  await expect(page.getByText(/Pas encore d'heures en ligne/)).toBeVisible();
  await expect(page.getByRole('link', { name: /Prendre un ticket.*Hiba/ })).toBeHidden();

  await doctor.goto('/cabinet');
  await expect(doctor.getByText(/Aucun jour n'est réglé/)).toBeVisible();
  const monday = doctor.getByRole('group', { name: 'lundi' });
  await monday.getByRole('switch').click();
  await monday.getByLabel('Début').fill('17:00');
  await expect(doctor.getByText('La fin doit être après le début, et')).toBeVisible();
  await monday.getByLabel('Début').fill('09:00');
  await monday.getByRole('button', { name: /Recopier partout/ }).click();
  await doctor.getByRole('button', { name: 'Enregistrer les horaires' }).click();
  await expect(doctor.getByText(/Horaires enregistrés/)).toBeVisible();

  const take = page.getByRole('link', { name: /Prendre un ticket.*Hiba/ });
  await expect(take).toBeVisible({ timeout: 20_000 });
  await take.click();
  await page.getByLabel(/Contrôle/).check();
  await page.getByLabel('Autre chose, avec vos mots').fill('Contrôle du dos');
  await page.getByRole('radio', { name: 'Oui' }).check();
  await pickHour(page, { day: 1 });
  await page.getByRole('button', { name: 'Prendre mon ticket' }).click();
  await expect(page.getByRole('heading', { name: 'Votre heure' })).toBeVisible();
  // Il change d'avis : l'heure redevient libre.
  await page.getByRole('button', { name: 'Je ne viens plus' }).click();
  await page.getByRole('button', { name: 'Libérer ma place' }).click();
  await expect(page.getByText('Cela ne compte pas comme une absence')).toBeVisible();
  await call(ines, 'PUT', `/staff/doctors/${ines.id}/week`, { hours: [] });
  expect(seen.flat()).toEqual([]);
  for (const p of [doctor, page]) await p.context().close();
});

test('les heures du jour sont passées : la secrétaire peut encore ouvrir et travailler', async ({
  browser,
}) => {
  test.skip([5, 6].includes(new Date(algiersDay()).getUTCDay()), 'vendredi et samedi : fermé');
  await join(nora, tarik);
  await call(tarik, 'PUT', `/staff/doctors/${tarik.id}/week`, {
    hours: [0, 1, 2, 3, 6].map((weekday) => ({ weekday, opens: '00:00', closes: '00:01' })),
  });
  const desk = await as(browser, 'Nora', DESK);
  const seen = refusals(desk);
  await desk.goto('/semaine');
  const today = desk.getByRole('main').getByRole('listitem').first();
  await expect(today).toContainText('Terminé');
  await today.getByRole('button').click();
  await expect(desk.getByRole('button', { name: 'Fermer ce jour' })).toBeHidden();
  await desk.getByRole('link', { name: 'Ouvrir quand même' }).click();
  await expect(desk.getByText(/Les heures prévues aujourd'hui sont passées/)).toBeVisible();
  await desk.getByRole('button', { name: 'Ouvrir la journée', exact: true }).click();
  await desk.getByRole('button', { name: 'Ajouter un patient' }).click();
  await desk.getByLabel('Nom du patient').fill('Patient Du Soir');
  await desk.getByRole('button', { name: 'Ajouter à la file' }).click();
  await expect(desk.getByText(/Patient Du Soir : ticket/)).toBeVisible();
  expect(seen).toEqual([]);
  const [day] = await call<Row[]>(tarik, 'GET', '/staff/days');
  await call(nora, 'POST', `/staff/days/${day!.id}/close`, { force: true });
  await desk.context().close();
});

test('un jour rouvert : le patient le voit, et reprend une heure même si le trajet est long', async ({
  browser,
}) => {
  await join(lina, ines);
  const [desk, page] = await Promise.all([as(browser, 'Lina', DESK), as(browser, 'Sami', PHONE)]);
  const seen = [refusals(desk), refusals(page)];
  const day = await openDay(lina, ines);
  const old = await takeTicket(ines);
  await page.goto(`/tickets/${old.id}`);
  await call(lina, 'POST', `/staff/days/${day.id}/close`, { force: true });
  await expect(page.getByText('Le cabinet a clôturé cette journée')).toBeVisible({
    timeout: 20_000,
  });

  // Rouvert pour peu de temps : moins que le trajet compté pour ce patient.
  await call(lina, 'POST', '/staff/days', {
    doctor_id: ines.id,
    starts_at: new Date().toISOString(),
    ends_at: new Date(Date.now() + 28 * 60_000).toISOString(),
  });
  await expect(page.getByRole('heading', { name: 'Ce jour est rouvert' })).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole('link', { name: 'Reprendre une heure' }).click();
  await page.getByLabel(/Contrôle/).check();
  await page.getByLabel('Autre chose, avec vos mots').fill('Contrôle du dos');
  await page.getByRole('radio', { name: 'Oui' }).check();
  await page.getByRole('button', { name: "Choisir le jour et l'heure" }).click();
  const today = page.getByRole('group', { name: 'Jour' }).getByRole('button').first();
  await expect(today).toContainText('Ouvert');
  await today.click();
  await page.getByText('Je suis déjà près du cabinet').click();
  await page
    .getByRole('button', { name: /^\d\d:\d\d$/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Prendre mon ticket' }).click();
  await expect(page.getByRole('button', { name: 'Je ne viens plus' })).toBeVisible();
  await desk.goto('/');
  await expect(desk.getByText('Sami Blocage').first()).toBeVisible();
  await page.goto('/messages');
  await expect(page.getByText('Journée rouverte').first()).toBeVisible();
  expect(seen.flat()).toEqual([]);
  for (const p of [desk, page]) await p.context().close();
});

test('un autre compte dans le même onglet ne garde rien du premier', async ({ browser }) => {
  await join(lina, ines);
  await join(nora, adel);
  await openDay(lina, ines);
  await openDay(nora, adel);
  const context = await browser.newContext(DESK);
  await fakeTiles(context);
  const page = await context.newPage();
  const seen = refusals(page);
  await page.goto('/cabinet');
  await login(page, lina);
  await expect(page.getByRole('heading', { name: ines.name })).toBeVisible();
  await page.getByRole('link', { name: 'Réglages' }).click();
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await login(page, nora);
  await page.getByRole('link', { name: 'File du jour' }).click();
  await expect(page.getByRole('heading', { name: adel.name })).toBeVisible();
  await page.getByRole('button', { name: 'Ajouter un patient' }).click();
  await page.getByLabel('Nom du patient').fill('Sans Compte');
  await page.getByRole('button', { name: 'Ajouter à la file' }).click();
  await expect(page.getByText(/Sans Compte : ticket/)).toBeVisible();
  expect(seen).toEqual([]);
  // Sa journée n'a jamais été clôturée : c'est celle de la personne d'avant.
  await expect(page.getByText('La journée affichée a été clôturée.')).toBeHidden();
  await context.close();
});

test('un onglet garde son compte quand un autre se connecte à côté', async ({ browser }) => {
  await join(lina, ines);
  await openDay(lina, ines);
  const context = await browser.newContext(DESK);
  await fakeTiles(context);
  const desk = await context.newPage();
  const seen = refusals(desk);
  await desk.goto('/cabinet');
  await login(desk, lina);
  await expect(desk.getByRole('heading', { name: ines.name })).toBeVisible();
  const doctor = await context.newPage();
  await doctor.goto('/');
  await doctor.getByRole('link', { name: 'Réglages' }).click();
  await doctor.getByRole('button', { name: 'Se déconnecter' }).click();
  await login(doctor, ines);
  await expect(doctor.getByRole('link', { name: 'Mon cabinet' })).toBeVisible();
  // L'ancien onglet, même rechargé, agit toujours au nom de la secrétaire.
  for (const name of ['Avant Recharge', 'Apres Recharge']) {
    await desk.bringToFront();
    await desk.getByRole('button', { name: 'Ajouter un patient' }).click();
    await desk.getByLabel('Nom du patient').fill(name);
    await desk.getByRole('button', { name: 'Ajouter à la file' }).click();
    await expect(desk.getByText(new RegExp(`${name} : ticket`))).toBeVisible();
    await desk.reload();
  }
  expect(seen).toEqual([]);
  await context.close();
});

test('un numéro changé au profil est celui que voit le patient', async ({ browser }) => {
  const [doctor, page] = await Promise.all([as(browser, 'Hiba', DESK), as(browser, 'Sami', PHONE)]);
  const seen = [refusals(doctor), refusals(page)];
  const phone = `0770${String(Date.now()).slice(-6)}`;
  await doctor.goto('/profil/modifier');
  await doctor.getByLabel('Téléphone', { exact: true }).fill(phone);
  await doctor.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(doctor.getByText(phone).first()).toBeVisible();
  await page.goto('/medecins');
  await page.getByLabel('Nom ou spécialité').fill('Hiba Blocage');
  await expect(page.getByRole('link', { name: `Appeler ${ines.name}` })).toHaveAttribute(
    'href',
    `tel:${phone}`,
  );
  await page.goto('/messages/99999999');
  await expect(page.getByRole('link', { name: 'Profil' })).toBeVisible();
  expect(seen.flat()).toEqual([]);
  for (const p of [doctor, page]) await p.context().close();
});
