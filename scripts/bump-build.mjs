import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const buildInfoPath = path.join(rootDir, 'build-info.json');
const packageJsonPath = path.join(rootDir, 'package.json');

let current = { version: '1.0.0', buildNumber: 0, builtAt: new Date().toISOString() };
if (fs.existsSync(buildInfoPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(buildInfoPath, 'utf8'));
    if (typeof parsed.buildNumber === 'number' && Number.isFinite(parsed.buildNumber) && parsed.buildNumber >= 0) {
      current.buildNumber = Math.floor(parsed.buildNumber);
      current.version = `1.0.${current.buildNumber}`;
    } else if (typeof parsed.version === 'string') {
      const match = parsed.version.trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
      if (match) {
        current.buildNumber = Number(match[3]);
        current.version = `1.0.${current.buildNumber}`;
      }
    }
  } catch {
    // start from defaults if malformed
  }
}

const nextBuildNumber = current.buildNumber + 1;
const nextVersion = `1.0.${nextBuildNumber}`;
const next = {
  version: nextVersion,
  buildNumber: nextBuildNumber,
  builtAt: new Date().toISOString(),
};

fs.writeFileSync(buildInfoPath, JSON.stringify(next, null, 2) + '\n', 'utf8');

if (fs.existsSync(packageJsonPath)) {
  try {
    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    pkg.version = nextVersion;
    fs.writeFileSync(packageJsonPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  } catch (err) {
    console.warn('[build] Could not sync package.json version:', err);
  }
}

console.log(`[build] Incremented Rowline version to ${nextVersion} (build ${nextBuildNumber}, ${next.builtAt})`);
