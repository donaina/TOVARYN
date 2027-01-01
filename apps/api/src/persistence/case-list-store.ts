// The institution's branches, case types (W5.1) and teams (W5.2), and the checks
// a case makes against them. An operator loads the lists; each may be empty.

import type { Pool } from "pg";

import { hasPermission } from "../auth/authorize.js";
import type { Principal } from "../auth/model.js";
import { CODE_LISTS, type CodeList } from "../domain/case-closing.js";
import type { BranchChoice, CaseListStore, CaseTypeChoice, CodeChoice, TeamChoice } from "../domain/case-lists.js";
import { binder, ownTeams } from "./case-access.js";
import { CaseRuleError, type CaseQueryable } from "./case-support.js";

export function createCaseListStore(pool: Pool): CaseListStore {
  return {
    async caseTypes(tenantId) {
      const { rows } = await pool.query<CaseTypeChoice>(
        `SELECT code, label, kind, restricted, due_hours FROM case_type
          WHERE tenant_id = $1 AND status = 'ACTIVE' ORDER BY label, code`,
        [tenantId]
      );
      return rows;
    },

    async codes(tenantId) {
      const { rows } = await pool.query<CodeChoice & { list: CodeList }>(
        `SELECT list, code, label FROM case_code WHERE tenant_id = $1 AND status = 'ACTIVE' ORDER BY position, label, code`,
        [tenantId]
      );
      const on = (list: CodeList) => rows.filter((row) => row.list === list).map(({ code, label }) => ({ code, label }));
      return Object.fromEntries(CODE_LISTS.map((list) => [list, on(list)])) as Record<CodeList, CodeChoice[]>;
    },

    async branches(principal, tenantId) {
      const all = hasPermission(principal, "case.all_branches");
      const { rows } = await pool.query<BranchChoice>(
        `SELECT code, label, mine FROM (
            SELECT code, label, ($2::boolean OR code = ANY($3::text[])) AS mine
              FROM branch WHERE tenant_id = $1 AND status = 'ACTIVE') b
          WHERE mine OR $4::boolean ORDER BY label, code`,
        [tenantId, all, [...principal.branchIds], hasPermission(principal, "case.assign")]
      );
      return rows;
    },

    async teams(principal, tenantId) {
      const values: unknown[] = [];
      const bind = binder(values);
      const tenant = bind(tenantId);
      const { rows } = await pool.query<TeamChoice>(
        `SELECT t.id, t.label, t.id IN ${ownTeams(principal, tenant, bind)} AS mine
           FROM staff_team t WHERE t.tenant_id = ${tenant} AND t.status = 'ACTIVE' ORDER BY t.label, t.code`,
        values
      );
      return rows;
    }
  };
}

/** What a new case copies from its type. */
export interface TypeSettings {
  kind: "STANDARD" | "COMPLAINT";
  restricted: boolean;
  dueHours: number | null;
  warningHours: number | null;
  pauseAllowed: boolean;
  secondPersonCloses: boolean;
  evidenceRequired: boolean;
  acknowledgementRequired: boolean;
  acknowledgeHours: number | null;
}

/** While the institution keeps no list: no policy, and only the rules every case has. */
const NO_TYPE: TypeSettings = {
  kind: "STANDARD", restricted: false, dueHours: null, warningHours: null, pauseAllowed: false,
  secondPersonCloses: false, evidenceRequired: false, acknowledgementRequired: false, acknowledgeHours: null
};

export async function settingsForType(
  db: CaseQueryable, tenantId: string, code: string
): Promise<TypeSettings> {
  const { rows } = await db.query(
    `SELECT code, kind, restricted, due_hours AS "dueHours", warning_hours AS "warningHours", pause_allowed AS "pauseAllowed",
            second_person_closes AS "secondPersonCloses", evidence_required AS "evidenceRequired",
            acknowledgement_required AS "acknowledgementRequired", acknowledge_hours AS "acknowledgeHours"
       FROM case_type WHERE tenant_id = $1 AND status = 'ACTIVE'`,
    [tenantId]
  );
  const types = rows as (TypeSettings & { code: string })[];
  if (types.length === 0) return NO_TYPE;
  const type = types.find((entry) => entry.code === code);
  if (type === undefined) {
    throw new CaseRuleError({ code: "case_type_unknown", message: "Choose a type from your institution's list." });
  }
  return type;
}

/**
 * The branch something new belongs to: the writer's own, or the one they name. Null
 * while the institution has no branches. `all` reaches every branch on the list.
 */
export async function pickBranch(
  db: CaseQueryable, principal: Principal, tenantId: string, all: boolean, asked: string | null
): Promise<{ branch: string | null } | { refused: "required" | "not_allowed" }> {
  const { rows } = await db.query(`SELECT code, status = 'ACTIVE' AS active FROM branch WHERE tenant_id = $1`, [tenantId]);
  const branches = rows as { code: string; active: boolean }[];
  if (branches.length === 0 && asked === null) return { branch: null };

  const usable = branches.filter((b) => b.active && (all || principal.branchIds.includes(b.code))).map((b) => b.code);
  if (asked !== null ? !usable.includes(asked) : usable.length === 0) return { refused: "not_allowed" };
  if (asked !== null) return { branch: asked };
  return usable.length > 1 ? { refused: "required" } : { branch: usable[0] as string };
}

/** The branch a new case belongs to, or null while the institution has no branches. */
export async function branchForNewCase(
  db: CaseQueryable, principal: Principal, tenantId: string, asked: string | null
): Promise<string | null> {
  const picked = await pickBranch(db, principal, tenantId, hasPermission(principal, "case.all_branches"), asked);
  if ("branch" in picked) return picked.branch;
  if (picked.refused === "required") {
    throw new CaseRuleError({ code: "branch_required", message: "Say which branch this case belongs to." });
  }
  throw new CaseRuleError({
    code: "branch_not_allowed",
    message: asked === null ? "Your profile has no branch, so you cannot open a case." : "You cannot open a case for that branch."
  });
}

export async function isActiveBranch(db: CaseQueryable, tenantId: string, code: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM branch WHERE tenant_id = $1 AND code = $2 AND status = 'ACTIVE' FOR SHARE`,
    [tenantId, code]
  );
  return rows.length > 0;
}

export async function isActiveTeam(db: CaseQueryable, tenantId: string, teamId: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM staff_team WHERE tenant_id = $1 AND id = $2 AND status = 'ACTIVE' FOR SHARE`,
    [tenantId, teamId]
  );
  return rows.length > 0;
}

/** Locked, so that someone being removed from the team cannot take a case from it at the same moment. */
export async function isTeamMember(db: CaseQueryable, tenantId: string, teamId: string, subject: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM staff_team_member m JOIN staff_user u ON u.id = m.staff_user_id
      WHERE m.tenant_id = $1 AND m.team_id = $2 AND u.external_subject = $3 AND m.removed_at IS NULL
        FOR SHARE OF m`,
    [tenantId, teamId, subject]
  );
  return rows.length > 0;
}

/** Where an escalated case of this type goes, or null to leave it where it is. A retired team counts as none. */
export async function escalationTeamFor(db: CaseQueryable, tenantId: string, caseType: string): Promise<string | null> {
  const { rows } = await db.query(
    `SELECT t.id FROM case_type c
       JOIN staff_team t ON t.tenant_id = c.tenant_id AND t.id = c.escalation_team_id
      WHERE c.tenant_id = $1 AND c.code = $2 AND t.status = 'ACTIVE' FOR SHARE OF t`,
    [tenantId, caseType]
  );
  return (rows[0] as { id: string } | undefined)?.id ?? null;
}
