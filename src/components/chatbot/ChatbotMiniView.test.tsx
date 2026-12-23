import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { renderWithApp } from "@/test/renderWithApp";
import ChatbotMiniView from "./ChatbotMiniView";

vi.mock("@/components/StorageImage", () => ({ default: () => null }));

const view = (streaming: boolean) => (
  <ChatbotMiniView
    messages={[]}
    streamingMessage=""
    streaming={streaming}
    input=""
    onInputChange={() => {}}
    onSend={() => {}}
    onExpandToSidebar={() => {}}
    onQuickAction={() => {}}
    onClose={() => {}}
  />
);

describe("ChatbotMiniView", () => {
  it("puts focus back in the box when a reply finishes, but not on open (#192)", async () => {
    // A wrapper, unlike renderWithApp, stays around through rerender.
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MemoryRouter>
        <LanguageProvider>{children}</LanguageProvider>
      </MemoryRouter>
    );
    const { rerender } = render(view(false), { wrapper });
    const box = screen.getByRole("textbox");
    expect(box).not.toHaveFocus(); // no phone keyboard just for opening the chat

    rerender(view(true)); // sending: the box is disabled and loses focus
    expect(box).toBeDisabled();
    rerender(view(false));
    await waitFor(() => expect(box).toHaveFocus());
  });

  it("leaves focus alone if the member moved it while the reply came in", async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MemoryRouter>
        <LanguageProvider>{children}</LanguageProvider>
      </MemoryRouter>
    );
    const { rerender } = render(view(true), { wrapper });
    const close = screen.getAllByRole("button")[0];
    close.focus();
    rerender(view(false));
    await new Promise((r) => setTimeout(r, 10));
    expect(close).toHaveFocus();
    expect(screen.getByRole("textbox")).not.toHaveFocus();
  });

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
