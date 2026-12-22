import React, { ReactNode, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useAppTheme } from "../../theme/useAppTheme";
import { normalizeBarcode, PRODUCT_CODE_TYPES } from "../../utils/barcode";
import { triggerLightHaptic } from "../../utils/haptics";
import { BigButton, Card, FieldRow, Muted } from "../sheets/base/SheetUI";
import { ScanCamera } from "./ScanCamera";

// Reads the barcode of a product, with the camera or typed by hand: a code can
// be torn, and the camera refused.
export function ProductScanner({
  onCode,
  paused,
  typing = true,
  children,
}: {
  onCode: (code: string) => void;
  paused?: boolean;
  // The digits can be typed.
  typing?: boolean;
  // What was just read, right under the camera.
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState(false);

  const confirm = () => {
    const code = normalizeBarcode(typed);
    if (code) {
      setTyped("");
      onCode(code);
    } else setWrong(true);
  };

  return (
    <View style={styles.scanner}>
      <ScanCamera
        types={[...PRODUCT_CODE_TYPES]}
        label={t("scan.aim")}
        askText={t("scan.camera_ask")}
        deniedText={t("scan.camera_denied")}
        lamp
        wide
        paused={paused}
        onRead={(text) => {
          // Misread: the next frame will do.
          const code = normalizeBarcode(text);
          if (!code) return;
          triggerLightHaptic();
          onCode(code);
        }}
      />
      {children ?? <Muted style={styles.center}>{t("scan.aim")}</Muted>}
      {typing && (
        <Card>
          <FieldRow
            key="number"
            label={t("scan.number")}
            alignWith={[t("scan.number")]}
            value={typed}
            onChangeText={(text) => {
              setTyped(text);
              setWrong(false);
            }}
            placeholder={t("scan.number_type")}
            keyboardType="number-pad"
            maxLength={20}
            onSubmitEditing={confirm}
          />
        </Card>
      )}
      {wrong && (
        <Text accessibilityLiveRegion="polite" style={[styles.wrong, { color: palette.sheetDanger }]}>
          {t("scan.number_wrong")}
        </Text>
      )}
      {typed.trim().length > 0 && (
        <BigButton label={t("scan.number_ok")} tone="plain" onPress={confirm} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  scanner: { alignSelf: "stretch", gap: 12 },
  center: { textAlign: "center" },
  wrong: { fontSize: 15, lineHeight: 20, textAlign: "center" },
});
