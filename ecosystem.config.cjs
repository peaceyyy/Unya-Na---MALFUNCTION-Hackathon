module.exports = {
  apps: [
    {
      name: 'unya-na',
      cwd: __dirname,
      script: './server/index.js',
      interpreter: 'node',
      instances: 1,
      autorestart: true,
      restart_delay: 3000,
      max_memory_restart: '256M',
      env: { NODE_ENV: 'production' },
    },
  ],
};
