import { Platform } from "react-native";
import { MD3DarkTheme, MD3LightTheme } from "react-native-paper";

export type Palette = {
  primary: string;
  secondary: string;
  background: string;
  surface: string;
  surfaceVariant: string;
  headerBackground: string;
  // The "+" button (see AddFab). addFill colors the glass while it is a button,
  // addCard once it has grown into the menu; the "Plain" ones stand in for them
  // where nothing blurs what is behind. addGlow surrounds it, outside addRim.
  addFill: string;
  addFillPlain: string;
  addCard: string;
  addCardPlain: string;
  addRim: string;
  addGlow: string;
  // The menu's "a zone" icon, and what is drawn on it when it is filled.
  addZone: string;
  onAddZone: string;
  // Header icons come in four states — headerTint (available),
  // headerTintMuted (unavailable), headerDanger and headerSuccess (the actions
  // that end an edit session) — each measured against headerBackground. How
  // much separation is available depends on how deep the bar is: the dark bar
  // has room for a graduated scale that clears WCAG's 3:1 floor throughout, the
  // light one only for a polarity flip. Re-measure before changing any of these.
  headerTint: string;
  headerTintMuted: string;
  headerDanger: string;
  headerSuccess: string;
  // Undo/redo's own available/unavailable pair, separate from headerTint —
  // that token also colors the header's title text and back button via
  // navigation's headerTintColor, so repainting it to signal "available" was
  // repainting the whole header. Dark mode already reads fine with the shared
  // tokens (a light bar gives it a wide enough scale), so these only diverge
  // from headerTint/headerTintMuted in light mode.
  headerActionTint: string;
  headerActionTintMuted: string;
  // The header's other primary actions (out-of-van, search, entering edit
  // mode) are meant to draw the eye — the opposite intent of headerUtility
  // below — so these are picked for hue identity, not for receding.
  headerOutOfVan: string;
  headerSearch: string;
  headerShopping: string;
  // The shopping list: its badge, buttons and the "on the list" note under an
  // item's name. Violet because no other state in the app uses it.
  shopping: string;
  onShopping: string;
  // Separate from headerTintMuted: that token means "unavailable right now",
  // this one means "a lower-priority action" (settings) — same icon whether
  // it's usable or not, so it must never look disabled.
  headerUtility: string;
  // The season kit button (snowflake / sun). Its shape says which season, so
  // its color only has to stand clear of the bar and its neighbours: not the
  // seasons' own blue (identical to the light bar) nor their gold (the
  // out-of-van icon's hue, right next to it).
  headerSeason: string;
  // Season kit screen. kitVan / kitHome mark the "in the van" and "at home"
  // groups (bar segments, tile and row icons — non-text, so 3:1 against the
  // surface is the floor). kitAction / onKitAction are its filled buttons
  // ("Je l'ai", "Ranger"): the app's primary blue only reaches 3.34:1 under
  // white label text, below the 4.5:1 that 14px text needs.
  kitVan: string;
  kitHome: string;
  kitAction: string;
  onKitAction: string;
  // Bubble behind the map header's buttons, and its thin bright edge. Only
  // filled in on Android (see HeaderBubble).
  headerIconsBackground: string;
  headerIconsRim: string;
  // The ⋮ / ✕ button the map header's icons fold behind, and the "back to
  // locations" chevron.
  headerMore: string;
  headerBack: string;
  // Edit-mode and outline toggles. Same coral as `secondary`, except on that
  // backdrop, where coral is too pale.
  headerAccent: string;
  onSurface: string;
  onSurfaceVariant: string;
  divider: string;
  danger: string;
  success: string;
  warningSurface: string;
  warningOn: string;
  // "Expiring soon" icons, headings and dates. Separate from warningOn, whose
  // light-mode shade is dark enough to be mistaken for `danger` (expired).
  expiringSoon: string;
  editModeAccent: string;
  outline: string;
  // Bottom sheets: cards (sheetCard) on a page-grey background, and the text,
  // lines and tints used on them. sheetSoft is a light fill (selected icon,
  // round buttons), sheetPick the selected part of a pill. sheetDanger is both
  // red text on a card and the fill of a destructive button (onSheetDanger).
  sheetBackground: string;
  sheetCard: string;
  sheetMuted: string;
  sheetLine: string;
  sheetSoft: string;
  sheetPick: string;
  sheetDanger: string;
  onSheetDanger: string;
  sheetWarning: string;
  sheetGrabber: string;
  // Outline of a location template's small plan.
  sheetPlan: string;
};

