/** Shared release cache behavior under concurrent requests, errors, and clock changes. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { createReleaseClient } from "@/lib/release-client";

it("shares an in-flight lookup and expiry across callers", async () => {
  let now = 0;
  let calls = 0;
  let answer!: (response: Response) => void;
  const latest = createReleaseClient({
    repository: "fixture/project",
    userAgent: "fixture",
    now: () => now,
    fetch: async (url, init) => {
      assert.equal(url, "https://api.github.com/repos/fixture/project/releases/latest");
      assert.equal(new Headers(init?.headers).get("user-agent"), "fixture");
      calls++;
      return new Promise<Response>((resolve) => {
        answer = resolve;
      });
    },
  });
  const first = latest();
  const concurrent = latest();
  assert.equal(calls, 1);
  answer(Response.json({ tag_name: "v2.3.4" }));
  assert.deepEqual(await Promise.all([first, concurrent]), ["2.3.4", "2.3.4"]);
  now = 21_599_999;
  assert.equal(await latest(), "2.3.4");
  now++;
  const afterExpiry = latest();
  answer(Response.json({ tag_name: "v2.3.5" }));
  assert.equal(await afterExpiry, "2.3.5");
  assert.equal(calls, 2);
});

it("retries a failed lookup after the shorter TTL or a clock rollback", async () => {
  let now = 10;
  let calls = 0;
  const latest = createReleaseClient({
    repository: "fixture/project",
    userAgent: "fixture",
    now: () => now,
    fetch: async () => {
      calls++;
      return calls === 1
        ? new Response(null, { status: 503 })
        : Response.json({ tag_name: "v1.2.3" });
    },
  });
  assert.equal(await latest(), null);
  now += 599_999;
  assert.equal(await latest(), null);
  assert.equal(calls, 1);
  now++;
  assert.equal(await latest(), "1.2.3");
  now = 0;
  assert.equal(await latest(), "1.2.3");
  assert.equal(calls, 3);
});
