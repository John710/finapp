/** Browser contract for disposable suite images. This script starts its own database and server. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const [app, image, playwrightPath] = process.argv.slice(2);
assert.ok(["fitapp", "finapp", "familee", "homehub"].includes(app));
assert.ok(image && playwrightPath);
const { chromium } = await import(pathToFileURL(playwrightPath).href);
const socket = createServer();
await new Promise((resolve) => socket.listen(0, "127.0.0.1", resolve));
const port = socket.address().port;
await new Promise((resolve, reject) =>
  socket.close((error) => (error ? reject(error) : resolve())),
);

const origin = `http://localhost:${port}`;
const signin = app === "familee" || app === "homehub" ? "/sign-in" : "/login";
const health = `${origin}${signin === "/sign-in" ? "/api/health" : "/health"}`;
const name = `suite-auth-browser-${port}`;
const login = "browser_fixture";
const email = "browser@example.com";
const password = "fixture-only-password-456";
const secret = "browser-only-secret-for-disposable-suite-image";
function currentCode(uri) {
  const parsed = new URL(uri);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const base32 = parsed.searchParams.get("secret");
  assert.ok(base32);
  const bits = Array.from(base32.replace(/=+$/, ""), (symbol) =>
    alphabet.indexOf(symbol).toString(2).padStart(5, "0"),
  ).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
let container;
let browser;
try {
  container = execFileSync(
    "docker",
    [
      "run",
      "-d",
      "--name",
      name,
      "--publish",
      `127.0.0.1:${port}:${port}`,
      "-e",
      `PORT=${port}`,
      "-e",
      "HOSTNAME=0.0.0.0",
      "-e",
      "DATABASE_URL=file:/tmp/browser-auth.db",
      "-e",
      "DATA_DIR=/tmp/browser-data",
      "-e",
      "MEDIA_ROOT=/tmp/browser-media",
      "-e",
      `AUTH_SECRET=${secret}`,
      "-e",
      `BETTER_AUTH_SECRET=${secret}`,
      "-e",
      `BASE_URL=${origin}`,
      "-e",
      `BETTER_AUTH_URL=${origin}`,
      "-e",
      `ENCRYPTION_KEY=${"0".repeat(64)}`,
      "-e",
      `APP_ENCRYPTION_KEY=${"0".repeat(64)}`,
      image,
    ],
    { encoding: "utf8" },
  ).trim();
  for (let attempt = 0; attempt < 60; attempt++) {
    if (
      await fetch(health, { redirect: "manual" }).then(
        (reply) => reply.ok,
        () => false,
      )
    )
      break;
    await delay(500);
  }
  assert.ok((await fetch(health, { redirect: "manual" })).ok);

  browser = await chromium.launch({
    executablePath: process.env.SUITE_CHROMIUM || undefined,
  });
  const page = await browser.newPage({
    baseURL: origin,
    locale: "en-US",
    viewport: { width: 390, height: 844 },
  });
  await page.goto("/setup");
  const setup = page.locator("form").filter({ has: page.locator('input[name="username"]') });
  await setup.locator('input[name="username"]').fill(login);
  await setup.locator('input[name="email"]').fill(email);
  await setup.locator('input[name="password"]').fill(password);
  await setup.locator('input[name="passwordConfirm"]').fill(password);
  await setup.locator('button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname.endsWith(signin));

  let backupCode;
  for (const identifier of [login, email]) {
    const form = page.locator("form").filter({ has: page.locator('input[name="identifier"]') });
    await form.locator('input[name="identifier"]').fill(identifier);
    await form.locator('input[name="password"]').fill(password);
    await form.locator('button[type="submit"]').click();
    if (backupCode) {
      await page.getByRole("button", { name: /use backup code|резервный код/i }).click();
      await page.locator('input[name="code"]').fill(backupCode);
      await page.locator('form:has(input[name="code"]) button[type="submit"]').click();
    }
    await page.waitForURL((url) => !url.pathname.endsWith(signin));
    if (backupCode) assert.ok(new URL(page.url()).pathname.endsWith("/settings"));
    await page.goto("/profile");
    const profileEmail = page.locator('input[name="email"][readonly]');
    await profileEmail.waitFor();
    assert.equal(await profileEmail.inputValue(), email);
    await page.goto("/settings");
    await page.locator('nav a[href="#api-keys"]').click();
    await page.waitForFunction(
      () => window.location.hash === "#api-keys" && document.activeElement?.id === "api-keys",
    );

    if (identifier === login) {
      if (app !== "familee") {
        const area = app === "homehub" ? "connections" : "integrations";
        const path = `/settings/${area}`;
        await page.locator(`main a[href$="${path}"]`).first().click();
        await page.waitForURL((url) => url.pathname.endsWith(path));
        await page.waitForFunction(
          () => window.scrollY === 0 && document.activeElement?.id === "settings-page-title",
        );
        await page
          .locator('main a[href$="/settings"], main a[href$="/settings#settings-sections"]')
          .first()
          .click();
        await page.waitForURL((url) => url.pathname.endsWith("/settings"));
      }

      if (app === "finapp") {
        await page.goto("/settings/access");
        const account = page.locator('form:has(input[name="email"]):has(input[type="password"])');
        await account.locator('input[name="username"]').fill("another_fixture");
        await account.locator('input[name="password"]').fill(password);
        await account.locator('input[name="passwordConfirm"]').fill(password);
        await account.locator('input[name="email"]').fill("another@example.com");
        const response = page.waitForResponse(
          (reply) =>
            reply.url().endsWith("/api/v1/admin/users") && reply.request().method() === "POST",
        );
        await account.locator('button[type="submit"]').click();
        const created = await response;
        assert.equal(created.status(), 201, await created.text());
      }

      const enable = await page.request.post("/api/auth/two-factor/enable", {
        headers: { Origin: origin },
        data: { password },
      });
      assert.ok(enable.ok(), await enable.text());
      const factor = await enable.json();
      backupCode = factor.backupCodes?.[0];
      assert.ok(backupCode);
      const verify = await page.request.post("/api/auth/two-factor/verify-totp", {
        headers: { Origin: origin },
        data: { code: currentCode(factor.totpURI) },
      });
      assert.ok(verify.ok(), await verify.text());

      const signedOut = await page.request.post("/api/auth/sign-out", {
        headers: { Origin: origin },
        data: {},
      });
      assert.ok(signedOut.ok(), await signedOut.text());
      await page.goto("/settings");
      await page.waitForURL((url) => url.pathname.endsWith(signin));
    }
  }
  const invitedEmail = "invited@example.com";
  async function post(path, data) {
    const response = await page.request.post(path, { headers: { Origin: origin }, data });
    assert.ok(response.ok(), await response.text());
    return response.json();
  }
  let invitePath;
  if (app === "familee") {
    const slug = "browser-fixture";
    assert.equal((await post("/api/trees", { title: "Browser fixture", slug })).ok, true);
    const invite = await post(`/api/trees/${slug}/invitations`, {
      email: invitedEmail,
      role: "viewer",
    });
    assert.equal(invite.ok, true);
    invitePath = new URL(invite.url, origin).pathname;
  } else if (app === "homehub") {
    const { invite } = await post("/api/invites", { email: invitedEmail });
    invitePath = `/invite/${encodeURIComponent(invite.code)}`;
  } else {
    const invite = await post("/api/v1/invites", { email: invitedEmail });
    invitePath = `/invite?code=${encodeURIComponent(invite.code)}`;
  }
  const invitee = await browser.newPage({ baseURL: origin, locale: "en-US" });
  if (app === "fitapp" || app === "finapp") {
    await invitee.route("**/api/v1/invite/*", (route) => route.fulfill({ status: 503 }), {
      times: 1,
    });
  }
  await invitee.goto(invitePath);
  if (app === "fitapp" || app === "finapp") {
    await invitee.getByRole("button", { name: /try again|повторить/i }).click();
  }
  const invitation = invitee
    .locator("form")
    .filter({ has: invitee.locator('input[name="username"]') });
  const address = invitation.locator('input[name="email"][readonly]');
  await address.waitFor();
  assert.equal(await address.inputValue(), invitedEmail);
  await invitation.locator('input[name="username"]').fill("invited_fixture");
  await invitation.locator('input[name="password"]').fill(password);
  await invitation.locator('input[name="passwordConfirm"]').fill(password);
  await invitation.locator('button[type="submit"]').click();
  await invitee.waitForURL((url) => !url.pathname.includes("/invite"));
  if (app === "fitapp" || app === "finapp") {
    const code = new URL(invitePath, origin).searchParams.get("code");
    const used = await invitee.request.get(`/api/v1/invite/${encodeURIComponent(code)}`);
    assert.equal(used.status(), 409);
  }
  console.log(
    `${app}: setup, username and email sign-in, 2FA, profile, settings and invitations passed`,
  );
} catch (error) {
  if (container) execFileSync("docker", ["logs", "--tail", "20", container], { stdio: "inherit" });
  throw error;
} finally {
  await browser?.close();
  if (container) execFileSync("docker", ["rm", "-f", "-v", container], { stdio: "ignore" });
}
