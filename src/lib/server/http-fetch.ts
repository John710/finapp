/**
 * FinApp — fetch with the SSRF guard applied at connect time, and with the
 * HomeHub lib/http.ts redirect rules (the suite pattern, minus the
 * outbound-proxy support FinApp does not have): the resolver checks exactly
 * the address the TCP connection will use on every hop, credentials never
 * cross an origin boundary, and a request body is never forwarded to another
 * origin. A caller that passes `redirect: "manual"` (web-push delivery) gets
 * the first response untouched, redirects included.
 */
import dns from "node:dns";
import { Agent, fetch } from "undici";
import { assertAddressAllowed, assertUrlAllowed } from "./ssrf.ts";

let dispatcher: Agent | undefined;

function getDispatcher(): Agent {
  dispatcher ??= new Agent({ connect: { lookup: guardedLookup } });
  return dispatcher;
}

type GuardedLookup = (
  hostname: string,
  options: dns.LookupOptions,
  callback: (
    err: NodeJS.ErrnoException | null,
    address: string | dns.LookupAddress[],
    family?: number,
  ) => void,
) => void;

/** Resolver that checks the address at connect time. */
const guardedLookup: GuardedLookup = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true } as dns.LookupAllOptions, (err, addresses) => {
    if (err) {
      callback(err, []);
      return;
    }
    try {
      for (const entry of addresses) assertAddressAllowed(entry.address, hostname);
    } catch (checkErr) {
      callback(checkErr as NodeJS.ErrnoException, []);
      return;
    }
    if (options.all) {
      callback(null, addresses);
      return;
    }
    const first = addresses[0];
    if (!first) {
      callback(new Error(`Host ${hostname} does not resolve to an address`), []);
      return;
    }
    callback(null, first.address, first.family);
  });
};

const BODY_HEADERS = ["content-type", "content-length", "content-encoding"];
const MAX_REDIRECTS = 5;

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

/** fetch through the guarded dispatcher, with redirects walked by hand (see the header). */
export async function guardedFetch(url: string | URL, init: RequestInit = {}) {
  const start = String(url);
  await assertUrlAllowed(start);

  const {
    redirect,
    signal,
    headers: initHeaders,
    body: initBody,
    method: initMethod,
    ...rest
  } = init;
  if (redirect === "manual" || redirect === "error") {
    return fetch(start, {
      ...rest,
      method: initMethod,
      headers: initHeaders,
      body: initBody,
      signal,
      dispatcher: getDispatcher(),
      redirect: "manual",
    } as never);
  }

  let currentUrl = start;
  let currentMethod = initMethod ?? "GET";
  let currentBody: BodyInit | null | undefined = initBody ?? undefined;
  let currentHeaders: Record<string, string> | undefined =
    initHeaders instanceof Headers
      ? Object.fromEntries(initHeaders.entries())
      : (initHeaders as Record<string, string> | undefined);

  for (let hop = 0; ; hop++) {
    await assertUrlAllowed(currentUrl);
    const response = await fetch(currentUrl, {
      ...rest,
      method: currentMethod,
      headers: currentHeaders,
      body: currentBody,
      signal,
      dispatcher: getDispatcher(),
      redirect: "manual",
    } as never);

    const location = response.headers.get("location");
    if (!isRedirect(response.status) || !location) return response;

    await response.body?.cancel().catch(() => {});
    if (hop >= MAX_REDIRECTS) throw new Error(`Too many redirects (${MAX_REDIRECTS})`);

    let next: URL;
    try {
      next = new URL(location, currentUrl);
    } catch {
      throw new Error(`Invalid redirect address: ${location}`);
    }

    // 303 and POST redirects 301/302 become a GET without a body (as in a browser).
    if (
      response.status === 303 ||
      ((response.status === 301 || response.status === 302) &&
        currentMethod.toUpperCase() === "POST")
    ) {
      currentMethod = "GET";
      if (currentHeaders) {
        currentHeaders = Object.fromEntries(
          Object.entries(currentHeaders).filter(
            ([name]) => !BODY_HEADERS.includes(name.toLowerCase()),
          ),
        );
      }
      currentBody = undefined;
    }

    // Header names are user-configurable (API keys need not use Authorization).
    // Never carry any caller headers to another origin, even on a later hop.
    if (next.origin !== new URL(currentUrl).origin) {
      if (currentBody !== undefined && currentBody !== null) {
        throw new Error("Cannot redirect a request body to another origin");
      }
      currentHeaders = undefined;
    }

    currentUrl = next.toString();
  }
}
