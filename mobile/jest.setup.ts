// Native modules that have no JavaScript fallback in Jest.

// SecureStore keeps values in memory, with the same synchronous calls.
jest.mock("expo-secure-store", () => {
  const store = new Map<string, string>();
  return {
    __store: store,
    getItem: jest.fn((key: string) => store.get(key) ?? null),
    setItem: jest.fn((key: string, value: string) => void store.set(key, value)),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

// An English phone unless a test says otherwise.
jest.mock("expo-localization", () => ({
  getLocales: jest.fn(() => [{ languageCode: "en", languageTag: "en-US" }]),
}));

beforeEach(() => {
  (jest.requireMock("expo-secure-store") as { __store: Map<string, string> }).__store.clear();
});

// Navigation: screens call router and Link; the tests check what they asked for.
jest.mock("expo-router", () => ({
  Link: ({ children }: { children: unknown }) => children,
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock("expo-router/react-navigation", () => ({
  ...jest.requireActual("expo-router/react-navigation"),
  useHeaderHeight: () => 0,
}));
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
// The native date picker has no Jest renderer.
jest.mock("@expo/ui/community/datetime-picker", () => ({ DateTimePicker: () => null }));

// Haptics do nothing in tests; the saved query cache lives in memory.
jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
}));
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
// Native @expo/ui controls: a plain view standing in for the host, and a
// slider a test can move with fireEvent(slider, "valueChange", n).
jest.mock("@expo/ui", () => {
  const { createElement } = jest.requireActual("react");
  const { View } = jest.requireActual("react-native");
  return {
    Host: ({ children }: { children: unknown }) => children,
    Slider: ({ onValueChange, value }: { onValueChange: (v: number) => void; value: number }) =>
      createElement(View, { testID: "slider", accessibilityValue: { now: value }, onValueChange }),
  };
});
