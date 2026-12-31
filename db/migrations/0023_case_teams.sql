-- 0023_case_teams.sql — teams, escalation and list order (ticket W5.2).
--
-- Design: docs/11-Build-Packs/case-management/r1/ (data.md, permissions.md)
--
-- Teams are created empty, because who works together is each institution's
-- decision. An operator loads them. A person who leaves a team gets `removed_at`;
-- rows are never deleted, so it stays known who could see a restricted case.

ALTER TABLE staff_user
    ADD CONSTRAINT staff_user_tenant_id_key UNIQUE (tenant_id, id);

CREATE TABLE staff_team (
    id         uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  uuid           NOT NULL REFERENCES tenant (id),
    code       text           NOT NULL CHECK (code ~ '^[A-Z][A-Z0-9_]{1,63}$'),
    label      text           NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
    status     text           NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RETIRED')),
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    CONSTRAINT staff_team_code_key UNIQUE (tenant_id, code),
    CONSTRAINT staff_team_tenant_id_key UNIQUE (tenant_id, id)
);

CREATE TABLE staff_team_member (
    id            uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     uuid           NOT NULL,
    team_id       uuid           NOT NULL,
    staff_user_id uuid           NOT NULL,
    added_at      timestamptz(3) NOT NULL DEFAULT now(),
    removed_at    timestamptz(3) CHECK (removed_at >= added_at),
    FOREIGN KEY (tenant_id, team_id) REFERENCES staff_team (tenant_id, id),
    FOREIGN KEY (tenant_id, staff_user_id) REFERENCES staff_user (tenant_id, id)
);

-- One current row per person and team. Also serves "which teams am I in".
CREATE UNIQUE INDEX staff_team_member_current_idx
    ON staff_team_member (staff_user_id, team_id) WHERE removed_at IS NULL;

CREATE TRIGGER staff_team_no_delete BEFORE DELETE ON staff_team
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER staff_team_no_truncate BEFORE TRUNCATE ON staff_team
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER staff_team_member_no_delete BEFORE DELETE ON staff_team_member
    FOR EACH ROW EXECUTE FUNCTION document_reject_mutation();
CREATE TRIGGER staff_team_member_no_truncate BEFORE TRUNCATE ON staff_team_member
    FOR EACH STATEMENT EXECUTE FUNCTION document_reject_mutation();

-- Where an escalated case of this type goes. Empty: it stays where it is.
ALTER TABLE case_type
    ADD COLUMN escalation_team_id uuid,
    ADD CONSTRAINT case_type_escalation_team_fk
        FOREIGN KEY (tenant_id, escalation_team_id) REFERENCES staff_team (tenant_id, id);

ALTER TABLE case_record
    ADD COLUMN team_id      uuid,
    ADD COLUMN escalated_at timestamptz(3),
    ADD CONSTRAINT case_record_team_fk FOREIGN KEY (tenant_id, team_id) REFERENCES staff_team (tenant_id, id);

-- The case list, newest first.
CREATE INDEX case_record_recent_idx
    ON case_record (tenant_id, opened_at DESC, id DESC);
-- A team's list.
CREATE INDEX case_record_team_idx
    ON case_record (tenant_id, team_id, status, opened_at DESC, id DESC) WHERE team_id IS NOT NULL;
-- Deadline order and late cases. Those without a deadline come last. The list
-- query repeats this expression and condition exactly (case-store.ts).
CREATE INDEX case_record_deadline_idx
    ON case_record (tenant_id, (coalesce(sla_due_at, 'infinity'::timestamptz)), id)
 WHERE status NOT IN ('RESOLVED', 'CLOSED');
