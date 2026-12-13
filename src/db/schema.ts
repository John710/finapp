import { dialect } from "./dialect.ts";
import * as mysqlSchema from "./schema-mysql/index.ts";
import * as pgSchema from "./schema-pg/index.ts";
import * as sqliteSchema from "./schema-sqlite/index.ts";

/**
 * The active dialect's tables, typed as the sqlite copy: the three schemas are
 * shape-identical conversions, so application code imports the tables from
 * here once and never branches on the dialect (the HomeHub pattern).
 */
export const schema = (dialect === "pg"
  ? pgSchema
  : dialect === "mysql"
    ? mysqlSchema
    : sqliteSchema) as unknown as typeof sqliteSchema;

/**
 * The same tables without the sqlite typing cast: the drizzle adapter of
 * better-auth needs the schema in the driver's own dialect shape.
 */
export const dialectSchema =
  dialect === "pg" ? pgSchema : dialect === "mysql" ? mysqlSchema : sqliteSchema;
