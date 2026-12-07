import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../");

function readFromRoot(p) {
  return readFileSync(resolve(ROOT, p), "utf8");
}

const COMPOSE = readFromRoot("infra/compose/docker-compose.yml");
const CADDYFILE = readFromRoot("infra/compose/Caddyfile");
const API_DOCKERFILE = readFromRoot("apps/api/Dockerfile");
const WORKER_DOCKERFILE = readFromRoot("apps/worker/Dockerfile");
const WEB_DOCKERFILE = readFromRoot("apps/web/Dockerfile");

// ── Helper: extract a service block from docker-compose.yml ──

function serviceBlock(content, serviceName) {
  const lines = content.split("\n");
  const result = [];
  let inService = false;
  let indentBase = null;
  for (const line of lines) {
    if (line.startsWith(`  ${serviceName}:`)) {
      inService = true;
      indentBase = line.length - line.trimStart().length;
      continue;
    }
    if (inService) {
      if (line.trim() === "") { result.push(line); continue; }
      const indent = line.length - line.trimStart().length;
      if (indent <= indentBase && line.trim() !== "") break;
      result.push(line);
    }
  }
  return result.join("\n");
}

test("docker-compose.yml defines all required services", () => {
  const required = [
    "caddy", "db-tovaryn", "db-keycloak", "db-fineract",
    "keycloak", "fineract", "tovaryn-api", "tovaryn-worker", "tovaryn-web"
  ];
  for (const svc of required) {
    assert.ok(COMPOSE.includes(`  ${svc}:`), `compose defines service ${svc}`);
  }
});

test("docker-compose.yml defines four isolated networks", () => {
  const required = ["tovaryn_public", "tovaryn_app", "tovaryn_data", "tovaryn_integration"];
  for (const net of required) {
    assert.ok(COMPOSE.includes(`  ${net}:`), `compose defines network ${net}`);
  }
  assert.ok(COMPOSE.includes("internal: true"), "at least one network is internal");
});

test("only caddy publishes host ports (80/443 on loopback)", () => {
  const caddyBlock = serviceBlock(COMPOSE, "caddy");
  assert.ok(caddyBlock.includes('- "127.0.0.1:80:80"'), "caddy publishes 80 on loopback");
  assert.ok(caddyBlock.includes('- "127.0.0.1:443:443"'), "caddy publishes 443 on loopback");

  const internalServices = ["db-tovaryn", "db-keycloak", "db-fineract", "keycloak", "fineract", "tovaryn-api", "tovaryn-worker", "tovaryn-web"];
  for (const svc of internalServices) {
    const block = serviceBlock(COMPOSE, svc);
    const portMappingLines = block.split("\n").filter(l => l.trimStart().startsWith("- \""));
    assert.ok(portMappingLines.length === 0,
      `${svc} must not publish host ports (found: ${portMappingLines.join(", ")})`);
  }
});

test("caddyfile terminates TLS with private certs and exposes no admin publicly", () => {
  assert.ok(CADDYFILE.includes("/etc/caddy/certs/tls.crt"), "Caddyfile references TLS cert path");
  assert.ok(CADDYFILE.includes("/etc/caddy/certs/tls.key"), "Caddyfile references TLS key path");
  assert.ok(CADDYFILE.includes("admin localhost:2019"), "Caddy admin bound to localhost only");
  assert.ok(!CADDYFILE.includes("8443"), "Caddyfile does not expose Fineract HTTPS port");
  assert.ok(!CADDYFILE.includes("5432"), "Caddyfile does not expose PostgreSQL port");
  assert.ok(!CADDYFILE.includes("/admin"), "Caddyfile does not expose Keycloak admin path");
});

test("api Dockerfile uses non-root user and no baked secrets", () => {
  assert.ok(API_DOCKERFILE.includes("addgroup -S tovaryn"), "API Dockerfile creates tovaryn group");
  assert.ok(API_DOCKERFILE.includes("adduser -S tovaryn -G tovaryn"), "API Dockerfile creates tovaryn user");
  assert.ok(API_DOCKERFILE.includes("USER tovaryn"), "API Dockerfile runs as non-root");
  assert.ok(API_DOCKERFILE.includes("ENV PORT=4311"), "API Dockerfile sets PORT");
  assert.ok(!API_DOCKERFILE.includes("POSTGRES_PASSWORD"), "API Dockerfile does not bake DB password");
  assert.ok(!API_DOCKERFILE.includes("FINERACT_AUTH_HEADER="), "API Dockerfile does not bake auth header");
});

