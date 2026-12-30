// Virus scanner client (W4.2): ClamAV's own TCP protocol, INSTREAM.
// Contract: docs/11-Build-Packs/document-management/r1/integrations.md
//
// Only an exact "stream: OK" counts as clean. Every other answer, a cut
// connection or silence is an error, and the caller must wait and try again.

import { connect } from "node:net";

import type { DocumentScanner, DocumentScannerErrorType, DocumentScanResult, DocumentScannerStatus } from "@tovaryn/contracts";

export interface DocumentScannerConfig {
  host: string;
  port: number;
  /** For one whole conversation, not for each packet. */
  timeoutMs?: number;
}

export class ScannerError extends Error {
  readonly type: DocumentScannerErrorType;

  constructor(errorType: DocumentScannerErrorType, message: string) {
    super(message);
    this.type = errorType;
    this.name = "DocumentScannerError";
  }
}

const CHUNK_BYTES = 64 * 1024;
const MAX_REPLY_BYTES = 4096;

// Samples for selfCheck. The first is the industry's harmless test file, kept in
// two pieces so that virus scanners do not flag this source file. The second is
// an empty PDF with a password.
const HARMLESS_TEST_FILE = ["X5O!P%@AP[4\\PZX54(P^)7CC)7}$", "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"];
const LOCKED_PDF =
  "JVBERi0xLjQKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+ZW5kb2JqCjIgMCBvYmo8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIF" +
  "JdL0NvdW50IDE+PmVuZG9iagozIDAgb2JqPDwvVHlwZS9QYWdlL1BhcmVudCAyIDAgUi9Db250ZW50cyA0IDAgUi9NZWRpYUJveFswIDAgOSA5" +
  "XT4+ZW5kb2JqCjQgMCBvYmo8PC9MZW5ndGggMTY+PnN0cmVhbQpmnITCTbbWd3ngyuC7U2QOCmVuZHN0cmVhbWVuZG9iago1IDAgb2JqPDwvRm" +
  "lsdGVyL1N0YW5kYXJkL1YgMS9SIDIvUCAtNC9PPGU1YThkMjY4N2JkOWQwY2ZmOTQ2YjdhYzU1ZjUxMDgxZGNmMGQxMTY1NTRjNGJmY2IwYTVl" +
  "NDQ2ZjY5ZWE0OGE+L1U8NjgzZWEyOWEzNzM1MjFjZjQ3MTA5NjljYmUzMWU4YzVlNTE2MTk5YTUxMzAyODVhNjBlMjU2ZmEwZmRmMzNhMD4+Pm" +
  "VuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1MiAwMDAwMCBuIAowMDAwMDAw" +
  "MTAxIDAwMDAwIG4gCjAwMDAwMDAxNzUgMDAwMDAgbiAKMDAwMDAwMDIzNiAwMDAwMCBuIAp0cmFpbGVyPDwvU2l6ZSA2L1Jvb3QgMSAwIFIvSU" +
  "RbPDMwMzEzMjMzMzQzNTM2MzczODM5NjE2MjYzNjQ2NTY2PjwzMDMxMzIzMzM0MzUzNjM3MzgzOTYxNjI2MzY0NjU2Nj5dL0VuY3J5cHQgNSAw" +
  "IFI+PgpzdGFydHhyZWYKNDE5CiUlRU9G";

export function createDocumentScanner(config: DocumentScannerConfig): DocumentScanner {
  const timeoutMs = config.timeoutMs ?? 90_000;
  if (!/^[A-Za-z0-9.:_-]{1,253}$/.test(config.host)) throw new Error("Invalid document scanner host.");
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65_535) throw new Error("Invalid document scanner port.");
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 120_000) throw new Error("Invalid document scanner timeout.");

  function ask(command: string, body?: Uint8Array): Promise<string> {
    return new Promise((resolve, reject) => {
      const socket = connect({ host: config.host, port: config.port });
      let reply = Buffer.alloc(0);
      let done = false;
      const finish = (error?: ScannerError): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        socket.destroy();
        if (error !== undefined) reject(error);
        else resolve(reply.subarray(0, -1).toString("utf8"));
      };
      const timer = setTimeout(() => finish(new ScannerError("unavailable", "The scanner did not answer in time.")), timeoutMs);

      socket.on("connect", () => {
        socket.write(`z${command}\0`);
        if (body === undefined) return;
        for (let start = 0; start < body.byteLength; start += CHUNK_BYTES) {
          const chunk = body.subarray(start, start + CHUNK_BYTES);
          const size = Buffer.alloc(4);
          size.writeUInt32BE(chunk.byteLength);
          socket.write(size);
          socket.write(chunk);
        }
        socket.write(Buffer.alloc(4));
      });
      socket.on("data", (data) => {
        reply = Buffer.concat([reply, data]);
        // A whole answer ends in a zero byte. Anything shorter was cut off.
        if (reply.at(-1) === 0) finish();
        else if (reply.byteLength > MAX_REPLY_BYTES) finish(new ScannerError("invalid_response", "The scanner's answer was too long."));
      });
      socket.on("error", () => finish(new ScannerError("unavailable", "The scanner could not be reached.")));
      socket.on("close", () => finish(new ScannerError("unavailable", "The scanner closed the connection without a full answer.")));
    });
  }

  async function scan(bytes: Uint8Array): Promise<DocumentScanResult> {
    // The scanner calls nothing at all "OK". That is not a scan.
    if (bytes.byteLength === 0) throw new ScannerError("invalid_response", "There is nothing to scan.");
    const reply = await ask("INSTREAM", bytes);
    if (reply === "stream: OK") return { verdict: "clean" };
    const found = /^stream: ([^\n]{1,300}) FOUND$/.exec(reply)?.[1];
    if (found === undefined) throw new ScannerError("invalid_response", "The scanner answered with an error.");
    const name = found.replace(/[^A-Za-z0-9_.:()-]/g, "_").slice(0, 200);
    return /^Heuristics\.(Encrypted|Limits\.Exceeded)\./.test(name) ? { verdict: "uncheckable", name } : { verdict: "malware", name };
  }

  return {
    scan,

    async status(): Promise<DocumentScannerStatus> {
      const match = /^(ClamAV [\w.+-]{1,40})\/(\d{1,10})\/(\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4})$/.exec(await ask("VERSION"));
      // The scanner runs in UTC and does not say so.
      const at = new Date(`${match?.[3] ?? ""} UTC`);
      if (match === null || Number.isNaN(at.getTime())) {
        throw new ScannerError("invalid_response", "The scanner did not say which signatures it has.");
      }
      return { engine: match[1] as string, signatures: match[2] as string, signaturesAt: at };
    },

    async selfCheck(): Promise<void> {
      const virus = await scan(Buffer.from(HARMLESS_TEST_FILE.join("")));
      const locked = await scan(Buffer.from(LOCKED_PDF, "base64"));
      if (virus.verdict !== "malware" || locked.verdict !== "uncheckable") {
        throw new ScannerError("configuration", "The scanner missed a test file, so its answers cannot be trusted.");
      }
    }
  };
}
