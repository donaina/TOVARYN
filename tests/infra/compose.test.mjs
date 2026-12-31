import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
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
  assert.ok(caddyBlock.includes('- "127.0.0.1:${TOVARYN_HTTP_PORT:-80}:80"'), "caddy publishes 80 on loopback");
  assert.ok(caddyBlock.includes('- "127.0.0.1:${TOVARYN_HTTPS_PORT:-443}:443"'), "caddy publishes 443 on loopback");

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
  assert.ok(CADDYFILE.includes("admin 127.0.0.1:2019"), "Caddy admin bound to loopback only");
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
  assert.ok(WEB_DOCKERFILE.includes("npm run build --workspace @tovaryn/web"), "Web Dockerfile builds Next.js");
  assert.ok(WEB_DOCKERFILE.includes(".next/standalone"), "Web Dockerfile uses standalone output");
  // Standalone output mirrors the monorepo: the server is apps/web/server.js.
  assert.ok(WEB_DOCKERFILE.includes('CMD ["node", "apps/web/server.js"]'));
  const nextConfig = readFromRoot("apps/web/next.config.ts");
  assert.ok(nextConfig.includes('output: "standalone"') && nextConfig.includes('basePath: "/web"'));
});

test("the web app signs in with OIDC server-side and Caddy keeps its /web prefix", () => {
  const web = serviceBlock(COMPOSE, "tovaryn-web");
  assert.ok(web.includes("WEB_AUTH_MODE: oidc"));
  assert.ok(web.includes("WEB_SESSION_SECRET: ${WEB_SESSION_SECRET:?"));
  assert.ok(!web.includes("profiles:"), "the web app runs by default");
  assert.ok(!web.includes("NEXT_PUBLIC_"), "no API or token setting is shipped to the browser");
  assert.ok(CADDYFILE.includes("@web path /web /web/*"));
  assert.ok(!CADDYFILE.includes("handle_path /web"), "the prefix must reach Next.js (basePath)");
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

test("the API runs with signed-token auth and is reachable from Caddy", () => {
  const api = serviceBlock(COMPOSE, "tovaryn-api");
  assert.ok(api.includes("TOVARYN_AUTH_MODE: oidc"), "API uses OIDC, never the dev stub");
  assert.ok(!api.includes("TOVARYN_AUTH_MODE: dev"), "API never selects dev auth");
  assert.ok(api.includes("OIDC_ISSUER: ${KEYCLOAK_PUBLIC_URL:?"), "issuer is required, not defaulted");
  assert.ok(api.includes("API_HOST: 0.0.0.0"), "API listens inside its container for Caddy");
  // busybox wget resolves localhost to ::1 first; the API listens on IPv4.
  assert.ok(api.includes("http://127.0.0.1:4311/health/live"), "healthcheck probes IPv4");
});

test("compose runs real workers and gates CBA writes behind a profile", () => {
  const notify = serviceBlock(COMPOSE, "tovaryn-worker");
  assert.ok(notify.includes("notification-worker-main.js"), "tovaryn-worker runs the notification worker");
  assert.ok(!notify.includes("apps/worker/Dockerfile"), "the placeholder worker image is not deployed");

  const resolution = serviceBlock(COMPOSE, "tovaryn-operation-resolution-worker");
  assert.ok(resolution.includes("operation-resolution-worker-main.js"));
  assert.ok(!resolution.includes("tovaryn_integration"), "resolution worker never reaches the CBA");

  const execution = serviceBlock(COMPOSE, "tovaryn-operation-execution-worker");
  assert.ok(execution.includes('profiles: ["cba-writes"]'), "CBA writes need an explicit profile");
  assert.ok(execution.includes("FINERACT_AUTH_HEADER_FILE: /run/secrets/FINERACT_AUTH_HEADER"));
  for (const svc of ["tovaryn-worker", "tovaryn-operation-resolution-worker", "tovaryn-operation-execution-worker"]) {
    assert.ok(serviceBlock(COMPOSE, svc).includes("ports: []"), `${svc} opens no port`);
  }
});

test("build platform is set per service, where Compose accepts it", () => {
  assert.ok(!/build:\n(?:      [^\n]*\n)*      platform:/.test(COMPOSE), "platform must not sit inside build:");
});

test("caddy routes sit inside site blocks and keycloak is allow-listed", () => {
  // Routes outside a site block made the whole file unloadable (issue #133).
  assert.ok(CADDYFILE.includes(":443 {"), "TLS site block exists");
  assert.ok(CADDYFILE.includes("@keycloak path /auth/realms/* /auth/resources/*"), "only realm and resources reach Keycloak");
  assert.ok(!CADDYFILE.includes("handle /auth/*"), "no catch-all Keycloak route (it would expose the console)");
  assert.ok(!CADDYFILE.includes("strip_prefix /auth"), "Keycloak serves under /auth itself");
});

test("Fineract and Keycloak get passwords they can actually read", () => {
  const fineract = serviceBlock(COMPOSE, "fineract");
  const keycloak = serviceBlock(COMPOSE, "keycloak");
  // Neither Spring nor Keycloak implements the *_FILE convention.
  for (const [name, block] of [["fineract", fineract], ["keycloak", keycloak]]) {
    const fileVars = block.split("\n").filter((l) => /^\s+(FINERACT|KC|KEYCLOAK)_[A-Z_]*_FILE:/.test(l));
    assert.deepEqual(fileVars, [], `${name} must not rely on unsupported *_FILE variables`);
  }
  assert.ok(fineract.includes("init: true"), "an init process reaps Fineract healthcheck children");
  assert.ok(keycloak.includes("- start\n"), "Keycloak runs in production mode, not start-dev");
  assert.ok(keycloak.includes("KC_HTTP_RELATIVE_PATH: /auth"));
});

test("deploy scripts run from the repository root and create the migration ledger", () => {
  for (const name of ["deploy", "smoke", "rollback", "run", "migration-dry-run"]) {
    const script = readFromRoot(`scripts/ci/${name}.sh`);
    assert.ok(script.includes('cd "$(dirname "$0")/../.."'), `${name}.sh must cd to the repo root`);
    assert.ok(!script.includes("localhost:4311"), `${name}.sh must probe 127.0.0.1, not localhost`);
  }
  assert.ok(readFromRoot("scripts/ci/deploy.sh").includes("CREATE TABLE IF NOT EXISTS schema_migrations"));
});

test("image builds use the repository root as context", () => {
  // `context: ..` from infra/compose is infra/, where no Dockerfile path resolves.
  assert.ok(!/context: \.\.\n/.test(COMPOSE), "no build context points at infra/");
  assert.equal((COMPOSE.match(/context: \.\.\/\.\.\n/g) ?? []).length, 6);
});

test("the Fineract default tenant database is created on first start", () => {
  const db = serviceBlock(COMPOSE, "db-fineract");
  assert.ok(db.includes("./fineract-init:/docker-entrypoint-initdb.d:ro"));
  assert.match(readFromRoot("infra/compose/fineract-init/01-default-tenant.sql"), /CREATE DATABASE fineract_default/);
});

test("internal TLS: Fineract serves a CA-signed certificate the API trusts", () => {
  const fineract = serviceBlock(COMPOSE, "fineract");
  assert.ok(fineract.includes("SERVER_SSL_KEY_STORE: /run/secrets/FINERACT_TLS_KEYSTORE"));
  for (const svc of ["tovaryn-api", "tovaryn-operation-execution-worker"]) {
    const block = serviceBlock(COMPOSE, svc);
    assert.ok(block.includes("NODE_EXTRA_CA_CERTS: /run/secrets/INTERNAL_CA"), `${svc} trusts the internal CA`);
    assert.ok(!/NODE_TLS_REJECT_UNAUTHORIZED/.test(block), `${svc} never disables TLS verification`);
  }
  assert.ok(serviceBlock(COMPOSE, "keycloak").includes("- tovaryn_app"), "Caddy can reach Keycloak");
});

test("the API image runs as a fixed uid so host secrets can be owned by it", () => {
  assert.ok(API_DOCKERFILE.includes("adduser -S tovaryn -G tovaryn -u 10001"));
});

test("documents are off, and their services wait for the profile", () => {
  assert.ok(serviceBlock(COMPOSE, "tovaryn-api").includes("TOVARYN_DOCUMENTS: ${TOVARYN_DOCUMENTS:-off}"));
  for (const svc of ["document-store", "document-scanner", "tovaryn-document-scan-worker"]) {
    const block = serviceBlock(COMPOSE, svc);
    assert.ok(block.includes('profiles: ["documents"]'), svc);
    assert.ok(block.includes("ports: []") && block.includes("healthcheck:"), svc);
    assert.ok(block.includes('cap_drop: ["ALL"]') && block.includes("no-new-privileges:true"), svc);
    assert.match(block, /mem_limit: (256m|3g)/, svc);
    const cap = Number(block.match(/cpus: \$\{TOVARYN_CPUS_[A-Z_]+:-([0-9.]+)\}/)[1]);
    assert.ok(cap > 0 && cap <= 0.5, svc);
    assert.ok(block.includes("cpu_shares: ${TOVARYN_CPU_SHARES:-256}"), svc);
  }
});

test("the virus scanner holds no secret and reaches neither files nor records", () => {
  const networks = (svc) => [...serviceBlock(COMPOSE, svc).split("    networks:\n")[1].matchAll(/^ {6}- (\w+)$/gm)].map((m) => m[1]);
  const scanner = serviceBlock(COMPOSE, "document-scanner");
  assert.doesNotMatch(scanner, /secrets|DATABASE_URL|TOVARYN_DOCUMENT_/);
  assert.deepEqual(networks("document-scanner"), ["tovaryn_scan", "tovaryn_scanner_updates"]);
  assert.deepEqual(networks("document-store"), ["tovaryn_documents"]);
  for (const other of ["tovaryn-api", "tovaryn-web", "caddy", "fineract", "db-tovaryn"]) assert.ok(!networks(other).includes("tovaryn_scan"), other);
  for (const net of ["tovaryn_documents", "tovaryn_scan"]) assert.match(COMPOSE, new RegExp(`\\n  ${net}:\\n    driver: bridge\\n    internal: true`));
  assert.ok(scanner.includes('CLAMD_CONF_AlertEncrypted: "yes"') && scanner.includes('ConcurrentDatabaseReload: "no"'));
});

test("the storage administrator's credential never reaches the API or the worker", () => {
  for (const svc of ["tovaryn-api", "tovaryn-document-scan-worker"]) {
    assert.ok(!serviceBlock(COMPOSE, svc).includes("secrets/document-store"), svc);
  }
  assert.ok(!serviceBlock(COMPOSE, "document-store").includes("secrets/documents"), "storage never sees the document key");
  // Tested images: the deployment and the conformance scripts name the same ones.
  for (const [svc, script] of [["document-store", "document-store-test.sh"], ["document-scanner", "document-scanner-test.sh"]]) {
    const image = readFromRoot(`scripts/${script}`).match(/^IMAGE="([^"]+@sha256:[0-9a-f]{64})"$/m)[1];
    assert.ok(serviceBlock(COMPOSE, svc).includes(`image: ${image}`), svc);
  }
});

test("every service is CPU-capped with a low scheduling weight (#148)", () => {
  const services = [
    "caddy", "db-tovaryn", "db-keycloak", "db-fineract", "keycloak", "fineract",
    "tovaryn-api", "tovaryn-worker", "tovaryn-operation-resolution-worker",
    "tovaryn-operation-execution-worker", "tovaryn-web"
  ];
  let total = 0;
  for (const svc of services) {
    const block = serviceBlock(COMPOSE, svc);
    const cpus = block.match(/^ {4}cpus: \$\{TOVARYN_CPUS_[A-Z_]+:-([0-9.]+)\}$/m);
    assert.ok(cpus, `${svc} has an overridable cpus cap`);
    const cap = Number(cpus[1]);
    assert.ok(cap > 0 && cap <= 0.6, `${svc} default cap ${cap} stays at or below 0.6 CPU`);
    total += cap;
    assert.match(block, /^ {4}cpu_shares: \$\{TOVARYN_CPU_SHARES:-256\}$/m, `${svc} has a low CPU weight`);
  }
  // Fineract's capped startup must not be marked unhealthy before it can finish.
  assert.match(serviceBlock(COMPOSE, "fineract"), /start_period: 600s/);
  assert.match(serviceBlock(COMPOSE, "keycloak"), /start_period: 180s/);
  assert.ok(total <= 3, `sum of default caps ${total} is bounded`);
});

test("the sign-in theme is mounted read-only, styles only, and set on the realm", () => {
  const keycloak = serviceBlock(COMPOSE, "keycloak");
  assert.ok(keycloak.includes("../keycloak/themes/tovaryn:/opt/keycloak/themes/tovaryn:ro"));
  const files = readdirSync(resolve(ROOT, "infra/keycloak/themes/tovaryn"), { recursive: true });
  assert.deepEqual(files.filter((f) => /\.(ftl|js|jar)$/.test(f)), [], "no template or script overrides the stock sign-in");
  const css = readFromRoot("infra/keycloak/themes/tovaryn/login/resources/css/tovaryn.css");
  assert.doesNotMatch(css, /https?:|url\("?\/\//, "nothing is loaded from another site");
  for (const [, file] of css.matchAll(/url\("\.\.\/([^"]+)"\)/g)) assert.ok(files.includes(`login/resources/${file}`), file);
  const realm = JSON.parse(readFromRoot("infra/keycloak/import/tovaryn-realm.json"));
  assert.equal(realm.loginTheme, "tovaryn");
});
