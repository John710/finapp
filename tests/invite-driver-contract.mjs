/** C03 CAS and compensation proof on migrated application tables and real SQL drivers. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { affectedRows } from "../src/lib/db-result.ts";
import { createInviteLease, unreferencedUserWhere } from "../src/lib/invite-lease.ts";

export async function inviteDriverContract(test, { db, schema, dialect, app, insertReturning }) {
  const users = app === "homehub" ? schema.user : schema.users;
  const invitations =
    app === "homehub" ? schema.invite : app === "familee" ? schema.invitations : schema.invites;
  const credential = app === "familee" ? schema.accounts : schema.account;
  const insert = (table, values) =>
    insertReturning(
      table,
      { ...(app === "homehub" ? { id: randomUUID() } : {}), ...values },
      table.id,
    );
  const freshUser = () =>
    insert(users, {
      ...(app === "familee" ? { id: randomUUID() } : {}),
      email: `${randomUUID()}@example.com`,
      name: "Fixture",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  const owner = await freshUser();
  // MySQL DATETIME(0) rounds fractional writes; align the fixture clock to stored precision.
  let time = Math.floor(Date.now() / 1000) * 1000;
  const stamp = (value) =>
    app === "finapp" || app === "fitapp"
      ? new Date(value).toISOString().slice(0, -1).replace("T", " ")
      : new Date(value);
  const consumedAt = app === "familee" ? "acceptedAt" : "usedAt";
  const consumedBy = app === "familee" ? "acceptedBy" : "usedBy";
  const lease = createInviteLease(
    {
      columns: {
        id: invitations.id,
        consumedAt: invitations[consumedAt],
        consumedBy: invitations[consumedBy],
        expiresAt: invitations.expiresAt,
        reservationToken: invitations.reservationToken,
        reservedUntil: invitations.reservedUntil,
        ...(app === "familee" ? { revokedAt: invitations.revokedAt } : {}),
      },
      time: stamp,
      update(patch, where) {
        return db
          .update(invitations)
          .set({
            reservationToken: patch.reservationToken,
            reservedUntil: patch.reservedUntil === null ? null : stamp(patch.reservedUntil),
            ...(patch.consumedAt === undefined
              ? {}
              : { [consumedAt]: patch.consumedAt === null ? null : stamp(patch.consumedAt) }),
            ...(patch.consumedBy === undefined ? {} : { [consumedBy]: patch.consumedBy }),
          })
          .where(where);
      },
    },
    () => time,
  );
  const tree =
    app === "familee"
      ? await insert(schema.trees, {
          slug: `fixture-${randomUUID()}`,
          title: "Fixture",
          createdBy: owner.id,
        })
      : undefined;
  async function invitation(extra = {}) {
    const code = randomUUID();
    return insert(invitations, {
      ...(app === "familee"
        ? {
            treeId: tree.id,
            email: "fixture@example.com",
            tokenHash: code.padEnd(64, "0"),
            invitedBy: owner.id,
          }
        : { code, createdBy: owner.id }),
      createdAt: stamp(time - 60_000),
      expiresAt: stamp(time + 600_000),
      ...extra,
    });
  }
  const discard = (id) =>
    db.delete(users).where(unreferencedUserWhere(users.id, id, schema, dialect));
  await test.test("CAS fences stale commit/release and safely undoes its own receipt", async () => {
    const invite = await invitation(),
      user = await freshUser();
    const old = await lease.reserve(invite.id);
    assert.ok(old);
    time += 120_000;
    const next = await lease.reserve(invite.id);
    assert.ok(next);
    assert.equal(await lease.commit(old, user.id), false);
    assert.equal(await lease.release(old), false);
    assert.equal(await lease.commit(next, user.id, true), true);
    assert.equal(
      affectedRows(await discard(user.id)),
      0,
      "Own receipt is still a reference before detaching",
    );
    assert.equal(
      await lease.rollbackCreated(
        next,
        user.id,
        async () => affectedRows(await discard(user.id)) === 1,
      ),
      true,
    );
    assert.equal((await db.select().from(users).where(eq(users.id, user.id))).length, 0);
    const retry = await lease.reserve(invite.id);
    assert.ok(retry);
    assert.equal(await lease.release(retry), true);
  });
  await test.test("expired and revoked invitations cannot be claimed", async () => {
    const expired = await invitation({ expiresAt: stamp(time) });
    assert.equal(await lease.reserve(expired.id), null);
    if (app === "familee") {
      const revoked = await invitation({ revokedAt: stamp(time) });
      assert.equal(await lease.reserve(revoked.id), null);
    }
  });
  await test.test(
    "credential and domain references block compensation without cascading",
    async () => {
      const authUser = await freshUser();
      const values = {
        userId: authUser.id,
        providerId: "credential",
        accountId: String(authUser.id),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      if (app !== "finapp" && app !== "fitapp") values.id = randomUUID();
      await db.insert(credential).values(values);
      assert.equal(affectedRows(await discard(authUser.id)), 0);
      assert.equal(
        (await db.select().from(credential).where(eq(credential.userId, authUser.id))).length,
        1,
      );
      const domainUser = await freshUser();
      if (app === "homehub")
        await insert(schema.page, {
          userId: domainUser.id,
          title: "Fixture",
          slug: "fixture",
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      else if (app === "familee")
        await insert(schema.trees, {
          slug: `fixture-${randomUUID()}`,
          title: "Fixture",
          createdBy: domainUser.id,
        });
      else if (app === "fitapp")
        await insert(schema.products, {
          userId: domainUser.id,
          name: "Fixture",
          source: "custom",
          unitKind: "g",
          kcal: "100",
        });
      else await insert(schema.accounts, { userId: domainUser.id, name: "Fixture", type: "cash" });
      assert.equal(affectedRows(await discard(domainUser.id)), 0);
      assert.equal((await db.select().from(users).where(eq(users.id, domainUser.id))).length, 1);
      const unreferenced = await freshUser();
      assert.equal(affectedRows(await discard(unreferenced.id)), 1);
    },
  );
}
