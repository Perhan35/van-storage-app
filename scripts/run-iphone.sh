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
SCHEME="$(basename "$WORKSPACE" .xcworkspace)"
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

# Identifiants des iPhone jumelés avec ce Mac, un par ligne (simulateurs exclus).
iphone_ids() {
  local json
  json="$(mktemp)"
  xcrun devicectl list devices --json-output "$json" >/dev/null 2>&1 || true
  jq -r '.result.devices[]?.hardwareProperties
    | select(.deviceType == "iPhone" and .reality == "physical") | .udid' "$json" 2>/dev/null || true
  rm -f "$json"
}

# Affiche la commande à lancer pour corriger l'échec, selon l'erreur du journal.
print_fix() {
  local ids id
  echo
  if grep -qiE "No Accounts?[: ]|session has expired|Unable to log in|No account for team" "$LOG"; then
    echo "==> Xcode n'est plus connecté à ton compte Apple. Ouvre le projet :"
    echo
    echo "    open \"$ROOT/$WORKSPACE\""
    echo
    echo "    Reconnecte-toi dans Xcode > Settings > Apple Accounts, puis relance ta commande."
  elif grep -q "errSecInternalComponent" "$LOG"; then
    echo "==> Le trousseau du Mac est verrouillé. Déverrouille-le, puis relance ta commande :"
    echo
    echo "    security unlock-keychain ~/Library/Keychains/login.keychain-db"
  else
    ids="$(iphone_ids)"
    id="ID_DE_TON_IPHONE"
    if [ -n "$ids" ] && [ "$(wc -l <<<"$ids")" -eq 1 ]; then id="$ids"; fi
    echo "==> Branche et déverrouille l'iPhone, lance cette commande, puis relance la tienne :"
    echo
    echo "    cd \"$ROOT\" && xcodebuild -workspace \"$WORKSPACE\" -scheme \"$SCHEME\" -configuration $CONFIGURATION -destination id=$id -allowProvisioningUpdates -allowProvisioningDeviceRegistration build"
    if [ "$id" = "ID_DE_TON_IPHONE" ]; then
      echo
      echo "    Pour trouver l'identifiant (UDID) : xcrun devicectl list devices"
    fi
  fi
  echo
  echo "    Journal complet : $ROOT/$LOG"
}

# Sans projet natif ou sans équipe, Expo configure lui-même la signature.
if [ -n "$WORKSPACE" ] \
  && grep -q "DEVELOPMENT_TEAM = " ios/*.xcodeproj/project.pbxproj \
  && ! has_valid_profile; then
  echo "==> Profil de signature absent ou expiré : renouvellement (quelques minutes)…"
  mkdir -p .expo
  if ! xcodebuild \
    -workspace "$WORKSPACE" \
    -scheme "$SCHEME" \
    -configuration "$CONFIGURATION" \
    -destination 'generic/platform=iOS' \
    -allowProvisioningUpdates \
    -allowProvisioningDeviceRegistration \
    COCOAPODS_PARALLEL_CODE_SIGN=true \
    COMPILER_INDEX_STORE_ENABLE=NO \
    build >"$LOG" 2>&1; then
    grep -E "error:" "$LOG" >&2 || tail -20 "$LOG" >&2
    echo "==> Échec du renouvellement du profil." >&2
    print_fix >&2
    exit 1
  fi
  if ! has_valid_profile; then
    echo "==> Aucun profil valide après le renouvellement." >&2
    print_fix >&2
    exit 1
  fi
fi

exec npx expo run:ios --device --configuration "$CONFIGURATION" "$@"
