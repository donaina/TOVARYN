import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 4311);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");

const app = createApp();
app.listen(port, "127.0.0.1", () => {
  process.stdout.write(`TOVARYN API foundation listening on 127.0.0.1:${port}\n`);
});
