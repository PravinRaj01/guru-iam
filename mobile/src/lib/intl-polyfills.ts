// Hermes, the app's JavaScript engine, has Intl.NumberFormat and
// Intl.DateTimeFormat but no Intl.RelativeTimeFormat, nor the Intl.PluralRules
// and Intl.Locale it builds on (#259). The shared relativeTime ("5 minutes
// ago") needs it. Each `polyfill` entry installs only where the engine lacks
// the feature, and the locale data covers the app's three languages; the
// dateLocales tags (en-GB, ms-MY, ta-IN) fall back to it. Imported first by
// the root layout, before any screen renders.
import "@formatjs/intl-getcanonicallocales/polyfill.js";
import "@formatjs/intl-locale/polyfill.js";
import "@formatjs/intl-pluralrules/polyfill.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import "@formatjs/intl-pluralrules/locale-data/ms.js";
import "@formatjs/intl-pluralrules/locale-data/ta.js";
import "@formatjs/intl-relativetimeformat/polyfill.js";
import "@formatjs/intl-relativetimeformat/locale-data/en.js";
import "@formatjs/intl-relativetimeformat/locale-data/ms.js";
import "@formatjs/intl-relativetimeformat/locale-data/ta.js";
