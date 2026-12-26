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
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.alias = {
        ...config.resolve.alias,
        'sharp$': false,
        'onnxruntime-node$': false,
      };
    }
    return config;
  },
};

export default nextConfig;
