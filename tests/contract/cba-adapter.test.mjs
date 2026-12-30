import test from "node:test";
import assert from "node:assert/strict";

import {
  loadCbaAdapter,
  validateCbaAdapterDescriptor
} from "../../packages/contracts/src/index.ts";
import {
  FINERACT_DESCRIPTOR,
  createAdapter,
  resolveFineractConfig,
  fineractHealthUrl,
  validateFineractConnection
} from "../../packages/adapter-fineract/src/index.ts";

test("FINERACT_DESCRIPTOR satisfies the neutral descriptor validation", () => {
  assert.equal(FINERACT_DESCRIPTOR.adapterId, "fineract");
  assert.equal(FINERACT_DESCRIPTOR.displayName, "Apache Fineract");
  assert.doesNotThrow(() => validateCbaAdapterDescriptor(FINERACT_DESCRIPTOR));
});

test("validateFineractConnection checks URL, tenant and timeout bounds", () => {
  assert.doesNotThrow(() =>
    validateFineractConnection({
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      timeoutMs: 5000
    })
  );
  assert.throws(
    () =>
      validateFineractConnection({
        baseUrl: "ftp://example.com",
        tenantId: "default",
        timeoutMs: 5000
      }),
    /Invalid Fineract base URL/
  );
  assert.throws(
    () =>
      validateFineractConnection({
        baseUrl: "http://127.0.0.1:8080",
        tenantId: "tenant\ninjection",
        timeoutMs: 5000
      }),
    /Invalid Fineract tenant/
  );
  assert.throws(
    () =>
      validateFineractConnection({
        baseUrl: "http://127.0.0.1:8080",
        tenantId: "default",
        timeoutMs: 10
      }),
    /Invalid timeout/
  );
});

test("resolveFineractConfig identifies unconfigured vs configured states", () => {
  const unconfigured = resolveFineractConfig({}, {});
  assert.equal(unconfigured.configured, false);

  const configured = resolveFineractConfig(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "tenant-a",
      timeoutMs: 3000
    },
    {}
  );
  assert.equal(configured.configured, true);
  assert.equal(configured.connection?.tenantId, "tenant-a");

  const invalid = resolveFineractConfig({ baseUrl: "not-a-url", tenantId: "default" }, {});
  assert.equal(invalid.configured, true);
  assert.ok(invalid.error);
});

test("createAdapter health() returns unconfigured when settings are absent", async () => {
  const adapter = createAdapter({}, {});
  const health = await adapter.health();
  assert.equal(health.status, "unconfigured");
  assert.ok(health.checkedAt);
});

test("createAdapter health() returns down when configuration is invalid", async () => {
  const adapter = createAdapter({ baseUrl: "bad-url", tenantId: "default" }, {});
  const health = await adapter.health();
  assert.equal(health.status, "down");
});

test("createAdapter health() performs health check against configured base URL", async () => {
  const calls = [];
  const adapter = createAdapter(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      authHeader: "Basic test",
      fetchImpl: async (url, init) => {
        calls.push({ url: url.href, init });
        return {
          ok: true,
          status: 200,
          body: { cancel: async () => {} }
        };
      }
    },
    {}
  );

  const health = await adapter.health();
  assert.equal(health.status, "up");
  assert.equal(calls.length, 1);
  assert.ok(String(calls[0].url).endsWith("/actuator/health"));
  assert.ok(!String(calls[0].url).includes("/api/v1/actuator"), "actuator is at the application root");
  assert.equal(calls[0].init.headers["Fineract-Platform-TenantId"], "default");
  assert.equal(calls[0].init.headers.Authorization, "Basic test");
});

test("createAdapter health() returns down on 5xx or network failure", async () => {
  const downAdapter = createAdapter(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      fetchImpl: async () => ({
        ok: false,
        status: 503,
        body: { cancel: async () => {} }
      })
    },
    {}
  );
  assert.equal((await downAdapter.health()).status, "down");

  const networkErrorAdapter = createAdapter(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      fetchImpl: async () => {
        throw new Error("ECONNREFUSED");
      }
    },
    {}
  );
  assert.equal((await networkErrorAdapter.health()).status, "down");
});

