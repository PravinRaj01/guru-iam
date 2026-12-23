import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";

import { askPermission, forgetThisPhone, getPermission, registerThisPhone, setUpChannels } from "@/lib/push";
import { fakeApi, saveSession } from "@/test-utils";

type State = { permission: object; answer: object; token: string };
const notifications = () => (jest.requireMock("expo-notifications") as { __state: State }).__state;
const TOKEN = "ExponentPushToken[test-phone-token]";

beforeEach(async () => {
  await AsyncStorage.clear();
  saveSession();
});

describe("permission", () => {
  it.each([
    [{ granted: true, status: "granted", canAskAgain: true }, "granted"],
    [{ granted: false, status: "undetermined", canAskAgain: true }, "undetermined"],
    [{ granted: false, status: "denied", canAskAgain: true }, "denied"],
    [{ granted: false, status: "denied", canAskAgain: false }, "blocked"],
  ])("reads %p as %s", async (permission, expected) => {
    notifications().permission = permission;
    expect(await getPermission()).toBe(expected);
  });

  it("asks the phone and remembers that it asked", async () => {
    expect(await askPermission()).toBe("granted");
    expect(await AsyncStorage.getItem("guru.push-asked")).toBe("1");
  });
});

describe("registerThisPhone", () => {
  it("saves this phone's token with the API once allowed", async () => {
    notifications().permission = { granted: true, status: "granted", canAskAgain: true };
    const api = fakeApi({ "POST /push/devices": { status: 204 } });

    expect(await registerThisPhone()).toBe(TOKEN);

    const [, init] = api.mock.calls[0];
    expect(JSON.parse(String(init!.body))).toEqual({ token: TOKEN, platform: "ios" }); // jest-expo runs as iOS
    expect(await AsyncStorage.getItem("guru.push-token")).toBe(TOKEN);
  });

  it("does nothing without permission", async () => {
    jest.mocked(Notifications.getExpoPushTokenAsync).mockClear();
    const api = fakeApi({});
    expect(await registerThisPhone()).toBeNull();
    expect(api).not.toHaveBeenCalled();
    expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
  });
});

describe("forgetThisPhone", () => {
  it("removes the token from the API, then from the phone", async () => {
    await AsyncStorage.setItem("guru.push-token", TOKEN);
    const api = fakeApi({ [`DELETE /push/devices/${encodeURIComponent(TOKEN)}`]: { status: 204 } });

    await forgetThisPhone();

    expect(api).toHaveBeenCalledTimes(1);
    expect(await AsyncStorage.getItem("guru.push-token")).toBeNull();
  });

  it("never stands in the way of signing out", async () => {
    await AsyncStorage.setItem("guru.push-token", TOKEN);
    fakeApi({ [`DELETE /push/devices/${encodeURIComponent(TOKEN)}`]: new TypeError("Network request failed") });

    await expect(forgetThisPhone()).resolves.toBeUndefined();
    expect(await AsyncStorage.getItem("guru.push-token")).toBeNull();
  });

  it("has nothing to do when the phone never registered", async () => {
    const api = fakeApi({});
    await forgetThisPhone();
    expect(api).not.toHaveBeenCalled();
  });
});

describe("setUpChannels", () => {
  it("does nothing on iOS, which has no channels", async () => {
    jest.mocked(Notifications.setNotificationChannelAsync).mockClear();
    await setUpChannels((key) => key);
    expect(Notifications.setNotificationChannelAsync).not.toHaveBeenCalled();
  });

  it("creates the four channels the API sends to, named in the member's language", async () => {
    await jest.isolateModulesAsync(async () => {
      const { Platform } = jest.requireActual<typeof import("react-native")>("react-native");
      Platform.OS = "android";
      const push = jest.requireActual<typeof import("@/lib/push")>("@/lib/push");
      const setChannel = jest.requireMock<typeof Notifications>("expo-notifications").setNotificationChannelAsync as jest.Mock;
      setChannel.mockClear();

      await push.setUpChannels((key) => `[${key}]`);

      expect(setChannel.mock.calls.map(([id]) => id)).toEqual(["reminders", "milestones", "community", "coach"]);
      expect(setChannel.mock.calls[0][1]).toMatchObject({
        name: "[mobile.channel.reminders]",
        description: "[mobile.channel.remindersDesc]",
      });
    });
  });
});
