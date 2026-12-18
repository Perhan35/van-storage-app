import { Season } from "../db/database";

export function seasonIconName(season: Season): string | null {
  switch (season) {
    case "summer":
      return "weather-sunny";
    case "winter":
      return "snowflake";
    default:
      return null;
  }
}
