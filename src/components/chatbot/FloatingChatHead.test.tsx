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
    expect(button().style.top).toBe("");
  });

  it("a tap opens the chat", () => {
    render(<FloatingChatHead />);
    fireEvent.pointerDown(button(), { button: 0, clientX: 380, clientY: 800 });
    fireEvent.pointerUp(button());
    fireEvent.click(button());
    expect(chat.opened).toBe(1);
    expect(chat.saved).toEqual([]);
  });

  it("a drag moves it, snaps to the nearer side and saves where it was left", () => {
    render(<FloatingChatHead />);
    fireEvent.pointerDown(button(), { button: 0, clientX: 380, clientY: 800 });
    fireEvent.pointerMove(button(), { clientX: 60, clientY: 400 });
    fireEvent.pointerUp(button());
    fireEvent.click(button());

    expect(chat.saved).toHaveLength(1);
    expect(chat.saved[0].side).toBe("left");
    expect(chat.saved[0].y).toBeTypeOf("number");
    expect(chat.opened).toBe(0);
  });

  it("keeps a saved position clear of the phone dock", () => {
    chat.position = { x: 0, y: 2000, side: "right" };
    render(<FloatingChatHead />);
    // 900 - (56 head + 76 dock + 16) = 752
    expect(button().style.top).toBe("752px");
  });
});
