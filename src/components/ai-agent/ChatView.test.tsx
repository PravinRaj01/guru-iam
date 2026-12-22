import { createRef } from "react";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import * as aiModel from "@/hooks/useAiModel";
import ChatView from "./ChatView";

vi.mock("@/hooks/useAiModel", () => ({ useAiModel: vi.fn() }));
vi.mock("@/components/StorageImage", () => ({ default: () => null }));

const show = (overrides: Partial<Parameters<typeof ChatView>[0]> = {}) => {
  const handleSend = vi.fn();
  renderWithApp(
    <ChatView
      isMobile={false}
      currentConversationId="c1"
      conversations={[{ id: "c1", title: "New Conversation" }]}
      messages={[]}
      messagesLoading={false}
      input=""
      handleInputChange={() => {}}
      streaming={false}
      streamingMessage=""
      handleSend={handleSend}
      handleClearChat={() => {}}
      inputRef={createRef()}
      scrollRef={createRef()}
      isRecording={false}
      isProcessing={false}
      handleVoiceToggle={() => {}}
      voice={{ blocked: false, notice: "" }}
      {...overrides}
    />,
  );
  return { handleSend };
};

const model = (mode: "shared" | "own" | null) =>
  vi.mocked(aiModel.useAiModel).mockReturnValue({ data: mode ? { mode, available: true } : undefined } as ReturnType<typeof aiModel.useAiModel>);

describe("ChatView", () => {
  it("says which model answers and links to the setting", () => {
    model("own");
    show();
    const chip = screen.getByRole("link", { name: "Your own model" });
    expect(chip).toHaveAttribute("href", "/settings#ai-model");
  });

  it("shows no model chip while the setting is unknown", () => {
    model(null);
    show();
    expect(screen.queryByRole("link", { name: /model/i })).not.toBeInTheDocument();
  });

  it("keeps crisis lines one tap away, each a call link", () => {
    model("shared");
    show();
    fireEvent.click(screen.getByRole("button", { name: "Get help now" }));
    const dialog = screen.getByRole("dialog", { name: "Talk to someone now" });
    expect(within(dialog).getByRole("link", { name: /999/ })).toHaveAttribute("href", "tel:999");
    expect(within(dialog).getByRole("link", { name: /Befrienders KL/ })).toHaveAttribute("href", "tel:+60376272929");
    expect(within(dialog).getByRole("link", { name: /Talian HEAL/ })).toHaveAttribute("href", "tel:15555");
  });

  it("offers at most four quick actions above the input, also mid-conversation", () => {
    model("shared");
    const { handleSend } = show({ messages: [{ id: "m1", role: "user", content: "Hi" }] });
    const starters = ["I'm struggling", "How am I doing?", "Set a goal", "Journal insights"];
    for (const name of starters) expect(screen.getByRole("button", { name })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Celebrate wins" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "I'm struggling" }));
    expect(handleSend).toHaveBeenCalledWith(expect.stringContaining("difficult moment"));
  });

  it("names the untitled chat and its controls", () => {
    model("shared");
    show();
    expect(screen.getByRole("heading", { name: "AI Coach" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Message the coach" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Clear chat" })).toBeInTheDocument();
  });

  it("says when a conversation can't be loaded, with a retry", () => {
    model("shared");
    const onRetryMessages = vi.fn();
    show({ messagesError: true, onRetryMessages, messages: undefined });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetryMessages).toHaveBeenCalled();
  });
});
