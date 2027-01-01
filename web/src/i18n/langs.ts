// Single source of truth for the site's languages. Shared by the page
// generators (Node), the Cloudflare Worker and the browser code, so keep it
// free of platform APIs.
//
// To add a language: add a line here, add locales/{code}.json, add
// src/content/{code}/*.html for the pages you translated, and add
// web/{code}/ to the repo's .gitignore. Pages without a translation are
// linked to their English version.

/** code → BCP 47 tag with region, and the language's own name. */
export const LANG_INFO = {
  zh:  { tag: "zh-CN",  name: "中文" },
  en:  { tag: "en-US",  name: "English" },
  ja:  { tag: "ja-JP",  name: "日本語" },
  // Europe
  de:  { tag: "de-DE",  name: "Deutsch" },
  fr:  { tag: "fr-FR",  name: "Français" },
  es:  { tag: "es-ES",  name: "Español" },
  it:  { tag: "it-IT",  name: "Italiano" },
  pt:  { tag: "pt-BR",  name: "Português" },
  nl:  { tag: "nl-NL",  name: "Nederlands" },
  pl:  { tag: "pl-PL",  name: "Polski" },
  ru:  { tag: "ru-RU",  name: "Русский" },
  // Southeast Asia
  id:  { tag: "id-ID",  name: "Bahasa Indonesia" },
  ms:  { tag: "ms-MY",  name: "Bahasa Melayu" },
  vi:  { tag: "vi-VN",  name: "Tiếng Việt" },
  th:  { tag: "th-TH",  name: "ไทย" },
  fil: { tag: "fil-PH", name: "Filipino" },
  // India
  hi:  { tag: "hi-IN",  name: "हिन्दी" },
  bn:  { tag: "bn-IN",  name: "বাংলা" },
  ta:  { tag: "ta-IN",  name: "தமிழ்" },
} as const;

export type Lang = keyof typeof LANG_INFO;
export const LANGS = Object.keys(LANG_INFO) as Lang[];

export function isLang(code: string): code is Lang {
  return Object.hasOwn(LANG_INFO, code);
}

// Older / alternative codes some browsers still send.
const ALIASES: Record<string, Lang> = { in: "id", tl: "fil" };

/** First supported language in a preference-ordered list of BCP 47 tags. */
export function matchLang(tags: readonly string[]): Lang | null {
  for (const tag of tags) {
    const primary = tag.trim().toLowerCase().split("-")[0];
    const code = ALIASES[primary] ?? primary;
    if (isLang(code)) return code;
  }
  return null;
}
