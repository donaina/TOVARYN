# Case lists: branches, teams, codes and types

Cases step 5 (issue #213). There is no screen for these lists; an operator loads them with
SQL. TOVARYN ships none of them. Until some are loaded, cases work as they did before.

**Status:** the made-up set was loaded on the synthetic server on 2027-01-01 (release
`f77b83f`). A second run changed nothing. **That server must not go back to an earlier
release.** No real institution's lists exist anywhere. Results: [VPS deployment](vps-deploy.md#cases-2027-01-01-release-f77b83f).

## Load the made-up set (synthetic server only)

Needs the owner's go-ahead, migrations up to 0025 and a [backup](backup-restore.md) first.

```bash
scripts/seed-synthetic-identities.sh
scripts/seed-synthetic-case-lists.sh
```

It gives the three synthetic staff their branches, then loads two branches, two teams, the
four complaint lists and five case types. Every period in it is invented.

| Person | Branches | Teams |
|---|---|---|
| `synthetic.maker` | `north` | Complaints |
| `synthetic.checker` | every branch (`staff.all_branches`) | Complaints, Investigations |
| `synthetic.compliance` | `north`, `south` | Investigations |

Then check it with `scripts/ci/auth-smoke.sh` and `scripts/ci/journeys-smoke.mjs`. They
open `ACCOUNT_QUERY` cases: once any type is loaded, a code not on the list is refused.

## Before you load anything: what cannot be undone

- **Put branches on staff profiles first.** As soon as one branch exists, someone with no
  branch on their profile sees no case.
- **Cases opened before the first branch have none.** Only someone with every branch sees
  them, and can give each one a branch from its page ("Give it a branch").
- **Do not go back to an earlier release** once a branch, a restricted case, a type that
  allows pausing, or a complaint exists. The earlier release does not know about them and
  would show hidden cases, or close what should not close. Fix forward.
- Nothing here is ever deleted; the database refuses. Retire it instead.
- A code cannot be renamed, though its label can change. Cases keep the code.

Order: profiles, branches, teams, team members, codes, types. A complaint type needs at
least one code in use on each of the four lists.

## Add, change or retire

Run inside one transaction, and read the row back before `COMMIT`:

```bash
docker exec -it tovaryn-db-tovaryn psql -U tovaryn -d tovaryn
```

```sql
-- A branch. Its code must equal the value on staff profiles, letter for letter.
INSERT INTO branch (tenant_id, code, label) VALUES ('<tenant>', 'west', 'West End');

-- A team, and someone in it.
INSERT INTO staff_team (tenant_id, code, label) VALUES ('<tenant>', 'CARDS', 'Cards');
INSERT INTO staff_team_member (tenant_id, team_id, staff_user_id)
SELECT t.tenant_id, t.id, s.id FROM staff_team t JOIN staff_user s USING (tenant_id)
 WHERE t.tenant_id = '<tenant>' AND t.code = 'CARDS' AND s.external_subject = '<sign-in id>';

-- Take someone out of a team. Keep the row: it says when they were in it.
UPDATE staff_team_member SET removed_at = now()
 WHERE tenant_id = '<tenant>' AND removed_at IS NULL
   AND staff_user_id = (SELECT id FROM staff_user WHERE tenant_id = '<tenant>' AND external_subject = '<sign-in id>')
   AND team_id = (SELECT id FROM staff_team WHERE tenant_id = '<tenant>' AND code = 'CARDS');

-- A choice on a complaint form.
INSERT INTO case_code (tenant_id, list, code, label, position) VALUES ('<tenant>', 'CHANNEL', 'WEB_FORM', 'Web form', 5);

-- A case type. Say every setting: what is left out is the strict choice (restricted, second person).
INSERT INTO case_type (tenant_id, code, label, kind, restricted, due_hours, warning_hours, pause_allowed, second_person_closes, evidence_required)
VALUES ('<tenant>', 'LOST_CARD', 'Lost card', 'STANDARD', false, 24, 4, false, false, false);

-- Retire: no new case can use it; open cases carry on. The same for branch, staff_team and case_code.
UPDATE case_type SET status = 'RETIRED' WHERE tenant_id = '<tenant>' AND code = 'LOST_CARD';
```

- A change to a type applies to cases opened afterwards. Each case keeps the rules it opened with.
- Before retiring a branch or team, move its open cases from their pages. They are not moved for you.
- Retire complaint types before the last code of a list; otherwise the database refuses.
- Retiring every case type brings back the built-in codes. Retire a branch and it still
  limits who sees its cases.

## What a person can see

Branches are on the person's sign-in profile in Keycloak (`branch_ids`), which only an
administrator can change. A change works once their sign-in renews, within 5 minutes.

```bash
docker exec -it tovaryn-keycloak bash
```

```bash
# Inside the container. It asks for the administrator's password; do not put it on the command line.
/opt/keycloak/bin/kcadm.sh config credentials --config /tmp/kc --server http://localhost:8080/auth --realm master --user tovaryn-admin
/opt/keycloak/bin/kcadm.sh get users --config /tmp/kc -r tovaryn -q username=<name> --fields id,username,attributes
# The whole list each time: this replaces it.
/opt/keycloak/bin/kcadm.sh update users/<id> --config /tmp/kc -r tovaryn -s 'attributes.branch_ids=["north","west"]'
# Every branch, now and later. Use instead of a list, and sparingly.
/opt/keycloak/bin/kcadm.sh add-roles --config /tmp/kc -r tovaryn --uusername <name> --rolename staff.all_branches
rm /tmp/kc
```

A realm imported before 2026-12-31 has no `staff.all_branches` role. The made-up set adds
it; anywhere else create it first, with `create roles -s name=staff.all_branches`.

`branch_ids` is also read by requests. There, no branch means every branch, so giving a
person their first branch narrows the requests they see.

## Someone leaves

1. Disable them in Keycloak. They are out within 5 minutes.
2. Take them out of their teams (above).
3. Their open cases stay with them. A manager finds these in the cases list and gives them
   to someone else. Their tasks can be finished by anyone who works on the case.

Their name stays on what they did.

## A restricted case was seen by the wrong person

1. Stop more of it: give the case to the right person or team, take the wrong person out of
   the team, or correct their role.
2. Find out who opened it. Every opening of a restricted case is in the audit trail as
   "Opened a restricted case, or tried to", with the time and the person: on the case page,
   "Reference numbers", then "See its audit trail" (needs `audit.view`).
3. Tell whoever is responsible for data protection. TOVARYN does not decide whether it must be reported.
4. Do not edit or remove the case, its comments or the audit trail.

If a case should have been restricted but its type was not, there is no switch for one
case. Change the type for later cases, and tell the owner about this one.
