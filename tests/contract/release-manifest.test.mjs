import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const MANIFEST_REL = "docs/00-Governance/RELEASE_MANIFEST.json";
const manifest = JSON.parse(readFileSync(join(ROOT, MANIFEST_REL), "utf8"));

function trackedFiles() {
  return execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    .filter((path) => path !== MANIFEST_REL)
    .sort();
}

test("release manifest lists exactly the tracked source tree", () => {
  const expected = trackedFiles();
  const actual = manifest.files.map((entry) => entry.path).sort();
  const actualSet = new Set(actual);
  const expectedSet = new Set(expected);
  const missing = expected.filter((path) => !actualSet.has(path));
  const extra = actual.filter((path) => !expectedSet.has(path));

  assert.deepEqual(
    actual,
    expected,
    [
      "release manifest is stale: run npm run manifest:release",
      missing.length > 0 ? `missing: ${missing.join(", ")}` : null,
      extra.length > 0 ? `extra: ${extra.join(", ")}` : null
    ]
      .filter(Boolean)
      .join("; ")
  );
});

test("release manifest has unique paths and no self-entry", () => {
  const paths = manifest.files.map((entry) => entry.path);
  assert.equal(new Set(paths).size, paths.length, "release manifest contains duplicate paths");
  assert.ok(!paths.includes(MANIFEST_REL), "release manifest must not list itself");
});

test("release manifest checksums match the tracked files", () => {
  const mismatches = [];
  for (const entry of manifest.files) {
    const digest = createHash("sha256").update(readFileSync(join(ROOT, entry.path))).digest("hex");
    if (digest !== entry.sha256) mismatches.push(entry.path);
  }
  assert.deepEqual(
    mismatches,
    [],
    `release manifest checksums are stale for: ${mismatches.join(", ")}; run npm run manifest:release`
  );
});

test("release manifest version follows the root changelog", () => {
  const changelog = readFileSync(join(ROOT, "CHANGELOG.md"), "utf8");
  const match = changelog.match(/^##\s+(\S+)\s+\(/m);
  assert.ok(match, "root CHANGELOG.md has no version heading");
  assert.equal(manifest.version, match[1]);
  assert.equal(manifest.status, "draft");
});
