#!/usr/bin/env bash
#
# Lance l'app sur un iPhone branché, en renouvelant d'abord le profil de
# signature s'il est absent ou expiré.
#
# Avec un Apple ID gratuit, ce profil ne dure que 7 jours. `expo run:ios` ne
# demande à Xcode de le renouveler que lorsqu'aucune équipe n'est encore
# configurée dans le projet ; ensuite, le build échoue avec
# « No profiles for '…' were found ».
#
# Usage : ./scripts/run-iphone.sh [Debug|Release] [options de expo run:ios]
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

CONFIGURATION="${1:-Debug}"
[ $# -gt 0 ] && shift

BUNDLE_ID="$(plutil -extract expo.ios.bundleIdentifier raw -o - app.json)"
WORKSPACE="$(ls -d ios/*.xcworkspace 2>/dev/null | head -1 || true)"
LOG=".expo/renew-signing.log"

# Vrai si un profil non expiré existe pour cette app.
has_valid_profile() {
  local now dir file plist app_id expires
  now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  for dir in "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles" \
             "$HOME/Library/MobileDevice/Provisioning Profiles"; do
    for file in "$dir"/*.mobileprovision; do
      [ -f "$file" ] || continue
      plist="$(security cms -D -i "$file" 2>/dev/null)" || continue
      app_id="$(plutil -extract Entitlements.application-identifier raw -o - - <<<"$plist")" || continue
      expires="$(plutil -extract ExpirationDate raw -o - - <<<"$plist")" || continue
      # Dates ISO en UTC : l'ordre alphabétique est l'ordre chronologique.
      if [[ "$app_id" == *".$BUNDLE_ID" && "$expires" > "$now" ]]; then
        echo "==> Profil de signature valide jusqu'au $expires"
        return 0
      fi
    done
  done
  return 1
}

# Sans projet natif ou sans équipe, Expo configure lui-même la signature.
if [ -n "$WORKSPACE" ] \
  && grep -q "DEVELOPMENT_TEAM = " ios/*.xcodeproj/project.pbxproj \
  && ! has_valid_profile; then
  echo "==> Profil de signature absent ou expiré : renouvellement (quelques minutes)…"
  mkdir -p .expo
  if ! xcodebuild \
    -workspace "$WORKSPACE" \
    -scheme "$(basename "$WORKSPACE" .xcworkspace)" \
    -configuration "$CONFIGURATION" \
    -destination 'generic/platform=iOS' \
    -allowProvisioningUpdates \
    -allowProvisioningDeviceRegistration \
    COCOAPODS_PARALLEL_CODE_SIGN=true \
    COMPILER_INDEX_STORE_ENABLE=NO \
    build >"$LOG" 2>&1; then
    grep -E "error:" "$LOG" >&2 || tail -20 "$LOG" >&2
    echo "==> Échec du renouvellement. Journal complet : $LOG" >&2
    exit 1
  fi
  has_valid_profile || { echo "==> Aucun profil valide après le renouvellement. Journal : $LOG" >&2; exit 1; }
fi

exec npx expo run:ios --device --configuration "$CONFIGURATION" "$@"
