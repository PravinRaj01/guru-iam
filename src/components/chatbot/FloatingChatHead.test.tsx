import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatHeadPosition } from "@/contexts/ChatHeadContext";
import FloatingChatHead from "./FloatingChatHead";

const chat = vi.hoisted(() => ({
  position: { x: 0, y: null, side: "right" } as ChatHeadPosition,
  saved: [] as ChatHeadPosition[],
  opened: 0,
}));

vi.mock("@/contexts/ChatHeadContext", () => ({
  useChatHead: () => ({
    isEnabled: true,
    isOpen: false,
    unreadCount: 0,
    position: chat.position,
    openChat: () => {
      chat.opened += 1;
    },
    setPosition: (pos: ChatHeadPosition) => chat.saved.push(pos),
  }),
}));

const button = () => screen.getByRole("button", { name: "Open AI Coach chat" });

describe("FloatingChatHead", () => {
  beforeEach(() => {
    chat.position = { x: 0, y: null, side: "right" };
    chat.saved = [];
    chat.opened = 0;
    window.innerWidth = 412;
    window.innerHeight = 900;
  });

  it("starts in the bottom corner, not partway down the page", () => {
    render(<FloatingChatHead />);
    expect(button().className).toMatch(/bottom-\[calc/);
    expect(button().className).toContain("right-4");
    expect(button().style.transform).toBe("");
  });

  it("a tap opens the chat", () => {
    render(<FloatingChatHead />);
    fireEvent.pointerDown(button(), { button: 0, clientX: 380, clientY: 800 });
    fireEvent.pointerUp(button());
    fireEvent.click(button());
    expect(chat.opened).toBe(1);
    expect(chat.saved).toEqual([]);
  });

  it("follows the pointer anywhere while dragged, not just along a side", () => {
    render(<FloatingChatHead />);
    // jsdom puts the button at 0,0, so the grab offset is the press point.
    fireEvent.pointerDown(button(), { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(button(), { clientX: 200, clientY: 300 });
    expect(button().style.transform).toBe("translate3d(190px, 290px, 0px)");
    fireEvent.pointerMove(button(), { clientX: 120, clientY: 500 });
    expect(button().style.transform).toBe("translate3d(110px, 490px, 0px)");
  });

  it("on release glides to the nearer side, keeps the height and doesn't open the chat", () => {
    render(<FloatingChatHead />);
    fireEvent.pointerDown(button(), { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(button(), { clientX: 110, clientY: 410 });
    fireEvent.pointerUp(button());
    fireEvent.click(button());

    // Centre at 100 + 28 = 128, left of the middle (206).
    expect(chat.saved).toEqual([{ x: 0, y: 400, side: "left" }]);
    expect(chat.opened).toBe(0);
    expect(button().className).toMatch(/duration-500/);
  });

  it("keeps a saved position clear of the phone dock", () => {
    chat.position = { x: 0, y: 2000, side: "right" };
    render(<FloatingChatHead />);
    // x: 412 - 56 - 16 = 340; y: 900 - (56 head + 76 dock + 16) = 752
    expect(button().style.transform).toBe("translate3d(340px, 752px, 0px)");
  });
});
