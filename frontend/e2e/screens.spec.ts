import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import texts from '../src/i18n/fr.json' with { type: 'json' };
import { as, watch } from './helpers';

// Un texte absent des traductions s'affiche sous la forme « patient.passAt ».
const RAW_KEY = new RegExp(`(?<![\\w@.])(${Object.keys(texts).join('|')})\\.[a-z]\\w+`);
const noRawKey = (page: Page) =>
  expect(page.locator('body')).not.toContainText(RAW_KEY, { useInnerText: true });

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const SMALL = { viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true };
const DESK = { viewport: { width: 1440, height: 900 } };
const TABLET = { viewport: { width: 1024, height: 768 } };
const PHONES = { phone: PHONE, small: SMALL };
const DESKS = { desk: DESK, tablet: TABLET };

const LOOKS = { jour: {}, nuit: { theme: 'dark' }, simple: { simple: true } };
type Screen = {
  who: string;
  path: string;
  sizes: Record<string, object>;
  open?: string | RegExp;
  /** Ouvre la première ligne de la liste. */
  first?: true;
  /** Motif à cocher, pour voir la suite du formulaire. */
  radio?: number;
  /** Remplir le motif, puis voir le choix du jour et de l'heure. */
  when?: true;
  looks?: (keyof typeof LOOKS)[];
};
const SCREENS: Screen[] = [
  { who: 'patient', path: '/', sizes: { ...PHONES, desk: DESK }, looks: ['nuit', 'simple'] },
  {
    who: 'patient',
    path: '/medecins',
    sizes: { ...PHONES, desk: DESK },
    looks: ['nuit', 'simple'],
  },
  { who: 'patient', path: '/medecins', sizes: PHONES, open: /^(Filtres|Filters|خيارات البحث)$/ },
  { who: 'sofiane', path: '/medecins/1', sizes: PHONES },
  { who: 'patient', path: '/medecins/2', sizes: { ...PHONES, desk: DESK }, radio: 1 },
  { who: 'patient', path: '/medecins/2', sizes: PHONES, radio: 1, when: true, looks: ['nuit'] },
  { who: 'patient', path: '/medecins/7', sizes: PHONES },
  { who: 'houria', path: '/', sizes: PHONES, looks: ['nuit'] },
  { who: 'patient', path: '/historique', sizes: PHONES, looks: ['nuit'] },
  { who: 'patient', path: '/messages', sizes: PHONES },
  { who: 'patient', path: '/messages', sizes: PHONES, first: true, looks: ['nuit'] },
  { who: 'patient', path: '/profil', sizes: PHONES, looks: ['nuit'] },
  { who: 'patient', path: '/profil/modifier', sizes: { phone: PHONE } },
  { who: 'patient', path: '/reglages', sizes: PHONES, looks: ['nuit'] },
  { who: 'yacine', path: '/', sizes: { phone: PHONE } },
  { who: 'secretaire', path: '/', sizes: { ...DESKS, phone: PHONE }, looks: ['nuit'] },
  { who: 'secretaire', path: '/', sizes: DESKS, open: /^7 Karim/ },
  {
    who: 'secretaire',
    path: '/',
    sizes: { tablet: TABLET },
    open: /^(Modifier la journée|Edit the day|تعديل اليوم)$/,
    looks: ['nuit'],
  },
  { who: 'secretaire', path: '/semaine', sizes: { ...DESKS, phone: PHONE }, looks: ['nuit'] },
  {
    who: 'secretaire',
    path: '/semaine',
    sizes: DESKS,
    open: /^(Réserver une heure|Book a time|حجز ساعة)$/,
  },
  { who: 'secretaire', path: '/patients', sizes: DESKS },
  { who: 'secretaire', path: '/patients/karim', sizes: DESKS, looks: ['nuit'] },
  { who: 'secretaire', path: '/bilan', sizes: DESKS, looks: ['nuit'] },
  { who: 'secretaire', path: '/equipe', sizes: DESKS },
  { who: 'secretaire', path: '/notifications', sizes: { ...DESKS, phone: PHONE } },
  { who: 'secretaire', path: '/notifications', sizes: { ...DESKS, phone: PHONE }, first: true },
  { who: 'secretaire', path: '/reglages', sizes: DESKS, looks: ['nuit'] },
  { who: 'medecin', path: '/reglages', sizes: { desk: DESK } },
  { who: 'medecin', path: '/reglages?partie=alertes', sizes: { desk: DESK } },
  { who: 'medecin', path: '/reglages?partie=compte', sizes: DESKS, looks: ['nuit'] },
  { who: 'medecin', path: '/profil', sizes: { desk: DESK } },
  { who: 'medecin', path: '/profil/modifier', sizes: { desk: DESK } },
  {
    who: 'secretaire',
    path: '/',
    sizes: { ...DESKS, phone: PHONE },
    open: /^.*(Vérifier son ticket|Check ticket|تحقق من التذكرة)/,
  },
  { who: 'medecin', path: '/', sizes: { ...DESKS, phone: PHONE }, looks: ['nuit'] },
  { who: 'medecin', path: '/suivi', sizes: { ...DESKS, phone: PHONE }, looks: ['nuit'] },
  { who: 'medecin', path: '/activite', sizes: { ...DESKS, phone: PHONE } },
  { who: 'medecin', path: '/cabinet', sizes: DESKS },
  { who: 'orthopediste', path: '/', sizes: { ...DESKS, phone: PHONE }, looks: ['nuit'] },
];

