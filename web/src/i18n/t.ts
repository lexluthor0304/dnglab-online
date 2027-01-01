// Tiny i18n: gen-pages.ts inlines the page's dictionary as window.__DICT__
// (English strings fill any gap in a locale file).

declare global {
  interface Window {
    __DICT__?: Record<string, string>;
  }
}

/** Translate a key, replacing {name} placeholders from `vars`. */
export function t(key: string, vars: Record<string, string | number> = {}): string {
  const text = window.__DICT__?.[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => String(vars[name] ?? m));
}
