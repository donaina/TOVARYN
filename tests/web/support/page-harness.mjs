// Renders the real staff web pages against the real API routes.
//
// The page, the auth provider, the header and the API client are the shipped
// code. Requests go through the shipped route handlers of createApp(), so a page
// that disagrees with the API's response shape fails here, not in front of staff.
// Only the edges are faked: the browser DOM, the session, and the data stores.

import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { build, stop } from "esbuild";
import { JSDOM } from "jsdom";

import { createApp } from "../../../apps/api/src/app.ts";

const WEB = fileURLToPath(new URL("../../../apps/web", import.meta.url));
const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

const STUBS = {
  "next/link": `
    import { createElement } from "react";
    export default function Link({ href, children, ...rest }) {
      return createElement("a", { href, ...rest }, children);
    }`,
  "next/navigation": `
    const router = {
      push: (to) => { globalThis.__nav.pushed.push(to); },
      replace: (to) => { globalThis.__nav.pushed.push(to); }
    };
    export const useRouter = () => router;
    export const useParams = () => globalThis.__nav.params;
    export const useSearchParams = () => new URLSearchParams(globalThis.__nav.search ?? "");
    export const usePathname = () => "/";
    export const redirect = (to) => { globalThis.__nav.pushed.push(to); };`
};

/** The layouts Next.js would put around a page, outermost first. */
function layoutsOf(page) {
  const parts = page.split("/");
  return parts
    .map((_, i) => path.join(WEB, "app", ...parts.slice(0, i + 1), "layout.tsx"))
    .filter((file) => existsSync(file));
}

async function bundle(page, outfile) {
  const layouts = layoutsOf(page);
  await build({
    stdin: {
      contents: `
        import { createElement, act } from "react";
        import { createRoot } from "react-dom/client";
        import { AuthProvider } from "@/components/auth-provider";
        import { Nav } from "@/components/nav";
        import Page from ${JSON.stringify(path.join(WEB, "app", page, "page.tsx"))};
        ${layouts.map((file, i) => `import Layout${i} from ${JSON.stringify(file)};`).join("\n")}
        const layouts = [${layouts.map((_, i) => `Layout${i}`).join(", ")}];
        export { act };
        export function mount(el) {
          const root = createRoot(el);
          root.render(createElement(AuthProvider, null, createElement(Nav),
            layouts.reduceRight((inner, Layout) => createElement(Layout, null, inner), createElement(Page))));
          return root;
        }`,
      resolveDir: WEB,
      loader: "js"
    },
    outfile,
    bundle: true,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"development"' },
    logLevel: "silent",
    plugins: [
      {
        name: "web-app",
        setup(b) {
          b.onResolve({ filter: /^next\/(link|navigation)$/ }, (a) => ({ path: a.path, namespace: "stub" }));
          b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: STUBS[a.path], resolveDir: WEB, loader: "js" }));
          b.onResolve({ filter: /^@\// }, (a) => b.resolve(`./${a.path.slice(2)}`, { resolveDir: WEB, kind: a.kind }));
        }
      }
    ]
  });
}

export const SESSION = {
  authenticated: true,
  mode: "oidc",
  subject: "staff-1",
  username: "ada.maker",
  tenantId: "77777777-7777-7777-7777-777777777777",
  roles: ["staff.maker"]
};

export const STAFF = [
  { subject: "staff-1", displayName: "Ada Maker" },
  { subject: "staff-2", displayName: "Bola Checker" },
  { subject: "staff-3", displayName: "Chidi Lead" }
];

/**
 * Render `page` (a folder under apps/web/app) and run `fn` with helpers.
 * `api` is the createApp() options, without verifier wiring beyond `principal`.
 */
