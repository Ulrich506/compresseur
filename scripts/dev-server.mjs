// Serveur Vite de développement, avec une CSP aussi stricte que possible.
import { randomBytes } from 'node:crypto';
import { createServer } from 'vite';

/**
 * Le client HMR de Vite injecte les feuilles de style dans des balises <style>,
 * et le greffon React un court script. Plutôt que d'ouvrir `unsafe-inline`, un
 * nonce aléatoire n'autorise que ces balises. Rien de ceci n'existe dans
 * l'application distribuée, dont la CSP est dans `electron/main/app-protocol.ts`.
 */
export async function startDevServer() {
  const nonce = randomBytes(16).toString('base64');
  const policy = (host) =>
    [
      "default-src 'none'",
      `script-src 'self' 'nonce-${nonce}'`,
      `style-src 'self' 'nonce-${nonce}'`,
      "font-src 'self'",
      "img-src 'self' data:",
      `connect-src 'self' ws://${host}`,
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join('; ');
  const server = await createServer({
    server: {
      host: '127.0.0.1',
      // Des milliers de fichiers compilés, sans effet sur l'interface : les surveiller épuise la limite du système.
      watch: { ignored: ['target', 'dist', 'dist-electron', '.toolchain', 'crates', 'mockup'].map((name) => `${process.cwd()}/${name}/**`) },
    },
    html: { cspNonce: nonce },
    plugins: [
      {
        name: 'project-archive-csp',
        configureServer({ middlewares }) {
          middlewares.use((request, response, next) => {
            response.setHeader('Content-Security-Policy', policy(request.headers.host));
            next();
          });
        },
      },
    ],
  });
  await server.listen();
  return { server, url: server.resolvedUrls.local[0] };
}
