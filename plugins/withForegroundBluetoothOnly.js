const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

// munim-bluetooth always declares an Android foreground service, to keep a
// connection alive in the background. Lending a location only happens with the
// app open, and Google Play asks for a justification for each such service: so
// take it out, along with its permissions.
//
// Listed before munim-bluetooth in app.json: manifest changes run last first.
const PERMISSIONS = [
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE",
];
const SERVICE = "com.munimbluetooth.MunimBluetoothBackgroundService";

module.exports = function withForegroundBluetoothOnly(config) {
  return withAndroidManifest(config, (config) => {
    config.modResults = AndroidConfig.Manifest.ensureToolsAvailable(config.modResults);
    const { manifest } = config.modResults;

    // "remove" also drops what the library's own manifest brings in.
    manifest["uses-permission"] = [
      ...(manifest["uses-permission"] ?? []).filter(
        (p) => !PERMISSIONS.includes(p.$["android:name"])
      ),
      ...PERMISSIONS.map((name) => ({ $: { "android:name": name, "tools:node": "remove" } })),
    ];

    const application = manifest.application[0];
    application.service = [
      ...(application.service ?? []).filter((s) => s.$["android:name"] !== SERVICE),
      { $: { "android:name": SERVICE, "tools:node": "remove" } },
    ];
    return config;
  });
};
