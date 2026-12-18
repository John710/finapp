/** Shared isolated React/DOM harness. Each test file has its own process and fixture lifetime. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { after, afterEach } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transformSync } from "esbuild";
import React, { act } from "react";

const require = createRequire(import.meta.url);
const { JSDOM } = require("jsdom");
export const dom = new JSDOM("<!doctype html><body></body>", { url: "https://suite.example" });
for (const name of [
  "window",
  "document",
  "navigator",
  "Node",
  "Element",
  "HTMLElement",
  "Event",
  "MouseEvent",
  "KeyboardEvent",
  "FocusEvent",
]) {
  Object.defineProperty(globalThis, name, {
    value: dom.window[name],
    configurable: true,
    writable: true,
  });
}
function themeFixture() {
  const state = { theme: "system", resolvedTheme: "light", calls: [] };
  return {
    ...state,
    setTheme(value) {
      const current = globalThis.SUITE_THEME_STATE;
      current.calls.push(value);
      current.theme = value;
      current.resolvedTheme = value === "dark" ? "dark" : "light";
    },
  };
}
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  SUITE_UI_TEST_PATH: "/",
  SUITE_THEME_STATE: themeFixture(),
});
const reactUrl = pathToFileURL(require.resolve("react")).href;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "next/navigation")
      return {
        url: "data:text/javascript,export const usePathname=()=>globalThis.SUITE_UI_TEST_PATH;export const useRouter=()=>globalThis.SUITE_TEST_ROUTER;",
        shortCircuit: true,
      };
    if (specifier === "next/link")
      return {
        url: `data:text/javascript,${encodeURIComponent(`import React from ${JSON.stringify(reactUrl)}; export default function Link({children,...props}) { return React.createElement("a",props,children); }`)}`,
        shortCircuit: true,
      };
    if (specifier === "next-themes")
      return {
        url: "data:text/javascript,export const useTheme=()=>globalThis.SUITE_THEME_STATE;",
        shortCircuit: true,
      };
    if (specifier === "next-intl" || specifier === "@/i18n/client")
      return {
        url: "data:text/javascript,export const useTranslations=()=>key=>key;export const useT=()=>key=>key;",
        shortCircuit: true,
      };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith(".tsx"))
      return {
        format: "module",
        source: transformSync(readFileSync(fileURLToPath(url), "utf8"), {
          loader: "tsx",
          jsx: "automatic",
          format: "esm",
          target: "esnext",
        }).code,
        shortCircuit: true,
      };
    return next(url, context);
  },
});
const { createRoot } = await import("react-dom/client");
export const h = React.createElement;
const mounts = [];
export async function mount(node) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let live = true;
  const instance = {
    container,
    async render(next) {
      await act(async () => {
        root.render(next);
      });
    },
    async unmount() {
      if (live) {
        live = false;
        await act(async () => root.unmount());
        container.remove();
      }
    },
  };
  mounts.push(instance);
  await instance.render(node);
  return instance;
}
const oldFetch = globalThis.fetch;
afterEach(async () => {
  for (const instance of mounts.splice(0).reverse()) await instance.unmount();
  assert.notEqual(document.body.style.overflow, "hidden", "every body lock must be released");
  document.body.replaceChildren();
  document.body.style.overflow = "";
  globalThis.fetch = oldFetch;
  Object.assign(globalThis, { SUITE_UI_TEST_PATH: "/", SUITE_THEME_STATE: themeFixture() });
});
after(() => {
  hooks.deregister();
  dom.window.close();
});
export const button = (text, props = {}) => h("button", { type: "button", ...props }, text);
export function dialog(title) {
  const result = Array.from(document.querySelectorAll('[role="dialog"],[role="alertdialog"]')).find(
    (element) =>
      document.getElementById(element.getAttribute("aria-labelledby") ?? "")?.textContent === title,
  );
  assert.ok(result, title);
  return result;
}
/** @param {string} keyName @param {boolean} shiftKey @param {EventTarget} target */
export async function key(keyName, shiftKey = false, target = window) {
  const event = new dom.window.KeyboardEvent("keydown", {
    key: keyName,
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
  await act(async () => {
    target.dispatchEvent(event);
  });
  return event;
}
export function opener() {
  const element = document.createElement("button");
  element.textContent = "Opener";
  document.body.append(element);
  element.focus();
  return element;
}
export function themeState() {
  return globalThis.SUITE_THEME_STATE;
}
