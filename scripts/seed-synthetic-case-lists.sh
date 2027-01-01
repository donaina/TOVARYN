#!/usr/bin/env bash
#
# Load a made-up set of branches, teams, complaint lists and case types for the
# synthetic tenant, and give its three staff their branches (W5.5, issue #213).
# A second run changes nothing. Something retired, or a person taken out of a team,
# stays that way.
#
# Branches go on staff profiles first. Once a branch exists, someone with none on
# their profile sees no case at all. If this stops half way, run it again.
#
# The product ships no types, branches, teams or periods. These are examples, not
# advice: every period below is invented. See ops/runbooks/case-lists.md.
#
# SYNTHETIC ONLY. Never run against a database holding institution data.
#
#   scripts/seed-synthetic-identities.sh && scripts/seed-synthetic-case-lists.sh
set -euo pipefail

KEYCLOAK="${TOVARYN_KEYCLOAK_CONTAINER:-tovaryn-keycloak}"
DB="${TOVARYN_DB_CONTAINER:-tovaryn-db-tovaryn}"
psql_in() { docker exec -i "$DB" psql -U tovaryn -d tovaryn -v ON_ERROR_STOP=1 -qAt "$@"; }

# Before anything changes: is this the synthetic tenant, with the staff and tables needed?
ready="$(psql_in <<'SQL'
SELECT CASE
  WHEN to_regclass('case_code') IS NULL THEN 'apply the database migrations first (0025 is missing)'
  WHEN NOT EXISTS (SELECT 1 FROM tenant WHERE id = '11111111-1111-1111-1111-111111111111' AND code = 'synthetic-reference')
    THEN 'the synthetic tenant is not in this database; run seed-synthetic-identities.sh, and only on a synthetic server'
  WHEN (SELECT count(*) FROM staff_user WHERE tenant_id = '11111111-1111-1111-1111-111111111111'
          AND external_subject LIKE '5a0b0000-0000-4000-8000-00000000000_') < 3 THEN 'run seed-synthetic-identities.sh first'
  ELSE 'ready' END;
SQL
)"
[ "$ready" = ready ] || { echo "ERROR: $ready." >&2; exit 1; }

echo "1/2 staff profiles"
# The admin credentials stay inside the container: never printed. The sign-in they
# give is kept in a private file there and removed at the end.
docker exec -i "$KEYCLOAK" bash -s <<'IN'
set -euo pipefail
umask 077
config="$(mktemp)"
trap 'rm -f "$config"' EXIT
kc() { /opt/keycloak/bin/kcadm.sh "$@" --config "$config"; }
kc config credentials --server "http://localhost:8080${KC_HTTP_RELATIVE_PATH:-}" --realm master \
  --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD" 2>/dev/null \
  || { echo "ERROR: could not sign in to Keycloak as its administrator" >&2; exit 1; }

# Only for someone with none yet, so a later change by an operator is kept.
branches() {
  local user
  user="$(kc get "users/$1" -r tovaryn --fields 'username,attributes(*)' | tr -d ' \n')"
  case "$user" in *\"$2\"*) ;; *) echo "ERROR: $2 is not the person expected at that id" >&2; exit 1 ;; esac
  case "$user" in
    *'"branch_ids":["'*) echo "  $2: already has branches" ;;
    *) kc update "users/$1" -r tovaryn -s "attributes.branch_ids=$3"; echo "  $2: $3" ;;
  esac
}
branches 5a0b0000-0000-4000-8000-000000000001 synthetic.maker '["north"]'
branches 5a0b0000-0000-4000-8000-000000000003 synthetic.compliance '["north","south"]'

# A realm imported before this role existed does not have it.
role=staff.all_branches
if ! kc get roles -r tovaryn --fields name | grep -q "\"$role\""; then
  kc create roles -r tovaryn -s "name=$role" -s 'description=PROVISIONAL. Given beside another role: cases in every branch. Adds no action.' 2>/dev/null
  echo "  $role: added to the realm"
fi
if kc get users/5a0b0000-0000-4000-8000-000000000002/role-mappings/realm -r tovaryn --fields name | grep -q "\"$role\""; then
  echo "  synthetic.checker: already has every branch"
else
  kc add-roles -r tovaryn --uusername synthetic.checker --rolename "$role"
  echo "  synthetic.checker: every branch"
fi
IN

echo "2/2 lists"
# Complaint types need their four lists first.
psql_in <<'SQL'
\set tenant '''11111111-1111-1111-1111-111111111111'''
BEGIN;
INSERT INTO branch (tenant_id, code, label) VALUES
  (:tenant, 'north', 'North Street'),
  (:tenant, 'south', 'South Square')
ON CONFLICT DO NOTHING;

INSERT INTO staff_team (tenant_id, code, label) VALUES
  (:tenant, 'COMPLAINTS', 'Complaints'),
  (:tenant, 'INVESTIGATIONS', 'Investigations')
ON CONFLICT DO NOTHING;

