// Native modules that have no JavaScript fallback in Jest.

// React Native's FormData, not Node's: on a phone an upload is { uri, name, type }.
globalThis.FormData = require("react-native/Libraries/Network/FormData").default;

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
  getCalendars: jest.fn(() => [{ timeZone: "Asia/Kuala_Lumpur" }]),
}));

beforeEach(() => {
  (jest.requireMock("expo-secure-store") as { __store: Map<string, string> }).__store.clear();
});

// Navigation: screens call router and Link; the tests check what they asked for.
jest.mock("expo-router", () => ({
  Link: ({ children }: { children: unknown }) => children,
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true),
    setParams: jest.fn(),
    dismissTo: jest.fn(),
  },
  useLocalSearchParams: jest.fn(() => ({})),
  useIsFocused: jest.fn(() => true),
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
// A test picks a date or time with fireEvent(picker, "valueChange", event, date).
jest.mock("@expo/ui/community/datetime-picker", () => {
  const { createElement } = jest.requireActual("react");
  const { View } = jest.requireActual("react-native");
  return {
    DateTimePicker: ({ testID, onValueChange }: { testID?: string; onValueChange?: unknown }) =>
      createElement(View, { testID: testID ?? "date-picker", onValueChange }),
  };
});

// Haptics do nothing in tests; the saved query cache lives in memory.
jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(async () => {}),
  notificationAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
  NotificationFeedbackType: { Success: "success", Warning: "warning", Error: "error" },
}));

// Keeping the screen on: tests check it was asked for while a guide runs.
jest.mock("expo-keep-awake", () => ({ useKeepAwake: jest.fn() }));

// The app lock: a phone with a screen lock that says yes unless a test says otherwise.
jest.mock("expo-local-authentication", () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: jest.fn(async () => 3),
  authenticateAsync: jest.fn(async () => ({ success: true })),
}));
jest.mock("expo-screen-capture", () => ({
  preventScreenCaptureAsync: jest.fn(async () => {}),
  allowScreenCaptureAsync: jest.fn(async () => {}),
  enableAppSwitcherProtectionAsync: jest.fn(async () => {}),
  disableAppSwitcherProtectionAsync: jest.fn(async () => {}),
}));

// Health Connect (#249): installed, every read allowed, nothing recorded. Tests
// that need readings set aggregateRecord and readRecords themselves.
jest.mock("react-native-health-connect", () => {
  const reads = ["Steps", "SleepSession", "RestingHeartRate", "HeartRateVariabilityRmssd"].map((recordType) => ({
    accessType: "read",
    recordType,
  }));
  return {
    SdkAvailabilityStatus: { SDK_UNAVAILABLE: 1, SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED: 2, SDK_AVAILABLE: 3 },
    getSdkStatus: jest.fn(async () => 3),
    initialize: jest.fn(async () => true),
    getGrantedPermissions: jest.fn(async () => reads),
    requestPermission: jest.fn(async () => reads),
    aggregateRecord: jest.fn(async () => ({ dataOrigins: [], COUNT_TOTAL: 0, BPM_AVG: 0, BPM_MIN: 0, BPM_MAX: 0 })),
    readRecords: jest.fn(async () => ({ records: [] })),
    openHealthConnectSettings: jest.fn(),
  };
});

// The milestone picture: capturing gives a file, and the share sheet opens.
jest.mock("react-native-view-shot", () => ({ captureRef: jest.fn(async () => "file:///tmp/milestone.png") }));
jest.mock("expo-sharing", () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => {}),
}));

// Speech: spoken text is kept on __spoken; a test ends it with __finish().
jest.mock("expo-speech", () => {
  const spoken: { text: string; options?: { onDone?: () => void; onError?: (e: Error) => void } }[] = [];
  return {
    __spoken: spoken,
    __finish: () => spoken.splice(0).forEach((s) => s.options?.onDone?.()),
    maxSpeechInputLength: 4000,
    speak: jest.fn((text: string, options?: { onDone?: () => void }) => void spoken.push({ text, options })),
    stop: jest.fn(async () => void spoken.splice(0)),
  };
});