// Light mode's header icon colors are picked for hue and lean on the light glass
// bubble iOS 26+ draws behind header buttons. Android draws nothing there, so
// most landed straight on the blue bar at 1.0-1.9:1 and all but vanished. There
// the app draws a bubble that looks like it (see HeaderBubble), with shades deep
// enough to clear 3:1 on it. Ratios are against headerIconsBackground, not
// headerBackground.
const androidLightHeaderIcons = {
  headerIconsBackground: "#B2DBFF", // sampled from the iOS bubble on this bar
  headerIconsRim: "#D2F7FF",
  headerAccent: "#BF360C", // 3.86:1
  headerActionTint: "#1F3F63", // 7.42:1
  headerActionTintMuted: "#5F7489", // 3.33:1
  headerOutOfVan: "#945500", // 4.07:1
  headerSearch: "#00695C", // 4.56:1
  headerShopping: "#7B1FA2", // 5.65:1
  headerUtility: "#5A5A5A", // 4.75:1
  headerSeason: "#245C9A", // 4.71:1
  headerDanger: "#C62828", // 3.87:1
  headerSuccess: "#276B2B", // 4.49:1
  headerMore: "#1F3F63", // 7.42:1
  headerBack: "#1F3F63", // 7.42:1
} satisfies Partial<Palette>;

// Every dark icon color clears 4.5:1 on it.
const androidDarkHeaderBubble = {
  headerIconsBackground: "#1D3850",
  headerIconsRim: "#3F6484",
} satisfies Partial<Palette>;

export const lightPalette: Palette = {
  primary: "#4A90D9",
  secondary: "#FF8A65",
  background: "#F5F5F5",
  surface: "#FFFFFF",
  surfaceVariant: "#EEEEEE",
  // A mid-tone bar caps white at 3.34:1, so the states that need contrast have
  // to go darker than the bar rather than lighter — hence the navy disabled
  // ink. Cancel/confirm keep the app's familiar red and green by request; both
  // sit near 1.5:1 here, so their hue, not their contrast, is what identifies
  // them. Deepening headerBackground is what would buy them room.
  headerBackground: "#4A90D9",
  addFill: "rgba(47, 111, 181, 0.82)",
  addFillPlain: "rgba(47, 111, 181, 0.95)",
  addCard: "rgba(255, 255, 255, 0.74)",
  addCardPlain: "rgba(232, 243, 255, 0.98)",
  addRim: "#FFFFFF",
  addGlow: "#2F6FB5",
  addZone: "#BF360C", // 5.60:1 on white
  onAddZone: "#FFFFFF",
  headerTint: "#FFFFFF", // 3.34:1
  headerTintMuted: "#1F3F63", // 3.22:1
  headerActionTint: "#463b0f", // 3.00:1 — warm cream, reads as a color, not white
  headerActionTintMuted: "#C0C0C0", // 1.84:1 — neutral light gray, quieter than headerActionTint
  headerDanger: "#D32F2F", // 1.49:1 — chosen for hue, not contrast
  headerSuccess: "#2E7D32", // 1.53:1 — chosen for hue, not contrast
  headerOutOfVan: "#DE9509", // 1.34:1 — warm gold, a shade darker than dark mode's
  headerSearch: "#1898A8", // 1.03:1 — teal, a shade darker than dark mode's
  headerShopping: "#7B1FA2", // 2.45:1 — violet
  shopping: "#7B1FA2", // 8.20:1 on surface
  onShopping: "#FFFFFF", // 8.20:1
  // Deliberately low-contrast: this icon should recede into the bar rather
  // than compete with the others, so unlike every other header token here it
  // is not pushed toward the 3:1 floor. A darker ink (anthracite, ~3-4:1) reads
  // as bold against this saturated blue — contrast itself draws the eye — so
  // going closer to the bar's own tone is what makes it sit quietly.
  headerUtility: "#7a7a7a", // 2.00:1 — intentionally low, reads as quiet not disabled
  headerSeason: "#FFFFFF", // 3.34:1 — same white as the title
  headerIconsBackground: "transparent",
  headerIconsRim: "transparent",
  headerMore: "#FFFFFF", // 3.34:1 — same white as the title
  headerBack: "#FFFFFF",
  headerAccent: "#FF8A65", // 1.44:1 — chosen for hue, not contrast
  ...(Platform.OS === "android" ? androidLightHeaderIcons : null),
  kitVan: "#2F6FB5", // 5.17:1 on surface
  kitHome: "#B26A00", // 4.24:1 on surface
  kitAction: "#2F6FB5",
  onKitAction: "#FFFFFF", // 5.17:1
  onSurface: "#000000",
  onSurfaceVariant: "#757575",
  divider: "#E0E0E0",
  danger: "#D32F2F",
  success: "#2E7D32",
  warningSurface: "#FFF3E0",
  warningOn: "#E65100",
  expiringSoon: "#F57C00", // 2.70:1 on surface — chosen for hue, not contrast
  editModeAccent: "#FFD54F",
  outline: "#333333",
  sheetBackground: "#F5F5F5",
  sheetCard: "#FFFFFF",
  sheetMuted: "#646464", // 5.92:1 on sheetCard
  sheetLine: "#E3E3E3",
  sheetSoft: "#E6F0FA",
  sheetPick: "#CFE3F7",
  sheetDanger: "#C62828", // 5.62:1 on sheetCard
  onSheetDanger: "#FFFFFF",
  sheetWarning: "#A84300", // 6.06:1 on sheetCard
  sheetGrabber: "#B9B9B9",
  sheetPlan: "#37474F",
};

