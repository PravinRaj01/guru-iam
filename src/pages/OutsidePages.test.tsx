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

  it("covers both health connections under Health data", () => {
    renderWithApp(<Privacy />, { path: "/privacy" });
    const section = document.getElementById("health-data")!;
    expect(within(section).getByRole("heading", { name: "Google Health" })).toBeInTheDocument();
    expect(within(section).getByRole("heading", { name: "Health Connect (Android app)" })).toBeInTheDocument();
    expect(within(section).getByText(/never writes anything to Health Connect/)).toBeInTheDocument();
  });

  it("says how the app carries notifications and keeps the sign-in", () => {
    renderWithApp(<Privacy />, { path: "/privacy" });
    const security = document.getElementById("storage-security")!;
    expect(within(security).getByText(/Expo's push service and then Google's Firebase Cloud Messaging/)).toBeInTheDocument();
    expect(within(security).getByText(/never the fingerprint, face or code/)).toBeInTheDocument();
    expect(screen.getByText(/in your phone's secure storage/)).toBeInTheDocument();
  });

  it("names the Settings buttons as they are now", () => {
    renderWithApp(<Privacy />, { path: "/privacy" });
    expect(screen.getByText("Settings → Account → Delete my account")).toBeInTheDocument();
    expect(screen.getByText("Settings → Account → Start over")).toBeInTheDocument();
  });
});