test("loadCbaAdapter dynamically loads the built Fineract adapter", async () => {
  const adapter = await loadCbaAdapter("fineract");
  assert.equal(adapter.descriptor.adapterId, "fineract");
  assert.equal(adapter.descriptor.displayName, "Apache Fineract");
  const health = await adapter.health();
  assert.ok(["unconfigured", "up", "down"].includes(health.status));
});


	// --- read method tests (B09) ---

	function okJson(body, status = 200) {
	  return {
	    ok: status >= 200 && status < 300,
	    status,
	    text: async () => JSON.stringify(body),
	    body: { cancel: async () => {} }
	  };
	}

	test("readCustomer maps Fineract client read to neutral Customer shape", async () => {
	  const calls = [];
	  const adapter = createAdapter(
	    {
	      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
	      tenantId: "default",
	      authHeader: "Basic test",
	      fetchImpl: async (url, init) => {
	        calls.push({ url: String(url), init });
	        return okJson({
	          id: 1,
	          accountNo: "000000001",
	          firstname: "Synthetic",
	          lastname: "Client",
	          displayName: "Synthetic Client",
	          status: { id: 300, code: "clientStatusType.active", value: "Active" }
	        });
	      }
	    },
	    {}
	  );

	  const customer = await adapter.readCustomer({
	    tenantId: "default",
	    customerId: "1"
	  });

	  assert.equal(customer.id, "1");
	  assert.equal(customer.display_name, "Synthetic Client");
	  assert.equal(customer.status, "Active");
	  assert.ok(customer.source);
	  assert.equal(customer.source.system, "fineract");
	  assert.ok(customer.source.as_of);
	  assert.deepEqual(customer.identifiers, [
	    { type: "account_no", masked_value: "*****0001" }
	  ]);
	  assert.equal(calls.length, 1);
	  assert.ok(calls[0].url.endsWith("/clients/1"));
	  assert.equal(calls[0].init.headers["Fineract-Platform-TenantId"], "default");
	});

	test("readCustomer rejects non-numeric customer id with validation error", async () => {
	  const adapter = createAdapter(
	    { baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/", tenantId: "default" },
	    {}
	  );

	  await assert.rejects(
	    adapter.readCustomer({ tenantId: "default", customerId: "abc" }),
	    (err) => {
	      assert.equal(err.type, "validation");
	      assert.equal(err.status, 400);
	      return true;
	    }
	  );
	});

	test("readCustomer maps HTTP 404 to not_found error", async () => {
	  const adapter = createAdapter(
	    {
	      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
	      tenantId: "default",
	      fetchImpl: async () => okJson({}, 404)
	    },
	    {}
	  );

	  await assert.rejects(
	    adapter.readCustomer({ tenantId: "default", customerId: "999" }),
	    (err) => {
	      assert.equal(err.type, "not_found");
	      assert.equal(err.status, 404);
	      return true;
	    }
	  );
	});

	test("searchCustomers maps Fineract client search to neutral page shape", async () => {
	  const seenSearch = [];
	  const adapter = createAdapter(
	    {
	      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
	      tenantId: "default",
	      fetchImpl: async (url) => {
	        seenSearch.push(new URL(url));
	        return okJson({
	          pageItems: [
	            { id: 1, accountNo: "000000001", firstname: "A", lastname: "B" }
	          ],
	          totalFilteredRecords: 1,
	          next_cursor: null
	        });
	      }
	    },
	    {}
	  );

	  const page = await adapter.searchCustomers({
	    tenantId: "default",
	    query: "synthetic",
	    limit: 10,
	    cursor: "0"
	  });

	  assert.equal(page.items.length, 1);
	  assert.equal(page.items[0].id, "1");
	  assert.equal(page.items[0].display_name, "A B");
	  assert.equal(page.next_cursor, null);
	  // The deployed build ignores `query` (returns every client); the name
	  // filter it honours is `displayName` (issue #140 probe).
	  const params = seenSearch[0].searchParams;
	  assert.equal(params.get("displayName"), "synthetic");
	  assert.equal(params.get("query"), null);
	  assert.equal(params.get("offset"), "0");
	});

	test("listAccounts maps Fineract client accounts to neutral AccountSummary list", async () => {
	  const adapter = createAdapter(
	    {
	      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
	      tenantId: "default",
	      fetchImpl: async () =>
	        okJson({
	          savingsAccounts: [
	            {
	              id: 1,
	              accountNo: "000000001",
	              productId: 1,
	              productName: "Test Savings Product",
	              currency: { code: "USD" },
	              status: {
	                id: 100,
	                code: "savingsAccountStatusType.submitted.and.pending.approval",
	                value: "Submitted and pending approval"
	              }
	            }
	          ]
	        })
	    },
	    {}
	  );

	  const accounts = await adapter.listAccounts({
	    tenantId: "default",
	    customerId: "1"
	  });

	  assert.equal(accounts.length, 1);
	  assert.equal(accounts[0].id, "1");
	  assert.equal(accounts[0].customer_id, "1");
	  assert.equal(accounts[0].masked_account_number, "*****0001");
	  assert.equal(accounts[0].product_name, "Test Savings Product");
	  assert.equal(accounts[0].currency, "USD");
	  assert.equal(accounts[0].status, "Submitted and pending approval");
	  assert.ok(accounts[0].source);
	});

	test("unconfigured adapter read methods throw transport_error", async () => {
	  const adapter = createAdapter({}, {});
	  await assert.rejects(
	    adapter.readCustomer({ tenantId: "default", customerId: "1" }),
	    (err) => err.type === "transport_error"
	  );
	  await assert.rejects(
	    adapter.searchCustomers({ tenantId: "default" }),
	    (err) => err.type === "transport_error"
	  );
	  await assert.rejects(
	    adapter.listAccounts({ tenantId: "default", customerId: "1" }),
	    (err) => err.type === "transport_error"
	  );
	});

	test("transport error during read is classified as transport_error", async () => {
	  const adapter = createAdapter(
	    {
	      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
	      tenantId: "default",
	      fetchImpl: async () => {
	        throw new Error("ECONNREFUSED");
	      }
	    },
	    {}
	  );

	  await assert.rejects(
	    adapter.readCustomer({ tenantId: "default", customerId: "1" }),
	    (err) => err.type === "transport_error"
	  );
	});

// --- write method tests (B15) ---

function okJsonWrite(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    body: { cancel: async () => {} }
  };
}

