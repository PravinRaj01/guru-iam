import { act, fireEvent, screen } from "@testing-library/react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Linking } from "react-native";

import { blocks } from "@/components/markdown-text";
import { dialog } from "@/components/dialog";
import { Coach } from "@/screens/coach";
import { Chats } from "@/screens/coach/chats";
import { CrisisHelp } from "@/screens/coach/crisis-help";
import { fakeApi, renderWithProviders, saveSession } from "@/test-utils";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

const now = new Date().toISOString();
const conversation = (id: string, title = "New Conversation") => ({
  id,
  user_id: "user-1",
  title,
  created_at: now,
  updated_at: now,
});
const message = (
  id: string,
  role: "user" | "assistant",
  content: string,
  conversationId = "c1",
  metadata: Record<string, unknown> | null = null,
) => ({
  id,
  user_id: "user-1",
  conversation_id: conversationId,
  role,
  content,
  metadata,
  created_at: now,
});
const reply = (conversationId: string, text: string, answer: string) => ({
  response: answer,
  tools_used: [],
  response_time_ms: 10,
  agent_metrics: {},
  user_message: message("u9", "user", text, conversationId),
  message: message("a9", "assistant", answer, conversationId),
});

type Routes = Parameters<typeof fakeApi>[0];
function routes(overrides: Routes = {}): Routes {
  return {
    "GET /profiles/me": { status: 404, body: { detail: "none" } },
    "GET /notifications": { body: [] },
    "GET /ai/model": { body: { mode: "shared", available: true } },
    "GET /conversations": { body: [conversation("c1", "Hard evening"), conversation("c2")] },
    "GET /conversations/c1/messages": {
      body: [message("m1", "user", "Hi"), message("m2", "assistant", "Hello! **You** reached out.")],
    },
    "GET /conversations/c2/messages": { body: [] },
    ...overrides,
  };
}

const ask = (params: Record<string, string> = {}) => jest.mocked(useLocalSearchParams).mockReturnValue(params);

beforeEach(() => {
  saveSession();
  ask();
  jest.mocked(router.push).mockClear();
  jest.mocked(router.dismissTo).mockClear();
});

