/** Texte comparable : sans majuscules ni accents, pour les recherches. */
export const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
