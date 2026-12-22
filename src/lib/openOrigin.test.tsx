import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { originFromPress, resetLastPress } from "./openOrigin";

// jsdom lays nothing out, so give the box a place: 300×200 at (50, 200).
function placedBox() {
  const el = document.createElement("div");
  el.getBoundingClientRect = () => ({ left: 50, top: 200, width: 300, height: 200 }) as DOMRect;
  Object.defineProperty(el, "offsetWidth", { value: 300 });
  Object.defineProperty(el, "offsetHeight", { value: 200 });
  return el;
}

const press = (x: number, y: number) => fireEvent.pointerDown(document.body, { clientX: x, clientY: y });

beforeEach(() => resetLastPress());

describe("originFromPress", () => {
  it("grows from the press, measured from the box", () => {
    press(100, 700);
    expect(originFromPress(placedBox())).toBe("50px 500px");
  });

  it("keeps the centre with no press, an old press or a key after it", () => {
    expect(originFromPress(placedBox())).toBeNull();

    press(100, 700);
    expect(originFromPress(placedBox(), performance.now() + 1500)).toBeNull();

    press(100, 700);
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(originFromPress(placedBox())).toBeNull();
  });
});

describe("Dialog", () => {
  const show = () =>
    render(
      <Dialog>
        <DialogTrigger>Open</DialogTrigger>
        <DialogContent>
          <DialogTitle>Title</DialogTitle>
          <DialogDescription>Body</DialogDescription>
        </DialogContent>
      </Dialog>,
    );

  it("grows from the click that opened it", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog").style.transformOrigin).not.toBe("");
  });

  it("grows from its centre when the keyboard opened it", async () => {
    show();
    screen.getByRole("button", { name: "Open" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("dialog").style.transformOrigin).toBe("");
  });
});
