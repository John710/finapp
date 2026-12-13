/** Shared shell behavior contracts; identical across the three web applications. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { act } from "react";
import { dialog, h, key, mount, themeState } from "./dom-fixture.mjs";

const { ThemeToggle } = await import("@/components/theme-toggle");
const { LocaleSwitcher } = await import("@/components/locale-switcher");
const { ProfileMenu } = await import("@/components/layout/profile-menu");
const { SiteFooter } = await import("@/components/layout/site-footer");
const { SiteHeader } = await import("@/components/layout/site-header");
const { NotificationBell } = await import("@/components/layout/notification-bell");
const { shellLabels, defaultHelpGroups } = await import("@/lib/shell-types");
const labels = shellLabels((key) => key);
const locales = [
  { code: "ru", name: "Русский" },
  { code: "en", name: "English" },
];
function findButton(label: string): HTMLButtonElement {
  const result = Array.from(document.querySelectorAll("button")).find(
    (node) => node.getAttribute("aria-label") === label || node.textContent === label,
  );
  assert.ok(result, label);
  return result;
}
async function click(node: HTMLElement) {
  await act(async () => {
    node.click();
  });
}
function deferred() {
  let resolve!: () => void;
  let reject!: () => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = () => no(new Error("offline"));
  });
  return { promise, resolve, reject };
}
const account = (extra = {}) =>
  h(ProfileMenu, {
    name: "Visible user",
    labels,
    profileHref: "/profile",
    settingsHref: "/settings",
    repositoryHref: "https://example.com/repository",
    issuesHref: "https://example.com/issues",
    documentationHref: "https://example.com/docs",
    helpGroups: defaultHelpGroups(labels),
    locale: "ru",
    locales,
    onLocaleChange: async () => {},
    onSignOut: async () => {},
    ...extra,
  });
describe("shared shell controls", () => {
  it("offers the same three themes and restores focus on Escape", async () => {
    await mount(h(ThemeToggle, { labels }));
    const trigger = findButton("theme");
    await click(trigger);
    assert.deepEqual(
      Array.from(document.querySelectorAll("li button")).map((node) => node.textContent),
      ["lightTheme", "darkTheme", "systemTheme"],
    );
    assert.equal(findButton("systemTheme").getAttribute("aria-current"), "true");
    findButton("darkTheme").focus();
    await key("Escape");
    assert.equal(document.activeElement, trigger);
    assert.equal(document.querySelector("ul"), null);
    await click(trigger);
    await click(findButton("darkTheme"));
    assert.deepEqual(themeState().calls, ["dark"]);
  });
  it("keeps the active locale and performs one asynchronous save", async () => {
    const operation = deferred();
    let saves = 0;
    await mount(
      h(LocaleSwitcher, {
        labels,
        locale: "ru",
        locales,
        onLocaleChange: () => {
          saves++;
          return operation.promise;
        },
      }),
    );
    await click(findButton("language"));
    assert.equal(findButton("Русский").getAttribute("aria-current"), "true");
    const option = findButton("English");
    await act(async () => {
      option.click();
      option.click();
    });
    assert.equal(saves, 1);
    assert.equal(option.disabled, true);
    assert.equal(findButton("language").disabled, true);
    await act(async () => operation.resolve());
    assert.equal(document.querySelector("ul"), null);
  });
  it("lets a failed locale save be retried without losing the selection", async () => {
    let calls = 0;
    await mount(
      h(LocaleSwitcher, {
        labels,
        locale: "ru",
        locales,
        variant: "row",
        onLocaleChange: async () => {
          if (++calls === 1) throw new Error("offline");
        },
      }),
    );
    await click(findButton("language"));
    await click(findButton("English"));
    assert.equal(document.querySelector('[role="alert"]')?.textContent, "error");
    assert.equal(findButton("Русский").getAttribute("aria-current"), "true");
    await click(findButton("English"));
    assert.equal(calls, 2);
    assert.equal(document.querySelector('[role="alert"]'), null);
  });
  it("does not save an unchanged locale", async () => {
    let calls = 0;
    await mount(
      h(LocaleSwitcher, {
        labels,
        locale: "ru",
        locales,
        onLocaleChange: async () => {
          calls++;
        },
      }),
    );
    await click(findButton("language"));
    await click(findButton("Русский"));
    assert.equal(calls, 0);
    assert.equal(document.querySelector("ul"), null);
  });
  it("has a fixed account order, width, routes and identity", async () => {
    await mount(account({ image: "/avatar" }));
    await click(findButton("profile"));
    const menu = document.querySelector(".w-64");
    assert.ok(menu);
    assert.deepEqual(
      Array.from(menu.querySelectorAll("ul > li")).map((node) => node.textContent),
      ["profile", "settings", "star", "reportIssue", "help", "languageru"],
    );
    assert.equal(menu.querySelector('a[href="/profile"]')?.textContent, "profile");
    assert.equal(menu.querySelector('a[href="/settings"]')?.textContent, "settings");
    assert.equal(menu.querySelector("img")?.getAttribute("src"), "/avatar");
    assert.ok(menu.textContent?.includes("Visible user"));
    assert.ok(!menu.textContent?.includes("@"));
  });
  it("closes inline locale choices before the containing account menu", async () => {
    await mount(account());
    const trigger = findButton("profile");
    await click(trigger);
    await click(findButton("language"));
    await key("Escape");
    assert.equal(document.querySelectorAll(".w-64").length, 1);
    assert.equal(document.querySelectorAll("li li").length, 0);
    assert.equal(document.activeElement, findButton("language"));
    await key("Escape");
    assert.equal(document.querySelector(".w-64"), null);
    assert.equal(document.activeElement, trigger);
  });
  it("opens shared help with only implemented shortcuts and restores the account trigger", async () => {
    await mount(account());
    const trigger = findButton("profile");
    await click(trigger);
    await click(findButton("help"));
    const help = dialog("help");
    assert.deepEqual(
      Array.from(help.querySelectorAll("kbd")).map((node) => node.textContent),
      ["Ctrl / Cmd + K", "?", "Esc"],
    );
    assert.equal(
      help.querySelector('a[href="https://example.com/docs"]')?.textContent,
      "documentation",
    );
    await key("Escape");
    assert.equal(document.querySelector('[role="dialog"]'), null);
    assert.equal(document.activeElement, trigger);
  });
  it("ignores the help shortcut while typing in text inputs or rich text", async () => {
    await mount(account());
    const input = document.createElement("input");
    const editor = document.createElement("div");
    editor.setAttribute("contenteditable", "true");
    const text = document.createElement("span");
    editor.append(text);
    document.body.append(input, editor);
    await key("?", false, input);
    await key("?", false, text);
    assert.equal(document.querySelector('[role="dialog"]'), null);
    await key("?", false, document.body);
    assert.ok(dialog("help"));
  });
  it("serializes sign-out attempts and permits retry after failure", async () => {
    const operation = deferred();
    let calls = 0;
    await mount(
      account({
        onSignOut: () => {
          calls++;
          return calls === 1 ? operation.promise : Promise.resolve();
        },
      }),
    );
    await click(findButton("profile"));
    const signOut = findButton("signOut");
    await act(async () => {
      signOut.click();
      signOut.click();
    });
    assert.equal(calls, 1);
    assert.equal(signOut.disabled, true);
    await act(async () => operation.reject());
    assert.equal(document.querySelector('[role="alert"]')?.textContent, "error");
    await click(findButton("signOut"));
    assert.equal(calls, 2);
    assert.equal(document.querySelector(".w-64"), null);
  });
  it("renders a shared footer and identifies a newer release", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({ latest: "999.0.0" }));
    await mount(h(SiteFooter, { name: "Suite", labels }));
    assert.equal(document.querySelector("footer p")?.textContent, "footerNote");
    assert.ok(document.querySelector("footer")?.textContent?.includes("Suite"));
    assert.ok(document.querySelector("footer")?.textContent?.includes("updateAvailable 999.0.0"));
  });
  it("keeps the current version offline and aborts unfinished checks on unmount", async () => {
    let signal: AbortSignal | undefined;
    globalThis.fetch = async (_url, init) => {
      signal = init?.signal ?? undefined;
      throw new Error("offline");
    };
    const instance = await mount(
      h(SiteFooter, { name: "Suite", labels, versionEndpoint: "/version" }),
    );
    assert.ok(document.querySelector("footer")?.textContent?.includes("Suite"));
    assert.ok(!document.querySelector("footer")?.textContent?.includes("updateAvailable"));
    await instance.unmount();
    assert.equal(signal?.aborted, true);
  });
});

describe("shared header and notifications", () => {
  const item = {
    id: 7,
    title: "Budget",
    body: "Limit reached",
    href: "/budget",
    read: false,
    when: "Today",
  };
  const birthday = {
    key: "person",
    href: "/tree/person",
    name: "Person",
    treeTitle: "Family",
    dayLabel: "Today",
    turnsLabel: "Turns 30",
    photoUrl: "/portrait",
  };
  it("uses the same navigation geometry, active state and action order", async () => {
    (globalThis as typeof globalThis & { SUITE_UI_TEST_PATH: string }).SUITE_UI_TEST_PATH =
      "/accounts/one";
    await mount(
      h(SiteHeader, {
        name: "Suite",
        homeHref: "/",
        icon: "Logo",
        links: [{ href: "/accounts", label: "Accounts" }],
        labels,
        search: h("button", {}, "Search"),
        bell: h("button", {}, "Bell"),
        account: h("button", {}, "Account"),
      }),
    );
    const actions = document.querySelector("header .ml-auto");
    assert.deepEqual(
      Array.from(actions?.querySelectorAll("button") ?? []).map(
        (node) => node.getAttribute("aria-label") ?? node.textContent,
      ),
      ["Search", "Bell", "Account", "theme"],
    );
    const desktop = document.querySelector("nav.md\\:flex");
    assert.equal(desktop?.querySelector("a")?.getAttribute("aria-current"), "page");
    await click(findButton("navigation"));
    assert.equal(document.querySelectorAll('nav[aria-label="navigation"]').length, 2);
    await key("Escape");
    assert.equal(document.querySelectorAll('nav[aria-label="navigation"]').length, 1);
    assert.equal(document.activeElement, findButton("navigation"));
  });
  it("shows loading, failure and retry without declaring a failed feed empty", async () => {
    const operation = deferred();
    let calls = 0;
    await mount(
      h(NotificationBell, {
        labels,
        load: async () => {
          calls++;
          await operation.promise;
          return { items: [], unread: 0 };
        },
        markRead: async () => {},
        navigate: () => {},
      }),
    );
    await click(findButton("notifications"));
    assert.ok(document.querySelector('[role="status"]'));
    await act(async () => operation.reject());
    assert.equal(document.querySelector('[role="alert"] span')?.textContent, "error");
    assert.ok(!document.body.textContent?.includes("emptyNotifications"));
    const oldCalls = calls;
    await click(findButton("retry"));
    assert.equal(calls, oldCalls + 1);
  });
  it("combines birthdays and unread items in one bell while preserving their details", async () => {
    await mount(
      h(NotificationBell, {
        labels,
        load: async () => ({ items: [item], unread: 1, birthdays: [birthday] }),
        markRead: async () => {},
        navigate: () => {},
      }),
    );
    assert.equal(findButton("notifications").textContent, "2");
    await click(findButton("notifications"));
    const link = document.querySelector('a[href="/tree/person"]');
    assert.ok(link?.textContent?.includes("Today · Turns 30 · Family"));
    assert.equal(link?.querySelector("img")?.getAttribute("src"), "/portrait");
    assert.equal(document.querySelectorAll('button[aria-label="notifications"]').length, 1);
  });
  it("does not mark failed requests as read and serializes repeated clicks", async () => {
    const operation = deferred();
    let calls = 0;
    await mount(
      h(NotificationBell, {
        labels,
        load: async () => ({ items: [item], unread: 1 }),
        markRead: async () => {
          calls++;
          await operation.promise;
        },
        navigate: () => {},
      }),
    );
    await click(findButton("notifications"));
    const all = findButton("readAll");
    await act(async () => {
      all.click();
      all.click();
    });
    assert.equal(calls, 1);
    await act(async () => operation.reject());
    assert.equal(findButton("notifications").textContent, "1");
    assert.ok(findButton("readAll"));
    assert.ok(document.querySelector('[role="alert"]'));
  });
  it("retains numeric ids, updates a successful read and navigates to its target", async () => {
    const ids: (string | number | null)[] = [];
    const routes: string[] = [];
    await mount(
      h(NotificationBell, {
        labels,
        load: async () => ({ items: [item], unread: 1 }),
        markRead: async (id) => {
          ids.push(id);
        },
        navigate: (href) => {
          routes.push(href);
        },
      }),
    );
    await click(findButton("notifications"));
    const row = Array.from(document.querySelectorAll("li button")).find((node) =>
      node.textContent?.includes("Budget"),
    );
    assert.ok(row);
    await click(row as HTMLElement);
    assert.deepEqual(ids, [7]);
    assert.deepEqual(routes, ["/budget"]);
    assert.equal(findButton("notifications").textContent, "");
  });
  it("aborts feed requests and ignores mark navigation after unmount", async () => {
    const operation = deferred();
    let signal: AbortSignal | undefined;
    const routes: string[] = [];
    const instance = await mount(
      h(NotificationBell, {
        labels,
        load: async (request) => {
          signal = request;
          return { items: [item], unread: 1 };
        },
        markRead: async () => operation.promise,
        navigate: (href) => routes.push(href),
      }),
    );
    await click(findButton("notifications"));
    const row = Array.from(document.querySelectorAll("li button")).find((node) =>
      node.textContent?.includes("Budget"),
    );
    assert.ok(row);
    await click(row as HTMLElement);
    await instance.unmount();
    await act(async () => operation.resolve());
    assert.equal(signal?.aborted, true);
    assert.deepEqual(routes, []);
  });
  it("refuses executable notification links", async () => {
    const routes: string[] = [];
    await mount(
      h(NotificationBell, {
        labels,
        load: async () => ({ items: [{ ...item, href: "javascript:alert(1)" }], unread: 1 }),
        markRead: async () => {},
        navigate: (href) => {
          routes.push(href);
        },
      }),
    );
    await click(findButton("notifications"));
    const row = Array.from(document.querySelectorAll("li button")).find((node) =>
      node.textContent?.includes("Budget"),
    );
    assert.ok(row);
    await click(row as HTMLElement);
    assert.deepEqual(routes, []);
  });
});
