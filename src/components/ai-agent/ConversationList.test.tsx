import { createRef } from "react";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import ConversationList from "./ConversationList";

const show = (conversations = [{ id: "c1", title: "Sunday cravings", updated_at: new Date().toISOString() }, { id: "c2", title: "New Conversation", updated_at: new Date().toISOString() }], searchQuery = "") => {
  const props = {
    isMobile: false,
    searchQuery,
    handleSearchChange: vi.fn(),
    searchInputRef: createRef<HTMLInputElement>(),
    filteredConversations: conversations,
    currentConversationId: "c1",
    handleSelectConversation: vi.fn(),
    handleNewConversation: vi.fn(),
    openRenameDialog: vi.fn(),
    setConversationToDelete: vi.fn(),
    setShowDeleteDialog: vi.fn(),
    conversationsCount: conversations.length,
  };
  renderWithApp(<ConversationList {...props} />);
  return props;
};

describe("ConversationList", () => {
  it("makes each chat a button, marking the open one", () => {
    const props = show();
    const open = screen.getByRole("button", { name: /^Sunday cravings/ });
    expect(open).toHaveAttribute("aria-current", "true");
    fireEvent.click(screen.getByRole("button", { name: /^New chat\s*now$/ }));
    expect(props.handleSelectConversation).toHaveBeenCalledWith("c2");
  });

  it("starts a new chat from the header", () => {
    const props = show();
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(props.handleNewConversation).toHaveBeenCalled();
  });

  it("says when a search finds nothing", () => {
    show([], "zzz");
    expect(screen.getByText("No chats match your search")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start your first chat" })).not.toBeInTheDocument();
  });
});
