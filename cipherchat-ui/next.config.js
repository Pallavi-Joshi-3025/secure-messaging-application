/** @type {import('next').NextConfig} */
module.exports = {
  reactStrictMode: true,
  experimental: {
    externalDir: true,
  },
  webpack(config) {
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias || {}),
      '.js': ['.ts', '.tsx', '.js'],
    };
    return config;
  },
  // Old URLs from the first version still work.
  async redirects() {
    return [
      { source: '/profile', destination: '/chats?view=settings', permanent: false },
      { source: '/chat/:id', destination: '/chats?c=:id', permanent: false },
    ];
  },
};
