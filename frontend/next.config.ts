import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // next-auth's OAuth library still calls the deprecated url.parse(). Node hides
  // that warning (DEP0169) for code in node_modules, but bundling moves the code
  // into .next, where it looks like ours. Load it from node_modules instead.
  serverExternalPackages: ['openid-client'],
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
        port: '',
        pathname: '/**',
      },
    ],
  },
};

export default nextConfig;
