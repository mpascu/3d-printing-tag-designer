// Builds and deploys the production bundle to Google Cloud Storage using the
// values in `.env`. Mirrors `.github/workflows/deploy.yml`.
//
// Usage:
//   npm run deploy
//   npm run deploy -- --dry-run      # run checks and build, print gcloud commands without uploading
//   npm run deploy -- --skip-tests   # skip `npm test` (still runs typecheck and build)
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = join(ROOT, '.env');
const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const skipTests = args.has('--skip-tests');

function parseEnvFile(path) {
  if (!existsSync(path)) {
    throw new Error(`Missing ${path}. Create it from .env.example before deploying.`);
  }
  const values = {};
  for (const rawLine of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

function run(command, commandArgs, env = process.env) {
  execFileSync(command, commandArgs, { cwd: ROOT, env, stdio: 'inherit' });
}

const fileEnv = parseEnvFile(ENV_FILE);
const deployEnv = { ...process.env, ...fileEnv };
const bucket = deployEnv.GCS_BUCKET?.trim();

if (!bucket) {
  console.error('Error: GCS_BUCKET is not set in .env (e.g. GCS_BUCKET=3dtag.app).');
  process.exit(1);
}

const configuredViteKeys = Object.keys(fileEnv).filter((key) => key.startsWith('VITE_') && fileEnv[key]);
console.log(`Loaded .env for gs://${bucket} (${configuredViteKeys.join(', ') || 'no VITE_* vars'})`);

run(NPM, ['run', 'typecheck'], deployEnv);
if (!skipTests) {
  run(NPM, ['test'], deployEnv);
}
run(NPM, ['run', 'build'], deployEnv);

const gcloudSteps = [
  ['storage', 'rsync', 'dist/', `gs://${bucket}`, '--recursive', '--delete-unmatched-destination-objects'],
  ['storage', 'objects', 'update', `gs://${bucket}/index.html`, '--cache-control=public, max-age=0, must-revalidate'],
  ['storage', 'objects', 'update', `gs://${bucket}/*/index.html`, '--cache-control=public, max-age=0, must-revalidate'],
  ['storage', 'objects', 'update', `gs://${bucket}/*/*/index.html`, '--cache-control=public, max-age=0, must-revalidate'],
  ['storage', 'objects', 'update', `gs://${bucket}/assets/**`, '--cache-control=public, max-age=31536000, immutable'],
];

if (dryRun) {
  console.log('\nDry run — skipping upload. Would run:');
  for (const step of gcloudSteps) {
    console.log(`  gcloud ${step.map((arg) => (arg.includes(' ') ? `"${arg}"` : arg)).join(' ')}`);
  }
  process.exit(0);
}

try {
  execFileSync('gcloud', ['--version'], { stdio: 'ignore' });
} catch {
  console.error('Error: `gcloud` CLI is not installed or not on PATH.');
  process.exit(1);
}

for (const step of gcloudSteps) {
  run('gcloud', step, deployEnv);
}

console.log(`\nDeployed dist/ to gs://${bucket}`);
