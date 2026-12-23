import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./sheet";

vi.mock("@guru/shared/api/authService", () => ({
  auth: { getUser: async () => ({ data: { user: null }, error: null }) },
}));

const dialog = (
  <Dialog open>
    <DialogContent>
      <DialogTitle>Title</DialogTitle>
      <DialogDescription>Text</DialogDescription>
    </DialogContent>
  </Dialog>
);

const sheet = (
  <Sheet open>
    <SheetContent>
      <SheetTitle>Title</SheetTitle>
      <SheetDescription>Text</SheetDescription>
    </SheetContent>
  </Sheet>
);

describe("shared close button (#179)", () => {
  it("names the dialog's close button in the app language", () => {
    renderWithApp(dialog, { language: "ta" });
    expect(screen.getByRole("button", { name: "மூடு" })).toBeInTheDocument();
  });

  it("names the sheet's close button in the app language", () => {
    renderWithApp(sheet, { language: "ms" });
    expect(screen.getByRole("button", { name: "Tutup" })).toBeInTheDocument();
  });

  it("falls back to English outside the language provider", () => {
    render(dialog);
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });
});
