#!/usr/bin/env bash
#
# Generate the private internal TLS material for the reference stack
# (issue #133). Run once on the deployment host from the repository root:
#
#   scripts/gen-internal-tls.sh
#
# Writes into infra/compose/secrets/ (gitignored):
#   INTERNAL_CA.crt        private CA certificate; the API and workers trust it
#                          (NODE_EXTRA_CA_CERTS). Public, so mode 0644.
#   FINERACT_TLS.p12       Fineract's server certificate for host `fineract`,
#                          signed by that CA, as a PKCS12 keystore. Fineract
#                          runs as `nobody`, so the file is 0644 and protected
#                          by FINERACT_TLS_KEYSTORE_PASSWORD from .env.
#
# The CA private key is kept beside them as INTERNAL_CA.key (0600) so the
# certificate can be renewed; it is never mounted into a container.
# The Fineract image's built-in certificate has expired, so without this the
# adapter's TLS verification (correctly) refuses the connection.
set -euo pipefail
cd "$(dirname "$0")/.."
DIR=infra/compose/secrets
ENV_FILE=infra/compose/.env
mkdir -p "$DIR"

password="$(grep -E '^FINERACT_TLS_KEYSTORE_PASSWORD=' "$ENV_FILE" 2>/dev/null | cut -d= -f2- || true)"
if [ -z "$password" ]; then
  echo "ERROR: set FINERACT_TLS_KEYSTORE_PASSWORD in $ENV_FILE first." >&2
  exit 1
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
umask 077

if [ ! -f "$DIR/INTERNAL_CA.key" ]; then
  openssl req -x509 -newkey rsa:3072 -nodes -days 1825 -subj "/CN=TOVARYN internal CA" \
    -keyout "$DIR/INTERNAL_CA.key" -out "$DIR/INTERNAL_CA.crt" 2>/dev/null
fi

openssl req -newkey rsa:2048 -nodes -subj "/CN=fineract" \
  -keyout "$tmp/fineract.key" -out "$tmp/fineract.csr" 2>/dev/null
printf "subjectAltName=DNS:fineract\nextendedKeyUsage=serverAuth\n" > "$tmp/ext"
openssl x509 -req -in "$tmp/fineract.csr" -CA "$DIR/INTERNAL_CA.crt" -CAkey "$DIR/INTERNAL_CA.key" \
  -CAcreateserial -days 397 -extfile "$tmp/ext" -out "$tmp/fineract.crt" 2>/dev/null
openssl pkcs12 -export -name fineract -inkey "$tmp/fineract.key" -in "$tmp/fineract.crt" \
  -passout "pass:$password" -out "$DIR/FINERACT_TLS.p12"

chmod 0644 "$DIR/INTERNAL_CA.crt" "$DIR/FINERACT_TLS.p12"
chmod 0600 "$DIR/INTERNAL_CA.key"
echo "OK: internal CA and Fineract keystore written to $DIR (valid 397 days)."
