import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import CopingTools from "./CopingTools";

// The AI-backed panels have their own data; this file covers the page itself.
vi.mock("@/components/coping/GuidedMeditations", () => ({ GuidedMeditations: () => <div>meditations panel</div> }));
vi.mock("@/components/coping/PersonalizedStrategies", () => ({ PersonalizedStrategies: () => <div>strategies panel</div> }));

// Radix tabs switch on mousedown, not click.
const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });

describe("CopingTools", () => {
  it("opens on Breathe with the box breathing set-up", () => {
    renderWithApp(<CopingTools />, { path: "/coping" });
    expect(screen.getByRole("tablist", { name: "Kinds of coping tools" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Breathe and meditate" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Start breathing for 5 min" })).toBeInTheDocument();
    expect(screen.getByText("meditations panel")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Longer breaths" }));
    expect(screen.getByText("5s")).toBeInTheDocument();
  });

  it("opens the tab named in ?tab=", () => {
    renderWithApp(<CopingTools />, { path: "/coping?tab=strategies" });
    expect(screen.getByRole("tab", { name: "Strategies for you" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("strategies panel")).toBeInTheDocument();
    expect(screen.getAllByText(/^\d+ min$/)).toHaveLength(4);
  });

  it("goes from Read affirmations to the Affirmations tab", () => {
    renderWithApp(<CopingTools />, { path: "/coping" });
    openTab("Strategies for you");
    fireEvent.click(screen.getByRole("button", { name: /Read Affirmations/i }));
    expect(screen.getByRole("tab", { name: "Affirmations" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Today's affirmation")).toBeInTheDocument();
    const panel = screen.getByRole("tabpanel", { name: "Affirmations" });
    expect(within(panel).getAllByRole("listitem")).toHaveLength(5);
  });
});
