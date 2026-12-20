import { NextResponse } from "next/server";
import { fetchLatestReleaseVersion } from "@/lib/release-check";
export async function GET() {
  return NextResponse.json({ latest: await fetchLatestReleaseVersion() });
}
