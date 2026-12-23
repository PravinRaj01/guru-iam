import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Language } from "@guru/shared/i18n";
import { renderWithApp } from "@/test/renderWithApp";
import { answerIntervention } from "@guru/shared/api/aiService";
import { ProactiveIntervention } from "./ProactiveIntervention";

vi.mock("@guru/shared/api/aiService", () => ({
  proactiveCheck: async () => ({
    needs_intervention: true,
    intervention: {
      id: "i1",
      trigger_type: "high_urges",
      risk_score: 0.7,
      message: "Hey, I wanted to check in.",
      suggested_actions: ["try_coping_tool", "talk_to_coach", "write_journal"],
      was_acknowledged: null,
    },
  }),
  answerIntervention: vi.fn(async () => ({})),
}));
vi.mock("@guru/shared/api/authService", () => ({
  auth: { getUser: async () => ({ data: { user: null }, error: null }) },
}));

const show = (language: Language = "en") =>
  renderWithApp(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProactiveIntervention onOpenChat={() => {}} />
    </QueryClientProvider>,
    { language },
  );

beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(answerIntervention).mockClear();
});

describe("ProactiveIntervention (#193)", () => {
  it("shows the check-in in Tamil, with the coach's message as written", async () => {
    show("ta");
    const dialog = await screen.findByRole("dialog", { name: "உங்கள் மீட்புப் பயிற்சியாளர்" });
    expect(within(dialog).getByText("Hey, I wanted to check in.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "சமாளிப்புக் கருவிகளைத் திற" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "பயிற்சியாளருடன் பேசுங்கள்" })).toBeInTheDocument();
    expect(within(dialog).getByText("இந்த விசாரிப்பு உதவியதா?")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "இப்போதைக்கு மூடு" })).toBeInTheDocument();
    expect(within(dialog).queryByText(/Talk to your coach|Was this check-in helpful/)).not.toBeInTheDocument();
  });

  it("records feedback from the translated buttons", async () => {
    show("ms");
    const dialog = await screen.findByRole("dialog", { name: "Jurulatih pemulihan anda" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Ya, ia membantu" }));
    await waitFor(() =>
      expect(answerIntervention).toHaveBeenCalledWith("i1", { action_taken: "feedback_only", was_helpful: true }),
    );
  });
});
