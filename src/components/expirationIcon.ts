import { ExpirationStatus } from "../utils/expiration";
import { Palette } from "../theme/palette";

// A shape per status: red and orange alone are easy to mix up.
export function expirationIconName(status: ExpirationStatus): string {
  if (status === "expired") return "calendar-alert";
  if (status === "soon") return "calendar-clock";
  return "calendar";
}

export function expirationIconColor(status: ExpirationStatus, palette: Palette): string {
  if (status === "expired") return palette.danger;
  if (status === "soon") return palette.expiringSoon;
  return palette.onSurfaceVariant;
}
