import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const buildInfoPath = path.join(rootDir, 'build-info.json');
const packageJsonPath = path.join(rootDir, 'package.json');

function parseVersion(ver) {
  if (typeof ver === 'string') {
    const match = ver.trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
    if (match) {
      return [Number(match[1]), Number(match[2]), Number(match[3])];
    }
  }
  return [1, 0, 0];
}

let current = { version: '1.0.0', buildNumber: 0, builtAt: new Date().toISOString() };
if (fs.existsSync(buildInfoPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(buildInfoPath, 'utf8'));
    if (typeof parsed.buildNumber === 'number' && Number.isFinite(parsed.buildNumber)) {
      current.buildNumber = parsed.buildNumber;
    }
    if (typeof parsed.version === 'string' && /^\d+\.\d+\.\d+$/.test(parsed.version.trim())) {
      current.version = parsed.version.trim();
    } else if (current.buildNumber > 0) {
      current.version = `1.0.${current.buildNumber}`;
    }
  } catch {
    // start from defaults if malformed
  }
}

const [major, minor, patch] = parseVersion(current.version);
const nextBuildNumber = current.buildNumber + 1;
const nextVersion = `${major}.${minor}.${patch + 1}`;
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
