import { NextResponse } from "next/server";
import { db } from "@/db/index";
import { schema } from "@/db/schema";

/** Public: whether the instance still waits for its first account. */
export async function GET() {
  const rows = await db.select({ id: schema.users.id }).from(schema.users).limit(1);
  return NextResponse.json(
    { required: rows.length === 0 },
    { headers: { "Cache-Control": "no-store" } },
  );
}
