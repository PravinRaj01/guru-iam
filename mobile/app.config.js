// The app config is app.json, plus the Firebase file Android needs to get a
// push token (FCM). EAS builds get it from the GOOGLE_SERVICES_JSON file
// variable; locally it can sit beside this file (it's gitignored). Without it
// the app builds and runs, and only asking for a push token fails.
const { existsSync } = require("node:fs");
const { join } = require("node:path");

/** @param {import("expo/config").ConfigContext} context */
module.exports = ({ config }) => {
  const local = join(__dirname, "google-services.json");
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON ?? (existsSync(local) ? local : undefined);
  return {
    ...config,
    android: { ...config.android, ...(googleServicesFile ? { googleServicesFile } : {}) },
  };
};
