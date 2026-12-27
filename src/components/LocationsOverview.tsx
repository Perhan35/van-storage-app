import React, { useRef, useState } from "react";
import {
  View,
  Pressable,
  StyleSheet,
  ScrollView,
  GestureResponderEvent,
  RefreshControl,
  useWindowDimensions,
} from "react-native";
import type { ViewInstance } from "react-native";
import Svg, { Rect as SvgRect } from "react-native-svg";
import { Text, IconButton, Icon } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { ownLocations, useAppStore } from "../store/useAppStore";
import type { Loan } from "../db/loans";
import { LOANS_SUPPORTED } from "../loan/transport";
import { LoansTile } from "./LoansTile";
import { LocationOutline } from "./LocationOutline";
import { LocationFormValues, LocationSheet } from "./sheets/LocationSheet";
import { askConfirm } from "./sheets/base/overlayStore";
import { ContextMenu, ContextMenuItem } from "./ContextMenu";
import { BORROWED_ICON, LENT_ICON, LoanPill, TO_REVIEW_ICON } from "./loans/LoanUI";
import { openLoanSheet } from "./loans/loanSheetStore";
import { useAppTheme } from "../theme/useAppTheme";
import { Rect } from "./locationTransition";
import { Location } from "../db/database";
import { triggerHaptic } from "../utils/haptics";
import { DEFAULT_ZONE_COLOR } from "../utils/color";

type Props = {
  // `planRect` is the on-screen box of the tile's miniature plan, in window
  // coordinates — the map screen grows out of it. Null when it couldn't be
  // measured, which the caller treats as "open without the transition".
  onSelectLocation: (locationId: string, planRect: Rect | null) => void;
  onCreateNew: () => void;
};

