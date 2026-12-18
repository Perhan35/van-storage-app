import React, { useRef } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "react-native-paper";
import Svg, { Path, Rect } from "react-native-svg";
import { useTranslation } from "react-i18next";
import { Location } from "../../db/database";
import {
  DEFAULT_LOCATION_ICON,
  LAYOUT_TEMPLATES,
  LayoutTemplate,
  LOCATION_ICON_OPTIONS,
} from "../../db/templates";
import { useDraft } from "../../hooks/useDraft";
import { useAppTheme } from "../../theme/useAppTheme";
import { outlineToPath } from "../LocationOutline";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { ActionRow, BORROWED_ICON } from "../loans/LoanUI";
import { Card, FieldRow, LinkRow, StackedRow } from "./base/SheetUI";
import { useSheetAction } from "./base/useSheetAction";

const LABEL_WIDTH = 56;
const PLAN_HEIGHT = 112;

export type LocationFormValues = { name: string; icon: string; templateId: string };

type Props = {
  open: boolean;
  // Null for a new location.
  location: Location | null;
  onClose: () => void;
  onSave: (values: LocationFormValues) => Promise<void | (() => void)>;
  // For a new location: gets one from the phone next to this one instead.
  onReceive?: () => void;
};

export function LocationSheet({ open, location, onClose, onSave, onReceive }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const sheet = useRef<AppSheetHandle>(null);
  const run = useSheetAction(sheet);
  const { draft, patch, dirty } = useDraft<LocationFormValues>(open, () => ({
    name: location?.name ?? "",
    icon: location ? location.icon || DEFAULT_LOCATION_ICON : LAYOUT_TEMPLATES[0].icon,
    templateId: LAYOUT_TEMPLATES[0].id,
  }));
  const { draft: view, patch: setView } = useDraft(open, () => ({ iconsOpen: false }));

  const canSave = draft.name.trim().length > 0;
  const save = () => {
    if (canSave) run(() => onSave({ ...draft, name: draft.name.trim() }));
  };

  // An icon the app no longer offers stays available to the place that has it.
  const icons = LOCATION_ICON_OPTIONS.includes(draft.icon)
    ? LOCATION_ICON_OPTIONS
    : [...LOCATION_ICON_OPTIONS, draft.icon];
  const iconGrid = (
    <View style={styles.icons} accessibilityRole="radiogroup">
      {icons.map((icon) => {
        const selected = icon === draft.icon;
        return (
          <View key={icon} style={styles.iconCell}>
            <Pressable
              accessibilityRole="radio"
              accessibilityLabel={t(`icon.${icon}`, { defaultValue: icon })}
              accessibilityState={{ checked: selected }}
              onPress={() => patch({ icon })}
              style={[styles.icon, selected && { backgroundColor: palette.sheetSoft }]}
            >
              <Icon source={icon} size={26} color={selected ? palette.kitAction : palette.onSurface} />
            </Pressable>
          </View>
        );
      })}
    </View>
  );

  return (
    <AppSheet
      ref={sheet}
      open={open}
      onClose={onClose}
      title={t(location ? "location.edit_title" : "location.create")}
      primary={{ label: t(location ? "zone.save" : "map.create"), onPress: save, disabled: !canSave }}
      guard={{ dirty, canSave, onSave: save }}
    >
      {!location && (
        <View style={styles.templates} accessibilityRole="radiogroup">
          {LAYOUT_TEMPLATES.map((template) => (
            <TemplateCard
              key={template.id}
              template={template}
              selected={template.id === draft.templateId}
              // Suggests the template's icon; it can still be changed.
              onPress={() => patch({ templateId: template.id, icon: template.icon })}
            />
          ))}
        </View>
      )}
      <Card>
        <FieldRow
          key="name"
          label={t("zone.name")}
          labelWidth={LABEL_WIDTH}
          value={draft.name}
          onChangeText={(name) => patch({ name })}
          placeholder={t("location.name_example")}
          returnKeyType="done"
        />
        {location ? (
          <StackedRow key="icons" label={t("location.icon")}>
            {iconGrid}
          </StackedRow>
        ) : (
          <LinkRow
            key="icon"
            accent
            label={t("location.icon")}
            labelWidth={LABEL_WIDTH}
            left={<Icon source={draft.icon} size={26} color={palette.onSurface} />}
            value={t(view.iconsOpen ? "expiration.close" : "location.icon_change")}
            expanded={view.iconsOpen}
            onPress={() => setView({ iconsOpen: !view.iconsOpen })}
          />
        )}
        {!location && view.iconsOpen && (
          <View key="icons" style={styles.openIcons}>
            {iconGrid}
          </View>
        )}
      </Card>
      {!location && onReceive && (
        <Card>
          <ActionRow
            icon={BORROWED_ICON}
            title={t("loan.receive")}
            hint={t("loan.receive_hint")}
            onPress={() => run(async () => onReceive)}
          />
        </Card>
      )}
    </AppSheet>
  );
}

function TemplateCard({
  template,
  selected,
  onPress,
}: {
  template: LayoutTemplate;
  selected: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const { outline, zones } = template;
  const name = t(template.nameKey);
  const subtitle =
    zones.length > 0 ? t("nav.zone_count", { count: zones.length }) : t("location.template_empty_hint");
  // Line widths are in the plan's own units: this keeps them the same on
  // screen whatever its size.
  const unit = outline.h / PLAN_HEIGHT;

  return (
    <View style={styles.templateCell}>
      <Pressable
        accessibilityRole="radio"
        accessibilityLabel={`${name}, ${subtitle}`}
        accessibilityState={{ checked: selected }}
        onPress={onPress}
        style={[
          styles.template,
          {
            backgroundColor: palette.sheetCard,
            borderColor: selected ? palette.kitAction : palette.sheetLine,
            borderWidth: selected ? 3 : 1,
            padding: selected ? 8 : 10,
          },
        ]}
      >
        <Svg
          width="100%"
          height={PLAN_HEIGHT}
          viewBox={`${-3 * unit} ${-3 * unit} ${outline.w + 6 * unit} ${outline.h + 6 * unit}`}
        >
          {zones.map((zone) => (
            <Rect
              key={zone.id}
              x={zone.geometry.x}
              y={zone.geometry.y}
              width={zone.geometry.w}
              height={zone.geometry.h}
              rx={4 * unit}
              fill={zone.color}
              fillOpacity={0.75}
            />
          ))}
          <Path
            d={outlineToPath(outline)}
            fill="none"
            stroke={palette.sheetPlan}
            strokeWidth={2 * unit}
            strokeDasharray={zones.length > 0 ? undefined : [14, 10]}
          />
        </Svg>
        <Text style={[styles.templateName, { color: palette.onSurface }]}>{name}</Text>
        <Text style={[styles.templateHint, { color: palette.sheetMuted }]}>{subtitle}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  templates: { flexDirection: "row", flexWrap: "wrap", margin: -5 },
  templateCell: { width: "50%", padding: 5 },
  template: { flexGrow: 1, borderRadius: 16, alignItems: "center", gap: 4 },
  templateName: { fontSize: 16, fontWeight: "600", textAlign: "center", marginTop: 4 },
  templateHint: { fontSize: 13, textAlign: "center" },
  icons: { flexDirection: "row", flexWrap: "wrap", rowGap: 4, marginHorizontal: -6 },
  openIcons: { paddingHorizontal: 16, paddingVertical: 8 },
  iconCell: { width: `${100 / 6}%`, alignItems: "center" },
  icon: { width: 46, height: 46, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
