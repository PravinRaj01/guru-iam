import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { AiPrivacyCard } from "./AiPrivacyCard";

afterEach(() => localStorage.clear());

describe("AiPrivacyCard", () => {
  it("reads in Malay, provider terms included", async () => {
    renderWithApp(<AiPrivacyCard />, { language: "ms" });

    expect(screen.getByRole("heading", { name: "AI dan privasi" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Siapa yang menjawab" })).toBeInTheDocument();
    expect(screen.getByText("E-mel dan id akaun anda tidak pernah dihantar.")).toBeInTheDocument();
    expect(screen.queryByText("AI and privacy")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Apa kata terma setiap pembekal/ }));
    expect(screen.getByText("Google Gemini (kuota percuma)")).toBeInTheDocument();
    // Brand names stay as they are.
    expect(screen.getByText("Groq")).toBeInTheDocument();
    expect(screen.getByText("SEA-LION")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Baca terma/ })).toHaveLength(3);
  });

  it("puts the link to your own model where the language puts it", () => {
    renderWithApp(<AiPrivacyCard />, { language: "ta" });
    const link = screen.getByRole("link", { name: "உங்கள் சொந்த மாதிரியைப் பயன்படுத்துங்கள்" });
    expect(link).toHaveAttribute("href", "#ai-model");
    // Tamil puts the link at the end of the sentence; nothing of the placeholder is left.
    expect(link.parentElement?.textContent).toMatch(/பகுதியில் உங்கள் சொந்த மாதிரியைப் பயன்படுத்துங்கள்\.$/);
  });
});
