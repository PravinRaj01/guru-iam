import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { WeekStrip } from "./WeekStrip";

// Wednesday 23 December 2026; the week runs Monday 21 to Sunday 27.
const today = new Date(2026, 11, 23, 15, 0);

describe("WeekStrip", () => {
  it("shows seven days from Monday with each day's mood in words", () => {
    renderWithApp(
      <WeekStrip today={today} checkIns={[{ date: "2026-12-21", mood: "Good" }, { date: "2026-12-23", mood: "struggling" }]} onSelectDay={() => {}} />,
    );
    const days = within(screen.getByRole("list", { name: "Check-ins by day" })).getAllByRole("button");
    expect(days).toHaveLength(7);
    expect(days[0]).toHaveAccessibleName("Monday 21 December: 🙂 Good");
    expect(days[1]).toHaveAccessibleName("Tuesday 22 December: No check-in");
    expect(days[2]).toHaveAccessibleName("Wednesday 23 December: 😔 Struggling");
    expect(days[2]).toHaveAttribute("aria-current", "date");
    expect(days[3]).toBeDisabled();
  });

  it("hands the tapped day to the page", () => {
    const onSelectDay = vi.fn();
    renderWithApp(<WeekStrip today={today} checkIns={[]} onSelectDay={onSelectDay} />);
    fireEvent.click(screen.getByRole("button", { name: /Tuesday 22 December/ }));
    expect(onSelectDay).toHaveBeenCalledWith("2026-12-22");
  });

  it("moves back a week but never past this week", () => {
    const onWeekChange = vi.fn();
    renderWithApp(<WeekStrip today={today} checkIns={[]} onWeekChange={onWeekChange} />);
    const next = screen.getByRole("button", { name: "Next week" });
    expect(next).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
    expect(onWeekChange).toHaveBeenCalledWith(new Date(2026, 11, 14));
    expect(screen.getByText("14 Dec – 20 Dec")).toBeInTheDocument();
    expect(next).toBeEnabled();
    fireEvent.click(next);
    expect(next).toBeDisabled();
    // Focus stays on the strip instead of falling to the page.
    expect(screen.getByRole("button", { name: "Previous week" })).toHaveFocus();
  });
});