INSERT INTO staff_team_member (tenant_id, team_id, staff_user_id)
SELECT t.tenant_id, t.id, s.id
  FROM (VALUES ('COMPLAINTS', '5a0b0000-0000-4000-8000-000000000001'),
               ('COMPLAINTS', '5a0b0000-0000-4000-8000-000000000002'),
               ('INVESTIGATIONS', '5a0b0000-0000-4000-8000-000000000002'),
               ('INVESTIGATIONS', '5a0b0000-0000-4000-8000-000000000003')) AS m (team, subject)
  JOIN staff_team t ON t.tenant_id = :tenant AND t.code = m.team
  JOIN staff_user s ON s.tenant_id = :tenant AND s.external_subject = m.subject
 -- Also true of someone who was taken out.
 WHERE NOT EXISTS (SELECT 1 FROM staff_team_member x WHERE x.team_id = t.id AND x.staff_user_id = s.id);

INSERT INTO case_code (tenant_id, list, code, label, position) VALUES
  (:tenant, 'COMPLAINT_CATEGORY', 'FEES', 'Fees and charges', 1),
  (:tenant, 'COMPLAINT_CATEGORY', 'SERVICE', 'How we treated them', 2),
  (:tenant, 'COMPLAINT_CATEGORY', 'DELAY', 'A delay', 3),
  (:tenant, 'COMPLAINT_CATEGORY', 'MISTAKE', 'A mistake on the account', 4),
  (:tenant, 'COMPLAINT_CATEGORY', 'OTHER', 'Something else', 5),
  (:tenant, 'CHANNEL', 'BRANCH', 'In a branch', 1),
  (:tenant, 'CHANNEL', 'PHONE', 'By phone', 2),
  (:tenant, 'CHANNEL', 'EMAIL', 'By email', 3),
  (:tenant, 'CHANNEL', 'LETTER', 'By letter', 4),
  (:tenant, 'RESOLUTION_CATEGORY', 'UPHELD', 'We agreed with the customer', 1),
  (:tenant, 'RESOLUTION_CATEGORY', 'PARTLY_UPHELD', 'We agreed in part', 2),
  (:tenant, 'RESOLUTION_CATEGORY', 'NOT_UPHELD', 'We did not agree', 3),
  (:tenant, 'RESOLUTION_CATEGORY', 'WITHDRAWN', 'The customer withdrew it', 4),
  (:tenant, 'CONTACT_METHOD', 'PHONE', 'By phone', 1),
  (:tenant, 'CONTACT_METHOD', 'IN_PERSON', 'In person', 2),
  (:tenant, 'CONTACT_METHOD', 'EMAIL', 'By email', 3),
  (:tenant, 'CONTACT_METHOD', 'LETTER', 'By letter', 4)
ON CONFLICT DO NOTHING;

-- ACCOUNT_QUERY stays plain: the smoke checks and the load probe open it.
INSERT INTO case_type (tenant_id, code, label, kind, restricted, due_hours, warning_hours, pause_allowed,
                       second_person_closes, evidence_required, acknowledgement_required, acknowledge_hours, escalation_team_id)
SELECT :tenant, v.code, v.label, v.kind, v.restricted, v.due, v.warning, v.pause, v.second, v.evidence, v.ack, v.ack_hours, t.id
  FROM (VALUES
    ('ACCOUNT_QUERY',      'Question about an account', 'STANDARD',  false, NULL::int, NULL::int, false, false, false, false, NULL::int, NULL),
    ('CARD_ISSUE',         'Problem with a card',       'STANDARD',  false, 72,  12, true,  false, false, false, NULL, NULL),
    ('FEE_DISPUTE',        'Disputed fee',              'STANDARD',  false, 120, 24, true,  true,  true,  false, NULL, 'COMPLAINTS'),
    ('CUSTOMER_COMPLAINT', 'Customer complaint',        'COMPLAINT', false, 240, 48, true,  true,  false, true,  48,   'COMPLAINTS'),
    ('SUSPECTED_FRAUD',    'Suspected fraud',           'STANDARD',  true,  24,  4,  false, true,  true,  false, NULL, 'INVESTIGATIONS')
  ) AS v (code, label, kind, restricted, due, warning, pause, second, evidence, ack, ack_hours, team)
  LEFT JOIN staff_team t ON t.tenant_id = :tenant AND t.code = v.team
ON CONFLICT DO NOTHING;
COMMIT;

SELECT '  ' || (SELECT count(*) FROM branch WHERE tenant_id = :tenant AND status = 'ACTIVE') || ' branches, '
  || (SELECT count(*) FROM staff_team WHERE tenant_id = :tenant AND status = 'ACTIVE') || ' teams, '
  || (SELECT count(*) FROM case_type WHERE tenant_id = :tenant AND status = 'ACTIVE') || ' case types in use';
SQL
echo "OK: made-up case lists loaded. Staff who are signed in get their branches within 5 minutes."
