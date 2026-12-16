import { createWriteHelpers } from "@/lib/db-write";
import { db, dialect } from "./index.ts";
export const { insertReturning, updateReturning, deleteReturning } = createWriteHelpers(
  db,
  dialect,
  "auto",
);
