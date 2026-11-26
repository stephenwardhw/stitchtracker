const fs = require('fs');
const path = require('path');

function readBuildInfo() {
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'build-info.json'), 'utf8');
    const parsed = JSON.parse(raw);
    return {
      buildNumber: typeof parsed.buildNumber === 'number' ? parsed.buildNumber : 1,
      builtAt: parsed.builtAt || '',
    };
  } catch {
    return { buildNumber: 1, builtAt: '' };
  }
}

const { buildNumber, builtAt } = readBuildInfo();

module.exports = {
  apps: [
    {
      name: `rowline-b${buildNumber}`,
      script: './node_modules/vite/bin/vite.js',
      args: 'preview --port 3000 --host 0.0.0.0',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: '3000',
        BUILD_NUMBER: String(buildNumber),
        BUILT_AT: builtAt,
      },
    },
  ],
};
