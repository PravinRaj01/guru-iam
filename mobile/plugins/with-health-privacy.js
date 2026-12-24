// Health Connect's permission sheet links to the app's privacy policy (#250).
// Android opens that link with ACTION_SHOW_PERMISSIONS_RATIONALE (Android 13
// and older) or through a VIEW_PERMISSION_USAGE activity alias (Android 14 and
// newer). react-native-health-connect's own plugin sends both to the main
// activity, where nothing tells them apart from a normal launch, so the member
// lands on Today. This plugin replaces it: both go to a small activity that
// opens the privacy policy in the browser and closes.
const fs = require("node:fs");
const path = require("node:path");
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require("expo/config-plugins");

const RATIONALE_ACTION = "androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE";
const ACTIVITY = "HealthPrivacyActivity";
const ALIAS = "ViewPermissionUsageActivity";
const DEFAULT_URL = "https://guru-iam.vercel.app/privacy";

const named = (pkg, name) => (entry) => {
  const value = entry.$["android:name"];
  return value === name || value === `.${name}` || value === `${pkg}.${name}`;
};
const handlesRationale = (filter) => (filter.action ?? []).some((a) => a.$["android:name"] === RATIONALE_ACTION);

/** Points both of Health Connect's privacy entries at the policy activity. */
function applyHealthPrivacy(manifest, pkg) {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  const main = AndroidConfig.Manifest.getMainActivityOrThrow(manifest);
  if (main["intent-filter"]) main["intent-filter"] = main["intent-filter"].filter((f) => !handlesRationale(f));

  app.activity = (app.activity ?? []).filter((a) => !named(pkg, ACTIVITY)(a));
  app.activity.push({
    $: {
      "android:name": `${pkg}.${ACTIVITY}`,
      "android:exported": "true",
      "android:excludeFromRecents": "true",
      "android:noHistory": "true",
      "android:theme": "@android:style/Theme.Translucent.NoTitleBar",
    },
    "intent-filter": [{ action: [{ $: { "android:name": RATIONALE_ACTION } }] }],
  });

  app["activity-alias"] = (app["activity-alias"] ?? []).filter((a) => !named(pkg, ALIAS)(a));
  app["activity-alias"].push({
    $: {
      "android:name": `${pkg}.${ALIAS}`,
      "android:exported": "true",
      "android:targetActivity": `${pkg}.${ACTIVITY}`,
      "android:permission": "android.permission.START_VIEW_PERMISSION_USAGE",
    },
    "intent-filter": [
      {
        action: [{ $: { "android:name": "android.intent.action.VIEW_PERMISSION_USAGE" } }],
        category: [{ $: { "android:name": "android.intent.category.HEALTH_PERMISSIONS" } }],
      },
    ],
  });
  return manifest;
}

/** The activity's Kotlin source: open the policy, then close. */
function activitySource(pkg, url) {
  return `package ${pkg}

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle

// Written by plugins/with-health-privacy.js (#250): Health Connect's
// permission sheet opens this to show Guru's privacy policy.
class ${ACTIVITY} : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try {
      startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("${url}")))
    } catch (e: ActivityNotFoundException) {
      // No browser on the phone: nothing to open the policy with.
    }
    finish()
  }
}
`;
}

/** @type {import("expo/config-plugins").ConfigPlugin<{ url?: string } | void>} */
function withHealthPrivacy(config, options) {
  const url = (options && options.url) || DEFAULT_URL;
  if (!/^https:\/\/[^\s"$\\]+$/.test(url)) throw new Error(`with-health-privacy: not a plain https URL: ${url}`);
  const pkg = config.android && config.android.package;
  if (!pkg) throw new Error("with-health-privacy: android.package is not set");

  config = withAndroidManifest(config, (c) => {
    applyHealthPrivacy(c.modResults, pkg);
    return c;
  });
  return withDangerousMod(config, [
    "android",
    (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, "app", "src", "main", "java", ...pkg.split("."));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${ACTIVITY}.kt`), activitySource(pkg, url));
      return c;
    },
  ]);
}

module.exports = withHealthPrivacy;
module.exports.applyHealthPrivacy = applyHealthPrivacy;
module.exports.activitySource = activitySource;
