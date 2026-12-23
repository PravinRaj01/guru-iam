import { fireEvent, screen } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";

import { CheckIn } from "@/screens/check-in";
import { fakeApi, renderWithProviders } from "@/test-utils";

const saved = {
  id: "c1",
  user_id: "user-1",
  mood: "Good",
  urge_intensity: 4,
  notes: "Long walk",
  created_at: new Date().toISOString(),
  xp_awarded: 10,
  streak_bonus: 0,
  current_streak: 2,
  longest_streak: 5,
};

beforeEach(() => {
  jest.mocked(router.back).mockClear();
  jest.mocked(Haptics.impactAsync).mockClear();
});

/** Through the three steps: a mood, the urge level, then a note. */
async function fillIn() {
  await fireEvent.press(screen.getByRole("radio", { name: "Good" }));
  await fireEvent.press(screen.getByRole("button", { name: "Next: urges" }));
  await fireEvent(screen.getByTestId("slider"), "valueChange", 4);
  await fireEvent.press(screen.getByRole("button", { name: "Next: notes" }));
  await fireEvent.changeText(screen.getByLabelText("Notes (optional)"), "  Long walk ");
}

describe("CheckIn", () => {
  it("needs a mood before moving on", async () => {
    fakeApi({});
    await renderWithProviders(<CheckIn />);

    expect(screen.getByText("Step 1 of 3")).toBeTruthy();
    expect(screen.getByText("Pick a mood to continue.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next: urges" })).toBeDisabled();
  });

  it("saves the check-in, taps, and goes back to Today", async () => {
    const api = fakeApi({
      "POST /check-ins": (body) => {
        expect(body).toEqual({ mood: "Good", urge_intensity: 4, notes: "Long walk" });
        return { body: saved };
      },
    });
    await renderWithProviders(<CheckIn />);
    await fillIn();

    expect(screen.getByText("🙂  Good · urges 4/10")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Save check-in and go to Today" }));

    expect(api).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenCalled();
    expect(router.back).toHaveBeenCalled();
  });

  it("keeps what was entered when going back a step", async () => {
    fakeApi({});
    await renderWithProviders(<CheckIn />);
    await fillIn();

    await fireEvent.press(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText("4/10")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("radio", { name: "Good" })).toBeChecked();
  });

  it("says saving needs a connection when offline, and stays", async () => {
    fakeApi({ "POST /check-ins": new TypeError("Network request failed") });
    await renderWithProviders(<CheckIn />);
    await fillIn();
    await fireEvent.press(screen.getByRole("button", { name: "Save check-in and go to Today" }));

    expect(await screen.findByText("Saving needs a connection. Check it and try again.")).toBeTruthy();
    expect(router.back).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Notes (optional)").props.value).toBe("  Long walk ");
  });

  it("says when the server refuses it", async () => {
    fakeApi({ "POST /check-ins": { status: 500, body: { detail: "boom" } } });
    await renderWithProviders(<CheckIn />);
    await fillIn();
    await fireEvent.press(screen.getByRole("button", { name: "Save check-in and go to Today" }));

    expect(await screen.findByText("Something went wrong on our side. Try again in a moment.")).toBeTruthy();
  });
});
