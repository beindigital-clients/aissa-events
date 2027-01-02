import type { NextConfig } from "next";

const convex = process.env.NEXT_PUBLIC_CONVEX_URL ?? "";
const dev = process.env.NODE_ENV !== "production";
const essai = process.env.NEXT_PUBLIC_ESSAI === "1";
const convexHosts = [...(convex ? [convex, convex.replace(/^http/, "ws")] : []), ...(essai ? ["http://127.0.0.1:*", "ws://127.0.0.1:*"] : [])];

/** L'application ne charge rien d'ailleurs que de Convex et, pour les photos du site, de Sanity. */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : " 'wasm-unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https://cdn.sanity.io ${convexHosts.join(" ")}`,
  "font-src 'self' data:",
  `connect-src 'self' blob: data: ${convexHosts.join(" ")}${dev ? " ws:" : ""}`,
  "worker-src 'self' blob:",
  `frame-src 'self' blob: ${convexHosts.join(" ")}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  turbopack: { root: import.meta.dirname },
  poweredByHeader: false,
  devIndicators: false,
  allowedDevOrigins: ["127.0.0.1", "localhost", "*.localhost"],
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: csp },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
      ],
    },
  ],
};
export default nextConfig;
