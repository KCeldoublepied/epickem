import path from 'node:path';
import { fileURLToPath } from 'node:url';

const monorepoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * En ligne, le site (Vercel) et l'API (Render) sont sur deux domaines différents : le navigateur
 * n'enverrait pas le cookie de session (SameSite=Lax). Avec API_PROXY_TARGET, le site relaie
 * /api/* vers l'API : le navigateur ne voit qu'un seul domaine et le cookie reste first-party.
 * Dans ce cas, NEXT_PUBLIC_API_URL vaut /api. Sans API_PROXY_TARGET (local, Docker), pas de relais.
 * Lu au moment du build : à définir avant de construire le site.
 */
const apiProxyTarget = process.env.API_PROXY_TARGET?.replace(/\/+$/, '');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Serveur autonome pour l'image Docker (apps/web/Dockerfile).
  output: 'standalone',
  // Racine du monorepo : permet d'inclure les packages partagés (packages/*) dans le build autonome.
  outputFileTracingRoot: monorepoRoot,
  async rewrites() {
    return apiProxyTarget
      ? [{ source: '/api/:path*', destination: `${apiProxyTarget}/:path*` }]
      : [];
  },
};

export default nextConfig;
