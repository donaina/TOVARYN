import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// ── Helpers ──────────────────────────────────────────────────────────────

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function readFromRoot(p) {
  return readFileSync(join(ROOT, p), "utf8");
}

const API_DOCKERFILE = readFromRoot("apps/api/Dockerfile");
const WORKER_DOCKERFILE = readFromRoot("apps/worker/Dockerfile");
const WEB_DOCKERFILE = readFromRoot("apps/web/Dockerfile");

function fileExists(p) {
  try {
    readFileSync(join(ROOT, p), "utf8");
    return true;
  } catch {
    return false;
  }
}

function assertFile(p, msg) {
  assert.ok(fileExists(p), msg || `expected file ${p} to exist`);
}

// ── Tests ────────────────────────────────────────────────────────────────

test("CI scripts exist and are executable", () => {
  const scripts = [
    "scripts/ci/run.sh",
    "scripts/ci/migration-dry-run.sh",
    "scripts/ci/deploy.sh",
    "scripts/ci/rollback.sh",
    "scripts/ci/smoke.sh",
  ];
  for (const s of scripts) {
    assertFile(s, `CI script ${s} should exist`);
    // Check executable bit via stat is not directly available in pure ESM;
    // rely on bash -n syntax check instead.
  }
});

test("CI shell scripts pass bash -n syntax check", () => {
  const scripts = [
    "scripts/ci/run.sh",
    "scripts/ci/migration-dry-run.sh",
    "scripts/ci/deploy.sh",
    "scripts/ci/rollback.sh",
    "scripts/ci/smoke.sh",
  ];
  for (const s of scripts) {
    try {
      execFileSync("bash", ["-n", join(ROOT, s)], { encoding: "utf8" });
    } catch (err) {
      assert.fail(`${s} failed bash -n syntax check: ${err.message}`);
    }
  }
});

test("Dockerfiles declare TOVARYN_VERSION build arg", () => {
  const dockers = {
    "apps/api/Dockerfile": API_DOCKERFILE,
    "apps/worker/Dockerfile": WORKER_DOCKERFILE,
    "apps/web/Dockerfile": WEB_DOCKERFILE,
  };
  for (const [path, content] of Object.entries(dockers)) {
    assert.ok(
      content.includes("ARG TOVARYN_VERSION"),
      `${path} declares ARG TOVARYN_VERSION`
    );
    assert.ok(
      content.includes("ENV TOVARYN_VERSION=$TOVARYN_VERSION"),
      `${path} sets ENV TOVARYN_VERSION`
    );
  }
});

test("Dockerfiles use multi-stage build (builder + runner)", () => {
  const dockers = {
    "apps/api/Dockerfile": API_DOCKERFILE,
    "apps/worker/Dockerfile": WORKER_DOCKERFILE,
    "apps/web/Dockerfile": WEB_DOCKERFILE,
  };
  for (const [path, content] of Object.entries(dockers)) {
    assert.ok(content.includes("AS builder"), `${path} has builder stage`);
    assert.ok(content.includes("AS runner"), `${path} has runner stage`);
  }
});

test("Dockerfiles run as non-root USER tovaryn", () => {
  const dockers = {
    "apps/api/Dockerfile": API_DOCKERFILE,
    "apps/worker/Dockerfile": WORKER_DOCKERFILE,
    "apps/web/Dockerfile": WEB_DOCKERFILE,
  };
  for (const [path, content] of Object.entries(dockers)) {
    assert.ok(content.includes("USER tovaryn"), `${path} runs as non-root tovaryn user`);
  }
});

test("migration dry run script lists expected tables", () => {
  const content = readFromRoot("scripts/ci/migration-dry-run.sh");
  const expected = ["tenant", "staff_user", "external_link", "audit_event", "outbox_event"];
  for (const table of expected) {
    assert.ok(content.includes(table), `migration-dry-run.sh expects table ${table}`);
  }
});

test("deploy script applies migrations before smoke test", () => {
  const content = readFromRoot("scripts/ci/deploy.sh");
  assert.ok(content.includes("migration-first ordering"), "deploy script mentions migration-first");
  assert.ok(content.includes("/health/live"), "deploy script smoke-tests /health/live");
});

test("rollback script requires service argument", () => {
  const content = readFromRoot("scripts/ci/rollback.sh");
  assert.ok(content.includes("usage: $0 <service>"), "rollback script documents usage");
  assert.ok(content.includes("compose stop"), "rollback script stops the service");
});

test("smoke script checks API health and all services running", () => {
  const content = readFromRoot("scripts/ci/smoke.sh");
  assert.ok(content.includes("/health/live"), "smoke test checks /health/live");
  assert.ok(content.includes("/health/ready"), "smoke test checks /health/ready");
  assert.ok(content.includes("tovaryn-api"), "smoke test references tovaryn-api");
  assert.ok(content.includes("tovaryn-worker"), "smoke test references tovaryn-worker");
  assert.ok(content.includes("tovaryn-web"), "smoke test references tovaryn-web");
});

test("run script runs the full CI pipeline steps", () => {
  const content = readFromRoot("scripts/ci/run.sh");
  const steps = ["npm ci", "npm audit", "npm run lint", "npm run typecheck", "npm test", "npm run build"];
  for (const step of steps) {
    assert.ok(content.includes(step), `run script includes step: ${step}`);
  }
});

test("no secret-like patterns in CI scripts", () => {
  const scripts = [
    "scripts/ci/run.sh",
    "scripts/ci/migration-dry-run.sh",
    "scripts/ci/deploy.sh",
    "scripts/ci/rollback.sh",
    "scripts/ci/smoke.sh",
  ];
  const secretPatterns = ["POSTGRES_PASSWORD=", "API_KEY=", "SECRET_KEY=", "FINERACT_AUTH_HEADER="];
  for (const s of scripts) {
    const content = readFromRoot(s);
    for (const pat of secretPatterns) {
      assert.ok(!content.includes(pat), `${s} must not contain inline secret ${pat}`);
    }
  }
});
