// Renders a component inside the router and the language provider, as the app
// does. Pass language to render in Malay or Tamil, and state for the router
// state a redirect would carry.
import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { MemoryRouter, parsePath } from "react-router";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { Language } from "@guru/shared/i18n";

export function renderWithApp(
  ui: ReactElement,
  { path = "/", language = "en", state }: { path?: string; language?: Language; state?: unknown } = {},
) {
  localStorage.setItem("preferred_language", language);
  return render(
    <MemoryRouter initialEntries={[{ ...parsePath(path), state }]}>
      <LanguageProvider>{ui}</LanguageProvider>
    </MemoryRouter>,
  );
}
