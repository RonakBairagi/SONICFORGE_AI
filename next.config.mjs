/** @type {import('next').NextConfig} */
const isDesktopBuild = process.env.SONICFORGE_DESKTOP_BUILD === '1';

const nextConfig = {
  reactStrictMode: true,
  // Only produce Next.js standalone runtime for desktop builds; Vercel web build stays unchanged.
  ...(isDesktopBuild ? { output: 'standalone' } : {}),
  experimental: {
    serverActions: {
      bodySizeLimit: '50mb',
    },
  },
};

export default nextConfig;

