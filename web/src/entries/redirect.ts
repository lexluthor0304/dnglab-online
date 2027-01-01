// Root index.html JS fallback — the Worker already does Accept-Language
// routing at the edge, so this only fires when someone hits a static-only
// preview without the Worker (e.g. plain `vite preview` against dist/).

import { matchLang } from "../i18n/langs";

window.location.replace(`/${matchLang(navigator.languages) ?? "zh"}/`);
