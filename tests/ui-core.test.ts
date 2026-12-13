/** Shared React/DOM contracts for suite modal, tooltip, dropdown and confirmation behavior. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { after, afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import React, { act, type ReactNode, useEffect, useRef, useState } from "react";

const { JSDOM } = createRequire(import.meta.url)("jsdom");
const dom = new JSDOM("<!doctype html><body></body>", { url: "https://suite.example" });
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
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, SUITE_UI_TEST_PATH: "/" });
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "next/navigation")
      return {
        url: "data:text/javascript,export const usePathname=()=>globalThis.SUITE_UI_TEST_PATH;",
        shortCircuit: true,
      };
    if (specifier === "next-intl" || specifier === "@/lib/i18n")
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
const { DialogShell } = await import("@/components/ui/dialog-shell");
const { Modal } = await import("@/components/modal");
const { Tooltip } = await import("@/components/tooltip");
const { SharedConfirmProvider, useConfirm } = await import("@/components/ui/confirm-dialog");
const { useBodyScrollLock, useEscapeLayer, useFocusTrap } = await import("@/lib/focus-trap");
const { OverlayLayerContext, UI_LAYERS, useOverlayLayer } = await import("@/lib/ui-layers");
const { useDismissable } = await import("@/lib/use-dismissable");
const h = React.createElement;
const mounts: Array<{ unmount: () => Promise<void> }> = [];
async function mount(node: ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let live = true;
  const instance = {
    container,
    async render(next: ReactNode) {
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
afterEach(async () => {
  for (const instance of mounts.splice(0).reverse()) await instance.unmount();
  assert.notEqual(document.body.style.overflow, "hidden", "every body lock must be released");
  document.body.replaceChildren();
  document.body.style.overflow = "";
  Object.assign(globalThis, { SUITE_UI_TEST_PATH: "/" });
});
after(() => {
  hooks.deregister();
  dom.window.close();
});
const button = (text: string, props: Record<string, unknown> = {}) =>
  h("button", { type: "button", ...props }, text);
const shell = (title: string, children: ReactNode, onClose = () => {}) =>
  h(DialogShell, { title, closeLabel: "Close", onClose, children });
function dialog(title: string): HTMLElement {
  const result = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"],[role="alertdialog"]'),
  ).find(
    (element) =>
      document.getElementById(element.getAttribute("aria-labelledby") ?? "")?.textContent === title,
  );
  assert.ok(result, title);
  return result;
}
async function key(keyName: string, shiftKey = false) {
  const event = new dom.window.KeyboardEvent("keydown", {
    key: keyName,
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
  await act(async () => {
    window.dispatchEvent(event);
  });
  return event;
}
function opener() {
  const element = document.createElement("button");
  element.textContent = "Opener";
  document.body.append(element);
  element.focus();
  return element;
}

function EmptyTrapFixture() {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, true);
  return h("div", { ref, id: "empty" });
}
function NestedFixture({
  onInner,
  onOuter,
  innerChildren,
}: {
  onInner: () => void;
  onOuter: () => void;
  innerChildren?: ReactNode;
}) {
  const [inner, setInner] = useState(true);
  return shell(
    "Outer",
    [
      button("Outer control", { key: "control" }),
      inner
        ? h(DialogShell, {
            key: "inner",
            title: "Inner",
            closeLabel: "Close",
            onClose() {
              onInner();
              setInner(false);
            },
            children: innerChildren ?? button("Inner control"),
          })
        : null,
    ],
    onOuter,
  );
}
function MenuFixture() {
  const menu = useDismissable();
  return h(
    "div",
    { ref: menu.ref },
    button("Toggle", { id: "toggle", onClick: menu.toggle }),
    menu.open ? h("span", { id: "menu" }, "Menu") : null,
  );
}
function PaletteScopeFixture({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  const scope = useOverlayLayer(open, UI_LAYERS.palette);
  useBodyScrollLock(open);
  useFocusTrap(ref, open, scope.level, scope);
  useEscapeLayer(
    open,
    () => {
      setOpen(false);
      onClose();
    },
    scope.level,
    scope,
  );
  if (!open) return null;
  return h(
    OverlayLayerContext.Provider,
    { value: scope },
    h(
      "div",
      { ref, role: "dialog", "aria-label": "Palette", style: { zIndex: scope.level } },
      h(MenuFixture),
    ),
  );
}
let confirm: ReturnType<typeof useConfirm>;
function Consumer() {
  confirm = useConfirm();
  return button("Consumer");
}
function AutoConfirmConsumer({ onResult }: { onResult: (value: boolean) => void }) {
  const ask = useConfirm();
  useEffect(() => {
    void ask({ description: "Automatic" }).then(onResult);
  }, [ask, onResult]);
  return null;
}

describe("shared suite modal behavior", () => {
  it("portals the translated Modal adapter outside a clipping container and restores focus", async () => {
    const trigger = opener();
    const instance = await mount(
      h(Modal, { title: "Adapter", onClose() {}, children: button("Inside") }),
    );
    assert.equal(instance.container.querySelector('[role="dialog"]'), null);
    assert.equal(dialog("Adapter").parentElement?.parentElement, document.body);
    assert.equal(document.activeElement?.getAttribute("aria-label"), "common.close");
    assert.equal(document.body.style.overflow, "hidden");
    await instance.unmount();
    assert.equal(document.activeElement, trigger);
  });

  it("wraps Tab in both directions and excludes hidden, disabled and inert controls", async () => {
    await mount(
      shell("Keys", [
        button("First", { key: "first", id: "first" }),
        h("div", { hidden: true, key: "hidden" }, button("Hidden", { id: "hidden" })),
        h("fieldset", { disabled: true, key: "disabled" }, button("Disabled", { id: "disabled" })),
        h("div", { inert: true, key: "inert" }, button("Inert", { id: "inert" })),
        h("div", { style: { display: "none" }, key: "css" }, button("CSS hidden")),
        button("Last", { key: "last", id: "last" }),
      ]),
    );
    const box = dialog("Keys");
    const close = box.querySelector<HTMLButtonElement>('[aria-label="Close"]');
    const last = document.getElementById("last");
    assert.ok(close && last);
    await act(async () => {
      last.focus();
    });
    assert.equal((await key("Tab")).defaultPrevented, true);
    assert.equal(document.activeElement, close);
    await key("Tab", true);
    assert.equal(document.activeElement, last);
  });

  it("keeps an empty trap focusable and recaptures focus moved behind it", async () => {
    const trigger = opener();
    await mount(h(EmptyTrapFixture));
    assert.equal(document.activeElement?.id, "empty");
    assert.equal((await key("Tab")).defaultPrevented, true);
    await act(async () => {
      trigger.focus();
    });
    assert.equal(document.activeElement?.id, "empty");
  });

  it("closes only the visually top nested dialog even when both mount together", async () => {
    const trigger = opener();
    let outerCloses = 0;
    let innerCloses = 0;
    const instance = await mount(
      h(NestedFixture, {
        onInner() {
          innerCloses++;
        },
        onOuter() {
          outerCloses++;
        },
      }),
    );
    assert.equal(dialog("Inner").contains(document.activeElement), true);
    assert.ok(
      Number(dialog("Inner").parentElement?.style.zIndex) >
        Number(dialog("Outer").parentElement?.style.zIndex),
    );
    await key("Escape");
    assert.equal(innerCloses, 1);
    assert.equal(outerCloses, 0);
    assert.equal(dialog("Outer").contains(document.activeElement), true);
    await key("Escape");
    assert.equal(outerCloses, 1);
    await instance.unmount();
    assert.equal(document.activeElement, trigger);
  });

  it("keeps scroll locked across out-of-order closes and preserves the original body style", async () => {
    document.body.style.overflow = "auto";
    const trigger = opener();
    const first = await mount(shell("First", button("First child")));
    const second = await mount(shell("Second", button("Second child")));
    await first.unmount();
    assert.equal(document.body.style.overflow, "hidden");
    assert.equal(dialog("Second").contains(document.activeElement), true);
    await second.unmount();
    assert.equal(document.body.style.overflow, "auto");
    assert.equal(document.activeElement, trigger);
  });

  it("updates close callbacks without refocusing or releasing the lock", async () => {
    let old = 0;
    let latest = 0;
    const instance = await mount(shell("Stable", button("Stay", { id: "stay" }), () => old++));
    const focused = document.getElementById("stay");
    assert.ok(focused);
    await act(async () => focused.focus());
    await instance.render(shell("Stable", button("Stay", { id: "stay" }), () => latest++));
    assert.equal(document.activeElement, focused);
    assert.equal(document.body.style.overflow, "hidden");
    await key("Escape");
    assert.equal(old, 0);
    assert.equal(latest, 1);
  });

  it("lets a dropdown handle Escape before its containing modal and closes it on navigation", async () => {
    let modalCloses = 0;
    const instance = await mount(shell("Menu modal", h(MenuFixture), () => modalCloses++));
    await act(async () => (document.getElementById("toggle") as HTMLButtonElement).click());
    assert.ok(document.getElementById("menu"));
    await key("Escape");
    assert.equal(document.getElementById("menu"), null);
    assert.equal(modalCloses, 0);
    await act(async () => (document.getElementById("toggle") as HTMLButtonElement).click());
    Object.assign(globalThis, { SUITE_UI_TEST_PATH: "/other" });
    await instance.render(shell("Menu modal", h(MenuFixture), () => modalCloses++));
    assert.equal(document.getElementById("menu"), null);
    await key("Escape");
    assert.equal(modalCloses, 1);
  });

  it("renders a focus tooltip above the dialog and describes its trigger", async () => {
    await mount(
      shell(
        "Tooltip",
        h(Tooltip, {
          label: "Long descriptive tooltip",
          children: button("Hint", { id: "hint", "aria-describedby": "existing" }),
        }),
      ),
    );
    const trigger = document.getElementById("hint");
    assert.ok(trigger);
    await act(async () => trigger.focus());
    const tip = document.querySelector<HTMLElement>('[role="tooltip"]');
    assert.ok(tip);
    assert.equal(tip.parentElement, document.body);
    assert.ok(Number(tip.style.zIndex) > Number(dialog("Tooltip").parentElement?.style.zIndex));
    assert.equal(trigger.getAttribute("aria-describedby"), `existing ${tip.id}`);
    await act(async () => trigger.blur());
    assert.equal(document.querySelector('[role="tooltip"]'), null);
  });

  it("gives a dropdown inside a simultaneously nested dialog the first Escape", async () => {
    let inner = 0;
    let outer = 0;
    await mount(
      h(NestedFixture, {
        onInner() {
          inner++;
        },
        onOuter() {
          outer++;
        },
        innerChildren: h(MenuFixture),
      }),
    );
    await act(async () => (document.getElementById("toggle") as HTMLButtonElement).click());
    await key("Escape");
    assert.equal(document.getElementById("menu"), null);
    assert.equal(inner, 0);
    assert.equal(outer, 0);
    assert.ok(dialog("Inner"));
    await key("Escape");
    assert.equal(inner, 1);
    assert.equal(outer, 0);
    await key("Escape");
    assert.equal(outer, 1);
  });

  it("lets a palette's dropdown close before the palette and its underlying modal", async () => {
    let palette = 0;
    let underlying = 0;
    await mount(
      shell(
        "Under palette",
        h(PaletteScopeFixture, {
          onClose() {
            palette++;
          },
        }),
        () => underlying++,
      ),
    );
    await act(async () => (document.getElementById("toggle") as HTMLButtonElement).click());
    await key("Escape");
    assert.equal(document.getElementById("menu"), null);
    assert.equal(palette, 0);
    assert.equal(underlying, 0);
    await key("Escape");
    assert.equal(palette, 1);
    assert.equal(underlying, 0);
    await key("Escape");
    assert.equal(underlying, 1);
  });

  it("does not promote a background menu above a newly opened sibling modal", async () => {
    let background = 0;
    let foreground = 0;
    await mount(shell("Background", h(MenuFixture), () => background++));
    await act(async () => (document.getElementById("toggle") as HTMLButtonElement).click());
    const front = await mount(shell("Foreground", button("Top"), () => foreground++));
    await key("Escape");
    assert.equal(foreground, 1);
    assert.equal(background, 0);
    assert.ok(document.getElementById("menu"));
    await front.unmount();
    await key("Escape");
    assert.equal(document.getElementById("menu"), null);
    assert.equal(background, 0);
    await key("Escape");
    assert.equal(background, 1);
  });

  it("keeps tooltips above dialogs even beyond the normal overlay depth", async () => {
    await mount(
      h(DialogShell, {
        title: "Deep",
        closeLabel: "Close",
        onClose() {},
        layer: UI_LAYERS.tooltip + 5,
        children: h(Tooltip, { label: "Deep hint", children: button("Hint", { id: "deep-hint" }) }),
      }),
    );
    await act(async () => document.getElementById("deep-hint")?.focus());
    const tip = document.querySelector<HTMLElement>('[role="tooltip"]');
    assert.ok(tip);
    assert.ok(Number(tip.style.zIndex) > Number(dialog("Deep").parentElement?.style.zIndex));
  });
});

describe("shared suite confirmation queue", () => {
  const labels = { confirm: "Proceed", cancel: "Cancel", close: "Close" };
  const provider = (text = labels) =>
    h(SharedConfirmProvider, { labels: text, children: h(Consumer) });
  function acceptButton() {
    const result = document.querySelector<HTMLButtonElement>('[role="alertdialog"] .btn-primary');
    assert.ok(result);
    return result;
  }

  it("answers simultaneous requests in order and guards double clicks from the old button", async () => {
    await mount(provider());
    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    let secondAnswered = false;
    await act(async () => {
      first = confirm({ description: "First request" });
      second = confirm({ description: "Second request" });
      void second.then(() => {
        secondAnswered = true;
      });
    });
    const firstButton = acceptButton();
    await act(async () => {
      firstButton.click();
      firstButton.click();
    });
    assert.equal(await first, true);
    assert.equal(secondAnswered, false);
    assert.match(document.body.textContent ?? "", /Second request/);
    await key("Escape");
    assert.equal(await second, false);
  });

  it("settles active and queued requests as false when the provider unmounts", async () => {
    const instance = await mount(provider());
    let requests: Promise<boolean>[] = [];
    await act(async () => {
      requests = [
        confirm({ description: "A" }),
        confirm({ description: "B" }),
        confirm({ description: "C" }),
      ];
    });
    await instance.unmount();
    assert.deepEqual(await Promise.all(requests), [false, false, false]);
    assert.equal(await confirm({ description: "After teardown" }), false);
  });

  it("changes default labels without losing the pending request", async () => {
    const instance = await mount(provider());
    let result!: Promise<boolean>;
    await act(async () => {
      result = confirm({ description: "Pending" });
    });
    await instance.render(provider({ confirm: "Continue", cancel: "Back", close: "Dismiss" }));
    assert.equal(acceptButton().textContent, "Continue");
    assert.ok(document.querySelector('[aria-label="Dismiss"]'));
    await act(async () => acceptButton().click());
    assert.equal(await result, true);
  });

  it("keeps destructive styling and explicit labels while cancelling on the backdrop", async () => {
    await mount(provider());
    let result!: Promise<boolean>;
    await act(async () => {
      result = confirm({
        title: "Delete",
        description: "Danger",
        danger: true,
        confirmLabel: "Delete permanently",
        cancelLabel: "Keep",
      });
    });
    const box = dialog("Delete");
    const descriptionId = box.getAttribute("aria-describedby");
    assert.ok(descriptionId);
    assert.equal(document.getElementById(descriptionId)?.textContent, "Danger");
    assert.equal(box.querySelector(".btn-error")?.textContent, "Delete permanently");
    assert.match(box.textContent ?? "", /Keep/);
    await act(async () =>
      box.parentElement?.dispatchEvent(new dom.window.MouseEvent("mousedown", { bubbles: true })),
    );
    assert.equal(await result, false);
  });

  it("works after StrictMode's setup-cleanup replay", async () => {
    await mount(h(React.StrictMode, null, provider()));
    let result!: Promise<boolean>;
    await act(async () => {
      result = confirm({ description: "Strict" });
    });
    await act(async () => acceptButton().click());
    assert.equal(await result, true);
  });
  it("keeps child-effect requests usable across StrictMode lifecycle replay", async () => {
    const results: boolean[] = [];
    await mount(
      h(
        React.StrictMode,
        null,
        h(SharedConfirmProvider, {
          labels,
          children: h(AutoConfirmConsumer, {
            onResult: (value) => {
              results.push(value);
            },
          }),
        }),
      ),
    );
    assert.deepEqual(results, [false]);
    await act(async () => acceptButton().click());
    assert.deepEqual(results, [false, true]);
  });
});
