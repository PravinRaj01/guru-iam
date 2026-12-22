import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { CardSkeleton, ListSkeleton, PageLoading } from "./PageLoading";

describe("skeletons", () => {
  it.each([
    ["page", <PageLoading key="p" />],
    ["card", <CardSkeleton key="c" />],
    ["list", <ListSkeleton key="l" rows={4} />],
  ])("the %s skeleton says Loading once and hides its shapes", (_name, ui) => {
    renderWithApp(ui);
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("Loading...");
    expect(status.querySelector("[aria-hidden]")).not.toBeNull();
  });

  it("draws one row per list item", () => {
    const { container } = renderWithApp(<ListSkeleton rows={4} />);
    expect(container.querySelectorAll("li")).toHaveLength(4);
  });
});
