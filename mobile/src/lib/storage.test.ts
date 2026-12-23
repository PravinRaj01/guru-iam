import { deviceStorage } from "@/lib/storage";

describe("deviceStorage", () => {
  it("reads back what it saved", () => {
    deviceStorage.setItem("k", "v");
    expect(deviceStorage.getItem("k")).toBe("v");
  });

  it("returns null for a key never saved", () => {
    expect(deviceStorage.getItem("missing")).toBeNull();
  });

  it("reads a removed value as unset, and a value saved right after it survives", () => {
    deviceStorage.setItem("session", "old");
    deviceStorage.removeItem("session");
    expect(deviceStorage.getItem("session")).toBeNull();
    deviceStorage.setItem("session", "new");
    expect(deviceStorage.getItem("session")).toBe("new");
  });

  it("treats a key that can no longer be read as unset", () => {
    const SecureStore = jest.requireMock("expo-secure-store") as { getItem: jest.Mock };
    SecureStore.getItem.mockImplementationOnce(() => {
      throw new Error("invalidated");
    });
    expect(deviceStorage.getItem("k")).toBeNull();
  });
});
