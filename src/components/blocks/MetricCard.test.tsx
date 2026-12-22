import { screen } from "@testing-library/react";
import { Flame, Moon } from "lucide-react";
import { describe, expect, it } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { MetricCard } from "./MetricCard";

describe("MetricCard", () => {
  it("shows the value, unit and a link to the detail page", () => {
    renderWithApp(<MetricCard icon={Flame} label="Streak" value={12} unit="days" caption="Best: 21 days" to="/progress" />);
    expect(screen.getByRole("heading", { name: "Streak" })).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("days")).toBeInTheDocument();
    expect(screen.getByText("Best: 21 days")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Streak: see details" })).toHaveAttribute("href", "/progress");
  });

  it("describes a sparkline in words", () => {
    renderWithApp(
      <MetricCard icon={Moon} label="Sleep" value="7.2" unit="h" trend={{ kind: "sparkline", points: [6, 6.5, 7.2] }} />,
    );
    expect(screen.getByRole("img", { name: "Trend: 6 to 7.2" })).toBeInTheDocument();
  });

  it("reads sparkline values the way the card formats them", () => {
    const names = ["", "Difficult", "Struggling", "Okay", "Good", "Great"];
    renderWithApp(
      <MetricCard icon={Moon} label="Mood" value="Good" trend={{ kind: "sparkline", points: [3, 2, 4], format: (n) => names[n] }} />,
    );
    expect(screen.getByRole("img", { name: "Trend: Okay to Good" })).toBeInTheDocument();
  });

  it("shows the dots' count", () => {
    renderWithApp(
      <MetricCard icon={Flame} label="Check-ins" value={5} trend={{ kind: "dots", days: [true, true, false, true, true, true, false] }} />,
    );
    expect(screen.getByRole("img", { name: "5 of 7 days" })).toBeInTheDocument();
  });

  it("without a value, says how to fill it", () => {
    renderWithApp(
      <MetricCard
        icon={Moon}
        label="Sleep"
        value={null}
        to="/wearables"
        empty={{ message: "Connect Google Health to see sleep.", action: { label: "Connect", to: "/wearables" } }}
      />,
    );
    expect(screen.getByText("Connect Google Health to see sleep.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Connect" })).toHaveAttribute("href", "/wearables");
    expect(screen.queryByRole("img")).toBeNull();
  });
});
