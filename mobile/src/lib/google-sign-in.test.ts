// The wrapper around the native module, with the module faked: which Google
// dialogs it opens, in what order, and what happens in a build without it.
import type { Platform } from "react-native";

type Response = { type: "success" | "noSavedCredentialFound" | "cancelled"; data: { idToken: string } | null };

const ok = (idToken: string): Response => ({ type: "success", data: { idToken } });
const none: Response = { type: "noSavedCredentialFound", data: null };
const cancelled: Response = { type: "cancelled", data: null };

function fakeModule() {
  return {
    GoogleOneTapSignIn: {
      configure: jest.fn(),
      checkPlayServices: jest.fn(async () => {}),
      signIn: jest.fn(async (): Promise<Response> => none),
      createAccount: jest.fn(async (): Promise<Response> => none),
      presentExplicitSignIn: jest.fn(async (): Promise<Response> => none),
      signOut: jest.fn(async () => {}),
    },
    isSuccessResponse: (r: Response) => r.type === "success",
    isNoSavedCredentialFoundResponse: (r: Response) => r.type === "noSavedCredentialFound",
    isErrorWithCode: (e: unknown): e is { code: string } => typeof (e as { code?: unknown })?.code === "string",
    statusCodes: { SIGN_IN_CANCELLED: "SIGN_IN_CANCELLED", PLAY_SERVICES_NOT_AVAILABLE: "PLAY_SERVICES_NOT_AVAILABLE" },
  };
}

type Wrapper = typeof import("./google-sign-in");

/** Loads the wrapper fresh, on the given platform, with or without the native module. */
function load(os: typeof Platform.OS, google: ReturnType<typeof fakeModule> | "missing"): Wrapper {
  let wrapper!: Wrapper;
  jest.isolateModules(() => {
    // The wrapper reads the platform from this fresh copy of react-native.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    jest.replaceProperty(require("react-native").Platform, "OS", os);
    jest.doMock("react-native-nitro-google-signin", () => {
      if (google === "missing") throw new Error("NitroGoogleSignin is not registered");
      return google;
    });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    wrapper = require("./google-sign-in");
  });
  return wrapper;
}

afterEach(() => {
  jest.restoreAllMocks();
  jest.dontMock("react-native-nitro-google-signin");
});

describe("google sign-in wrapper", () => {
  it("sets itself up with the web client ID on Android", () => {
    const google = fakeModule();
    const wrapper = load("android", google);

    expect(wrapper.googleSignInAvailable).toBe(true);
    expect(google.GoogleOneTapSignIn.configure).toHaveBeenCalledWith({
      webClientId: expect.stringMatching(/\.apps\.googleusercontent\.com$/),
    });
  });

  it("stays hidden in a build without the native module", async () => {
    const wrapper = load("android", "missing");

    expect(wrapper.googleSignInAvailable).toBe(false);
    await expect(wrapper.getGoogleIdToken()).rejects.toThrow();
    await expect(wrapper.forgetGoogleAccount()).resolves.toBeUndefined();
  });

  it("stays hidden on iOS until it has its own client ID", () => {
    const google = fakeModule();
    const wrapper = load("ios", google);

    expect(wrapper.googleSignInAvailable).toBe(false);
    expect(google.GoogleOneTapSignIn.configure).not.toHaveBeenCalled();
  });

  it("uses a saved account in one tap", async () => {
    const google = fakeModule();
    google.GoogleOneTapSignIn.signIn.mockResolvedValueOnce(ok("saved-token"));
    const wrapper = load("android", google);

    await expect(wrapper.getGoogleIdToken()).resolves.toBe("saved-token");
    expect(google.GoogleOneTapSignIn.checkPlayServices).toHaveBeenCalled();
    expect(google.GoogleOneTapSignIn.createAccount).not.toHaveBeenCalled();
  });

  it("opens the account picker when no account was used before", async () => {
    const google = fakeModule();
    google.GoogleOneTapSignIn.createAccount.mockResolvedValueOnce(ok("picked-token"));
    const wrapper = load("android", google);

    await expect(wrapper.getGoogleIdToken()).resolves.toBe("picked-token");
    expect(google.GoogleOneTapSignIn.presentExplicitSignIn).not.toHaveBeenCalled();
  });

  it("falls back to Google's sign-in screen when the phone has no account", async () => {
    const google = fakeModule();
    google.GoogleOneTapSignIn.presentExplicitSignIn.mockResolvedValueOnce(ok("new-token"));
    const wrapper = load("android", google);

    await expect(wrapper.getGoogleIdToken()).resolves.toBe("new-token");
  });

  it("gives null when the person closes the dialog", async () => {
    const google = fakeModule();
    google.GoogleOneTapSignIn.createAccount.mockResolvedValueOnce(cancelled);
    const wrapper = load("android", google);

    await expect(wrapper.getGoogleIdToken()).resolves.toBeNull();
    expect(google.GoogleOneTapSignIn.presentExplicitSignIn).not.toHaveBeenCalled();
  });

  it("also treats a thrown cancel as closing the dialog", async () => {
    const google = fakeModule();
    google.GoogleOneTapSignIn.createAccount.mockRejectedValueOnce(
      Object.assign(new Error("[SIGN_IN_CANCELLED] closed"), { code: "SIGN_IN_CANCELLED" }),
    );
    const wrapper = load("android", google);

    await expect(wrapper.getGoogleIdToken()).resolves.toBeNull();
  });

  it("passes on Google's refusal, for example without Play Services", async () => {
    const google = fakeModule();
    google.GoogleOneTapSignIn.checkPlayServices.mockRejectedValueOnce(
      Object.assign(new Error("Play Services missing"), { code: "PLAY_SERVICES_NOT_AVAILABLE" }),
    );
    const wrapper = load("android", google);

    await expect(wrapper.getGoogleIdToken()).rejects.toMatchObject({ code: "PLAY_SERVICES_NOT_AVAILABLE" });
    expect(google.GoogleOneTapSignIn.signIn).not.toHaveBeenCalled();
  });

  it("forgets the account on sign-out, even if Google fails", async () => {
    const google = fakeModule();
    google.GoogleOneTapSignIn.signOut.mockRejectedValueOnce(new Error("busy"));
    const wrapper = load("android", google);

    await expect(wrapper.forgetGoogleAccount()).resolves.toBeUndefined();
    expect(google.GoogleOneTapSignIn.signOut).toHaveBeenCalled();
  });
});
