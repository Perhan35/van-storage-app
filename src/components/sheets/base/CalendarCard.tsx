import React from "react";
import { Platform, StyleSheet } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useTranslation } from "react-i18next";
import { useAppTheme } from "../../../theme/useAppTheme";
import { parseIsoDate, toIsoDate } from "../../../utils/date";
import { Card } from "./SheetUI";

// A calendar inside a sheet, on iPhone and the web. Android has none to put
// there: it shows the system's own window instead.
export function CalendarCard({
  value,
  label,
  onChange,
}: {
  // "YYYY-MM-DD", empty while nothing is picked.
  value: string;
  label: string;
  onChange: (date: string) => void;
}) {
  const { i18n } = useTranslation();
  const { palette, isDark } = useAppTheme();
  return (
    <Card style={styles.calendar}>
      {Platform.OS === "web" ? (
        // The date picker has no web version: the browser's own does the job.
        React.createElement("input", {
          type: "date",
          value,
          "aria-label": label,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value),
          style: {
            fontFamily: "system-ui, sans-serif",
            fontSize: 18,
            height: 52,
            width: "100%",
            boxSizing: "border-box",
            border: "none",
            background: "transparent",
            color: palette.onSurface,
            colorScheme: isDark ? "dark" : "light",
          },
        })
      ) : (
        <DateTimePicker
          value={parseIsoDate(value || toIsoDate(new Date()))}
          mode="date"
          display="inline"
          locale={i18n.language}
          themeVariant={isDark ? "dark" : "light"}
          accentColor={palette.kitAction}
          onValueChange={(_event, date) => onChange(toIsoDate(date))}
        />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  calendar: { paddingHorizontal: 10, paddingVertical: 4 },
});
