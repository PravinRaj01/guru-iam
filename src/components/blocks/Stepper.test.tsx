import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { Stepper } from "./Stepper";

describe("Stepper", () => {
  it("says which step this is and fills the bar to match", () => {
    renderWithApp(<Stepper current={2} total={3} label="How strong are your urges?" />);
    expect(screen.getByText("Step 2 of 3")).toBeInTheDocument();
    expect(screen.getByText("How strong are your urges?")).toBeInTheDocument();
    const bar = screen.getByRole("progressbar", { name: "Step 2 of 3" });
    expect(bar).toHaveAttribute("aria-valuenow", "2");
    expect(bar).toHaveAttribute("aria-valuemax", "3");
  });

  it("keeps the step inside the flow", () => {
    renderWithApp(<Stepper current={9} total={3} />);
    expect(screen.getByText("Step 3 of 3")).toBeInTheDocument();
  });

  it("reads in Tamil", () => {
    renderWithApp(<Stepper current={1} total={3} />, { language: "ta" });
    expect(screen.getByText("படி 1 / 3")).toBeInTheDocument();
  });
});
