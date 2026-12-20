import assert from "node:assert/strict";
import test from "node:test";

import { safeNextPath } from "@/lib/safe-next";

test("keeps paths inside the site, including the query and fragment", () => {
  assert.equal(safeNextPath("/trees/smith/members"), "/trees/smith/members");
  assert.equal(safeNextPath("/trees/smith?q=anna#top"), "/trees/smith?q=anna#top");
  assert.equal(safeNextPath("/p/home?x=1#widget"), "/p/home?x=1#widget");
  assert.equal(safeNextPath("/"), "/");
});

test("uses the default or the caller-supplied landing page", () => {
  assert.equal(safeNextPath(undefined), "/");
  assert.equal(safeNextPath("", "/trees"), "/trees");
});

test("an address with a scheme or a host is refused", () => {
  for (const raw of [
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "trees",
  ]) {
    assert.equal(safeNextPath(raw, "/trees"), "/trees", JSON.stringify(raw));
  }
});

test("a tab, a line break or any control character cannot hide a second slash", () => {
  // What ?next=%2F%09%2Fevil.example arrives as once the query is decoded.
  assert.equal(safeNextPath("/\t/evil.example"), "/");
  for (const char of ["\n", "\r", "\u0000", "\u001f", "\u007f", " ", "\u00a0", "\u2028"]) {
    const raw = `/${char}/evil.example`;
    assert.equal(safeNextPath(raw, "/trees"), "/trees", JSON.stringify(raw));
  }
  assert.equal(safeNextPath("/trees/smith\n"), "/");
});
