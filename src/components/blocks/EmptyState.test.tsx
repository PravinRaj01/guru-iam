import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { EmptyState } from "./EmptyState";

describe("EmptyState", () => {
  it("shows the line and links the action to the page that fills it", () => {
    renderWithApp(
      <EmptyState title="No entries yet" description="Your entries show here." action={{ label: "Write your first entry", to: "/journal#write" }} />,
    );
    expect(screen.getByText("No entries yet")).toBeInTheDocument();
    expect(screen.getByText("Your entries show here.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Write your first entry" })).toHaveAttribute("href", "/journal#write");
  });

  it("runs an onClick action as a button", () => {
    const onClick = vi.fn();
    renderWithApp(<EmptyState title="No goals" action={{ label: "Add a goal", onClick }} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a goal" }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("has no button without an action", () => {
    renderWithApp(<EmptyState title="Nothing here" />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
