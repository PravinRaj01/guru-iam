import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import ChatbotMiniView from "./ChatbotMiniView";

vi.mock("@/components/StorageImage", () => ({ default: () => null }));

describe("ChatbotMiniView", () => {
  it("keeps crisis help one tap away in the floating chat too", () => {
    renderWithApp(
      <ChatbotMiniView
        messages={[]}
        streamingMessage=""
        streaming={false}
        input=""
        onInputChange={() => {}}
        onSend={() => {}}
        onExpandToSidebar={() => {}}
        onQuickAction={() => {}}
        onClose={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Get help now" }));
    expect(screen.getByRole("dialog", { name: "Talk to someone now" })).toBeInTheDocument();
  });
});
