/** Picks the word form for a number. Dictionaries know their language, so there is one per language. */

/** Russian needs three forms: 1 источник, 2 источника, 5 источников. */
export function pluralRu(count: number, forms: [string, string, string]): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return forms[1];
  return forms[2];
}

export const pluralEn = (count: number, one: string, other: string): string =>
  count === 1 ? one : other;
