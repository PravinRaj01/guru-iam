const withHealthPrivacy = require("./with-health-privacy");

const { applyHealthPrivacy, activitySource } = withHealthPrivacy;
const RATIONALE = "androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE";
const PKG = "app.guru.mobile";

// The manifest as react-native-health-connect's own plugin leaves it.
function libraryManifest() {
  return {
    manifest: {
      application: [
        {
          $: { "android:name": ".MainApplication" },
          activity: [
            {
              $: { "android:name": ".MainActivity" },
              "intent-filter": [
                { action: [{ $: { "android:name": "android.intent.action.MAIN" } }] },
                { action: [{ $: { "android:name": RATIONALE } }] },
              ],
            },
          ],
          "activity-alias": [
            {
              $: { "android:name": "ViewPermissionUsageActivity", "android:targetActivity": ".MainActivity" },
            },
          ],
        },
      ],
    },
  };
}

const app = (manifest) => manifest.manifest.application[0];
const actions = (entry) =>
  (entry["intent-filter"] ?? []).flatMap((f) => (f.action ?? []).map((a) => a.$["android:name"]));

describe("with-health-privacy", () => {
  it("sends both Health Connect entries to the policy activity instead of the main one", () => {
    const manifest = applyHealthPrivacy(libraryManifest(), PKG);
    const [main, policy] = app(manifest).activity;

    expect(actions(main)).toEqual(["android.intent.action.MAIN"]);
    expect(policy.$["android:name"]).toBe("app.guru.mobile.HealthPrivacyActivity");
    expect(policy.$["android:exported"]).toBe("true");
    expect(actions(policy)).toEqual([RATIONALE]);

    const aliases = app(manifest)["activity-alias"];
    expect(aliases).toHaveLength(1);
    expect(aliases[0].$).toMatchObject({
      "android:name": "app.guru.mobile.ViewPermissionUsageActivity",
      "android:targetActivity": "app.guru.mobile.HealthPrivacyActivity",
      "android:permission": "android.permission.START_VIEW_PERMISSION_USAGE",
    });
    expect(actions(aliases[0])).toEqual(["android.intent.action.VIEW_PERMISSION_USAGE"]);
  });

  it("gives the same manifest when it runs twice", () => {
    const once = applyHealthPrivacy(libraryManifest(), PKG);
    const twice = applyHealthPrivacy(applyHealthPrivacy(libraryManifest(), PKG), PKG);
    expect(twice).toEqual(once);
  });

  it("writes an activity that opens the policy and closes", () => {
    const source = activitySource(PKG, "https://guru-iam.vercel.app/privacy");
    expect(source).toMatch(/^package app\.guru\.mobile\n/);
    expect(source).toContain('Uri.parse("https://guru-iam.vercel.app/privacy")');
    expect(source).toContain("finish()");
  });

  it("refuses a policy address that isn't plain https", () => {
    const config = { name: "Guru", slug: "guru", android: { package: PKG } };
    expect(() => withHealthPrivacy(config, { url: "http://example.com" })).toThrow(/https/);
    expect(() => withHealthPrivacy(config, { url: 'https://x.com/"$a' })).toThrow(/https/);
    expect(() => withHealthPrivacy({ name: "Guru", slug: "guru" })).toThrow(/android\.package/);
  });
});
