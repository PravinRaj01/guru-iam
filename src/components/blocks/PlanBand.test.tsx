import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { PlanBand, type PlanStep } from "./PlanBand";

const steps: PlanStep[] = [
  { id: "check-in", label: "Check in", done: true, to: "/check-in" },
  { id: "breathe", label: "Two minutes of breathing", done: false, to: "/coping" },
  { id: "journal", label: "Write one line", done: false, to: "/journal" },
];

describe("PlanBand", () => {
  it("counts what is done and links only the steps left", () => {
    renderWithApp(<PlanBand steps={steps} />);
    const band = screen.getByRole("region", { name: "Today's plan" });
    expect(within(band).getByText("1 of 3 done")).toBeInTheDocument();
    expect(within(band).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
    expect(within(band).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/coping", "/journal"]);
    expect(within(band).getByText(/Check in/)).toHaveTextContent("Check in (done)");
  });

  it("says so when everything is done", () => {
    renderWithApp(<PlanBand steps={steps.map((s) => ({ ...s, done: true }))} />);
    expect(screen.getByText("All done for today. Well done.")).toBeInTheDocument();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });
});
