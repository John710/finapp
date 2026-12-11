import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bestScore, matchesQuery, normalizeQuery, scoreMatch } from "../src/lib/search.ts";

/**
 * The panel search matching: exact beats prefix beats substring beats subsequence, and
 * Cyrillic queries match case-insensitively like Latin ones.
 */
describe("scoreMatch", () => {
  it("ranks exact, prefix, substring and subsequence in that order", () => {
    assert.equal(scoreMatch("Files", "files"), 0);
    assert.equal(scoreMatch("Fileserver", "files"), 1);
    assert.equal(scoreMatch("My Files", "files"), 2);
    assert.equal(scoreMatch("Frogs In Lakes", "files"), 3);
    assert.equal(scoreMatch("Photos", "files"), null);
  });

  it("is case-insensitive, including Cyrillic", () => {
    assert.equal(scoreMatch("НАСТРОЙКИ", "настройки"), 0);
    assert.equal(scoreMatch("Мой Дом", "дом"), 2);
    assert.equal(matchesQuery("Страница", "стра"), true);
  });

  it("an empty query matches nothing", () => {
    assert.equal(scoreMatch("anything", ""), null);
    assert.equal(scoreMatch("anything", "   "), null);
    assert.equal(matchesQuery("anything", ""), false);
  });

  it("bestScore takes the best field", () => {
    assert.equal(bestScore(["nothing here", "Files"], "files"), 0);
    assert.equal(bestScore(["nothing", "some files"], "files"), 2);
    assert.equal(bestScore(["nothing"], "files"), null);
  });

  it("normalizeQuery trims and lowercases", () => {
    assert.equal(normalizeQuery("  Files "), "files");
  });
});
