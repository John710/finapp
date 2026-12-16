import { runSecretsMigration } from "./secrets-migration.mjs";

await runSecretsMigration({
  legacy: "finapp",
  keyVariable: "ENCRYPTION_KEY",
  keyEncoding: "hex",
  defaultDatabase: "file:./data/finapp.db",
  targets: [
    {
      table: "users",
      columns: ["coingecko_api_key", "vapid_private_key", "shoutrrr_url"],
      limits: { coingecko_api_key: 255 },
    },
  ],
});
