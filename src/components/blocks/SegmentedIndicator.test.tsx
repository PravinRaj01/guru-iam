import { render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SegmentedIndicator } from "./SegmentedIndicator";

/** jsdom lays nothing out, so give the bar and its items boxes by hand. */
function boxes() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const left = this.dataset.left ? Number(this.dataset.left) : 0;
    const width = this.dataset.width ? Number(this.dataset.width) : 0;
    return { left, top: 0, width, height: 36, right: left + width, bottom: 36, x: left, y: 0, toJSON: () => ({}) } as DOMRect;
  });
}

const Bar = ({ active }: { active: string }) => (
  <ul data-left="10" data-width="300" className="relative">
    <SegmentedIndicator as="li" active={active} />
    {["a", "b", "c"].map((id, i) => (
      <li key={id} data-left={String(10 + i * 100)} data-width="100" aria-current={active === id ? "page" : undefined}>
        {id}
      </li>
    ))}
  </ul>
);

describe("SegmentedIndicator", () => {
  it("sits behind the active item on the first render", async () => {
    boxes();
    const { container } = render(<Bar active="b" />);
    const indicator = container.querySelector<HTMLElement>('[role="presentation"]')!;
    // Mounting must measure: the bar's own ref isn't set yet at that point.
    await waitFor(() => expect(indicator.style.width).toBe("100px"));
    expect(indicator.style.transform).toBe("translate3d(100px, 0px, 0px)");
    expect(indicator.style.opacity).toBe("1");
  });

  it("slides to a newly active item", async () => {
    boxes();
    const { container, rerender } = render(<Bar active="a" />);
    const indicator = container.querySelector<HTMLElement>('[role="presentation"]')!;
    await waitFor(() => expect(indicator.className).toContain("duration-300"));
    rerender(<Bar active="c" />);
    expect(indicator.style.transform).toBe("translate3d(200px, 0px, 0px)");
  });
});