// The recorder: permission and the saved file are whatever a test sets on __state.
jest.mock("expo-audio", () => {
  const fresh = () => ({ granted: true, recording: false, uri: "file:///cache/voice.m4a" as string | null });
  const state = fresh();
  const recorder = {
    prepareToRecordAsync: jest.fn(async () => {}),
    record: jest.fn(() => {
      state.recording = true;
    }),
    stop: jest.fn(async () => {
      state.recording = false;
    }),
    get uri() {
      return state.uri;
    },
  };
  return {
    __state: state,
    __reset: () => Object.assign(state, fresh()),
    RecordingPresets: { HIGH_QUALITY: { extension: ".m4a", numberOfChannels: 2, bitRate: 128000 } },
    useAudioRecorder: () => recorder,
    useAudioRecorderState: () => ({ isRecording: state.recording, durationMillis: 0 }),
    requestRecordingPermissionsAsync: jest.fn(async () => ({
      granted: state.granted,
      status: state.granted ? "granted" : "denied",
    })),
    setAudioModeAsync: jest.fn(async () => {}),
  };
});

// The saved recording: its bytes are always these three.
jest.mock("expo-file-system", () => ({
  File: class {
    bytes = async () => new Uint8Array([1, 2, 3]);
  },
}));

beforeEach(() => {
  (jest.requireMock("expo-audio") as { __reset: () => void }).__reset();
  (jest.requireMock("expo-speech") as { __spoken: unknown[] }).__spoken.splice(0);
});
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
    // A dropdown found by its label; fireEvent(picker, "valueChange", value) chooses.
    Picker: Object.assign(
      ({
        accessibilityLabel,
        selectedValue,
        onValueChange,
      }: {
        accessibilityLabel?: string;
        selectedValue: unknown;
        onValueChange: (v: unknown) => void;
      }) =>
        createElement(View, { accessibilityLabel, accessibilityValue: { text: String(selectedValue) }, onValueChange }),
      { Item: () => null },
    ),
  };
});

// Notifications: the permission, the token and a tapped notification are
// whatever a test sets on __state; listeners are kept so a test can fire them.
jest.mock("expo-notifications", () => {
  const fresh = () => ({
    permission: { granted: false, status: "undetermined", canAskAgain: true },
    answer: { granted: true, status: "granted", canAskAgain: true },
    // null: the phone gets no token (an Android build without its Firebase file).
    token: "ExponentPushToken[test-phone-token]" as string | null,
    lastResponse: null as unknown,
    tapped: [] as unknown[],
    arrived: [] as unknown[],
  });
  const state = fresh();
  const listen = (list: unknown[]) => (fn: unknown) => {
    list.push(fn);
    return { remove: () => list.splice(list.indexOf(fn), 1) };
  };
  return {
    __state: state,
    __reset: () => Object.assign(state, fresh()),
    AndroidImportance: { DEFAULT: 3, HIGH: 4 },
    setNotificationHandler: jest.fn(),
    setNotificationChannelAsync: jest.fn(async () => null),
    getPermissionsAsync: jest.fn(async () => state.permission),
    requestPermissionsAsync: jest.fn(async () => {
      state.permission = state.answer;
      return state.answer;
    }),
    getExpoPushTokenAsync: jest.fn(async () => {
      if (state.token === null) throw new Error("Default FirebaseApp is not initialized in this process");
      return { type: "expo", data: state.token };
    }),
    getLastNotificationResponse: jest.fn(() => state.lastResponse),
    clearLastNotificationResponse: jest.fn(() => {
      state.lastResponse = null;
    }),
    addNotificationResponseReceivedListener: jest.fn((fn: unknown) => listen(state.tapped)(fn)),
    addNotificationReceivedListener: jest.fn((fn: unknown) => listen(state.arrived)(fn)),
  };
});

beforeEach(() => {
  (jest.requireMock("expo-notifications") as { __reset: () => void }).__reset();
});