export async function withPage({ page, params = {}, session = SESSION, api: routes = {}, staff = STAFF }, fn) {
  // Every signed-in page asks who this is and what they may do. The answer comes
  // from the same verifier as the routes the test mounts.
  const verifier = Object.values(routes).find((r) => r?.verifier)?.verifier;
  const store = { list: async () => staff, get: async (_t, subject) => staff.find((s) => s.subject === subject) ?? null };
  const api = verifier === undefined ? routes : { staff: { verifier, store }, ...routes };
  const dir = await mkdtemp(path.join(tmpdir(), "tovaryn-page-"));
  const server = createApp({ logger: silentLogger, ...api }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  const dom = new JSDOM("<!doctype html><div id=app></div>", { url: "https://localhost/web/", pretendToBeVisual: true });
  const realFetch = globalThis.fetch;
  const requests = [];
  let pending = 0;
  const saved = new Map();
  const set = (name, value) => {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  };
  for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLIFrameElement", "Node", "Event", "File", "Blob"]) {
    set(name, name === "window" ? dom.window : dom.window[name]);
  }
  // React's act() opens a MessageChannel per call, and an open port keeps Node
  // alive after the tests finish. The same behaviour without the open handle:
  set("MessageChannel", class {
    constructor() {
      this.port1 = { onmessage: null };
      this.port2 = { postMessage: () => { setImmediate(() => this.port1.onmessage?.({})); } };
    }
  });
  set("IS_REACT_ACT_ENVIRONMENT", true);
  set("__nav", { pushed: [], params });
  const fetchLikeProxy = async (url, init = {}) => {
    if (url === "/web/auth/session") {
      return Response.json(session, { status: session.authenticated ? 200 : 401 });
    }
    // The same mapping as the /web/api proxy, which adds the bearer token.
    const target = String(url).replace(/^\/web(?=\/api\/v1\/)/, "");
    const { credentials: _credentials, ...rest } = init;
    pending++;
    let res;
    try {
      res = await realFetch(base + target, { ...rest, headers: { ...init.headers, authorization: "Bearer test-token" } });
    } finally {
      pending--;
    }
    requests.push({ method: init.method ?? "GET", path: target, status: res.status, key: init.headers?.["Idempotency-Key"], body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    return res;
  };
  set("fetch", fetchLikeProxy);
  // Uploads use XMLHttpRequest for its progress. This one goes the same way.
  set("XMLHttpRequest", class {
    upload = {};
    #headers = {};
    open(method, url) { Object.assign(this, { method, url }); }
    setRequestHeader(name, value) { this.#headers[name] = value; }
    async send(file) {
      try {
        const body = Buffer.from(await file.arrayBuffer());
        this.upload.onprogress?.({ lengthComputable: true, loaded: body.length, total: body.length });
        const res = await fetchLikeProxy(this.url, { method: this.method, headers: this.#headers, body });
        this.status = res.status;
        this.responseText = await res.text();
      } catch {
        this.onerror?.();
        return;
      }
      this.onload?.();
    }
  });
  // Files the page saves, instead of a browser's download folder.
  const saves = [];
  const blobs = new Map();
  set("URL", class extends URL {
    static createObjectURL(blob) { const url = `blob:synthetic-${blobs.size}`; blobs.set(url, blob); return url; }
    static revokeObjectURL() {}
  });
  dom.window.HTMLAnchorElement.prototype.click = function click() { saves.push({ name: this.download, blob: blobs.get(this.href) }); };

  const el = dom.window.document.getElementById("app");
  let root;
  let act;
  try {
    const file = path.join(dir, "page.mjs");
    await bundle(page, file);
    const mod = await import(pathToFileURL(file).href);
    act = mod.act;
    await act(async () => { root = mod.mount(el); });

    const text = () => el.textContent;
    const until = async (check, what) => {
      for (let i = 0; i < 100; i++) {
        const found = check();
        if (found) return found;
        await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
      }
      throw new Error(`page never showed ${what}; it shows: ${text()}`);
    };
    const button = (label) => [...el.querySelectorAll("button")].find((b) => b.textContent.trim() === label);

    await fn({
      el,
      text,
      requests,
      navigated: globalThis.__nav.pushed,
      button,
      until,
      shows: (selector) => until(() => el.querySelector(selector), selector),
      saves,
      /** Pick a file, as the browser's own dialog would. */
      choose: async (selector, name, bytes) => {
        const input = el.querySelector(selector);
        Object.defineProperty(input, "files", { value: [new dom.window.File([bytes], name, { lastModified: 1 })], configurable: true });
        await act(async () => { input.dispatchEvent(new dom.window.Event("change", { bubbles: true })); });
      },
      /** For what the page finds out by itself, a few seconds later. */
      seeLater: async (wanted) => {
        await act(async () => { await new Promise((r) => setTimeout(r, 2_600)); });
        return until(() => text().includes(wanted), JSON.stringify(wanted));
      },
      see: (wanted) => until(() => text().includes(wanted), JSON.stringify(wanted)),
      click: async (label) => {
        const target = await until(() => button(label), `button ${label}`);
        await act(async () => { target.click(); });
      },
      fill: async (selector, value) => {
        // Like a button, a field can arrive with the person's permissions.
        const input = await until(() => el.querySelector(selector), `field ${selector}`);
        const proto = Object.getPrototypeOf(input);
        await act(async () => {
          Object.getOwnPropertyDescriptor(proto, "value").set.call(input, value);
          input.dispatchEvent(new dom.window.Event(input.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
        });
      }
    });
  } finally {
    if (root && act) {
      // Let requests the page already sent finish before the DOM goes away. A
      // crashed page may throw again here; the test has already failed on it.
      try {
        do {
          await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
        } while (pending > 0);
        await act(async () => { root.unmount(); });
      } catch {
        // Cleanup below must still run.
      }
    }
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    // esbuild keeps a child process that would hold the test run open.
    await stop();
    for (const [name, d] of saved) {
      if (d === undefined) delete globalThis[name];
      else Object.defineProperty(globalThis, name, d);
    }
    dom.window.close();
    await rm(dir, { recursive: true, force: true });
  }
}

export const verifierFor = (permissions, session = SESSION) => ({
  verify: async () => ({
    subject: session.subject,
    tenantId: session.tenantId,
    branchIds: [],
    roles: session.roles,
    permissions,
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff"
  })
});
