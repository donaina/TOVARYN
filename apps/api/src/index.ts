import express from "express";
import { randomUUID } from "node:crypto";

const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  const incoming = req.header("x-correlation-id");
  const id = incoming && /^[a-zA-Z0-9_-]{1,80}$/.test(incoming) ? incoming : randomUUID();
  res.setHeader("x-correlation-id", id);
  next();
});
app.get("/health/live", (_req, res) => res.json({ status: "up", component: "tovaryn-api" }));
app.get("/health/ready", (_req, res) => res.status(503).json({ status: "not-ready", reason: "database and identity are not configured" }));
app.use((_req, res) => res.status(404).json({ code: "NOT_FOUND", message: "Route not found" }));
const port = Number(process.env.PORT ?? 4311);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
app.listen(port, "127.0.0.1", () => process.stdout.write(`TOVARYN API foundation listening on 127.0.0.1:${port}\n`));
