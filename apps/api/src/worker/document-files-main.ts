// Document file backup, restore and check (W4.5). Runs once and exits.
// Called by scripts/document-files.sh. Runbook: ops/runbooks/document-storage.md
//
//   backup <folder>    copy files from storage to the folder
//   restore <folder>   copy files from the folder to storage
//   check [folder]     compare storage, or the folder, with records on stdin
//
// Exit 0: complete. 1: files are missing, unreadable or different. 2: did not finish.

import { createS3DocumentStore } from "@tovaryn/document-store-s3";

import { checkFiles, copyFiles, createFolderStore, parseFileRecords } from "../document-files.js";
import { documentKeysFromEnv, documentStoreFromEnv } from "../documents-config.js";

async function readInput(): Promise<string> {
  const parts: Buffer[] = [];
  for await (const part of process.stdin) parts.push(part as Buffer);
  return Buffer.concat(parts).toString("utf8");
}

async function main(): Promise<boolean> {
  const [command, folder] = process.argv.slice(2);
  const storage = () => documentStoreFromEnv(process.env, createS3DocumentStore);
  if ((command === "backup" || command === "restore") && folder) {
    const kept = createFolderStore(folder);
    const summary = command === "backup" ? await copyFiles(storage(), kept) : await copyFiles(kept, storage());
    process.stdout.write(`${JSON.stringify({ command, ...summary })}\n`);
    return summary.different.length === 0;
  }
  if (command === "check") {
    const records = parseFileRecords(await readInput());
    const summary = await checkFiles(records, folder ? createFolderStore(folder) : storage(), documentKeysFromEnv(process.env));
    process.stdout.write(`${JSON.stringify({ command, records: records.length, ...summary })}\n`);
    return summary.missing.length + summary.unreadable.length === 0;
  }
  throw new Error("Use: backup <folder> | restore <folder> | check [folder]");
}

main().then(
  (complete) => { process.exitCode = complete ? 0 : 1; },
  (error: unknown) => {
    process.stderr.write(`document files: ${error instanceof Error ? error.message : "unexpected error."}\n`);
    process.exitCode = 2;
  }
);
