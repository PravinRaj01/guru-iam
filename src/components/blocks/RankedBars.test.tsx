import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RankedBars } from "./RankedBars";

describe("RankedBars", () => {
  it("lists the largest first, with each figure printed", () => {
    render(<RankedBars items={[{ name: "Chat", value: 2 }, { name: "Journal", value: 6 }]} />);
    const rows = screen.getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Journal6");
    expect(rows[1]).toHaveTextContent("Chat2");
  });

  it("keeps the given order and shows shares when asked", () => {
    render(<RankedBars ordered shares items={[{ name: "1-7 days", value: 1 }, { name: "8-30 days", value: 3 }]} />);
    const rows = screen.getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("1-7 days125%");
    expect(rows[1]).toHaveTextContent("8-30 days375%");
  });

  it("says so when there's nothing to compare", () => {
    render(<RankedBars items={[{ name: "Chat", value: 0 }]} emptyText="No calls yet." />);
    expect(screen.getByText("No calls yet.")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});
