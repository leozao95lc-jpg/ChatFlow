import type { NextConfig } from "next";

/**
 * Cabeçalhos de segurança em todas as respostas.
 * - frame-ancestors/X-Frame-Options: ninguém embute o ChatFlow (clickjacking).
 * - nosniff, Referrer-Policy, Permissions-Policy: reduzem vazamento e abuso do navegador.
 * - HSTS: só HTTPS (a Vercel já serve HTTPS; localhost ignora).
 * Sem CSP de scripts estrita: o Next injeta scripts inline e quebraria a tela.
 */
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
