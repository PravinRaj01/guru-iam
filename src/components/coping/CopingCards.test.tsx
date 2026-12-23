import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { generateMeditation } from "@guru/shared/api/aiService";
import { GuidedMeditations } from "./GuidedMeditations";
import { PersonalizedStrategies } from "./PersonalizedStrategies";

vi.mock("@guru/shared/api/aiService", () => ({
  generateMeditation: vi.fn(async () => ({ script: "Breathe in. [pause] Breathe out." })),
  suggestCopingStrategies: vi.fn(),
}));
vi.mock("@guru/shared/api/authService", () => ({
  auth: { getUser: async () => ({ data: { user: null }, error: null }) },
}));
vi.mock("@/hooks/useCopingToday", () => ({
  useCopingToday: () => ({ doneToday: () => false, markDone: vi.fn(), recording: false }),
}));

beforeEach(() => {
  // jsdom has no speech synthesis.
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: { getVoices: () => [], speak: vi.fn(), cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), onvoiceschanged: null },
  });
  vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
});

describe("coping cards in Tamil (#181)", () => {
  it("shows the meditations in Tamil, says the voice is English and asks for the English script", async () => {
    renderWithApp(<GuidedMeditations />, { language: "ta" });

    expect(screen.getByText("சுய இரக்கப் பயிற்சி")).toBeInTheDocument();
    expect(screen.getByText("உணர்வு ஆதரவு")).toBeInTheDocument();
    expect(screen.getByText("குரல் வழிகாட்டல் ஆங்கிலத்தில் உள்ளது.")).toBeInTheDocument();
    expect(screen.queryByText(/Mindful/)).not.toBeInTheDocument();
    expect(screen.queryByText(/min$/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("விழிப்புடன் ஆசை அலையைக் கடத்தல்"));
    await waitFor(() =>
      expect(generateMeditation).toHaveBeenCalledWith(expect.objectContaining({ title: "Mindful Urge Surfing" })),
    );
    expect(await screen.findByRole("button", { name: "உரையைப் பார்" })).toBeInTheDocument();
  });

  it("doesn't mention the English voice in English", () => {
    renderWithApp(<GuidedMeditations />);
    expect(screen.getByText("Mindful urge surfing")).toBeInTheDocument();
    expect(screen.queryByText("The spoken guide is in English.")).not.toBeInTheDocument();
  });

  it("starts a meditation from a real button, with View script outside it (#187)", async () => {
    renderWithApp(<GuidedMeditations />);
    const play = screen.getByRole("button", { name: "Play: Body scan relaxation" });
    expect(play.tagName).toBe("BUTTON");
    expect(play).toHaveAccessibleDescription(/Release tension/);

    play.focus();
    expect(play).toHaveFocus();
    fireEvent.click(play);
    await waitFor(() =>
      expect(generateMeditation).toHaveBeenCalledWith(expect.objectContaining({ title: "Body Scan Relaxation" })),
    );
    const script = await screen.findByRole("button", { name: "View script" });
    expect(play).not.toContainElement(script);
  });

  it("shows the strategy form in Tamil", () => {
    renderWithApp(<PersonalizedStrategies />, { language: "ta" });
    expect(screen.getByRole("textbox", { name: "உங்கள் சூழ்நிலைக்கான உத்திகள்" })).toHaveAttribute(
      "placeholder",
      expect.stringContaining("கடினம்"),
    );
    expect(screen.getByRole("button", { name: "எனக்கான உத்திகளைப் பெறு" })).toBeDisabled();
  });
});
