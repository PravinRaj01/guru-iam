import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import ChatMessage from "./ChatMessage";

describe("ChatMessage", () => {
  it("links to what the coach made under its reply (#270)", () => {
    renderWithApp(
      <ChatMessage
        role="assistant"
        content="Saved your entry and set the goal."
        metadata={{ done_tools: ["create_journal_entry", "create_goal"] }}
      />,
    );

    expect(screen.getByRole("link", { name: "Open journal" })).toHaveAttribute("href", "/journal");
    expect(screen.getByRole("link", { name: "Open goals" })).toHaveAttribute("href", "/goals");
  });

  it("links to the pages the coach chose to show (#280)", () => {
    renderWithApp(
      <ChatMessage role="assistant" content="Here you go." metadata={{ done_tools: [], pages: ["coping", "health"] }} />,
    );

    expect(screen.getByRole("link", { name: "Open coping tools" })).toHaveAttribute("href", "/coping");
    expect(screen.getByRole("link", { name: "See your health data" })).toHaveAttribute("href", "/wearables");
  });

  it("opens Settings, under Reminders, after the coach set the reminder (#286)", () => {
    renderWithApp(<ChatMessage role="assistant" content="Done." metadata={{ done_tools: ["schedule_reminder"] }} />);

    expect(screen.getByRole("link", { name: "Reminder settings" })).toHaveAttribute("href", "/settings#reminders");
  });

  it("shows no buttons when nothing was made, or for the member's own message", () => {
    renderWithApp(
      <>
        <ChatMessage role="assistant" content="Here's how you're doing." metadata={{ done_tools: [] }} />
        <ChatMessage role="user" content="Save this" metadata={{ done_tools: ["create_journal_entry"] }} />
      </>,
    );

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("names the buttons in the member's language", () => {
    renderWithApp(<ChatMessage role="assistant" content="Sudah." metadata={{ done_tools: ["create_check_in"] }} />, {
      language: "ms",
    });

    expect(screen.getByRole("link", { name: "Lihat kemajuan anda" })).toHaveAttribute("href", "/progress");
  });
});
