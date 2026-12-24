// Jest runs on Node, which has every Intl API, so this takes away the ones
// Hermes lacks (#259) and checks the polyfills bring "… ago" back in all three
// languages.
import { relativeTime } from "@guru/shared/logic/relativeTime";

const MISSING_ON_HERMES = ["RelativeTimeFormat", "PluralRules", "Locale"] as const;
const native = Object.fromEntries(MISSING_ON_HERMES.map((name) => [name, Intl[name]]));

afterAll(() => {
  Object.assign(Intl, native);
});

it("brings back relative times when the engine lacks them", () => {
  for (const name of MISSING_ON_HERMES) delete (Intl as Record<string, unknown>)[name];
  expect(() => relativeTime("2026-12-24T10:00:00Z", "en-GB")).toThrow();

  jest.isolateModules(() => {
    // A require, so the polyfills load after the APIs are taken away.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("./intl-polyfills");
  });

  const now = new Date("2026-12-24T10:05:00Z");
  expect(Intl.RelativeTimeFormat).not.toBe(native.RelativeTimeFormat);
  expect(relativeTime("2026-12-24T10:00:00Z", "en-GB", now)).toBe("5 minutes ago");
  expect(relativeTime("2026-12-23T10:00:00Z", "en-GB", now)).toBe("yesterday");
  expect(relativeTime("2026-12-24T10:00:00Z", "ms-MY", now)).toBe("5 minit lalu");
  expect(relativeTime("2026-12-24T10:00:00Z", "ta-IN", now)).toMatch(/^5 நிமிடங்களுக்கு முன்/);
});
