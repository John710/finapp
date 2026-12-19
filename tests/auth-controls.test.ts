/** FinApp session adapter contract for the common account menu. */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, it } from "node:test";
import { act } from "react";
import { h, mount } from "./dom-fixture.mjs";

const state = globalThis as typeof globalThis & {
  SUITE_TEST_ROUTER: { replace: (href: string) => void };
  SUITE_AUTH_API: (path: string) => Promise<unknown>;
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/api")
      return {
        url: "data:text/javascript,export const API_BASE='/api/v1';export const api=(...args)=>globalThis.SUITE_AUTH_API(...args);",
        shortCircuit: true,
      };
    return next(specifier, context);
  },
});
const { AuthProvider, useAuth } = await import("@/components/providers/auth-provider");
let current: ReturnType<typeof useAuth>;
function Probe() {
  current = useAuth();
  return h("output", {}, current.user?.login ?? "guest");
}
after(() => hooks.deregister());
it("retains the account and locale on logout failure, then signs out after a successful retry", async () => {
  const routes: string[] = [];
  state.SUITE_TEST_ROUTER = { replace: (href) => routes.push(href) };
  let fail = true;
  state.SUITE_AUTH_API = async (path) => {
    if (path === "/auth/refresh") return { user: { id: 42, login: "Real login", role: "user" } };
    if (path === "/users/logout") {
      if (fail) throw new Error("Offline");
      return {};
    }
    throw new Error(path);
  };
  globalThis.fetch = async () => new Response(JSON.stringify({ required: false }));
  window.localStorage.setItem("lang", "en");
  window.localStorage.setItem("base_currency", "USD");
  await mount(h(AuthProvider, { children: h(Probe) }));
  assert.equal(current.user?.id, 42);
  await act(async () => assert.rejects(current.signOut(), /Offline/));
  assert.equal(current.user?.id, 42);
  assert.equal(window.localStorage.getItem("lang"), "en");
  assert.deepEqual(routes, []);
  fail = false;
  await act(async () => current.signOut());
  assert.equal(current.user, null);
  assert.equal(window.localStorage.getItem("lang"), "en");
  assert.equal(window.localStorage.getItem("base_currency"), null);
  assert.deepEqual(routes, ["/login"]);
});
