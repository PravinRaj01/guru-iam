import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import ChatbotDrawer from "./ChatbotDrawer";

vi.mock("@guru/shared/api/authService", () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }));
vi.mock("@guru/shared/api/chatService", () => ({
  listConversations: async () => [],
  createConversation: async () => null,
  listMessages: async () => [],
  clearMessages: async () => undefined,
  deleteConversation: async () => undefined,
}));
vi.mock("@/hooks/useCoachChat", () => ({ useCoachChat: () => ({ send: vi.fn() }) }));
const device = vi.hoisted(() => ({ mobile: false }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => device.mobile }));
vi.mock("./ChatbotMiniView", () => ({ default: () => <div>mini chat</div> }));
vi.mock("./ChatbotFullView", () => ({ default: () => <div>full chat</div> }));

afterEach(() => {
  device.mobile = false;
});

const show = (side?: "left" | "right", state: "mini" | "full" | "closed" = "mini") => {
  const { container } = renderWithApp(
    <QueryClientProvider client={new QueryClient()}>
      <ChatbotDrawer state={state} onStateChange={() => {}} side={side} />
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

  it("opens as a bottom sheet on a phone", () => {
    device.mobile = true;
    show(undefined, "full");
    const sheet = screen.getByRole("dialog", { name: "Coach" });
    expect(sheet).toHaveAttribute("data-vaul-drawer");
    expect(sheet).toHaveTextContent("full chat");
  });

  it("shows no sheet on a phone while the chat is closed", () => {
    device.mobile = true;
    show(undefined, "closed");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
