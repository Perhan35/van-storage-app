import React, { useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import type { ViewStyle } from "react-native";
import { Icon } from "react-native-paper";
import { BarcodeType, CameraView, useCameraPermissions } from "expo-camera";
import { useKeepAwake } from "expo-keep-awake";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../store/useAppStore";
import { useAppTheme } from "../../theme/useAppTheme";
import { BigButton } from "../sheets/base/SheetUI";

type Props = {
  types: BarcodeType[];
  // What to aim at, for a screen reader.
  label: string;
  // Why the camera is needed, and what to do without it.
  askText: string;
  deniedText: string;
  // Offers the phone's lamp: the bottom of a cupboard is dark.
  lamp?: boolean;
  // The camera is seen through a wide window rather than a square one.
  wide?: boolean;
  // Something covers the camera: what it sees waits.
  paused?: boolean;
  onRead: (text: string) => void;
};

// The camera, reading a code. The permission is asked for with a button rather
// than at once: Android drops a request made while another is on screen, like
// Bluetooth's when lending.
export function ScanCamera({ types, label, askText, deniedText, lamp, wide, paused, onRead }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const leftHanded = useAppStore((s) => s.leftHanded);
  const [permission, request] = useCameraPermissions();
  const [lit, setLit] = useState(false);
  // When each code was last seen. One is reported many times a second, in turn
  // with its neighbours when several are in view. It counts again once it has
  // been out of sight for a moment.
  const seen = useRef(new Map<string, number>());
  useKeepAwake();

  if (!permission) {
    return <View style={[styles.frame, wide && styles.wide, { backgroundColor: palette.sheetCard }]} />;
  }

  if (!permission.granted) {
    const canAsk = permission.canAskAgain;
    return (
      <View style={[styles.ask, { backgroundColor: palette.sheetCard }]}>
        <Icon source={wide ? "barcode-scan" : "qrcode-scan"} size={52} color={palette.kitAction} />
        <Text style={[styles.askText, { color: palette.onSurface }]}>
          {canAsk ? askText : deniedText}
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
    <View style={[styles.frame, wide && styles.wide]}>
      <View accessible accessibilityLabel={label} style={StyleSheet.absoluteFill}>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={lit}
          barcodeScannerSettings={{ barcodeTypes: types }}
          onBarcodeScanned={({ data }) => {
            const now = Date.now();
            const same = now - (seen.current.get(data) ?? 0) < SAME_CODE_MS;
            if (paused && !same) return;
            seen.current.set(data, now);
            if (!same) onRead(data);
          }}
        />
      </View>
      <View pointerEvents="none" style={wide ? styles.wideTarget : styles.target}>
        {CORNERS.map((corner, index) => (
          <View key={index} style={[styles.corner, corner]} />
        ))}
      </View>
      {lamp && (
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel={t("scan.lamp")}
          accessibilityState={{ checked: lit }}
          onPress={() => setLit(!lit)}
          style={[styles.lamp, leftHanded ? styles.lampLeft : styles.lampRight, lit && styles.lampOn]}
        >
          <Icon source={lit ? "flashlight" : "flashlight-off"} size={24} color={lit ? "#000000" : "#FFFFFF"} />
        </Pressable>
      )}
    </View>
  );
}

const SAME_CODE_MS = 2000;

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
  wide: { height: 260 },
  target: { width: 200, height: 200 },
  wideTarget: { width: 260, height: 130 },
  corner: { position: "absolute", width: 36, height: 36, borderColor: "#FFB300" },
  lamp: {
    position: "absolute",
    bottom: 12,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.55)",
  },
  lampRight: { right: 12 },
  lampLeft: { left: 12 },
  lampOn: { backgroundColor: "#FFB300" },
  ask: { borderRadius: 18, padding: 20, gap: 14, alignItems: "center" },
  askText: { fontSize: 16, lineHeight: 22, textAlign: "center" },
  askButton: { alignSelf: "stretch" },
});
