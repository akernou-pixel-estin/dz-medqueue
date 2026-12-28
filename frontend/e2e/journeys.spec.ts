import { expect, test, type Page } from '@playwright/test';
import { algiersDay, allowToday, as, fakeTiles, pickHour, watch, laterForGps } from './helpers';

const PDF = Buffer.from('%PDF-1.4 essai');

// Une seule file réelle est partagée : les parcours se suivent, dans l'ordre d'une journée.
test.describe.configure({ mode: process.env.E2E_ALL ? 'default' : 'serial' });

test('connexion refusée, puis acceptée avec le bon mot de passe', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Vous travaillez dans un cabinet/ }).click();
  await page.getByLabel('Email').fill('secretaire@demo.dz');
  await page.getByLabel('Mot de passe', { exact: true }).fill('mauvais-mot-de-passe');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('alert')).toHaveText('Email ou mot de passe incorrect.');
  await page.getByLabel('Mot de passe', { exact: true }).fill(process.env.E2E_PASSWORD!);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: '8 patients en attente' })).toBeVisible();
  await page.getByRole('link', { name: 'Réglages' }).click();
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page.getByRole('heading', { name: 'Connexion au cabinet' })).toBeVisible();
});

test('un nouveau patient s’inscrit, prend un ticket, puis libère sa place', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await fakeTiles(context);
  const page = await context.newPage();
  await laterForGps(page);
  const problems = watch(page);
  await page.goto('/inscription');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByText('Entrez un numéro algérien')).toBeVisible();

  await page.getByLabel('Prénom').fill('Test');
  await page.getByLabel('Nom', { exact: true }).fill('Parcours');
  await page.getByLabel('Date de naissance').fill('1958-03-12');
  await page.getByLabel('Téléphone').fill('0550 99 88 77');
  await page.getByLabel('Email').fill('parcours@test.dz');
  const [secret, again] = ['Mot de passe', 'Confirmez le mot de passe'].map((name) =>
    page.getByLabel(name, { exact: true }),
  );
  // Un mot de passe faible, puis deux mots de passe différents : l'écran dit pourquoi.
  await secret!.fill('azerty12345');
  await expect(page.getByText('Facile à deviner')).toBeVisible();
  await secret!.fill(process.env.E2E_PASSWORD!);
  await expect(page.getByText(/^(Très solide|Solide)$/)).toBeVisible();
  await again!.fill('autre');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByText('Les deux mots de passe sont différents.')).toBeVisible();
  await again!.fill(process.env.E2E_PASSWORD!);
  await expect(page.getByText('Les deux mots de passe sont identiques.')).toBeVisible();
  // « Je préfère ne pas répondre » grise les deux listes.
  await page.getByLabel('Je préfère ne pas répondre').check();
  await expect(page.getByLabel(/Wilaya/)).toBeDisabled();
  await expect(page.getByLabel(/Votre commune/)).toBeDisabled();
  await page.getByLabel('Je préfère ne pas répondre').uncheck();
  // Les communes suivent la wilaya choisie.
  await page.getByLabel(/Wilaya/).selectOption('16');
  await expect(page.getByLabel(/Votre commune/).getByRole('option', { name: 'Akbou' })).toHaveCount(
    0,
  );
  await page.getByLabel(/Wilaya/).selectOption('6');
  await page.getByLabel(/Votre commune/).selectOption({ label: 'Akbou' });
  await page.getByRole('button', { name: 'Créer mon compte' }).click();

  // Recherche sans accent, puis appel et ticket depuis le résultat.
  await page.getByLabel('Nom ou spécialité').fill('cardio bejaia');
  await expect(page.getByRole('main').getByRole('status')).toContainText('1 médecin');
  await expect(page.getByRole('link', { name: /Prendre un ticket, Dr Farid/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Appeler Dr Farid Ouali' })).toHaveAttribute(
    'href',
    'tel:0661000002',
  );
  await page.getByRole('link', { name: /Prendre un ticket, Dr Farid Ouali/ }).click();
  const take = page.getByRole('button', { name: 'Prendre mon ticket' });
  await expect(page.getByRole('button', { name: /Choisir le jour/ })).toBeDisabled();
  await page.getByLabel(/Contrôle/).check();
  await page.getByLabel('Autre chose, avec vos mots').fill('Contrôle de ma tension');
  await page.getByRole('radio', { name: 'Oui' }).check();
  const files = page.getByLabel('Joindre un fichier').first();
  await files.setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await expect(page.getByText('Choisissez un PDF ou une image')).toBeVisible();
  await files.setInputFiles({ name: 'analyse.pdf', mimeType: 'application/pdf', buffer: PDF });
  await pickHour(page, { last: true });
  await take.click();
  await expect(page.getByText('2 personnes avant vous')).toBeVisible();
  await expect(page.getByText('analyse.pdf')).toBeVisible();
  await expect(page.getByText(/min de trajet/)).toBeVisible();

  await page.getByRole('button', { name: 'QR code' }).click();
  await expect(page.getByRole('dialog').locator('svg').last()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'QR code' })).toBeFocused();
  await page.getByRole('button', { name: 'Je pars' }).click();
  await expect(page.getByText('Le cabinet sait que vous êtes en route')).toBeVisible();

  await page.getByRole('button', { name: 'Je ne viens plus' }).click();
  await page.getByRole('button', { name: 'Libérer ma place' }).click();
  await expect(page.getByText('Cela ne compte pas comme une absence')).toBeVisible();
  await page.getByRole('link', { name: 'Historique' }).click();
  await expect(page.getByText('Annulé par le patient')).toBeVisible();
  expect(problems).toEqual([]);
  await context.close();
});

