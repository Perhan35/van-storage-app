import React, { useRef } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import type { ViewStyle } from "react-native";
import { Icon } from "react-native-paper";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useKeepAwake } from "expo-keep-awake";
import { useTranslation } from "react-i18next";
import { useAppTheme } from "../../theme/useAppTheme";
import { BigButton } from "../sheets/base/SheetUI";

// The camera, reading the code on the other phone. The permission is asked for
// with a button rather than at once: Android drops a request made while another
// is on screen, and Bluetooth's comes first.
export function QrScanner({ onRead }: { onRead: (text: string) => void }) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const [permission, request] = useCameraPermissions();
  // The same code is reported many times a second.
  const last = useRef("");
  useKeepAwake();

  if (!permission) return <View style={[styles.frame, { backgroundColor: palette.sheetCard }]} />;

  if (!permission.granted) {
    const canAsk = permission.canAskAgain;
    return (
      <View style={[styles.ask, { backgroundColor: palette.sheetCard }]}>
        <Icon source="qrcode-scan" size={52} color={palette.kitAction} />
        <Text style={[styles.askText, { color: palette.onSurface }]}>
          {t(canAsk ? "loan.camera_ask" : "loan.camera_denied")}
        </Text>
        <View style={styles.askButton}>
          <BigButton
            label={t(canAsk ? "loan.camera_open" : "loan.open_settings")}
            onPress={() => {
              if (canAsk) request().catch((e) => console.warn("Asking for the camera failed", e));
              else void Linking.openSettings();
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <View accessible accessibilityLabel={t("loan.scan_it")} style={styles.frame}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={({ data }) => {
          if (data === last.current) return;
          last.current = data;
          onRead(data);
        }}
      />
      <View pointerEvents="none" style={styles.target}>
        {CORNERS.map((corner, index) => (
          <View key={index} style={[styles.corner, corner]} />
        ))}
      </View>
    </View>
  );
}

const THICK = 4;
const ROUND = 14;
const CORNERS: ViewStyle[] = [
  { top: 0, left: 0, borderTopWidth: THICK, borderLeftWidth: THICK, borderTopLeftRadius: ROUND },
  { top: 0, right: 0, borderTopWidth: THICK, borderRightWidth: THICK, borderTopRightRadius: ROUND },
  { bottom: 0, left: 0, borderBottomWidth: THICK, borderLeftWidth: THICK, borderBottomLeftRadius: ROUND },
  { bottom: 0, right: 0, borderBottomWidth: THICK, borderRightWidth: THICK, borderBottomRightRadius: ROUND },
];

const styles = StyleSheet.create({
  frame: {
    height: 300,
    borderRadius: 18,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#000000",
  },
  target: { width: 200, height: 200 },
  corner: { position: "absolute", width: 36, height: 36, borderColor: "#FFB300" },
  ask: { borderRadius: 18, padding: 20, gap: 14, alignItems: "center" },
  askText: { fontSize: 16, lineHeight: 22, textAlign: "center" },
  askButton: { alignSelf: "stretch" },
});
