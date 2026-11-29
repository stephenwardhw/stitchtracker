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
      name: 'stitch',
      script: './node_modules/tsx/dist/cli.mjs',
      args: 'server.ts',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      time: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss.SSS Z',
      merge_logs: true,
      env: {
        NODE_ENV: 'production',
        PORT: '3006',
        BUILD_NUMBER: String(buildNumber),
        BUILT_AT: builtAt,
      },
    },
  ],
};
