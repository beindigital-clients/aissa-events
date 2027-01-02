/**
 * Comment Convex vérifie le jeton d'identité d'une personne connectée (voir `auth.ts`). Le jeton est signé par le serveur
 * (RS256) ; sa clé publique est servie par `http.ts` à `/.well-known/jwks.json`.
 */
const config = {
  providers: [
    {
      type: "customJwt",
      applicationID: "aissa-hub",
      issuer: process.env.CONVEX_SITE_URL,
      jwks: `${process.env.CONVEX_SITE_URL}/.well-known/jwks.json`,
      algorithm: "RS256",
    },
  ],
};

export default config;