test("changePhone PUTs only mobileNo and returns SUCCEEDED when read-back confirms", async () => {
  const calls = [];
  let getCount = 0;
  const adapter = createAdapter(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      authHeader: "Basic test",
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), init });
        if (init.method === "GET") {
          getCount += 1;
          // First GET (expected-state check): old value.
          // Second GET (read-back verification): new value confirmed.
          return okJsonWrite({
            id: 1,
            mobileNo: getCount === 1 ? "07000000001" : "07000000002"
          });
        }
        return okJsonWrite({ clientId: 1, changes: { mobileNo: "07000000002" } });
      }
    },
    {}
  );

  const result = await adapter.changePhone({
    tenantId: "default",
    clientId: "1",
    mobileNo: "07000000002"
  });

  assert.equal(result.clientId, "1");
  assert.equal(result.mobileNo, "07000000002");
  assert.equal(result.status, "SUCCEEDED");
  assert.ok(result.source);
  assert.equal(result.source.system, "fineract");
  assert.ok(result.source.as_of);

  // Expected-state check: GET before PUT. Read-back: GET after PUT.
  assert.equal(calls.length, 3);
  assert.equal(calls[0].init.method, "GET");
  assert.ok(calls[0].url.endsWith("/clients/1"));
  assert.equal(calls[1].init.method, "PUT");
  assert.ok(calls[1].url.endsWith("/clients/1"));
  assert.equal(calls[2].init.method, "GET");
  assert.equal(calls[1].init.headers["Fineract-Platform-TenantId"], "default");
  assert.equal(calls[1].init.headers.Authorization, "Basic test");
  assert.equal(calls[1].init.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(calls[1].init.body), { mobileNo: "07000000002" });
});

test("changePhone returns SUCCEEDED without PUT when value is already current", async () => {
  const calls = [];
  const adapter = createAdapter(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      fetchImpl: async (url, init) => {
        calls.push(init.method);
        return okJsonWrite({ id: 1, mobileNo: "07000000002" });
      }
    },
    {}
  );

  const result = await adapter.changePhone({
    tenantId: "default",
    clientId: "1",
    mobileNo: "07000000002"
  });

  assert.equal(result.status, "SUCCEEDED");
  assert.deepEqual(calls, ["GET"]);
});