export const darkPalette: Palette = {
  primary: "#5BA3E6",
  secondary: "#FF8A65",
  background: "#121212",
  surface: "#1E1E1E",
  surfaceVariant: "#2A2A2A",
  headerBackground: "#0A1826", // near-black navy, 17.93:1 against headerTint
  addFill: "rgba(60, 125, 190, 0.55)",
  addFillPlain: "rgba(44, 90, 136, 0.96)",
  addCard: "rgba(34, 48, 62, 0.8)",
  addCardPlain: "rgba(29, 48, 66, 0.98)",
  addRim: "rgba(255, 255, 255, 0.9)",
  addGlow: "#5BA3E6",
  addZone: "#FF8A65",
  onAddZone: "#0B1F33",
  headerTint: "#FFFFFF",
  headerTintMuted: "#8CA5BF", // 7.04:1
  headerActionTint: "#FFFFFF", // same as headerTint — dark mode's white already reads as available
  headerActionTintMuted: "#8CA5BF", // same as headerTintMuted — already reads as unavailable
  headerDanger: "#FF8A80", // 7.85:1
  headerSuccess: "#A5D6A7", // 10.91:1
  headerOutOfVan: "#F5A623", // 8.84:1 — warm gold
  headerSearch: "#26C6DA", // 8.68:1 — teal
  headerShopping: "#CE93D8", // 7.50:1 — violet
  shopping: "#CE93D8", // 6.98:1 on surface
  onShopping: "#2A0A33", // 7.39:1
  headerUtility: "#94A0AB", // 6.72:1 — cool steel-gray, reads as quiet not disabled
  headerSeason: "#E1F5FE", // 15.96:1 — icy white
  headerIconsBackground: "transparent",
  headerIconsRim: "transparent",
  headerMore: "#FFFFFF",
  headerBack: "#FFFFFF",
  ...(Platform.OS === "android" ? androidDarkHeaderBubble : null),
  headerAccent: "#FF8A65",
  kitVan: "#5BA3E6", // 6.21:1 on surface
  kitHome: "#FFB74D", // 9.63:1 on surface
  kitAction: "#5BA3E6",
  onKitAction: "#0B1F33", // 6.22:1
  onSurface: "#FFFFFF",
  onSurfaceVariant: "#B0B0B0",
  divider: "#2F2F2F",
  danger: "#EF5350",
  success: "#66BB6A",
  warningSurface: "#3A2A18",
  warningOn: "#FFB74D",
  expiringSoon: "#FFB74D",
  editModeAccent: "#FFD54F",
  outline: "#666666",
  sheetBackground: "#161616",
  sheetCard: "#242424",
  sheetMuted: "#B0B0B0",
  sheetLine: "#383838",
  sheetSoft: "#1D3850",
  sheetPick: "#28507A",
  sheetDanger: "#FF8A80",
  onSheetDanger: "#3A0A0A",
  sheetWarning: "#FFB74D",
  sheetGrabber: "#5C5C5C",
  sheetPlan: "#9FB3BF",
};

export const paperLightTheme = {
  ...MD3LightTheme,
  colors: {
    ...MD3LightTheme.colors,
    primary: lightPalette.primary,
    secondary: lightPalette.secondary,
    background: lightPalette.background,
    surface: lightPalette.surface,
  },
};

export const paperDarkTheme = {
  ...MD3DarkTheme,
  colors: {
    ...MD3DarkTheme.colors,
    primary: darkPalette.primary,
    secondary: darkPalette.secondary,
    background: darkPalette.background,
    surface: darkPalette.surface,
  },
};
