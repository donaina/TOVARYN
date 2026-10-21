// Worker workspace foundation.
//
// The first deployable worker is the notification dispatcher. Its runtime lives
// in the API workspace (`apps/api/src/worker/notification-worker-main.ts`)
// because the notification store, dispatcher and outbox publisher are still API
// modules rather than a shared package. It is still a distinct process: start it
// with `npm run start:notification-worker`, never from the API listener.
//
// This package remains the home for future worker processes. It owns no jobs and
// must not claim any until they are implemented here.
process.stdout.write("TOVARYN worker foundation; the notification worker is started separately.\n");
export {};
