import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import Journal from "./Journal";

const api = vi.hoisted(() => ({
  entries: [] as unknown[],
  fail: false,
  created: [] as unknown[],
  checkIns: [] as unknown[],
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-a" } }) }));
vi.mock("@guru/shared/api/profileService", () => ({
  getMyProfile: async () => ({ id: "user-a", addiction_type: "alcohol" }),
}));
vi.mock("@guru/shared/api/aiService", () => ({
  analyzeJournalSentiment: async () => ({ sentiment: { label: "positive" } }),
  detectTriggers: async () => ({ trigger: null }),
}));
vi.mock("@guru/shared/api/recoveryService", () => ({ listCheckIns: async () => api.checkIns }));
vi.mock("@guru/shared/api/journalService", () => ({
  listJournalEntries: async () => {
    if (api.fail) throw new Error("offline");
    return api.entries;
  },
  createJournalEntry: async (body: unknown) => {
    api.created.push(body);
    return body;
  },
  updateJournalEntry: async () => ({}),
  deleteJournalEntry: async () => undefined,
}));

const entry = (id: string, title: string | null, content: string, label?: string) => ({
  id,
  user_id: "user-a",
  title,
  content,
  created_at: "2026-12-20T09:30:00Z",
  updated_at: "2026-12-20T09:30:00Z",
  sentiment: label ? { label } : null,
});

const show = () =>
  renderWithApp(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Journal />
    </QueryClientProvider>,
  );

const region = (name: string) => screen.getByRole("region", { name });

describe("Journal", () => {
  beforeEach(() => {
    api.entries = [];
    api.fail = false;
    api.created = [];
    api.checkIns = [];
  });

  it("shows the mood from that day's check-in on an entry", async () => {
    api.entries = [entry("e1", "Calm day", "Walked a lot.")];
    // Newest first, as the server returns them: the evening one is that day's latest.
    api.checkIns = [
      { id: "c2", mood: "Great", created_at: "2026-12-20T11:00:00Z" },
      { id: "c1", mood: "Struggling", created_at: "2026-12-20T08:00:00Z" },
    ];
    show();
    const entries = region("Your entries");
    expect(await within(entries).findByText(/Check-in: 😊 Great/)).toBeInTheDocument();
  });

  it("shows no mood on a day without a check-in", async () => {
    api.entries = [entry("e1", "Quiet", "Nothing much.")];
    show();
    const entries = region("Your entries");
    expect(await within(entries).findByText("Quiet")).toBeInTheDocument();
    expect(within(entries).queryByText(/Check-in:/)).not.toBeInTheDocument();
  });

  it("with no entries, offers to write the first one", async () => {
    show();
    const entries = region("Your entries");
    expect(await within(entries).findByText("No entries yet")).toBeInTheDocument();
    expect(within(entries).getByRole("button", { name: "Write your first entry" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Insights" })).not.toBeInTheDocument();
  });

  it("when loading fails, says so and offers a retry", async () => {
    api.fail = true;
    show();
    const alert = await within(region("Your entries")).findByRole("alert");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("lists entries with their tone, filters them and sums the tones on request", async () => {
    api.entries = [
      entry("e1", "Hard evening", "Wanted a drink after work but called Sam.", "positive"),
      entry("e2", null, "Quiet day at home."),
    ];
    show();
    const entries = region("Your entries");
    expect(await within(entries).findByText("Hard evening")).toBeInTheDocument();
    expect(within(entries).getByText("Untitled entry")).toBeInTheDocument();
    expect(within(entries).getByText("Positive")).toBeInTheDocument();
    expect(within(entries).getAllByRole("button", { name: "Analyse tone" })).toHaveLength(1);

    fireEvent.change(within(entries).getByRole("searchbox", { name: "Search entries..." }), { target: { value: "quiet" } });
    expect(within(entries).queryByText("Hard evening")).not.toBeInTheDocument();
    expect(within(entries).getByText("Untitled entry")).toBeInTheDocument();

    const insights = region("Insights");
    expect(within(insights).getByText("1 of 2 entries analysed")).toBeInTheDocument();
    expect(within(insights).queryByRole("progressbar")).not.toBeInTheDocument();
    fireEvent.click(within(insights).getByRole("button", { name: "Show insights" }));
    expect(within(insights).getByRole("progressbar", { name: "Positive: 1" })).toBeInTheDocument();
    expect(within(insights).getByRole("progressbar", { name: "Negative: 0" })).toBeInTheDocument();
  });

  it("saves a new entry from the editor and clears it", async () => {
    show();
    const write = region("Write");
    const save = within(write).getByRole("button", { name: "Save entry" });
    expect(save).toBeDisabled();

    fireEvent.change(within(write).getByLabelText("Your thoughts"), { target: { value: " A calm day. " } });
    fireEvent.click(save);

    await waitFor(() => expect(api.created).toEqual([{ title: null, content: "A calm day." }]));
    await waitFor(() => expect(within(write).getByLabelText("Your thoughts")).toHaveValue(""));
  });

  it("Edit loads the entry into the editor", async () => {
    api.entries = [entry("e1", "Hard evening", "Wanted a drink after work.")];
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Hard evening" }));
    const editor = region("Edit entry");
    expect(within(editor).getByLabelText("Your thoughts")).toHaveValue("Wanted a drink after work.");
    fireEvent.click(within(editor).getByRole("button", { name: "Cancel edit" }));
    expect(region("Write")).toBeInTheDocument();
  });
});
