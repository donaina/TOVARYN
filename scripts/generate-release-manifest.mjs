#!/usr/bin/env node
// Generate the release manifest from the tracked source tree.
//
// The manifest is a packaging aid, not a claim that a release gate passed. It
// lists only tracked files, excludes itself, and fails closed on paths that look
// like secrets.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_REL = "docs/00-Governance/RELEASE_MANIFEST.json";
const MANIFEST_PATH = join(ROOT, MANIFEST_REL);
const SECRET_LIKE = [/(^|\/)\.env$/, /\.(pem|key|p12|pfx)$/i];

function releaseVersion() {
  const changelog = readFileSync(join(ROOT, "CHANGELOG.md"), "utf8");
  const match = changelog.match(/^##\s+(\S+)\s+\(/m);
  if (!match) throw new Error("Cannot read a release version from CHANGELOG.md");
  return match[1];
}

function trackedFiles() {
  const output = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" });
  return output
    .split("\0")
    .filter(Boolean)
    .filter((path) => path !== MANIFEST_REL)
    .sort();
}

export function buildManifest() {
  const files = trackedFiles();
  const secretLike = files.filter((path) => SECRET_LIKE.some((pattern) => pattern.test(path)));
  if (secretLike.length > 0) {
    throw new Error(`Refusing to include secret-like tracked files: ${secretLike.join(", ")}`);
  }

  return {
    version: releaseVersion(),
    status: "draft",
    source: "Tracked source tree (git ls-files); regenerate with npm run manifest:release",
    files: files.map((path) => ({
      path,
      sha256: createHash("sha256").update(readFileSync(join(ROOT, path))).digest("hex")
    }))
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const manifest = buildManifest();
    writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + "\n");
    process.stdout.write(
      `Wrote ${manifest.files.length} files to ${MANIFEST_REL} (version ${manifest.version}).\n`
    );
  } catch (error) {
    process.stderr.write(`Manifest generation failed: ${error instanceof Error ? error.message : "unknown error"}\n`);
    process.exitCode = 1;
  }
}
