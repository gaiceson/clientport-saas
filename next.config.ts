import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pages keep their request-time work (session, database) inside <Suspense>, and nothing uses
  // `use cache`, so this flag can be turned off if a deployment adapter does not support it yet.
  cacheComponents: true,
  partialPrefetching: true,
  // Loaded by Node at runtime instead of being bundled. drizzle-orm/better-sqlite3 imports the
  // optional native better-sqlite3 package; bundling it would make the build fail wherever that
  // package could not be installed, even when the deployment uses libSQL.
  serverExternalPackages: ["drizzle-orm"],
  experimental: {
    serverActions: {
      // Client file uploads go through a server action. 10 MB per file plus multipart overhead.
      bodySizeLimit: "11mb",
    },
    // Same ceiling for request bodies buffered on their way through proxy.ts.
    proxyClientMaxBodySize: "11mb",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Browsers only honour this over https, so it is harmless on a plain-http development server.
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          // No framing, no plugins, no <base> hijacking. Scripts and styles are not restricted here.
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
        ],
      },
      {
        // File downloads carry a portal token in the query string, and nothing under /api belongs in a search index.
        source: "/api/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        // A portal URL is a credential: never send it as a referrer, never index it.
        source: "/p/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