test("changePhone rejects non-numeric client id with validation error", async () => {
  const adapter = createAdapter(
    { baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/", tenantId: "default" },
    {}
  );

  await assert.rejects(
    adapter.changePhone({ tenantId: "default", clientId: "abc", mobileNo: "07000000002" }),
    (err) => {
      assert.equal(err.type, "validation");
      assert.equal(err.status, 400);
      return true;
    }
  );
});

test("changePhone maps PUT HTTP 400 to validation error", async () => {
  const adapter = createAdapter(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      fetchImpl: async (url, init) => {
        if (init.method === "GET") {
          return okJsonWrite({ id: 1, mobileNo: "07000000001" });
        }
        return okJsonWrite({}, 400);
      }
    },
    {}
  );

  await assert.rejects(
    adapter.changePhone({ tenantId: "default", clientId: "1", mobileNo: "07000000002" }),
    (err) => {
      assert.equal(err.type, "validation");
      assert.equal(err.status, 400);
      return true;
    }
  );
});

test("changePhone returns UNKNOWN when read-back fails after successful PUT", async () => {
  let getCount = 0;
  const adapter = createAdapter(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      fetchImpl: async (url, init) => {
        if (init.method === "GET") {
          getCount += 1;
          if (getCount === 1) {
            return okJsonWrite({ id: 1, mobileNo: "07000000001" });
          }
          // Read-back GET fails: write may have succeeded but outcome unknown.
          throw new Error("ECONNREFUSED");
        }
        return okJsonWrite({ clientId: 1, changes: { mobileNo: "07000000002" } });
      }
    },
    {}
  );

  const result = await adapter.changePhone({
    tenantId: "default",
    clientId: "1",
    mobileNo: "07000000002"
  });

  assert.equal(result.status, "UNKNOWN");
  assert.equal(result.clientId, "1");
  assert.equal(result.mobileNo, "07000000002");
});

test("changePhone returns UNKNOWN when read-back does not confirm new value", async () => {
  const adapter = createAdapter(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      fetchImpl: async (url, init) => {
        if (init.method === "GET") {
          return okJsonWrite({ id: 1, mobileNo: "07000000001" });
        }
        return okJsonWrite({ clientId: 1, changes: { mobileNo: "07000000002" } });
      }
    },
    {}
  );

  const result = await adapter.changePhone({
    tenantId: "default",
    clientId: "1",
    mobileNo: "07000000002"
  });

  assert.equal(result.status, "UNKNOWN");
  assert.equal(result.clientId, "1");
});

test("unconfigured adapter changePhone throws transport_error", async () => {
  const adapter = createAdapter({}, {});
  await assert.rejects(
    adapter.changePhone({
      tenantId: "default",
      clientId: "1",
      mobileNo: "07000000002"
    }),
    (err) => err.type === "transport_error"
  );
});

test("changePhone transport error is classified as transport_error", async () => {
  const adapter = createAdapter(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      fetchImpl: async () => {
        throw new Error("ECONNREFUSED");
      }
    },
    {}
  );

  await assert.rejects(
    adapter.changePhone({ tenantId: "default", clientId: "1", mobileNo: "07000000002" }),
    (err) => err.type === "transport_error"
  );
});

test("resolveFineractConfig reads the auth header from a mounted secret file", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "tovaryn-secret-"));
  const file = join(dir, "FINERACT_AUTH_HEADER");
  writeFileSync(file, "Basic c3ludGhldGljOnN5bnRoZXRpYw==\n");
  const base = { FINERACT_BASE_URL: "https://cba.example.test/api/v1/", FINERACT_TENANT: "default" };

  const fromFile = resolveFineractConfig({}, { ...base, FINERACT_AUTH_HEADER_FILE: file });
  assert.equal(fromFile.error, undefined);
  assert.equal(fromFile.connection.authHeader, "Basic c3ludGhldGljOnN5bnRoZXRpYw==");

  // An explicit header wins over the file.
  const explicit = resolveFineractConfig({}, { ...base, FINERACT_AUTH_HEADER: "Basic eA==", FINERACT_AUTH_HEADER_FILE: file });
  assert.equal(explicit.connection.authHeader, "Basic eA==");

  // A configured but missing or empty file is an error, never a silent no-auth call.
  const missing = resolveFineractConfig({}, { ...base, FINERACT_AUTH_HEADER_FILE: join(dir, "absent") });
  assert.match(missing.error, /unreadable/);
  assert.ok(!missing.error.includes(dir), "error must not leak the secret path");
  writeFileSync(file, "\n");
  assert.match(resolveFineractConfig({}, { ...base, FINERACT_AUTH_HEADER_FILE: file }).error, /empty/);
});

