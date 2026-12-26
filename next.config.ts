import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  webpack(config) {
    // The companion's standalone build also installs Three. Share a single instance in the app.
    config.resolve.alias['three$'] = require.resolve('three').replace(/three\.cjs$/, 'three.module.js');
    return config;
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: 'https', hostname: 'upload.wikimedia.org' },
      { protocol: 'https', hostname: '*.wikipedia.org' },
    ],
  },
};

export default nextConfig;