test("worker Dockerfile uses non-root user and no baked secrets", () => {
  assert.ok(WORKER_DOCKERFILE.includes("addgroup -S tovaryn"), "Worker Dockerfile creates tovaryn group");
  assert.ok(WORKER_DOCKERFILE.includes("adduser -S tovaryn -G tovaryn"), "Worker Dockerfile creates tovaryn user");
  assert.ok(WORKER_DOCKERFILE.includes("USER tovaryn"), "Worker Dockerfile runs as non-root");
  assert.ok(!WORKER_DOCKERFILE.includes("POSTGRES_PASSWORD"), "Worker Dockerfile does not bake DB password");
});

test("web Dockerfile uses non-root user and standalone output", () => {
  assert.ok(WEB_DOCKERFILE.includes("addgroup -S tovaryn"), "Web Dockerfile creates tovaryn group");
  assert.ok(WEB_DOCKERFILE.includes("USER tovaryn"), "Web Dockerfile runs as non-root");
  assert.ok(WEB_DOCKERFILE.includes("next build"), "Web Dockerfile builds Next.js");
  assert.ok(WEB_DOCKERFILE.includes(".next/standalone"), "Web Dockerfile uses standalone output");
});

test("docker-compose.yml enforces controlled startup order", () => {
  const apiBlock = serviceBlock(COMPOSE, "tovaryn-api");
  assert.ok(apiBlock.includes("db-tovaryn"), "API depends on db-tovaryn");
  assert.ok(apiBlock.includes("fineract"), "API depends on fineract");

  const workerBlock = serviceBlock(COMPOSE, "tovaryn-worker");
  assert.ok(workerBlock.includes("tovaryn-api"), "worker depends on tovaryn-api");
  assert.ok(workerBlock.includes("db-tovaryn"), "worker depends on db-tovaryn");

  const keycloakBlock = serviceBlock(COMPOSE, "keycloak");
  assert.ok(keycloakBlock.includes("db-keycloak"), "Keycloak depends on db-keycloak");

  const fineractBlock = serviceBlock(COMPOSE, "fineract");
  assert.ok(fineractBlock.includes("db-fineract"), "Fineract depends on db-fineract");
});

test("all services have healthchecks", () => {
  const services = ["caddy", "db-tovaryn", "db-keycloak", "db-fineract", "keycloak", "fineract", "tovaryn-api", "tovaryn-worker", "tovaryn-web"];
  for (const svc of services) {
    const block = serviceBlock(COMPOSE, svc);
    assert.ok(block.includes("healthcheck:"), `${svc} has a healthcheck`);
  }
});

test("secrets are declared file-based and not inline", () => {
  const requiredSecrets = ["DB_PASSWORD", "KEYCLOAK_DB_PASSWORD", "KEYCLOAK_ADMIN_PASSWORD", "FINERACT_DB_PASSWORD", "FINERACT_AUTH_HEADER"];
  for (const secret of requiredSecrets) {
    assert.ok(COMPOSE.includes(secret), `compose declares secret ${secret}`);
    assert.ok(COMPOSE.includes(`file: ./secrets/${secret}`), `secret ${secret} is file-based (not inline)`);
  }
  assert.ok(!COMPOSE.includes("POSTGRES_PASSWORD:"), "compose does not set POSTGRES_PASSWORD inline");
  assert.ok(!COMPOSE.includes("POSTGRES_PASSWORD_FILE: tovaryn"), "compose uses FILE variant for passwords");
});

test("caddyfile proxies api and keycloak through internal network only", () => {
  assert.ok(CADDYFILE.includes("tovaryn-api:4311"), "Caddyfile proxies API to internal service");
  assert.ok(CADDYFILE.includes("keycloak:8080"), "Caddyfile proxies Keycloak to internal service");
});
