import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import ChatbotDrawer from "./ChatbotDrawer";

vi.mock("@/services/authService", () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }));
vi.mock("@/services/chatService", () => ({
  listConversations: async () => [],
  createConversation: async () => null,
  listMessages: async () => [],
  clearMessages: async () => undefined,
  deleteConversation: async () => undefined,
}));
vi.mock("@/hooks/useCoachChat", () => ({ useCoachChat: () => ({ send: vi.fn() }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("./ChatbotMiniView", () => ({ default: () => <div>mini chat</div> }));

const show = (side?: "left" | "right") => {
  const { container } = renderWithApp(
    <QueryClientProvider client={new QueryClient()}>
      <ChatbotDrawer state="mini" onStateChange={() => {}} side={side} />
    </QueryClientProvider>,
  );
  return container.querySelector<HTMLElement>("[data-side]")!;
};

describe("ChatbotDrawer", () => {
  it("opens bottom left when the chat head rests on the left", () => {
    const drawer = show("left");
    expect(drawer.dataset.side).toBe("left");
    expect(drawer).toHaveClass("left-4", "bottom-4", "origin-bottom-left");
    expect(drawer).not.toHaveClass("right-4");
  });

  it("opens bottom right otherwise", () => {
    const drawer = show();
    expect(drawer).toHaveClass("right-4", "bottom-4", "origin-bottom-right");
  });
});
