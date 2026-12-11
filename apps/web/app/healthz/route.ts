// Liveness for the container healthcheck (issue #137). No auth, no secrets.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export function GET(): NextResponse {
  return NextResponse.json({ status: "up", component: "tovaryn-web" });
}
