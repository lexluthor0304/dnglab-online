// Shared bootstrap logic that every page entry runs.

import { initCrtToggle } from "../ui/CrtToggle";
import { initConsentLink } from "../ui/ConsentBanner";
import { t } from "../i18n/t";

export function initChrome(): void {
  // Translate every element with a data-i18n="key" attribute.
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n]"))) {
    const k = el.getAttribute("data-i18n");
    if (k) el.textContent = t(k);
  }
  // Translate placeholder / title / aria-label via data-i18n-{attr}="key".
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n-attr]"))) {
    const spec = el.getAttribute("data-i18n-attr") ?? "";
    for (const pair of spec.split(",")) {
      const [attr, key] = pair.split(":");
      if (attr && key) el.setAttribute(attr.trim(), t(key.trim()));
    }
  }

  // The language menu is a plain <details>; only closing it needs help.
  const langMenu = document.querySelector<HTMLDetailsElement>(".lang-switcher");
  if (langMenu) {
    document.addEventListener("click", (e) => {
      if (!langMenu.contains(e.target as Node)) langMenu.open = false;
    });
    langMenu.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      langMenu.open = false;
      langMenu.querySelector("summary")?.focus();
    });
  }

  const crtBtn = document.querySelector<HTMLElement>("[data-crt-toggle]");
  if (crtBtn) initCrtToggle(crtBtn);

  const cookieLink = document.querySelector<HTMLElement>("[data-cookie-settings]");
  if (cookieLink) initConsentLink(cookieLink);
}
