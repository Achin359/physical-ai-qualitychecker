// The web app only draws pages. Every /api request is passed through to the API service (server/), so the browser
// talks to one address and the session cookie stays first-party. API_URL is where the API service listens.
const raw = process.env.API_URL || 'http://127.0.0.1:4000';
const API_URL = /^https?:\/\//.test(raw) ? raw : `http://${raw}`; // Render hands over host:port

/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  poweredByHeader: false,
  eslint: { ignoreDuringBuilds: true },
  experimental: { externalDir: true }, // shared/ (display helpers and API types) lives next to web/
  async rewrites() { return [{ source: '/api/:path*', destination: `${API_URL}/api/:path*` }]; },
};
