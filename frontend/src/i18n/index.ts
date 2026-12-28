import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ar from './ar.json';
import en from './en.json';
import fr from './fr.json';

const KEY = 'medqueue.lang';
export type Lang = 'fr' | 'en' | 'ar';
/** Chaque langue s'écrit dans sa langue : on la reconnaît même sans comprendre l'écran. */
export const LANGS: { value: Lang; label: string }[] = [
  { value: 'fr', label: 'Français' },
  { value: 'en', label: 'English' },
  { value: 'ar', label: 'العربية' },
];

const apply = (lang: string) => {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
};

const saved = localStorage.getItem(KEY);
void i18n.use(initReactI18next).init({
  resources: { fr: { translation: fr }, en: { translation: en }, ar: { translation: ar } },
  lng: LANGS.some((l) => l.value === saved) ? saved! : 'fr',
  fallbackLng: 'fr',
  interpolation: { escapeValue: false },
});
apply(i18n.language);

export const setLang = (lang: Lang) => {
  localStorage.setItem(KEY, lang);
  apply(lang);
  void i18n.changeLanguage(lang);
};

/** Nom d'une commune dans la langue affichée. */
export const placeName = (place: { name_fr: string; name_ar: string }) =>
  i18n.language === 'ar' ? place.name_ar : place.name_fr;

export const specialtyName = (s: { code: string; name_fr: string; name_ar: string }) =>
  i18n.language === 'en' ? i18n.t(`specialty.${s.code}`, s.name_fr) : placeName(s);

export const symptomName = (s: { name_fr: string; name_en: string; name_ar: string }) =>
  ({ ar: s.name_ar, en: s.name_en })[i18n.language as 'ar' | 'en'] ?? s.name_fr;

export default i18n;