test("fineractHealthUrl targets the actuator at the application root", () => {
  assert.equal(
    fineractHealthUrl("https://fineract:8443/fineract-provider/api/v1/").href,
    "https://fineract:8443/fineract-provider/actuator/health"
  );
  assert.equal(
    fineractHealthUrl("https://fineract:8443/fineract-provider/api/v1").href,
    "https://fineract:8443/fineract-provider/actuator/health"
  );
  // A base without the REST suffix is used as the root.
  assert.equal(fineractHealthUrl("https://cba.example.test/app/").href, "https://cba.example.test/app/actuator/health");
});

// ── Savings products (issue #141) ─────────────────────────────────────────────
// Fixtures follow the deployed build's probed responses (bfdc70c).

const PRODUCT_FIXTURE = {
  id: 1,
  name: "TOVARYN Synthetic Savings",
  shortName: "TVSY",
  description: "Synthetic test product.",
  currency: { code: "USD", name: "US Dollar", decimalPlaces: 2 },
  nominalAnnualInterestRate: 0,
  accountingRule: { id: 1, code: "accountingRuleType.none" }
};

function productAdapter(routes) {
  const calls = [];
  const adapter = createAdapter(
    {
      baseUrl: "http://127.0.0.1:8080/fineract-provider/api/v1/",
      tenantId: "default",
      timeoutMs: 5000,
      authHeader: "Basic test",
      fetchImpl: async (url) => {
        const path = new URL(url).pathname.replace("/fineract-provider/api/v1/", "");
        calls.push(path + new URL(url).search);
        const hit = routes[path];
        return hit ? okJson(hit[1], hit[0]) : okJson({ developerMessage: "not mocked" }, 404);
      }
    },
    {}
  );
  return { adapter, calls };
}

test("the descriptor declares savings.product.read", () => {
  assert.ok(FINERACT_DESCRIPTOR.capabilities.some((c) => c.capability === "savings.product.read"));
});

test("listSavingsProducts maps the unpaginated catalogue to neutral products", async () => {
  const { adapter, calls } = productAdapter({ savingsproducts: [200, [PRODUCT_FIXTURE]] });
  const products = await adapter.listSavingsProducts({ tenantId: "t" });
  assert.deepEqual(calls, ["savingsproducts"]);
  assert.equal(products.length, 1);
  const [p] = products;
  assert.equal(p.id, "1");
  assert.equal(p.name, "TOVARYN Synthetic Savings");
  assert.equal(p.short_name, "TVSY");
  assert.equal(p.currency, "USD");
  assert.equal(p.interest_rate, 0);
  assert.equal(p.is_active, true);
  assert.equal(p.activation_policy, "approval_required");
  assert.equal(p.source.system, "fineract");
  assert.ok(!Number.isNaN(Date.parse(p.source.as_of)));
  assert.equal("description" in p, false, "no unmapped vendor fields leak");
});

test("listSavingsProducts checks the office exists before listing", async () => {
  const ok = productAdapter({ "offices/1": [200, { id: 1 }], savingsproducts: [200, [PRODUCT_FIXTURE]] });
  assert.equal((await ok.adapter.listSavingsProducts({ tenantId: "t", officeId: "1" })).length, 1);
  assert.deepEqual(ok.calls, ["offices/1", "savingsproducts"]);

  const missing = productAdapter({ "offices/9": [404, { developerMessage: "Office with identifier 9 does not exist" }] });
  await assert.rejects(missing.adapter.listSavingsProducts({ tenantId: "t", officeId: "9" }), (e) => e.type === "not_found");
  assert.deepEqual(missing.calls, ["offices/9"]);

  const bad = productAdapter({});
  await assert.rejects(bad.adapter.listSavingsProducts({ tenantId: "t", officeId: "1/../clients" }), (e) => e.type === "validation");
  assert.deepEqual(bad.calls, []);
});

test("readSavingsProduct maps one product and classifies not_found and 5xx", async () => {
  const { adapter } = productAdapter({ "savingsproducts/1": [200, PRODUCT_FIXTURE] });
  assert.equal((await adapter.readSavingsProduct({ tenantId: "t", productId: "1" })).short_name, "TVSY");
  await assert.rejects(adapter.readSavingsProduct({ tenantId: "t", productId: "2" }), (e) => e.type === "not_found");
  const down = productAdapter({ "savingsproducts/1": [500, {}] });
  await assert.rejects(down.adapter.readSavingsProduct({ tenantId: "t", productId: "1" }), (e) => e.type === "server_error");
  await assert.rejects(adapter.readSavingsProduct({ tenantId: "t", productId: "abc" }), (e) => e.type === "validation");
});

