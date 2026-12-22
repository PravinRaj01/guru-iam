// Renders a component inside the router and the language provider, as the app
// does. Pass language to render in Malay or Tamil.
import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { Language } from "@/i18n";

export function renderWithApp(ui: ReactElement, { path = "/", language = "en" }: { path?: string; language?: Language } = {}) {
  localStorage.setItem("preferred_language", language);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LanguageProvider>{ui}</LanguageProvider>
    </MemoryRouter>,
  );
}
