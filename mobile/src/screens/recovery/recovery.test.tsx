import { act, fireEvent, screen } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { useKeepAwake } from "expo-keep-awake";
import { router, useLocalSearchParams } from "expo-router";
import * as Speech from "expo-speech";

import { Recovery } from "@/screens/recovery";
import { dialog } from "@/components/dialog";
import { speechChunks } from "@/screens/recovery/coping/meditations";
import { fakeApi, renderWithProviders, saveSession } from "@/test-utils";

const now = new Date().toISOString();
const entry = (overrides: Record<string, unknown> = {}) => ({
  id: "e1",
  user_id: "user-1",
  title: "A calm evening",
  content: "Walked by the river.",
  created_at: now,
  updated_at: now,
  sentiment: null,
  ...overrides,
});
const goal = (overrides: Record<string, unknown> = {}) => ({
  id: "g1",
  user_id: "user-1",
  title: "Walk 20 minutes",
  description: null,
  target_days: 7,
  completed: false,
  created_at: now,
  start_date: new Date(Date.now() - 2 * 86_400_000).toISOString(),
  end_date: null,
  progress: null,
  ...overrides,
});

type Routes = Parameters<typeof fakeApi>[0];
function routes(overrides: Routes = {}): Routes {
  return {
    "GET /profiles/me": { status: 404, body: { detail: "none" } },
    "GET /check-ins": { body: [] },
    "GET /journal-entries": { body: [entry()] },
    "GET /goals": { body: [goal()] },
    "GET /goal-completions": { body: [] },
    "GET /coping-uses": { body: [] },
    "GET /notifications": { body: [] },
    ...overrides,
  };
}

const openTab = (tab?: string) => jest.mocked(useLocalSearchParams).mockReturnValue(tab ? { tab } : {});
const audio = () => jest.requireMock("expo-audio") as { __state: { granted: boolean } };
const speech = () => jest.requireMock("expo-speech") as { __spoken: { text: string }[]; __finish: () => void };

beforeEach(() => {
  saveSession();
  openTab();
  jest.mocked(router.push).mockClear();
  jest.mocked(router.setParams).mockClear();
  jest.mocked(Haptics.notificationAsync).mockClear();
  jest.mocked(useKeepAwake).mockClear();
});

