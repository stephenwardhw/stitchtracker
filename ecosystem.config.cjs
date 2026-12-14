const fs = require('fs');
const path = require('path');

function readBuildInfo() {
  let buildNumber = null;
  let builtAt = '';

  try {
    const raw = fs.readFileSync(path.join(__dirname, 'build-info.json'), 'utf8');
    const parsed = JSON.parse(raw);
    if (typeof parsed.buildNumber === 'number' && Number.isFinite(parsed.buildNumber) && parsed.buildNumber >= 0) {
      buildNumber = Math.floor(parsed.buildNumber);
    }
    if (typeof parsed.builtAt === 'string') {
      builtAt = parsed.builtAt;
    }
  } catch {
    // ignore missing/malformed build-info.json
  }

  if (buildNumber === null) {
    try {
      const pkgRaw = fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8');
      const pkg = JSON.parse(pkgRaw);
      if (typeof pkg.version === 'string') {
        const match = pkg.version.trim().match(/^1\.0\.(\d+)$/);
        if (match) {
          buildNumber = Number(match[1]);
        }
      }
    } catch {
      // ignore missing/malformed package.json
    }
  }

  const finalBuildNumber = buildNumber ?? 1;
  return {
    version: `1.0.${finalBuildNumber}`,
    buildNumber: finalBuildNumber,
    builtAt,
  };
}

const { version, buildNumber, builtAt } = readBuildInfo();

module.exports = {
  apps: [
    {
      name: 'stitch',
      version,
      script: './server.ts',
      interpreter: 'node',
      interpreter_args: '--import tsx',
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
        APP_VERSION: version,
        BUILD_NUMBER: String(buildNumber),
        BUILT_AT: builtAt,
      },
    },
  ],
};
