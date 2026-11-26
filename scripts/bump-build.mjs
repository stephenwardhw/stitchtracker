import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const buildInfoPath = path.join(rootDir, 'build-info.json');

let current = { buildNumber: 0, builtAt: new Date().toISOString() };
if (fs.existsSync(buildInfoPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(buildInfoPath, 'utf8'));
    if (typeof parsed.buildNumber === 'number' && Number.isFinite(parsed.buildNumber)) {
      current.buildNumber = parsed.buildNumber;
    }
  } catch {
    // start from 0 if malformed
  }
}

const next = {
  buildNumber: current.buildNumber + 1,
  builtAt: new Date().toISOString(),
};

fs.writeFileSync(buildInfoPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
console.log(`[build] Incremented Rowline build number to b${next.buildNumber} (${next.builtAt})`);