test('une urgence grave est orientée avant de donner un ticket', async ({ browser }) => {
  const page = await as(browser, 'patient', { viewport: { width: 390, height: 844 } });
  await page.goto('/medecins/2');
  await page.getByLabel(/Urgence/).check();
  await expect(page.getByText(/SAMU au 115/)).toBeVisible();
  const next = page.getByRole('button', { name: /Choisir le jour/ });
  await expect(next).toBeDisabled();
  await page.getByLabel('Non, aucun de ces signes').check();
  // Un symptôme touché suffit, avec sa force : rien à écrire.
  await page.getByRole('button', { name: 'Cœur qui bat vite ou mal' }).click();
  await expect(page.getByText(/Il manque/)).toContainText('la force de la gêne');
  await page.getByRole('radio', { name: 'Beaucoup' }).check();
  await page.getByRole('radio', { name: 'Non', exact: true }).check();
  await expect(next).toBeEnabled();

  // Un signe grave écrit dans une simple consultation déclenche la même orientation.
  await page.getByLabel(/Consultation/).check();
  await page.getByRole('button', { name: "Je n'arrive plus à respirer" }).click();
  await expect(page.getByRole('alert')).toContainText('115');
  await page.getByRole('button', { name: "Je n'arrive plus à respirer" }).click();
  await expect(page.getByRole('alert')).toBeHidden();
  await page.getByLabel('Autre chose, avec vos mots').fill("J'ai très mal à la poitrine");
  await pickHour(page);
  await page.getByRole('button', { name: 'Prendre mon ticket' }).click();
  await expect(page.getByRole('alert')).toContainText('115');
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 0.9 });
  await expect(next).toBeDisabled();
  await page.context().close();
});

test('la patiente laisse passer un patient plus pressé', async ({ browser }) => {
  const phone = { viewport: { width: 390, height: 844 } };
  const [samia, yacine] = await Promise.all([
    as(browser, 'patient', phone),
    as(browser, 'yacine', phone),
  ]);
  const problems = [samia, yacine].flatMap((p) => watch(p));
  await Promise.all([samia.goto('/'), yacine.goto('/')]);
  await expect(samia.getByText(/Sans réponse avant/)).toBeVisible();
  await expect(yacine.getByText('Vous passerez peut-être plus tôt')).toBeVisible();
  await expect(yacine.getByText('4 personnes avant vous')).toBeVisible();
  await samia.getByRole('button', { name: 'Oui, je cède' }).click();
  await expect(samia.getByText('4 personnes avant vous')).toBeVisible();
  await expect(yacine.getByText('3 personnes avant vous')).toBeVisible();
  await yacine.getByRole('link', { name: 'Messages' }).click();
  await expect(yacine.getByText(/Confirmé : vous passez plus tôt/)).toBeVisible();
  expect(problems).toEqual([]);
  for (const p of [samia, yacine]) await p.context().close();
});

test('un document joint est ouvert par le médecin, pas par la secrétaire', async ({ browser }) => {
  const [sofiane, doctor, desk] = await Promise.all([
    as(browser, 'sofiane'),
    as(browser, 'cardio'),
    as(browser, 'secretaire'),
  ]);
  const problems = [sofiane, doctor, desk].flatMap((p) => watch(p));
  await sofiane.goto('/');
  await sofiane
    .getByLabel('Joindre un fichier')
    .first()
    .setInputFiles({ name: 'ordonnance.pdf', mimeType: 'application/pdf', buffer: PDF });
  await expect(sofiane.getByText('ordonnance.pdf')).toBeVisible();
  await doctor.goto('/');
  // Il lit le dossier d'un patient avant son tour.
  await doctor.getByRole('button', { name: /Sofiane Belkacem/ }).click();
  await doctor.getByRole('button', { name: 'ordonnance.pdf' }).click();
  await expect(doctor.getByRole('link', { name: 'Ouvrir ordonnance.pdf' })).toBeVisible();
  await desk.goto('/');
  await desk.getByRole('button', { name: 'Dr Farid Ouali' }).click();
  await desk.getByRole('button', { name: /^1 Sofiane Belkacem/ }).click();
  await expect(desk.getByText('1 document, réservé au médecin')).toBeVisible();
  await expect(desk.getByRole('button', { name: 'ordonnance.pdf' })).toBeHidden();
  expect(problems).toEqual([]);
  for (const p of [sofiane, doctor, desk]) await p.context().close();
});

