import { accountMailEnabled } from "@/lib/account-mail";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { enabled: accountMailEnabled },
    {
      headers: { "Cache-Control": "no-store" },
    },
  );
}
