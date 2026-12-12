// Allows plain http:// and ws:// in debug builds only (local server on the LAN).
// Release builds keep Android's default, which blocks cleartext traffic.
const fs = require("fs");
const path = require("path");
const { withDangerousMod } = require("expo/config-plugins");

const DEBUG_MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">
  <application android:usesCleartextTraffic="true" tools:replace="android:usesCleartextTraffic" tools:targetApi="28" />
</manifest>
`;

module.exports = function withDevCleartext(config) {
  return withDangerousMod(config, [
    "android",
    (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, "app", "src", "debug");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "AndroidManifest.xml"), DEBUG_MANIFEST);
      return cfg;
    }
  ]);
};
