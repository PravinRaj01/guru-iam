import { act, fireEvent, screen } from "@testing-library/react-native";

import { dialog } from "@/components/dialog";
import { renderWithProviders } from "@/test-utils";

const open = async (...args: Parameters<typeof dialog.alert>) => {
  await act(async () => dialog.alert(...args));
};

describe("dialog", () => {
  it("shows the title, the line under it and the buttons, and closes after one is pressed", async () => {
    const remove = jest.fn();
    await renderWithProviders(<></>);

    await open("Delete this entry?", "It can't be brought back.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: remove },
    ]);

    expect(screen.getByRole("header", { name: "Delete this entry?" })).toBeTruthy();
    expect(screen.getByText("It can't be brought back.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Delete" }));

    expect(remove).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Delete this entry?")).toBeNull();
  });

  it("gives a notice an OK button that closes it", async () => {
    await renderWithProviders(<></>);

    await open("Password changed", "Other devices were signed out.", undefined, { tone: "success" });
    await fireEvent.press(screen.getByRole("button", { name: "OK" }));

    expect(screen.queryByText("Password changed")).toBeNull();
  });

  it("runs Cancel for the back button and a tap outside", async () => {
    const cancel = jest.fn();
    await renderWithProviders(<></>);

    await open("Leave?", undefined, [
      { text: "Stay", style: "cancel", onPress: cancel },
      { text: "Leave", onPress: jest.fn() },
    ]);
    await fireEvent(screen.getByTestId("dialog"), "requestClose");
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Leave?")).toBeNull();

    await open("Leave?", undefined, [
      { text: "Stay", style: "cancel", onPress: cancel },
      { text: "Leave", onPress: jest.fn() },
    ]);
    // Hidden from screen readers (the card is the modal view); they use Cancel or back.
    await fireEvent.press(screen.getByRole("button", { name: "Close", includeHiddenElements: true }));
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it("stays open on back when it has choices but no Cancel", async () => {
    await renderWithProviders(<></>);

    await open("Pick one", undefined, [{ text: "This" }, { text: "That" }]);
    await fireEvent(screen.getByTestId("dialog"), "requestClose");

    expect(screen.getByText("Pick one")).toBeTruthy();
  });
});

describe("action sheet", () => {
  it("lists the options with a separate Cancel, and an option can open the next pop-up", async () => {
    const confirmed = jest.fn();
    await renderWithProviders(<></>);

    await open(
      "Post options",
      undefined,
      [
        { text: "Edit", onPress: jest.fn() },
        {
          text: "Delete",
          style: "destructive",
          onPress: () =>
            dialog.alert("Delete this post?", undefined, [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: confirmed },
            ]),
        },
        { text: "Cancel", style: "cancel" },
      ],
      { sheet: true },
    );

    expect(screen.getByRole("header", { name: "Post options" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("header", { name: "Delete this post?" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Delete" }));

    expect(confirmed).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Delete this post?")).toBeNull();
  });
});
