import { spawn, spawnSync } from "node:child_process";
import path from "node:path";

/** Run domain migrations and forward termination to the standalone server. */
export function startApplication(migration, skip = false) {
  if (!skip) {
    const result = spawnSync(process.execPath, [migration], { stdio: "inherit", env: process.env });
    if (result.error || result.status !== 0) process.exit(result.status ?? 1);
  }
  const server = spawn(process.execPath, [path.join(process.cwd(), "server.js")], {
    stdio: "inherit",
    env: process.env,
  });
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => server.kill(signal));
  server.on("error", () => {
    console.error("[startup] Server could not start");
    process.exit(1);
  });
  server.on("exit", (code, signal) =>
    process.exit(code ?? (signal === "SIGTERM" ? 143 : signal === "SIGINT" ? 130 : 1)),
  );
}
