import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { Section } from "./Section";

describe("Section", () => {
  it("is a region named by its heading, with the instruction and content", () => {
    renderWithApp(
      <Section id="ai-model" title="AI model" description="Pick which model answers you." actions={<button>Reset</button>}>
        <p>Body</p>
      </Section>,
    );
    const region = screen.getByRole("region", { name: "AI model" });
    expect(region).toHaveAttribute("id", "ai-model");
    expect(screen.getByRole("heading", { level: 2, name: "AI model" })).toBeInTheDocument();
    expect(screen.getByText("Pick which model answers you.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset" })).toBeInTheDocument();
    expect(screen.getByText("Body")).toBeInTheDocument();
  });

  it("leaves out the instruction when there is none", () => {
    const { container } = renderWithApp(<Section title="Plain">x</Section>);
    expect(container.querySelectorAll("p")).toHaveLength(0);
  });
});
