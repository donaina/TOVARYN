// CBA boundary guard (issue #6).
//
// The product promise is "works with any CBA"; the first adapter is a replaceable
// implementation detail. These checks stop a vendor name or a direct adapter
// dependency from leaking back into the neutral surface.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import {
  CBA_CAPABILITIES,
  loadCbaAdapter,
  validateCbaAdapterDescriptor
} from "../../packages/contracts/src/index.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SKIP_DIRS = new Set(["node_modules", "dist", ".next", "coverage", "build", ".git"]);
const TEXT_FILE = /\.(ts|tsx|js|mjs|cjs|json|md|css)$/;

function walk(directory) {
  const entries = readdirSync(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    if (entry.name.endsWith(".tsbuildinfo")) continue;
    const full = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      files.push(...walk(full));
    } else if (entry.isFile() && TEXT_FILE.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

function dependencyNames(packagePath) {
  const pkg = JSON.parse(readFileSync(packagePath, "utf8"));
  return [
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
    ...Object.keys(pkg.optionalDependencies ?? {})
  ];
}

test("the CBA capability catalog is unique and vendor-neutral", () => {
  assert.ok(CBA_CAPABILITIES.length > 0);
  assert.equal(new Set(CBA_CAPABILITIES).size, CBA_CAPABILITIES.length);
  for (const capability of CBA_CAPABILITIES) {
    assert.match(capability, /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/);
  }
});

test("a neutral adapter descriptor is accepted", () => {
  assert.doesNotThrow(() =>
    validateCbaAdapterDescriptor({
      adapterId: "reference-core",
      displayName: "Reference core",
      capabilities: [
        { capability: "customer.read", contractVersion: "1.0" },
        { capability: "phone.change", contractVersion: "1.0" }
      ]
    })
  );
});

test("descriptor validation rejects unknown, duplicate and blank entries", () => {
  const base = {
    adapterId: "reference-core",
    displayName: "Reference core",
    capabilities: [{ capability: "customer.read", contractVersion: "1.0" }]
  };

  assert.throws(() => validateCbaAdapterDescriptor({ ...base, adapterId: "Not Valid" }), /adapterId/);
  assert.throws(() => validateCbaAdapterDescriptor({ ...base, displayName: "  " }), /displayName/);
  assert.throws(
    () => validateCbaAdapterDescriptor({ ...base, capabilities: null }),
    /capabilities must be an array/
  );
  assert.throws(
    () =>
      validateCbaAdapterDescriptor({
        ...base,
        capabilities: [
          { capability: "customer.read", contractVersion: "1.0" },
          { capability: "customer.read", contractVersion: "1.0" }
        ]
      }),
    /Duplicate/
  );
  assert.throws(
    () =>
      validateCbaAdapterDescriptor({
        ...base,
        capabilities: [{ capability: "customer.read", contractVersion: " " }]
      }),
    /contract version/
  );
  assert.throws(
    () =>
      validateCbaAdapterDescriptor({
        ...base,
        capabilities: [{ capability: "not.a.capability", contractVersion: "1.0" }]
      }),
    /Unknown CBA capability/
  );
});

test("no CBA vendor name leaks into the neutral surface", () => {
  const roots = [
    join(ROOT, "apps/api/src"),
    join(ROOT, "apps/worker/src"),
    join(ROOT, "apps/web"),
    join(ROOT, "packages/contracts/src"),
    join(ROOT, "schemas")
  ];

  const matches = [];
  for (const root of roots) {
    if (!statSync(root, { throwIfNoEntry: false })) continue;
    for (const file of walk(root)) {
      if (/\bfineract\b/i.test(readFileSync(file, "utf8"))) {
        matches.push(relative(ROOT, file));
      }
    }
  }

  assert.deepEqual(
    matches,
    [],
    `a CBA vendor name leaked outside packages/adapter-*: ${matches.join(", ")}`
  );
});

test("business apps do not depend directly on a concrete CBA adapter package", () => {
  for (const packagePath of [
    "apps/api/package.json",
    "apps/worker/package.json",
    "apps/web/package.json",
    "packages/contracts/package.json"
  ]) {
    const directAdapters = dependencyNames(join(ROOT, packagePath)).filter((name) =>
      name.startsWith("@tovaryn/adapter-")
    );
    assert.deepEqual(directAdapters, [], `${packagePath} depends directly on ${directAdapters.join(", ")}`);
  }
});

test("loadCbaAdapter validates adapterId syntax", async () => {
  await assert.rejects(() => loadCbaAdapter("Invalid_Id"), /CBA adapterId/);
  await assert.rejects(() => loadCbaAdapter(""), /CBA adapterId/);
  await assert.rejects(() => loadCbaAdapter(null), /CBA adapterId/);
});

test("loadCbaAdapter dynamically loads and validates a compliant adapter", async () => {
  const descriptor = {
    adapterId: "mock-core",
    displayName: "Mock Core",
    capabilities: [{ capability: "customer.read", contractVersion: "1.0" }]
  };
  const adapter = await loadCbaAdapter("mock-core", {
    importModule: async (specifier) => {
      assert.equal(specifier, "@tovaryn/adapter-mock-core");
      return {
        createAdapter: () => ({
          descriptor,
          health: async () => ({ status: "up" })
        })
      };
    }
  });

  assert.equal(adapter.descriptor.adapterId, "mock-core");
  assert.equal(adapter.descriptor.displayName, "Mock Core");
  const health = await adapter.health();
  assert.equal(health.status, "up");
});

test("loadCbaAdapter rejects non-conforming adapter modules", async () => {
  await assert.rejects(
    () =>
      loadCbaAdapter("broken-core", {
        importModule: async () => ({})
      }),
    /must export createAdapter/
  );

  await assert.rejects(
    () =>
      loadCbaAdapter("broken-core", {
        importModule: async () => ({
          createAdapter: () => ({})
        })
      }),
    /must implement CbaAdapter with health/
  );

  await assert.rejects(
    () =>
      loadCbaAdapter("broken-core", {
        importModule: async () => ({
          createAdapter: () => ({
            descriptor: { adapterId: "different-id", displayName: "Diff", capabilities: [] },
            health: async () => ({ status: "up" })
          })
        })
      }),
    /does not match requested/
  );
});
