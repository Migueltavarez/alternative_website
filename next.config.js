/** @type {import('next').NextConfig} */

const securityHeaders = [
  // Prevent clickjacking
  { key: 'X-Frame-Options', value: 'DENY' },
  // Prevent MIME-type sniffing
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Control referrer information
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Disable browser features not needed
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=()',
  },
  // Force HTTPS (only active over HTTPS)
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
  // Content-Security-Policy
  // unsafe-inline is required for Next.js hydration scripts and Tailwind CSS
  // No unsafe-eval — meaningful XSS protection against injected eval-based payloads
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      // Dev only: Next.js Fast Refresh needs eval; production keeps it blocked
      `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''} https://chat.alt3dstudio.com`,
      "style-src 'self' 'unsafe-inline' https://chat.alt3dstudio.com",
      "img-src 'self' data: blob: https://images.unsplash.com https://lh3.googleusercontent.com https://cdn.shopify.com https://chat.alt3dstudio.com",
      "font-src 'self' data: https://chat.alt3dstudio.com",
      "connect-src 'self' https://cdn.shopify.com https://chat.alt3dstudio.com wss://chat.alt3dstudio.com",
      "frame-src https://chat.alt3dstudio.com",
      "worker-src 'self' blob: https://chat.alt3dstudio.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join('; '),
  },
];

const nextConfig = {
  output: 'standalone',
  images: {
    domains: ['images.unsplash.com', 'lh3.googleusercontent.com', 'cdn.shopify.com'],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
  async headers() {
    return [
      // Security headers on all routes
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      // File download headers (override CORS — only allow same-origin)
      {
        source: '/uploads/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Pragma', value: 'no-cache' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
