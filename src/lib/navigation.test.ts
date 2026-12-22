import { describe, expect, it } from "vitest";
import { SECTIONS, sectionFor, visiblePages } from "./navigation";

describe("navigation", () => {
  it("keeps to 5 sections of at most 4 pages (Miller's law)", () => {
    expect(SECTIONS).toHaveLength(5);
    for (const section of SECTIONS) expect(section.pages.length).toBeLessThanOrEqual(4);
  });

  it("lists every signed-in page once", () => {
    const paths = SECTIONS.flatMap((s) => s.pages.map((p) => p.path));
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.sort()).toEqual(
      [
        "/",
        "/achievements",
        "/ai-agent",
        "/ai-observability",
        "/check-in",
        "/community",
        "/coping",
        "/goals",
        "/journal",
        "/progress",
        "/wearables",
      ].sort(),
    );
  });

  it("finds the section a page belongs to", () => {
    expect(sectionFor("/journal")?.id).toBe("recovery");
    expect(sectionFor("/wearables")?.id).toBe("progress");
    expect(sectionFor("/settings")).toBeNull();
  });

  it("hides AI insights until the developer view is unlocked", () => {
    const coach = SECTIONS.find((s) => s.id === "coach")!;
    expect(visiblePages(coach, false).map((p) => p.path)).toEqual(["/ai-agent"]);
    expect(visiblePages(coach, true).map((p) => p.path)).toEqual(["/ai-agent", "/ai-observability"]);
  });
});
