import english from "@/locales/en.json";
import hausa from "@/locales/ha.json";

export const dictionaries = { en: english, ha: hausa } as const;
export type Locale = keyof typeof dictionaries;
export type Dictionary = typeof english;

export function getDictionary(locale: string = "en"): Dictionary {
  return dictionaries[locale as Locale] ?? dictionaries.en;
}