test("checkSavingsEligibility is true only for an active client", async () => {
  const active = productAdapter({
    "savingsproducts/1": [200, PRODUCT_FIXTURE],
    "clients/5": [200, { id: 5, status: { id: 300, code: "clientStatusType.active", value: "Active" } }]
  });
  const yes = await active.adapter.checkSavingsEligibility({ tenantId: "t", productId: "1", customerId: "5" });
  assert.equal(yes.eligible, true);
  assert.equal(yes.reason_code, "eligible");

  const pending = productAdapter({
    "savingsproducts/1": [200, PRODUCT_FIXTURE],
    "clients/8": [200, { id: 8, status: { id: 100, code: "clientStatusType.pending", value: "Pending" } }]
  });
  const no = await pending.adapter.checkSavingsEligibility({ tenantId: "t", productId: "1", customerId: "8" });
  assert.equal(no.eligible, false);
  assert.equal(no.reason_code, "customer_not_active");
});

test("checkSavingsEligibility reports an unknown product or client as not_found", async () => {
  const noProduct = productAdapter({ "clients/5": [200, { id: 5, status: { code: "clientStatusType.active" } }] });
  await assert.rejects(noProduct.adapter.checkSavingsEligibility({ tenantId: "t", productId: "9", customerId: "5" }), (e) => e.type === "not_found");
  const noClient = productAdapter({ "savingsproducts/1": [200, PRODUCT_FIXTURE] });
  await assert.rejects(noClient.adapter.checkSavingsEligibility({ tenantId: "t", productId: "1", customerId: "99" }), (e) => e.type === "not_found");
});

test("unconfigured adapter savings product reads throw transport_error", async () => {
  const adapter = createAdapter({}, {});
  await assert.rejects(adapter.listSavingsProducts({ tenantId: "t" }), (e) => e.type === "transport_error");
  await assert.rejects(adapter.readSavingsProduct({ tenantId: "t", productId: "1" }), (e) => e.type === "transport_error");
  await assert.rejects(adapter.checkSavingsEligibility({ tenantId: "t", productId: "1", customerId: "1" }), (e) => e.type === "transport_error");
});

// ── Offices, legal forms and the current phone (issue #185) ──────────────────

test("offices and legal forms become id and name only, by name", async () => {
  const { adapter, calls } = productAdapter({
    offices: [200, [{ id: 2, name: "North", hierarchy: ".2." }, { id: 1, name: "Head Office", hierarchy: "." }, { id: 3 }]],
    "clients/template": [200, { officeOptions: [], clientLegalFormOptions: [{ id: 1, code: "legalFormType.person", value: "Person" }, { id: 2, code: "legalFormType.entity", value: "Entity" }] }]
  });
  assert.deepEqual(await adapter.listOffices({ tenantId: "t" }), [{ id: "1", name: "Head Office" }, { id: "2", name: "North" }]);
  assert.deepEqual(await adapter.listLegalForms({ tenantId: "t" }), [{ id: "2", name: "Entity" }, { id: "1", name: "Person" }]);
  assert.deepEqual(calls, ["offices", "clients/template"]);
  assert.ok(FINERACT_DESCRIPTOR.capabilities.some((c) => c.capability === "reference.read"));
});

test("a failed list is an error, never an empty list", async () => {
  const { adapter } = productAdapter({ offices: [500, {}], "clients/template": [403, {}] });
  await assert.rejects(adapter.listOffices({ tenantId: "t" }), (e) => e.type === "server_error");
  await assert.rejects(adapter.listLegalForms({ tenantId: "t" }), (e) => e.type === "authorization");
  await assert.rejects(createAdapter({}, {}).listOffices({ tenantId: "t" }), (e) => e.type === "transport_error");
});

test("the current phone number leaves the adapter masked, or null when there is none", async () => {
  for (const [mobileNo, masked] of [["+254 700 001 234", "*****1234"], ["12345", "*****"], [undefined, null], ["", null]]) {
    const { adapter } = productAdapter({ "clients/5": [200, { id: 5, displayName: "A B", mobileNo }] });
    const customer = await adapter.readCustomer({ tenantId: "t", customerId: "5" });
    assert.equal(customer.phone_masked, masked);
    if (mobileNo) assert.doesNotMatch(JSON.stringify(customer), /700|12345/);
  }
});
