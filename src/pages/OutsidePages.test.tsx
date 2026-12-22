// The 404 and the legal pages (#131).
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import NotFound from "./NotFound";
import Privacy from "./Privacy";

describe("NotFound", () => {
  it("says what happened and links back to Today", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderWithApp(<NotFound />, { path: "/no-such-page" });
    expect(screen.getByText("This page doesn't exist")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Today" })).toHaveAttribute("href", "/");
  });
});

describe("Privacy", () => {
  it("lists its sections and links each one", () => {
    renderWithApp(<Privacy />, { path: "/privacy" });
    const contents = screen.getByRole("navigation", { name: "On this page" });
    const links = within(contents).getAllByRole("link");
    expect(links).toHaveLength(7);
    for (const link of links) {
      const id = link.getAttribute("href")!.slice(1);
      expect(document.getElementById(id)).not.toBeNull();
    }
  });

  it("names the Settings buttons as they are now", () => {
    renderWithApp(<Privacy />, { path: "/privacy" });
    expect(screen.getByText("Settings → Account → Delete my account")).toBeInTheDocument();
    expect(screen.getByText("Settings → Account → Start over")).toBeInTheDocument();
  });
});