test('le profil et les réglages : photo, langue, nuit, mot de passe', async ({ browser }) => {
  const page = await as(browser, 'yacine', { viewport: { width: 390, height: 844 } });
  const problems = watch(page);
  await page.goto('/profil');
  await page.getByRole('link', { name: 'Modifier le profil' }).click();
  await page.getByLabel('Téléphone').fill('0551 22 33 44');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('0551223344')).toBeVisible();
  const photo = await page.screenshot(); // une vraie image, à réduire avant l'envoi
  await page
    .getByLabel('Ajouter une photo')
    .first()
    .setInputFiles({ name: 'moi.png', mimeType: 'image/png', buffer: photo });
  await expect(page.locator('main img')).toBeVisible();
  await page.getByRole('link', { name: 'Réglages' }).click();
  await page.getByText('Nuit', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByText('Mode simple').click();
  await expect(page.locator('html')).toHaveAttribute('data-simple');
  await page.getByText('Changer le mot de passe').click();
  await page.getByLabel('Mot de passe actuel').fill('pas-le-bon-mot');
  await page.getByLabel('Nouveau mot de passe').fill('Un-autre-mot-2-passe');
  await page.getByLabel('Confirmez le mot de passe').fill('Un-autre-mot-2-passe');
  await page.getByRole('button', { name: 'Changer', exact: true }).click();
  await expect(page.getByText('Le mot de passe actuel est incorrect.')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByText('English', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await page.getByText('العربية', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  expect(problems.filter((x) => !x.includes('422'))).toEqual([]);
  await page.context().close();
});

test('un médecin et une secrétaire créent leur compte et travaillent ensemble', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  // Deux onglets du même navigateur, comme lors d'un essai sur un seul ordinateur.
  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    reducedMotion: 'reduce',
  });
  await fakeTiles(context);
  const open = () => context.newPage();
  const person = async (page: Page, first: string, last: string, phone: string, mail: string) => {
    await page.getByLabel('Prénom').fill(first);
    await page.getByLabel('Nom', { exact: true }).fill(last);
    await page.getByLabel('Téléphone', { exact: true }).fill(phone);
    await page.getByLabel('Email').fill(mail);
    await page.getByLabel('Mot de passe', { exact: true }).fill(process.env.E2E_PASSWORD!);
    await page.getByLabel('Confirmez le mot de passe').fill(process.env.E2E_PASSWORD!);
  };
  const [doctor, desk] = await Promise.all([open(), open()]);
  const problems = [doctor, desk].flatMap((p) => watch(p));

  await Promise.all([doctor.goto('/cabinet'), desk.goto('/cabinet/secretaire')]);
  await doctor.getByRole('link', { name: 'Inscrire mon cabinet' }).click();
  await person(doctor, 'Ines', 'Kaddour', '0561000001', 'ines@test.dz');
  await doctor.getByRole('button', { name: 'Continuer' }).click();
  await doctor.getByLabel(/Numéro d'inscription/).fill('06/1234');
  await doctor.getByLabel('Chercher une spécialité').fill('nephro');
  await doctor.getByRole('button', { name: 'Néphrologie' }).click();
  await doctor.getByRole('button', { name: 'Continuer' }).click();
  await doctor.getByLabel('Nom du cabinet').fill('Cabinet Kaddour');
  await doctor.getByLabel('Téléphone du cabinet').fill('034 11 22 33');
  await doctor.getByLabel(/Wilaya/).selectOption('6');
  await doctor.getByLabel(/commune/i).selectOption({ label: 'Tichy' });
  await doctor.getByLabel('Adresse', { exact: true }).fill('4 rue du Port');
  await doctor.getByRole('button', { name: 'Inscrire mon cabinet' }).click();
  await expect(doctor.getByRole('heading', { name: /journée n'est pas encore/ })).toBeVisible();
  await expect(doctor.getByText(/Aucune secrétaire ne tient encore/)).toBeVisible();
  await doctor.getByRole('link', { name: 'Mon cabinet' }).click();
  await expect(doctor.getByRole('heading', { name: 'Cabinet Kaddour' })).toBeVisible();

  await person(desk, 'Lamia', 'Saadi', '0561000002', 'lamia@test.dz');
  await desk.getByRole('button', { name: 'Créer mon compte' }).click();
  await desk.getByLabel(/Nom, spécialité/).fill('kaddour');
  // La liste se filtre : un seul médecin reste, puis elle demande.
  const ask = desk.getByRole('button', { name: 'Demander à le rejoindre' });
  await expect(ask).toHaveCount(1);
  await ask.click();
  await expect(desk.getByText('En attente de réponse').first()).toBeVisible();
  // Tant que le médecin n'a pas répondu, elle ne voit ni file ni patients.
  await expect(desk.getByRole('link', { name: 'Patients' })).toBeHidden();

  // Le médecin répond depuis sa notification, dans l'autre onglet : chacun garde son compte.
  await doctor.getByRole('link', { name: /Demande de secrétaire/ }).click({ timeout: 15_000 });
  await expect(doctor.getByRole('link', { name: /Secrétaire.*0561 00 00 02/ })).toBeVisible();
  await doctor.getByRole('button', { name: 'Accepter' }).click();
  await expect(doctor.getByRole('button', { name: 'Accepter' })).toBeHidden();
  await expect(doctor.getByRole('link', { name: 'Voir mon secrétariat' })).toBeVisible();
  await expect(desk.getByRole('heading', { name: 'Bonjour Lamia' })).toBeVisible({
    timeout: 15_000,
  });

  // Elle ouvre la journée ; le médecin la voit, et lui écrit.
  const pages = { desk, doctor };
  const call = <T>(who: keyof typeof pages, method: string, path: string, data?: unknown) =>
    pages[who].evaluate(
      async ([api, m, p, d]) => {
        const r = await fetch(`${api}${p}`, {
          method: m!,
          body: d,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionStorage.getItem('medqueue.token')}`,
          },
        });
        return (await r.json()) as unknown;
      },
      [process.env.E2E_API!, method, path, data === undefined ? null : JSON.stringify(data)],
    ) as Promise<T>;
  const [{ id: doctorId }] = await call<[{ id: number }]>('desk', 'GET', '/staff/doctors');
  await allowToday(call, doctorId);
  await desk.reload();
  await desk.getByRole('button', { name: 'Vent', exact: true }).click();
  await desk.getByRole('button', { name: 'Réduite' }).click();
  await expect(desk.getByText('équipe réduite')).toBeVisible();
  await desk.getByRole('button', { name: 'Ouvrir la journée' }).click();
  await expect(desk.getByText('La file est vide')).toBeVisible();
  await doctor.getByRole('link', { name: 'Consultation' }).click();
  await expect(doctor.getByRole('heading', { name: 'Personne à appeler' })).toBeVisible({
    timeout: 15_000,
  });
  await doctor.getByLabel('Écrire à votre secrétaire').fill('Je suis là');
  await doctor.keyboard.press('Enter');
  // Le bandeau annonce le message ; la secrétaire l'ouvre et répond sur place.
  await desk
    .getByRole('status')
    .getByRole('link', { name: /Je suis là/ })
    .click();
  await expect(desk.getByRole('heading', { name: 'Dr Ines Kaddour' })).toBeVisible();
  await desk.getByRole('button', { name: 'Plein écran' }).click();
  await desk.getByRole('dialog').getByLabel('Répondre à Dr Ines Kaddour').fill('Je vous écoute');
  await desk.keyboard.press('Enter');
  await expect(desk.getByRole('dialog').getByText(/envoyé/i)).toBeVisible();
  await desk.getByRole('button', { name: 'Quitter le plein écran' }).click();
  await expect(doctor.getByText('Je vous écoute')).toBeVisible({ timeout: 15_000 });
  await desk.getByRole('link', { name: 'File du jour' }).click();

  // Le médecin ajuste ses durées, pas la météo. La secrétaire règle tout, puis clôture.
  await doctor.getByRole('link', { name: 'Suivi du jour' }).click();
  await expect(doctor.getByText('Vent', { exact: true })).toBeVisible();
  await doctor.getByRole('button', { name: 'Ajuster mes horaires et durées' }).click();
  await expect(doctor.getByRole('dialog').getByText('Météo')).toBeHidden();
  await doctor.getByLabel("Durée d'une consultation").fill('25');
  await doctor.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(doctor.getByRole('dialog')).toBeHidden();
  await expect(doctor.getByText('25 min')).toBeVisible();
  await desk.getByRole('button', { name: 'Modifier la journée' }).click();
  const dialog = desk.getByRole('dialog');
  // Son formulaire peut dater d'avant le changement du médecin : il ne doit pas l'effacer.
  await dialog.getByRole('button', { name: 'Grève' }).click();
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialog).toBeHidden();
  await expect(doctor.getByText('Grève')).toBeVisible();
  await expect(doctor.getByText('25 min')).toBeVisible();
  await desk.getByRole('button', { name: 'Clôturer', exact: true }).click();
  await dialog.getByRole('button', { name: 'Clôturer la journée' }).click();
  await expect(desk.getByRole('heading', { name: 'Bonjour Lamia' })).toBeVisible();
  await expect(doctor.getByRole('heading', { name: /journée n'est pas encore/ })).toBeVisible({
    timeout: 25_000,
  });
  expect(problems).toEqual([]);
  await context.close();

  // Un patient voit les deux numéros saisis, chacun avec son propriétaire.
  const samia = await as(browser, 'patient', { viewport: { width: 390, height: 844 } });
  await samia.goto('/medecins');
  await samia.getByLabel(/Nom ou spécialité/).fill('kaddour');
  await expect(
    samia.getByRole('link', { name: /Appeler Cabinet Kaddour.*034 11 22 33/ }),
  ).toBeVisible();
  await expect(
    samia.getByRole('link', { name: /Appeler Dr Ines Kaddour.*0561 00 00 01/ }),
  ).toBeVisible();
  await samia.context().close();
});

test('une urgence avance seulement avec l’accord des patients devant', async ({ browser }) => {
  const phone = { viewport: { width: 390, height: 844 } };
  const [desk, omar, meriem, samia] = await Promise.all([
    as(browser, 'secretaire', { viewport: { width: 1440, height: 900 } }),
    as(browser, 'omar', phone),
    as(browser, 'meriem', phone),
    as(browser, 'patient', phone),
  ]);
  const problems = [desk, omar, meriem, samia].flatMap((p) => watch(p));
  await Promise.all([desk, omar, meriem, samia].map((p) => p.goto('/')));
  const rows = desk.locator('li[data-id]');
  await expect(rows.last()).toContainText('Meriem Zidane');
  await desk.getByRole('button', { name: "Demander l'accord" }).click();
  await expect(desk.getByText('Réponses des patients placés devant')).toBeVisible();
  await expect(rows.last()).toContainText('Meriem Zidane'); // personne n'a encore accepté
  await expect(meriem.getByText('On demande aux patients devant vous')).toBeVisible();

  // Samia refuse, Omar accepte : l'urgence gagne la place d'Omar, et rien de plus.
  await samia.getByRole('button', { name: 'Non, je garde' }).click();
  await omar.getByRole('button', { name: 'Oui, je cède' }).click();
  await expect(rows.last()).toContainText('Omar Hadjadj');
  await expect(rows.nth(-2)).toContainText('Meriem Zidane');
  await expect(desk.getByText(/Omar Hadjadj accepte de laisser passer/).first()).toBeVisible({
    timeout: 15_000,
  });
  await expect(desk.getByText(/Samia Rahmani garde sa place/).first()).toBeVisible();
  expect(problems).toEqual([]);
  for (const p of [desk, omar, meriem, samia]) await p.context().close();
});

test('une journée entre la secrétaire, le médecin et la patiente', async ({ browser }) => {
  test.setTimeout(90_000);
  const [desk, doctor, samia] = await Promise.all([
    as(browser, 'secretaire', { viewport: { width: 1440, height: 900 } }),
    as(browser, 'medecin', { viewport: { width: 1440, height: 900 } }),
    as(browser, 'patient', { viewport: { width: 390, height: 844 } }),
  ]);
  const problems = [desk, doctor, samia].flatMap((p) => watch(p));
  await Promise.all([desk.goto('/'), doctor.goto('/'), samia.goto('/')]);
  await expect(samia.getByText('4 personnes avant vous')).toBeVisible();

  // Danger immédiat : là seulement, l'urgence passe devant sans attendre d'accord.
  await desk.getByRole('button', { name: 'Danger immédiat' }).click();
  await expect(desk.locator('li[data-id]').first()).toContainText('Meriem Zidane');
  await expect(samia.getByText('5 personnes avant vous')).toBeVisible();

  // Retard annoncé par le médecin : tout le monde le voit, puis il est annulé.
  await doctor.getByRole('button', { name: 'Je suis en retard' }).click();
  await doctor.getByRole('button', { name: '30 min', exact: true }).click();
  await doctor.getByRole('button', { name: 'Annoncer 30 min de retard' }).click();
  await expect(samia.getByText(/Le médecin est en retard\. Il reprend/)).toBeVisible();
  await expect(desk.getByText(/Reprise annoncée vers/)).toBeVisible();
  await desk.getByRole('button', { name: 'Médecin en retard' }).click();
  await desk.getByRole('button', { name: 'Annuler le retard' }).click();
  await expect(desk.getByRole('dialog')).toBeHidden();
  await expect(desk.getByText(/Reprise annoncée vers/)).toBeHidden();

  // Le médecin prévient, la secrétaire agit, l'écran du médecin suit tout seul.
  await expect(doctor.getByRole('button', { name: 'Terminer la consultation' })).toBeHidden();
  await doctor.getByRole('button', { name: "J'ai fini avec ce patient" }).click();
  await expect(doctor.getByText(/Votre secrétaire est prévenue/)).toBeVisible();
  await expect(desk.getByRole('heading', { name: /a fini avec ce patient/ })).toBeVisible();
  await desk.getByRole('button', { name: 'Terminer la consultation' }).click();
  await expect(desk.getByRole('heading', { name: /a fini avec ce patient/ })).toBeHidden();
  await doctor.getByRole('button', { name: 'Je suis prêt pour le suivant' }).click();
  await expect(desk.getByRole('heading', { name: /est prêt pour le suivant/ })).toBeVisible();
  await desk.getByRole('button', { name: 'Appeler le ticket 13' }).click();
  await expect(doctor.getByText('Appelé, il arrive')).toBeVisible();
  await expect(doctor.getByRole('heading', { name: 'Meriem Zidane', exact: true })).toBeVisible();
  await desk.getByRole('button', { name: 'Commencer la consultation' }).click();
  await doctor.getByRole('button', { name: '10 min de plus' }).click();
  await expect(doctor.getByText('min sur 30')).toBeVisible();
  // La file ne s'ouvre que sur demande, et la croix la referme.
  await expect(samia.getByRole('region', { name: 'Votre place' })).toBeHidden();
  await samia.getByRole('button', { name: 'Afficher la file' }).click();
  await expect(samia.getByRole('region', { name: 'Votre place' })).toContainText('Le 13 est chez');
  await samia
    .getByRole('region', { name: 'Votre place' })
    .getByRole('button', { name: 'Masquer la file' })
    .click();
  await expect(samia.getByRole('region', { name: 'Votre place' })).toBeHidden();
  await desk.getByRole('button', { name: 'Terminer la consultation' }).click();
  await expect(desk.getByRole('button', { name: 'Appeler le ticket 6' })).toBeVisible();

  // Absence confirmée, puis nouveau ticket en fin de file.
  await desk.getByRole('button', { name: /^7 Karim Bouaziz/ }).click();
  await desk.getByRole('button', { name: 'Marquer absent' }).click();
  await desk.getByRole('dialog').getByRole('button', { name: 'Marquer absent' }).click();
  await desk.getByRole('button', { name: 'Donner un nouveau ticket' }).click();
  await expect(desk.locator('li[data-id]').last()).toContainText('Karim Bouaziz');

  // Un patient sans compte est ajouté au guichet.
  await desk.getByRole('button', { name: 'Ajouter un patient' }).click();
  await desk.getByLabel('Nom du patient').fill('Hocine Sans Compte');
  await desk.getByRole('button', { name: 'Ajouter à la file' }).click();
  await expect(desk.getByText('Hocine Sans Compte : ticket 15')).toBeVisible();

  // La patiente arrive : son QR code est lu au guichet, saisi ici au clavier.
  const code = await samia.evaluate(async (api) => {
    const r = await fetch(`${api}/tickets/mine`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('medqueue.token')}` },
    });
    return (await r.json())[0].code as string;
  }, process.env.E2E_API);
  await desk.getByRole('button', { name: 'Scanner' }).click();
  await desk.getByLabel('Code du ticket').fill(code);
  await desk.getByRole('dialog').getByRole('button', { name: 'Vérifier', exact: true }).click();
  await expect(desk.getByText('Ticket 8 vérifié : Samia Rahmani')).toBeVisible();
  await expect(desk.locator('aside h2')).toContainText('Samia Rahmani');
  await expect(desk.locator('aside').getByText(/Vérifié par QR code/)).toBeVisible();
  await expect(samia.getByText('Ticket vérifié. Attendez votre appel.')).toBeVisible();

  // Yacine est là, mais le code présenté n'est pas le sien : il ne passe pas.
  await desk.getByRole('button', { name: /Vérifier son ticket.*Yacine Touati/ }).click();
  await desk.getByLabel('Code du ticket').fill(code);
  await desk.getByRole('dialog').getByRole('button', { name: 'Vérifier', exact: true }).click();
  await expect(desk.getByRole('alert')).toContainText("celui d'un autre ticket");
  // Sa carte non plus ne correspond pas. On peut le retirer, et la file continue.
  await desk.getByText("Il n'a pas son QR code").click();
  await desk.getByLabel('Date de naissance sur la carte').fill('1911-01-01');
  await desk.getByRole('button', { name: 'Carte vérifiée' }).click();
  await expect(desk.getByRole('alert')).toContainText("n'est pas celle du compte");
  await desk.getByRole('button', { name: /le retirer de la file/ }).click();
  await desk.getByRole('dialog').getByRole('button', { name: 'Marquer absent' }).click();
  await expect(desk.locator('li[data-id]').filter({ hasText: 'Yacine Touati' })).toBeHidden();
  await expect(desk.getByRole('button', { name: 'Appeler le ticket 6' })).toBeVisible();

  // Le QR code d'un patient du Dr Ouali ouvre la file du Dr Ouali, pas celle affichée.
  const sofiane = await as(browser, 'sofiane');
  await sofiane.goto('/');
  const other = await sofiane.evaluate(async (api) => {
    const r = await fetch(`${api}/tickets/mine`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('medqueue.token')}` },
    });
    return (await r.json())[0].code as string;
  }, process.env.E2E_API);
  await sofiane.context().close();
  await desk.getByRole('button', { name: 'Scanner' }).click();
  await desk.getByLabel('Code du ticket').fill(other);
  await desk.getByRole('dialog').getByRole('button', { name: 'Vérifier', exact: true }).click();
  await expect(desk.locator('aside h2')).toContainText('Sofiane Belkacem');
  await expect(desk.getByRole('button', { name: 'Dr Farid Ouali' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await desk.getByRole('button', { name: 'Dr Amel Benali' }).click();

  // Le bilan compte les vraies consultations.
  await desk.getByRole('link', { name: 'Bilan' }).click();
  await expect(desk.getByRole('heading', { name: 'Combien de patients reçus ?' })).toBeVisible();
  await expect(desk.getByText(/^Le moment le plus chargé/)).toBeVisible();
  expect(problems).toEqual([]);
  for (const p of [desk, doctor, samia]) await p.context().close();
});

/** Le détail du jour choisi, sous les huit cases. */
const daySheet = (page: Page) =>
  page.locator('section[aria-live]').filter({ has: page.locator('h3') });

test('plusieurs tickets : ils sont tous là, et la même heure est signalée', async ({ browser }) => {
  const page = await as(browser, 'houria', { viewport: { width: 390, height: 844 } });
  const problems = watch(page);
  await page.goto('/');
  const stubs = page.getByRole('main').locator('button[aria-pressed]');
  await expect(page.getByRole('heading', { name: 'Vos 2 tickets en cours' })).toBeVisible();
  await expect(stubs).toHaveCount(2);
  await stubs.filter({ hasText: 'Dr Farid Ouali' }).click();
  await expect(page.locator('section.bg-night')).toContainText('Dr Farid Ouali');

  // Un autre jour chez le même cardiologue, à l'heure du ticket déjà pris chez Dr Benali.
  const first = await page.evaluate(async (api) => {
    const r = await fetch(`${api}/tickets/mine`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('medqueue.token')}` },
    });
    const list = (await r.json()) as { doctor_name: string; day: string; state: string }[];
    return list.find((x) => x.doctor_name === 'Dr Amel Benali' && x.state === 'EN_ATTENTE')!.day;
  }, process.env.E2E_API);
  await page.getByRole('link', { name: 'Prendre un autre ticket' }).click();
  await page.getByLabel('Nom ou spécialité').fill('Ouali');
  await page.getByRole('link', { name: /Prendre un ticket, Dr Farid Ouali/ }).click();
  await expect(page.getByText(/déjà un ticket chez ce médecin/)).toBeVisible();
  await page.getByLabel(/Contrôle/).check();
  await page.getByLabel('Autre chose, avec vos mots').fill('Contrôle de ma tension');
  await page.getByRole('radio', { name: 'Oui' }).check();
  await page.getByRole('button', { name: /Choisir le jour/ }).click();
  const days = page.getByRole('group', { name: 'Jour' });
  await expect(days.getByRole('button', { name: /Votre ticket/ })).toBeDisabled();
  await days.getByRole('button', { name: new RegExp(`^\\S+ ${Number(first.slice(8))} `) }).click();
  const hour = page.getByRole('button', { name: /^\d\d:\d\d$/ }).first();
  const take = page.getByRole('button', { name: 'Prendre mon ticket' });
  await hour.click();
  await expect(page.getByText(/déjà un ticket ce jour-là/)).toBeVisible();
  await take.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Deux tickets à la même heure');
  await expect(dialog).toContainText('Dr Amel Benali');
  await dialog.getByRole('button', { name: "Changer l'heure" }).click();
  await expect(take).toBeDisabled();
  await hour.click();
  await take.click();
  await dialog.getByRole('button', { name: 'Garder les deux' }).click();
  await expect(page.getByRole('heading', { name: 'Votre heure' })).toBeVisible();

  // Annuler celui-ci ne touche pas les deux autres.
  await page.getByRole('link', { name: 'Ticket', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Vos 3 tickets en cours' })).toBeVisible();
  await stubs.nth(1).click();
  await page.getByRole('button', { name: 'Je ne viens plus' }).click();
  await page.getByRole('button', { name: 'Libérer ma place' }).click();
  await expect(page.getByRole('heading', { name: 'Vos 2 tickets en cours' })).toBeVisible();
  // Le refus « même heure » est voulu : le navigateur le note, rien d'autre.
  expect(problems.filter((x) => !x.includes('409'))).toEqual([]);
  await page.context().close();
});

test('un vendredi s’ouvre seulement si le médecin accepte', async ({ browser }) => {
  const wide = { viewport: { width: 1440, height: 900 } };
  const [desk, doctor] = await Promise.all([
    as(browser, 'secretaire', wide),
    as(browser, 'medecin', wide),
  ]);
  const problems = [desk, doctor].flatMap((p) => watch(p));
  await desk.goto('/semaine');
  const friday = desk
    .getByRole('listitem')
    .filter({ hasText: /vendredi/i })
    .last();
  await expect(friday).toContainText('Demandé');
  await friday.getByRole('button').click();
  const sheet = daySheet(desk);
  // Elle retire sa demande, puis la refait avec d'autres heures.
  await sheet.getByRole('button', { name: 'Retirer la demande' }).click();
  await expect(friday).toContainText('Fermé');
  await sheet.getByRole('button', { name: "Demander l'ouverture" }).click();
  await desk.getByRole('dialog').getByLabel('Fin').fill('11:00');
  await desk.getByRole('button', { name: 'Envoyer la demande' }).click();
  await expect(sheet).toContainText('de 09:00 à 11:00');

  await doctor.goto('/notifications');
  await doctor
    .getByRole('main')
    .getByRole('link', { name: /Ouvrir un jour de repos.*11:00/ })
    .first()
    .click();
  await doctor.getByRole('button', { name: 'Oui, ouvrir ce jour' }).click();
  await expect(doctor.getByRole('button', { name: 'Oui, ouvrir ce jour' })).toBeHidden();
  await expect(sheet).toContainText('Ouvert', { timeout: 15_000 });
  // Elle le ferme : pour rouvrir, il faudra un nouvel accord.
  await sheet.getByRole('button', { name: 'Fermer ce jour' }).click();
  await desk.getByRole('dialog').getByRole('button', { name: 'Fermer ce jour' }).click();
  await expect(sheet.getByRole('button', { name: "Demander l'ouverture" })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Rouvrir ce jour' })).toBeHidden();
  expect(problems).toEqual([]);
  for (const p of [desk, doctor]) await p.context().close();
});

test('semaine complète : un autre médecin, un autre jour, puis le cabinet ferme ce jour', async ({
  browser,
}) => {
  const [page, desk] = await Promise.all([
    as(browser, 'sofiane', { viewport: { width: 390, height: 844 } }),
    as(browser, 'secretaire', { viewport: { width: 1440, height: 900 } }),
  ]);
  const problems = [page, desk].flatMap((p) => watch(p));
  await page.goto('/medecins');
  await page.getByLabel('Nom ou spécialité').fill('Mokrane');
  await page.getByRole('link', { name: /Voir qui peut me recevoir/ }).click();
  await expect(page.getByText('Dr Mokrane Idir est complet toute la semaine')).toBeVisible();
  await page.getByRole('link', { name: /Dr Amel Benali/ }).click();
  await page.getByLabel(/Consultation/).check();
  await page.getByLabel('Autre chose, avec vos mots').fill('Mal au dos depuis hier');
  await page.getByRole('radio', { name: 'Oui' }).check();
  await page.getByRole('button', { name: /Choisir le jour/ }).click();
  // Le dernier jour de travail proposé : la journée d'aujourd'hui ne bouge pas.
  const days = page
    .getByRole('group', { name: 'Jour' })
    .getByRole('button', { name: /^(dimanche|lundi|mardi|mercredi|jeudi)/i, disabled: false });
  const weekday = (await days.last().textContent())!.trim().split(' ')[0]!;
  await days.last().click();
  const hour = page.getByRole('button', { name: /^\d\d:\d\d$/ }).nth(3);
  const at = (await hour.textContent())!;
  await hour.click();
  await page.getByRole('button', { name: 'Prendre mon ticket' }).click();
  await expect(page.getByRole('heading', { name: 'Votre heure' })).toBeVisible();
  await expect(page.locator('main time').filter({ hasText: at }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Je pars' })).toBeHidden();

  await desk.goto('/semaine');
  const card = desk
    .getByRole('listitem')
    .filter({ hasText: new RegExp(weekday, 'i') })
    .last();
  await card.getByRole('button').click();
  const sheet = daySheet(desk);
  await expect(sheet.getByRole('listitem').filter({ hasText: at })).toContainText(
    'Sofiane Belkacem',
  );
  await sheet.getByRole('button', { name: 'Fermer ce jour' }).click();
  await desk.getByRole('dialog').getByRole('button', { name: 'Fermer ce jour' }).click();
  await expect(sheet).toContainText('Fermé pour cette date seulement');
  await expect(page.getByText('Le cabinet a clôturé cette journée')).toBeVisible();
  await sheet.getByRole('button', { name: 'Rouvrir ce jour' }).click();
  await expect(sheet).toContainText('Ouvert');
  expect(problems).toEqual([]);
  for (const p of [page, desk]) await p.context().close();
});

test('la secrétaire réserve une heure pour une personne au téléphone', async ({ browser }) => {
  const desk = await as(browser, 'secretaire', { viewport: { width: 1440, height: 900 } });
  const problems = watch(desk);
  await desk.goto('/semaine');
  await desk.getByRole('button', { name: 'Réserver une heure' }).click();
  const dialog = desk.getByRole('dialog');
  await dialog.getByLabel('Nom du patient').fill('Zineb Au Téléphone');
  await dialog
    .getByRole('group', { name: 'Jour' })
    .getByRole('button', { disabled: false })
    .last()
    .click();
  await dialog
    .getByRole('button', { name: /^\d\d:\d\d$/ })
    .first()
    .click();
  await dialog.locator('button[type=submit]').click();
  await expect(desk.getByText(/Zineb Au Téléphone : heure réservée/)).toBeVisible();
  expect(problems).toEqual([]);
  await desk.context().close();
});

test('si le serveur ne répond plus, l’écran garde la file et le dit', async ({ browser }) => {
  const page = await as(browser, 'secretaire');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /patients en attente/ })).toBeVisible();
  await page.context().setOffline(true);
  await expect(page.getByText(/Connexion coupée/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('heading', { name: /patients en attente/ })).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByText(/Connexion coupée/)).toBeHidden({ timeout: 10_000 });
  await page.context().close();
});

test('la position partagée : le patient accepte, le cabinet voit son trajet, puis tout s’arrête', async ({
  browser,
}) => {
  const phone = await as(
    browser,
    'omar',
    {
      viewport: { width: 390, height: 844 },
      permissions: ['geolocation'],
      geolocation: { latitude: 36.46, longitude: 4.53 }, // Akbou
    },
    'fr',
    { asked: null },
  );
  const problems = watch(phone);
  await phone.goto('/');
  const ask = phone.getByRole('dialog', { name: 'Partager votre position ?' });
  await expect(ask).toBeVisible();
  await expect(ask.getByText(/seulement votre distance/)).toBeVisible();
  await ask.getByRole('button', { name: 'Partager ma position' }).click();
  await expect(phone.getByRole('dialog', { name: 'Position trouvée' })).toContainText('du cabinet');
  await phone.getByRole('button', { name: 'Voir mon ticket' }).click();
  await expect(phone.getByRole('main').getByText(/position de \d\d:\d\d/)).toBeVisible();

  // Le cabinet voit le trajet et la raison du risque. Le patient ne voit jamais le risque.
  const desk = await as(browser, 'secretaire', { viewport: { width: 1440, height: 900 } });
  await desk.goto('/');
  await desk
    .getByRole('button', { name: /Omar Hadjadj/ })
    .last()
    .click();
  await expect(desk.getByRole('heading', { name: 'Sur la route' })).toBeVisible();
  await expect(phone.getByText(/risque d'absence/i)).toHaveCount(0);

  // Couper dans les réglages efface la distance chez la secrétaire aussi.
  await phone.getByRole('link', { name: 'Profil' }).click();
  await phone.getByRole('link', { name: 'Réglages' }).click();
  const share = phone.getByRole('switch', { name: 'Partager ma position' });
  await expect(share).toBeChecked();
  await share.click();
  await expect(share).not.toBeChecked();
  await expect(desk.getByRole('heading', { name: 'Sur la route' })).toBeHidden({ timeout: 15_000 });
  await phone.goto('/reglages');
  expect(problems).toEqual([]);
});

test('sans GPS autorisé, l’écran dit quoi faire et rien n’est envoyé', async ({ browser }) => {
  const phone = await as(browser, 'omar', { viewport: { width: 390, height: 844 } }, 'fr', {
    asked: null,
  });
  const sent: string[] = [];
  phone.on('request', (r) => r.url().endsWith('/position') && sent.push(r.method()));
  await phone.goto('/');
  await phone.getByRole('button', { name: 'Partager ma position' }).last().click();
  await expect(phone.getByRole('dialog', { name: 'Position introuvable' })).toContainText(
    'Autorisez-la',
  );
  await phone.getByRole('button', { name: 'Pas maintenant' }).click();
  await expect(phone.getByRole('dialog')).toBeHidden();
  await expect(phone.getByRole('button', { name: /Partager ma position/ })).toBeVisible();
  expect(sent).toEqual([]);
});

test('le médecin change ses horaires : l’écran déjà ouvert de la secrétaire suit', async ({
  browser,
}) => {
  const size = { viewport: { width: 1440, height: 900 } };
  const [desk, doctor] = await Promise.all([
    as(browser, 'secretaire', size),
    as(browser, 'medecin', size),
  ]);
  const problems = [desk, doctor].flatMap((p) => watch(p));
  // Un jour de travail, ni aujourd'hui ni demain.
  const day = [2, 3, 4, 5]
    .map((n) => algiersDay(n))
    .find((d) => ![5, 6].includes(new Date(d).getUTCDay()))!;
  const long = new Intl.DateTimeFormat('fr', { weekday: 'long' }).format(new Date(day));
  const row = (page: Page) => page.getByRole('group', { name: new RegExp(`^${long}$`, 'i') });
  await Promise.all([desk.goto('/semaine'), doctor.goto('/cabinet')]);
  await expect(row(desk).getByLabel('Fin')).toBeVisible();

  await row(doctor).getByLabel('Fin').fill('19:10');
  await expect(doctor.getByText(/Pas encore enregistré/)).toContainText(long);
  await doctor.getByRole('button', { name: 'Enregistrer les horaires' }).click();
  // Le jour réglé s'ouvre au-dessus, avec ses nouvelles heures.
  await expect(daySheet(doctor)).toContainText('19:10');
  await expect(row(desk).getByLabel('Fin')).toHaveValue('19:10', { timeout: 15_000 });

  // Deux changements en même temps : le second ne peut pas effacer le premier sans le savoir.
  await row(desk).getByLabel('Fin').fill('18:00');
  await row(doctor).getByLabel('Fin').fill('19:20');
  await doctor.getByRole('button', { name: 'Enregistrer les horaires' }).click();
  await expect(desk.getByText(/changés sur un autre écran/)).toBeVisible({ timeout: 15_000 });
  await expect(desk.getByRole('button', { name: 'Enregistrer les horaires' })).toBeDisabled();
  await desk.getByRole('button', { name: 'Voir les nouveaux horaires' }).click();
  await expect(row(desk).getByLabel('Fin')).toHaveValue('19:20');
  expect(problems).toEqual([]);
  for (const p of [desk, doctor]) await p.context().close();
});