describe("Coach", () => {
  it("opens the latest chat, with the chats and help one tap away", async () => {
    fakeApi(routes());
    await renderWithProviders(<Coach />);

    expect(await screen.findByText("Hi")).toBeTruthy();
    expect(screen.getByText("reached out.", { exact: false })).toBeTruthy();
    expect(screen.getByText("Hard evening")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Get help now" }));
    expect(router.push).toHaveBeenCalledWith("/crisis-help");
    await fireEvent.press(screen.getByRole("button", { name: "Open your chats" }));
    expect(router.push).toHaveBeenCalledWith("/chats");
  });

  it("opens the chat a coach check-in points to", async () => {
    ask({ conversation: "c2" });
    fakeApi(
      routes({ "GET /conversations/c2/messages": { body: [message("m5", "assistant", "Checking in on you.", "c2")] } }),
    );
    await renderWithProviders(<Coach />);

    expect(await screen.findByText("Checking in on you.")).toBeTruthy();
  });

  it("opens what the coach made from the buttons under its reply (#270)", async () => {
    const saved = message("m6", "assistant", "Saved it and set the goal.", "c2", {
      done_tools: ["create_journal_entry", "create_goal"],
    });
    ask({ conversation: "c2" });
    fakeApi(routes({ "GET /conversations/c2/messages": { body: [message("m5", "user", "Save this", "c2"), saved] } }));
    await renderWithProviders(<Coach />);

    await fireEvent.press(await screen.findByRole("link", { name: "Open journal" }));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/recovery", params: { tab: "journal" } });
    await fireEvent.press(screen.getByRole("link", { name: "Open goals" }));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/recovery", params: { tab: "goals" } });
  });

  it("opens the pages the coach chose to show (#280)", async () => {
    const shown = message("m6", "assistant", "Here you go.", "c2", {
      done_tools: [],
      pages: ["check_in", "community", "reminders"],
    });
    ask({ conversation: "c2" });
    fakeApi(
      routes({ "GET /conversations/c2/messages": { body: [message("m5", "user", "Take me there", "c2"), shown] } }),
    );
    await renderWithProviders(<Coach />);

    await fireEvent.press(await screen.findByRole("link", { name: "Do a check-in" }));
    expect(router.push).toHaveBeenCalledWith("/check-in");
    await fireEvent.press(screen.getByRole("link", { name: "Open community" }));
    expect(router.push).toHaveBeenCalledWith("/community");
    await fireEvent.press(screen.getByRole("link", { name: "Reminder settings" }));
    expect(router.push).toHaveBeenCalledWith("/settings/reminders");
  });

  it("carries on as a new chat when the open one was deleted", async () => {
    ask({ conversation: "c2" });
    fakeApi(routes({ "GET /conversations/c2/messages": { status: 404, body: { detail: "Conversation not found" } } }));
    await renderWithProviders(<Coach />);

    expect(await screen.findByRole("button", { name: "How am I doing?" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("says so when the chats can't be loaded", async () => {
    fakeApi(routes({ "GET /conversations": { status: 500, body: { detail: "down" } } }));
    await renderWithProviders(<Coach />);

    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "How am I doing?" })).toBeNull();
  });

  it("starts a chat from a starter, making it with the first message", async () => {
    const made: unknown[] = [];
    const sent: unknown[] = [];
    const api = fakeApi(
      routes({
        "GET /conversations": { body: [] },
        "POST /conversations": (body) => (made.push(body), { body: conversation("c3") }),
        "GET /conversations/c3/messages": { body: [] },
        "POST /ai/chat": (body) => (
          sent.push(body),
          { body: reply("c3", "Can you analyze my overall progress and give me insights?", "You're doing well.") }
        ),
      }),
    );
    // A load of the new chat that lands after the reply mustn't wipe it.
    globalThis.fetch = ((url: string, init?: object) =>
      url.includes("/conversations/c3/messages")
        ? new Promise((done) => setTimeout(() => done(api(url, init)), 50))
        : api(url, init)) as unknown as typeof fetch;
    await renderWithProviders(<Coach />);

    await fireEvent.press(await screen.findByRole("button", { name: "How am I doing?" }));

    expect(await screen.findByText("You're doing well.")).toBeTruthy();
    await act(() => new Promise((done) => setTimeout(done, 100)));
    expect(screen.getByText("You're doing well.")).toBeTruthy();
    expect(made).toHaveLength(1);
    expect(sent).toEqual([
      { conversation_id: "c3", message: "Can you analyze my overall progress and give me insights?" },
    ]);
  });

  it("gives the message back when it couldn't be sent", async () => {
    const alert = jest.spyOn(dialog, "alert").mockImplementation(() => {});
    fakeApi(routes({ "POST /ai/chat": { status: 503, body: { detail: "No model" } } }));
    await renderWithProviders(<Coach />);
    await screen.findByText("Hi");

    await fireEvent.changeText(screen.getByLabelText("Message the coach"), "Are you there?");
    await fireEvent.press(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByDisplayValue("Are you there?")).toBeTruthy();
    const [title, body] = alert.mock.calls[0];
    expect(title).toBe("Message not sent");
    expect(body).toContain("The AI coach isn't available right now.");
    alert.mockRestore();
  });

  it("fills the box from a voice note, saying where it goes", async () => {
    fakeApi(routes({ "POST /ai/transcribe": { body: { text: "I had a craving" } } }));
    await renderWithProviders(<Coach />);
    await screen.findByText("Hi");

    await fireEvent.press(screen.getByRole("button", { name: "Record a voice note" }));
    expect(screen.getByText("Voice notes go to Groq to be turned into text.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Stop recording" }));

    expect(await screen.findByDisplayValue("I had a craving")).toBeTruthy();
  });

  it("turns the microphone off when the member's own model can't transcribe", async () => {
    fakeApi(routes({ "GET /ai/model": { body: { mode: "own", available: true, chat_model: "m" } } }));
    await renderWithProviders(<Coach />);

    expect(
      await screen.findByText(
        "Voice notes are off: your own model has no transcription model. Add one in Settings → AI model.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Record a voice note" }).props.accessibilityState).toMatchObject({
      disabled: true,
    });
  });
});

describe("Chats sheet", () => {
  it("opens a chat or a new one in the Coach tab", async () => {
    fakeApi(routes());
    await renderWithProviders(<Chats />);

    await fireEvent.press(await screen.findByRole("button", { name: "Hard evening" }));
    expect(router.dismissTo).toHaveBeenCalledWith({
      pathname: "/coach",
      params: { conversation: "c1", at: expect.any(String) },
    });
    // The untitled chat is also called "New chat"; the sheet's own button comes first.
    await fireEvent.press(screen.getAllByRole("button", { name: "New chat" })[0]);
    expect(router.dismissTo).toHaveBeenLastCalledWith({
      pathname: "/coach",
      params: { conversation: "new", at: expect.any(String) },
    });
  });

  it("renames a chat in place", async () => {
    const renamed: unknown[] = [];
    fakeApi(
      routes({ "PATCH /conversations/c1": (body) => (renamed.push(body), { body: conversation("c1", "Evenings") }) }),
    );
    await renderWithProviders(<Chats />);

    await fireEvent.press(await screen.findByRole("button", { name: "Rename: Hard evening" }));
    await fireEvent.changeText(screen.getByLabelText("Rename chat"), "Evenings");
    await fireEvent.press(screen.getByRole("button", { name: "Save name" }));

    expect(renamed).toEqual([{ title: "Evenings" }]);
  });

  it("asks before deleting a chat", async () => {
    const alert = jest.spyOn(dialog, "alert");
    const api = fakeApi(routes({ "DELETE /conversations/c1": { status: 204 } }));
    await renderWithProviders(<Chats />);

    await fireEvent.press(await screen.findByRole("button", { name: "Delete: Hard evening" }));
    const [title, , buttons] = alert.mock.calls[0];
    expect(title).toBe("Delete this chat?");
    await act(async () => {
      buttons?.[1].onPress?.();
    });
    expect(
      api.mock.calls.some(([url, init]) => init?.method === "DELETE" && String(url).endsWith("/conversations/c1")),
    ).toBe(true);
    alert.mockRestore();
  });
});

describe("Crisis help", () => {
  it("calls a line with one tap", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    fakeApi(routes());
    await renderWithProviders(<CrisisHelp />);

    await fireEvent.press(screen.getByRole("link", { name: "Call Emergency in Malaysia, 999" }));
    expect(open).toHaveBeenCalledWith("tel:999");
    await fireEvent.press(screen.getByRole("link", { name: "Call Befrienders KL, 03-7627 2929" }));
    expect(open).toHaveBeenLastCalledWith("tel:+60376272929");
    open.mockRestore();
  });
});

describe("blocks", () => {
  it("reads paragraphs, headings and lists", () => {
    expect(blocks("### Plan\nFirst line\nsame para\n\n- one\n- two\n1. a\n2) b")).toEqual([
      { kind: "h", text: "Plan" },
      { kind: "p", text: "First line same para" },
      { kind: "ul", items: ["one", "two"] },
      { kind: "ol", items: ["a", "b"] },
    ]);
  });
});
