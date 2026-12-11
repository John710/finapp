/**
 * FinApp — fetch with the SSRF guard applied at connect time (the HomeHub
 * lib/http.ts pattern, minus the outbound-proxy support FinApp does not
 * have): the resolver checks exactly the address the TCP connection will
 * use, so the window between a separate dns.lookup and the request
 * (DNS rebinding) is closed, redirects included.
 */
import dns from "node:dns";
import { Agent, fetch } from "undici";
import { assertAddressAllowed } from "./ssrf.ts";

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

/** fetch through the guarded dispatcher (SSRF-checked at connect time). */
export function guardedFetch(url: string | URL, init: RequestInit = {}) {
  return fetch(url, { ...init, dispatcher: getDispatcher() } as never);
}
