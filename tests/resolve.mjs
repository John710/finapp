/** Shared suite resolver; this module never reads or changes application configuration. */
import { statSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rootUrl = pathToFileURL(`${root}${path.sep}`).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") return nextResolve("next/server.js", context);
    let base;
    if (specifier.startsWith("@/")) {
      base = path.join(root, "src", specifier.slice(2));
    } else if (specifier.startsWith(".") && context.parentURL?.startsWith(rootUrl)) {
      base = fileURLToPath(new URL(specifier, context.parentURL));
    } else {
      return nextResolve(specifier, context);
    }
    for (const candidate of [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      `${base}.mjs`,
      path.join(base, "index.ts"),
    ]) {
      try {
        if (statSync(candidate).isFile()) {
          return {
            url: pathToFileURL(candidate).href,
            importAttributes: candidate.endsWith(".json")
              ? { type: "json" }
              : context.importAttributes,
            shortCircuit: true,
          };
        }
      } catch (error) {
        if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
      }
    }
    return nextResolve(specifier, context);
  },
});