describe("Recovery", () => {
  it("opens on the journal, with a way into the check-in", async () => {
    fakeApi(routes());
    await renderWithProviders(<Recovery />);

    expect(screen.getByRole("header", { name: "Recovery" })).toBeTruthy();
    expect(await screen.findByText("A calm evening")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Journal" }).props.accessibilityState).toMatchObject({ selected: true });

    await fireEvent.press(screen.getByRole("button", { name: "Check in" }));
    expect(router.push).toHaveBeenCalledWith("/check-in");
  });

  it("opens the page a link asks for, and switches pages", async () => {
    openTab("goals");
    fakeApi(routes());
    await renderWithProviders(<Recovery />);

    expect(await screen.findByText("Walk 20 minutes")).toBeTruthy();
    await fireEvent.press(screen.getByRole("tab", { name: "Coping Tools" }));
    expect(router.setParams).toHaveBeenCalledWith({ tab: "coping" });
    expect(screen.getByText("Box Breathing Exercise")).toBeTruthy();
  });
});

describe("Journal", () => {
  it("saves an entry and says so", async () => {
    const saved: unknown[] = [];
    fakeApi(routes({ "POST /journal-entries": (body) => (saved.push(body), { body: entry({ id: "e2" }) }) }));
    await renderWithProviders(<Recovery />);

    await fireEvent.changeText(screen.getByLabelText("Your thoughts"), "  A good day.  ");
    await fireEvent.press(screen.getByRole("button", { name: "Save entry" }));

    expect(await screen.findByText("Entry saved")).toBeTruthy();
    expect(saved).toEqual([{ title: null, content: "A good day." }]);
  });

  it("says a save needs a connection when there isn't one", async () => {
    fakeApi(routes({ "POST /journal-entries": new TypeError("Network request failed") }));
    await renderWithProviders(<Recovery />);

    await fireEvent.changeText(screen.getByLabelText("Your thoughts"), "Offline words");
    await fireEvent.press(screen.getByRole("button", { name: "Save entry" }));

    expect(await screen.findByText("Saving needs a connection. Check it and try again.")).toBeTruthy();
    expect(screen.getByLabelText("Your thoughts").props.value).toBe("Offline words");
  });

  it("adds a voice note's words to the entry", async () => {
    let upload: unknown;
    fakeApi(routes({ "POST /ai/transcribe": (body) => ((upload = body), { body: { text: "I feel steady today." } }) }));
    await renderWithProviders(<Recovery />);
    await fireEvent.changeText(screen.getByLabelText("Your thoughts"), "Morning.");

    await fireEvent.press(screen.getByRole("button", { name: "Record a voice note" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Stop and turn into text" }));

    expect(await screen.findByDisplayValue("Morning.\n\nI feel steady today.")).toBeTruthy();
    // The part `expo/fetch` can send: the file's bytes with a name and type,
    // never React Native's { uri } part, which it refuses.
    expect(upload).toBeInstanceOf(FormData);
    const [part] = (upload as { getParts: () => Record<string, unknown>[] }).getParts();
    expect(part).toMatchObject({ fieldName: "file", name: "voice.m4a", type: "audio/mp4" });
    expect(part).not.toHaveProperty("uri");
    expect(await (part.bytes as () => Promise<Uint8Array>)()).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("says when the microphone isn't allowed", async () => {
    audio().__state.granted = false;
    fakeApi(routes());
    await renderWithProviders(<Recovery />);

    await fireEvent.press(screen.getByRole("button", { name: "Record a voice note" }));
    expect(
      await screen.findByText("Guru can't use the microphone. Allow it in the phone's settings, then try again."),
    ).toBeTruthy();
  });

  it("asks before deleting an entry", async () => {
    const alert = jest.spyOn(dialog, "alert");
    const api = fakeApi(routes({ "DELETE /journal-entries/e1": { status: 204 } }));
    await renderWithProviders(<Recovery />);

    await fireEvent.press(await screen.findByRole("button", { name: "Delete A calm evening" }));
    const [title, , buttons] = alert.mock.calls[0];
    expect(title).toBe("Delete Entry?");
    await act(async () => buttons?.[1].onPress?.());
    expect(api.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(true);
    alert.mockRestore();
  });
});

describe("Goals", () => {
  beforeEach(() => openTab("goals"));

  it("marks a goal done with a success tap", async () => {
    const changes: unknown[] = [];
    fakeApi(routes({ "PATCH /goals/g1": (body) => (changes.push(body), { body: goal({ completed: true }) }) }));
    await renderWithProviders(<Recovery />);

    await fireEvent.press(await screen.findByRole("button", { name: "Mark as done" }));

    expect(await screen.findByText("Goal done. Well done!")).toBeTruthy();
    expect(changes).toEqual([{ completed: true }]);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith("success");
  });

  it("ticks off a day, and can't tick one in the future", async () => {
    const ticked: unknown[] = [];
    fakeApi(routes({ "POST /goals/g1/completions": (body) => (ticked.push(body), { body: {} }) }));
    await renderWithProviders(<Recovery />);

    const days = await screen.findAllByRole("checkbox");
    expect(days).toHaveLength(7);
    expect(days[6].props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(days[0]);
    expect(ticked).toHaveLength(1);
    expect(ticked[0]).toEqual({ completion_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });

  it("shares a finished goal to the community", async () => {
    fakeApi(routes({ "GET /goals": { body: [goal({ completed: true })] } }));
    await renderWithProviders(<Recovery />);

    await fireEvent.press(await screen.findByRole("button", { name: "Show completed (1)" }));
    await fireEvent.press(screen.getByRole("button", { name: "Share to community" }));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/share-milestone", params: { goal: "Walk 20 minutes" } });
  });

  it("adds a goal that runs for 30 days from today", async () => {
    const created: Record<string, unknown>[] = [];
    fakeApi(
      routes({
        "POST /goals": (body) => (created.push(body as Record<string, unknown>), { body: goal({ id: "g2" }) }),
      }),
    );
    await renderWithProviders(<Recovery />);

    await fireEvent.press(await screen.findByRole("button", { name: "Write a new goal" }));
    await fireEvent.changeText(screen.getByLabelText("Goal Title"), "No drinks at weekends");
    await fireEvent.press(screen.getByRole("radio", { name: "30 days" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save goal and add to Active" }));

    expect(await screen.findByText("Goal added")).toBeTruthy();
    const [fields] = created;
    expect(fields).toMatchObject({ title: "No drinks at weekends", description: null, target_days: 30 });
    const days = (Date.parse(String(fields.end_date)) - Date.parse(String(fields.start_date))) / 86_400_000;
    expect(Math.round(days)).toBe(30);
  });
});

describe("Coping", () => {
  beforeEach(() => openTab("coping"));

  it("keeps the screen on while breathing, until stopped", async () => {
    fakeApi(routes());
    await renderWithProviders(<Recovery />);

    expect(useKeepAwake).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole("button", { name: "Start breathing for 5 min" }));
    expect(useKeepAwake).toHaveBeenCalledWith("breathing");
    expect(screen.getByText("Inhale")).toBeTruthy();

    jest.mocked(useKeepAwake).mockClear();
    await fireEvent.press(screen.getByRole("button", { name: "Stop" }));
    expect(screen.queryByText("Inhale")).toBeNull();
    expect(useKeepAwake).not.toHaveBeenCalled();
  });

  it("reads a meditation aloud and records it once heard to the end", async () => {
    const recorded: unknown[] = [];
    fakeApi(
      routes({
        "POST /ai/meditation": { body: { script: "**Intro** Breathe in. [pause] Let it go." } },
        "POST /coping-uses": (body) => (
          recorded.push(body),
          { body: { id: "u1", ...(body as object), created_at: now } }
        ),
        "GET /coping-uses": () => ({
          body: recorded.map((r, i) => ({ id: `u${i}`, ...(r as object), created_at: now })),
        }),
      }),
    );
    await renderWithProviders(<Recovery />);

    await fireEvent.press(screen.getByRole("button", { name: "Play: Mindful urge surfing" }));
    expect(await screen.findByRole("button", { name: "Stop: Mindful urge surfing" })).toBeTruthy();
    expect(Speech.speak).toHaveBeenCalled();
    expect(
      speech()
        .__spoken.map((s) => s.text)
        .join(" "),
    ).toBe("Breathe in.... Let it go.");
    expect(useKeepAwake).toHaveBeenCalledWith("meditation");

    await act(async () => speech().__finish());
    expect(recorded).toEqual([{ tool: "meditation", name: "1" }]);
    expect(await screen.findByText("Done today")).toBeTruthy();
  });

  it("records a quick strategy the member did", async () => {
    const recorded: unknown[] = [];
    fakeApi(
      routes({
        "POST /coping-uses": (body) => (
          recorded.push(body),
          { body: { id: "u2", ...(body as object), created_at: now } }
        ),
        "GET /coping-uses": () => ({
          body: recorded.map((r, i) => ({ id: `u${i}`, ...(r as object), created_at: now })),
        }),
      }),
    );
    await renderWithProviders(<Recovery />);

    const [walk] = screen.getAllByRole("button", { name: "I did this" });
    await fireEvent.press(walk);
    expect(recorded).toEqual([{ tool: "strategy", name: "walk" }]);
    expect(await screen.findByText("Done today")).toBeTruthy();
  });
});

describe("speechChunks", () => {
  it("keeps paragraphs together up to the limit and splits longer ones", () => {
    expect(speechChunks("One.\n\nTwo.", 100)).toEqual(["One.\n\nTwo."]);
    expect(speechChunks("One.\n\nTwo.", 6)).toEqual(["One.", "Two."]);
    const long = "word ".repeat(50).trim();
    const chunks = speechChunks(long, 40);
    expect(chunks.every((c) => c.length <= 40)).toBe(true);
    expect(chunks.join(" ").replace(/\s+/g, " ").trim()).toBe(long);
  });
});