const VARIANTS = (looks: Screen['looks'] = []) => [
  ...['fr', 'en', 'ar'].map((lang) => ({ lang, look: 'jour' as const })),
  ...looks.map((look) => ({ lang: 'fr', look })),
];
for (const { who, path, sizes, open, radio, when, first, looks } of SCREENS)
  for (const [size, options] of Object.entries(sizes))
    for (const { lang, look } of VARIANTS(looks)) {
      const place = path.replaceAll(/[/?]/g, '-');
      const name = `${who}${place}${open ? (/Karim/.test(String(open)) ? '-fiche' : /ticket/.test(String(open)) ? '-qr' : '-ouvert') : ''}${radio ? '-motif' : ''}${when ? '-heure' : ''}${first ? '-lecture' : ''}-${size}-${lang}-${look}`;
      test(name, async ({ browser }) => {
        const page = await as(browser, who, options, lang, LOOKS[look]);
        const problems = watch(page);
        await page.goto(path.replace('karim', process.env.E2E_KARIM!));
        await expect(page.locator('h1').first()).toBeAttached();
        await page.waitForLoadState('networkidle');
        if (radio) {
          await page.getByRole('radio').nth(radio).check();
          await page.locator('fieldset button[aria-pressed]').first().click();
        }
        if (when) {
          await page.getByRole('radio', { name: /^(Un peu|A little|قليلا)/ }).check();
          await page.getByRole('radio', { name: /^(Oui|Yes|نعم)$/ }).check();
          await page.locator('main button').last().click();
          await page.locator('main [role=group] button:enabled').last().click();
        }
        if (first) {
          await page.locator('main li a').first().click();
          await expect(page.locator('main article')).toBeVisible();
        }
        if (open) {
          await page.getByRole('button', { name: open }).click();
          if (/Karim/.test(String(open)))
            await expect(page.locator('aside dl').first()).toBeVisible();
        }
        await page.screenshot({
          path: `test-results/ecrans/${name}.png`,
          fullPage: !open && size !== 'small',
        });

        await noRawKey(page);
        const extra = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(extra, 'défilement horizontal').toBeLessThanOrEqual(0);
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
        expect(problems).toEqual([]);
        await page.context().close();
      });
    }

test('la porte du cabinet : une connexion, deux inscriptions, trois langues', async ({
  browser,
}) => {
  const page = await (await browser.newContext({ ...DESK, reducedMotion: 'reduce' })).newPage();
  await page.goto('/cabinet');
  await expect(page.getByRole('button', { name: 'Se connecter' })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Inscrire mon cabinet' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Créer un compte secrétaire' })).toBeVisible();
  for (const lang of ['العربية', 'English', 'Français']) {
    await page.locator('main').getByRole('button', { name: lang }).click();
    await noRawKey(page);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  }
  await page.context().close();
});

for (const path of ['/', '/inscription', '/cabinet', '/cabinet/secretaire', '/cabinet/medecin'])
  for (const [size, options] of Object.entries({ phone: PHONE, desk: DESK }))
    test(`visiteur${path.replaceAll('/', '-')}-${size}`, async ({ browser }) => {
      const page = await (await browser.newContext(options)).newPage();
      const problems = watch(page);
      await page.goto(path);
      await expect(page.locator('h1:visible, h2:visible').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.screenshot({
        path: `test-results/ecrans/visiteur${path.replaceAll('/', '-')}-${size}.png`,
        fullPage: true,
      });
      await noRawKey(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      expect(problems).toEqual([]);
      await page.context().close();
    });