export function LocationsOverview({ onSelectLocation, onCreateNew }: Props) {
  const { t } = useTranslation();
  const { palette } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const tileSize = getTileSize(windowWidth);
  const tileDimensions = { width: tileSize, height: tileSize };
  const locations = useAppStore((s) => s.locations);
  const zonesByLocation = useAppStore((s) => s.zonesByLocation);
  const loans = useAppStore((s) => s.loans);
  const leftHanded = useAppStore((s) => s.leftHanded);
  const renameLocation = useAppStore((s) => s.renameLocation);
  const deleteLocation = useAppStore((s) => s.deleteLocation);
  const setActiveLocation = useAppStore((s) => s.setActiveLocation);
  const enterOutlineEditMode = useAppStore((s) => s.enterOutlineEditMode);
  const reloadLocations = useAppStore((s) => s.reloadLocations);
  const reloadZonesByLocation = useAppStore((s) => s.reloadZonesByLocation);
  // Context menu of a tile (long press, or its ⋮), anchored at the touch
  // point (#7).
  const [menu, setMenu] = useState<{ location: Location; x: number; y: number } | null>(null);
  const [editing, setEditing] = useState<Location | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([reloadLocations(), reloadZonesByLocation()]);
    } catch (err) {
      // A failed reload leaves the list as it was — worth a line in the log,
      // but never worth an unhandled rejection or a spinner left turning.
      console.warn("Reloading locations failed", err);
    } finally {
      setRefreshing(false);
    }
  };

  // The plan box inside each tile, measured on tap so the map screen knows
  // where to grow from.
  const planRefs = useRef<Record<string, ViewInstance | null>>({});

  const handleTilePress = (locationId: string) => {
    const node = planRefs.current[locationId];
    if (!node) {
      onSelectLocation(locationId, null);
      return;
    }
    node.measureInWindow((x, y, width, height) => {
      onSelectLocation(locationId, width > 0 && height > 0 ? { x, y, width, height } : null);
    });
  };

  const openMenu = (location: Location, e: GestureResponderEvent) => {
    // pageX/pageY can be absent on some platforms; fall back to the top-left.
    const { pageX, pageY } = e.nativeEvent;
    setMenu({
      location,
      x: typeof pageX === "number" ? pageX : 40,
      y: typeof pageY === "number" ? pageY : 120,
    });
  };

  const handleSaveLocation = async ({ name, icon }: LocationFormValues) => {
    if (editing) await renameLocation(editing.id, name, icon);
  };

  // Open the location and drop straight into reshaping its outline. Activating
  // it first (awaited) makes it the active location and loads its zones, so the
  // outline-edit session snapshots the right location's outline and zones.
  const handleEditOutline = async (location: Location) => {
    setMenu(null);
    await setActiveLocation(location.id);
    enterOutlineEditMode();
  };

  const loanOf = (locationId: string) => loans.find((l) => l.locationId === locationId);

  const openLoan = (loan: Loan) => {
    setMenu(null);
    openLoanSheet({ kind: "loan", loanId: loan.id });
  };

  const confirmDelete = async (location: Location) => {
    setMenu(null);
    const loan = loanOf(location.id);
    const confirmed = await askConfirm({
      title: t("zone.delete_alert", { name: location.name }),
      message: [
        t("location.delete_confirm_text"),
        loan && !loan.returned ? t("loan.delete_lent", { name: loan.person }) : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      confirmLabel: t("location.delete_btn"),
      cancelLabel: t("map.cancel"),
      danger: true,
    });
    if (confirmed) await deleteLocation(location.id);
  };

  const menuItems = (location: Location): ContextMenuItem[] => {
    const loan = loanOf(location.id);
    // Its plan and its name belong to the owner; giving it back or erasing it
    // are in the loan's own sheet.
    if (loan?.role === "borrowed") {
      return [{ icon: BORROWED_ICON, label: t("loan.see"), onPress: () => openLoan(loan) }];
    }
    return [
      {
        icon: "pencil",
        label: t("location.edit"),
        onPress: () => setEditing(location),
      },
      {
        icon: "vector-polygon",
        label: t("location.edit_outline"),
        onPress: () => handleEditOutline(location),
      },
      ...(loan
        ? [{ icon: LENT_ICON, label: t("loan.see"), onPress: () => openLoan(loan) }]
        : LOANS_SUPPORTED
          ? [
              {
                icon: LENT_ICON,
                label: t("loan.lend"),
                // Nothing to send without a zone.
                disabled: (zonesByLocation[location.id] ?? []).length === 0,
                onPress: () => openLoanSheet({ kind: "lend", locationId: location.id }),
              },
            ]
          : []),
      {
        icon: "delete",
        label: t("location.delete"),
        tone: "danger" as const,
        dividerBefore: true,
        // Never delete the last remaining location.
        disabled: ownLocations({ locations, loans }).length <= 1,
        onPress: () => confirmDelete(location),
      },
    ];
  };

  const renderPill = (locationId: string) => {
    const loan = loanOf(locationId);
    if (!loan) return null;
    if (loan.returned) {
      return (
        <LoanPill
          urgent
          icon={TO_REVIEW_ICON}
          label={t("loan.to_review", { count: loan.toReview })}
          onPress={() => openLoanSheet({ kind: "review", loanId: loan.id })}
        />
      );
    }
    const borrowed = loan.role === "borrowed";
    return (
      <LoanPill
        icon={borrowed ? BORROWED_ICON : LENT_ICON}
        label={t(borrowed ? "loan.lent_by" : "loan.lent_to", { name: loan.person })}
        onPress={() => openLoan(loan)}
      />
    );
  };

  return (
    <>
      <ScrollView
        contentContainerStyle={[styles.grid, { paddingBottom: insets.bottom + GRID_PADDING }]}
        style={{ backgroundColor: palette.background }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={palette.primary}
            colors={[palette.primary]}
          />
        }
      >
        {locations.map((loc) => (
          <Pressable
            key={loc.id}
            onPress={() => handleTilePress(loc.id)}
            onLongPress={(e) => {
              triggerHaptic();
              openMenu(loc, e);
            }}
            style={[
              styles.tile,
              tileDimensions,
              { backgroundColor: palette.surface, borderColor: palette.divider },
            ]}
          >
            <View
              ref={(node) => {
                planRefs.current[loc.id] = node;
              }}
              collapsable={false}
              style={styles.tilePlan}
            >
              <Svg
                viewBox={`0 0 ${loc.outline.w} ${loc.outline.h}`}
                style={styles.tileSvg}
              >
                <LocationOutline outline={loc.outline} />
                {(zonesByLocation[loc.id] ?? []).map((zone) => (
                  <SvgRect
                    key={zone.id}
                    x={zone.geometry.x}
                    y={zone.geometry.y}
                    width={zone.geometry.w}
                    height={zone.geometry.h}
                    rx={6}
                    ry={6}
                    fill={zone.color || DEFAULT_ZONE_COLOR}
                    opacity={zone.fill_opacity ?? 0.4}
                  />
                ))}
              </Svg>
            </View>
            <View style={styles.tileLabelRow}>
              <Icon source={loc.icon} size={16} color={palette.onSurfaceVariant} />
              <Text
                variant="bodyMedium"
                numberOfLines={1}
                style={[styles.tileLabel, { color: palette.onSurface }]}
              >
                {loc.name}
              </Text>
            </View>
            {renderPill(loc.id)}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("location.more", { name: loc.name })}
              onPress={(e) => openMenu(loc, e)}
              hitSlop={4}
              style={({ pressed }) => [
                styles.more,
                leftHanded ? styles.moreLeft : styles.moreRight,
                pressed && styles.morePressed,
              ]}
            >
              <Icon source="dots-vertical" size={22} color={palette.onSurfaceVariant} />
            </Pressable>
          </Pressable>
        ))}
        {/* Always side by side, however many locations come before. */}
        <View style={styles.actions}>
          <Pressable
            onPress={onCreateNew}
            style={[
              styles.tile,
              tileDimensions,
              styles.newTile,
              { backgroundColor: palette.surfaceVariant, borderColor: palette.divider },
            ]}
          >
            <IconButton icon="plus" size={32} iconColor={palette.primary} />
            <Text
              variant="bodyMedium"
              style={{ color: palette.onSurfaceVariant, textAlign: "center" }}
            >
              {t("location.new")}
            </Text>
          </Pressable>
          {LOANS_SUPPORTED && <LoansTile style={[styles.tile, tileDimensions]} />}
        </View>

        <ContextMenu
          visible={!!menu}
          onDismiss={() => setMenu(null)}
          anchor={menu ? { x: menu.x, y: menu.y } : { x: 0, y: 0 }}
          header={
            menu
              ? {
                  title: menu.location.name,
                  icon: menu.location.icon,
                  subtitle: t("location.kind_label"),
                }
              : undefined
          }
          items={menu ? menuItems(menu.location) : []}
        />
      </ScrollView>

      <LocationSheet
        open={!!editing}
        location={editing}
        onClose={() => setEditing(null)}
        onSave={handleSaveLocation}
      />
    </>
  );
}

const MAX_TILE_SIZE = 168;
const GRID_PADDING = 16;
const GRID_GAP = 16;

// Two full-size tiles need 384 of width, more than many Android phones have
// (a Galaxy S24 is 360), so tiles shrink there to keep two on a row.
function getTileSize(windowWidth: number) {
  const halfRow = Math.floor((windowWidth - 2 * GRID_PADDING - GRID_GAP) / 2);
  return Math.min(MAX_TILE_SIZE, halfRow);
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    padding: GRID_PADDING,
    gap: GRID_GAP,
  },
  actions: { flexDirection: "row", gap: GRID_GAP },
  tile: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  tilePlan: {
    width: "100%",
    flex: 1,
  },
  tileSvg: {
    flex: 1,
  },
  tileLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
    maxWidth: "100%",
  },
  tileLabel: {
    fontWeight: "600",
    flexShrink: 1,
  },
  more: {
    position: "absolute",
    top: 0,
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  moreRight: { right: 0 },
  moreLeft: { left: 0 },
  morePressed: { opacity: 0.4 },
  newTile: {
    alignItems: "center",
    justifyContent: "center",
  },
});
