import { convexTest, type TestConvex } from "convex-test";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
export type T = TestConvex<typeof schema>;

/** Une base neuve. `seed` : avec les données fictives de démonstration. `me` appelle les fonctions en tant qu'Aïssa. */
export async function hub(seed = true) {
  const t = convexTest(schema, modules);
  if (seed) await t.mutation(internal.seed.demo, {});
  const ids = await t.run(async (ctx) => {
    const had = await ctx.db.query("users").first();
    const userId: Id<"users"> = had?._id ?? (await ctx.db.insert("users", { name: "Aïssa", email: "aissa@example.com", role: "admin" }));
    const now = Date.now();
    const sid = await ctx.db.insert("authSessions", { userId, tokenHash: "test", createdAt: now, lastUsedAt: now, expiresAt: now + 86_400_000 });
    return { userId, sid };
  });
  return { t, me: t.withIdentity({ subject: ids.userId, sid: ids.sid }), ...ids };
}
