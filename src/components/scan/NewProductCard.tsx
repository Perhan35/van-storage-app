import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useAppTheme } from "../../theme/useAppTheme";
import type { ProductLookup } from "../../utils/productLookup";
import { ActionTile, Card } from "../sheets/base/SheetUI";

type Props = {
  code: string;
  // Null while the name is being looked for.
  product: ProductLookup | null;
  // Makes an item of it, with the name shown or without any.
  onCreate: (withName: boolean) => void;
  onLink: () => void;
  onScan: () => void;
};

// A scanned product the app doesn't know: its name if there is one, and one
// thing to press. A name that may be another product's is a question.
export function NewProductCard({ code, product, onCreate, onLink, onScan }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const name = product?.name ?? "";
  const missing = product?.missing;
  const icon = product?.uncertain
    ? "help"
    : name
      ? "package-variant-closed"
      : missing === "no_answer"
        ? "wifi-off"
        : "barcode";
  const caption = !product
    ? t("scan.looking")
    : product.uncertain
      ? t("scan.is_it")
      : t(missing ? `scan.${missing}` : "scan.new");

  return (
    <>
      <Card>
        <View key="product" style={styles.product}>
          <View style={[styles.disc, { backgroundColor: palette.sheetSoft }]}>
            {product ? (
              <Icon source={icon} size={34} color={palette.kitAction} />
            ) : (
              <ActivityIndicator color={palette.kitAction} />
            )}
          </View>
          <View accessible accessibilityLiveRegion="polite" style={styles.texts}>
            <Text style={[styles.caption, { color: palette.sheetMuted }]}>{caption}</Text>
            <Text style={[styles.name, { color: palette.onSurface }]}>{name || code}</Text>
          </View>
          {product?.uncertain ? (
            <View style={styles.answers}>
              <Answer icon="close" label={t("scan.is_it_no")} onPress={() => onCreate(false)} />
              <Answer icon="check" label={t("scan.is_it_yes")} main onPress={() => onCreate(true)} />
            </View>
          ) : (
            <Answer
              icon={name ? "plus" : "pencil"}
              label={t(name ? "scan.add" : "scan.name_it")}
              main
              onPress={() => onCreate(true)}
            />
          )}
        </View>
      </Card>
      <View style={styles.tiles}>
        <ActionTile
          icon="link-variant"
          label={t("scan.link_short")}
          accessibilityLabel={t("scan.link")}
          color={palette.sheetCard}
          onPress={onLink}
        />
        <ActionTile
          icon="barcode-scan"
          label={t("scan.again_short")}
          accessibilityLabel={t("scan.again")}
          color={palette.sheetCard}
          onPress={onScan}
        />
      </View>
    </>
  );
}

// A large round button, its word underneath.
function Answer({
  icon,
  label,
  main = false,
  onPress,
}: {
  icon: string;
  label: string;
  main?: boolean;
  onPress: () => void;
}) {
  const { palette } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.answer, { opacity: pressed ? 0.6 : 1 }]}
    >
      <View style={[styles.round, { backgroundColor: main ? palette.kitAction : palette.sheetSoft }]}>
        <Icon source={icon} size={34} color={main ? palette.onKitAction : palette.kitAction} />
      </View>
      <Text style={[styles.answerText, { color: palette.kitAction }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  product: { alignItems: "center", gap: 16, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 20 },
  disc: { width: 68, height: 68, borderRadius: 34, alignItems: "center", justifyContent: "center" },
  texts: { alignSelf: "stretch", gap: 4 },
  caption: { fontSize: 16, lineHeight: 22, textAlign: "center" },
  name: { fontSize: 22, lineHeight: 28, fontWeight: "700", textAlign: "center" },
  answers: { flexDirection: "row", gap: 40 },
  answer: { minWidth: 88, alignItems: "center", gap: 6 },
  round: { width: 68, height: 68, borderRadius: 34, alignItems: "center", justifyContent: "center" },
  answerText: { fontSize: 16, lineHeight: 21, fontWeight: "600", textAlign: "center" },
  tiles: { flexDirection: "row", gap: 12 },
});
