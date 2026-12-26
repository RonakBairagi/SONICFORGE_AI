import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isDesktopBuild = process.env.SONICFORGE_DESKTOP_BUILD === '1';

/** @type {import('next').NextConfig} */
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
    if (isServer) {
      config.resolve.alias = {
        ...config.resolve.alias,
        '@huggingface/transformers$': false,
        'onnxruntime-web$': false,
        'onnxruntime-web/webgpu$': false,
      };
    } else {
      config.resolve.alias = {
        ...config.resolve.alias,
        'sharp$': false,
        'onnxruntime-node$': false,
        '@huggingface/transformers$': path.join(
          __dirname,
          'node_modules/@huggingface/transformers/dist/transformers.web.js'
        ),
        'onnxruntime-web/webgpu$': path.join(
          __dirname,
          'node_modules/onnxruntime-web/dist/ort.webgpu.min.js'
        ),
      };
    }
    return config;
  },
};

export default nextConfig;
