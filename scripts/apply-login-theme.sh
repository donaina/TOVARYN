#!/usr/bin/env bash
# Set the TOVARYN sign-in theme on an existing realm (issue #174). Keycloak
# imports the realm file on first start only, so a realm that already exists
# keeps its old look. Changes the theme and the heading; nothing else.
#
#   scripts/apply-login-theme.sh [container]      default: tovaryn-keycloak
set -euo pipefail

# The admin credentials stay inside the container: never printed, never stored.
docker exec "${1:-tovaryn-keycloak}" bash -c '
  set -euo pipefail
  test -f /opt/keycloak/themes/tovaryn/login/theme.properties || { echo "theme is not mounted" >&2; exit 1; }
  admin=(--no-config --server "http://localhost:8080${KC_HTTP_RELATIVE_PATH:-}" --realm master
    --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD")
  /opt/keycloak/bin/kcadm.sh update realms/tovaryn "${admin[@]}" -s loginTheme=tovaryn -s displayNameHtml=TOVARYN
  /opt/keycloak/bin/kcadm.sh get realms/tovaryn "${admin[@]}" --fields loginTheme,displayNameHtml
'
