import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { receive } from "./intake";
import { jwkEntry } from "./lib/authCore";

const http = httpRouter();

/** Clés publiques des jetons d'identité : Convex les lit pour vérifier qui appelle (`auth.config.ts`). */
http.route({
  path: "/.well-known/jwks.json",
  method: "GET",
  handler: httpAction(async (ctx) => {
    const keys = await ctx.runQuery(internal.auth.keys_, {});
    return new Response(JSON.stringify({ keys: keys.map(jwkEntry) }), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" } });
  }),
});

/** Demandes envoyées par le site public. */
http.route({ path: "/site/demande", method: "POST", handler: receive });

export default http;
