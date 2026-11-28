import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
const version = process.env.VERSION;
if (manifest.version !== version) throw new Error('Release version does not match package.json');
const result = spawnSync(
  'npm',
  [
    'view',
    `${manifest.name}@${version}`,
    'dist.integrity',
    '--json',
    '--registry=https://registry.npmjs.org',
  ],
  { encoding: 'utf8' },
);
if (result.error) throw result.error;
if (result.status === 0) {
  const integrity = JSON.parse(result.stdout);
  if (!process.env.INTEGRITY || integrity !== process.env.INTEGRITY) {
    throw new Error(`npm ${manifest.name}@${version} already exists with different contents`);
  }
  console.log('Identical npm package already published; continuing interrupted release');
} else {
  // Fail closed on authentication, network and registry errors; only E404 means absent.
  let error;
  try {
    error = JSON.parse(result.stdout).error;
  } catch {
    throw new Error(`Cannot query npm: ${result.stderr}`);
  }
  if (error?.code !== 'E404') throw new Error(`Cannot query npm: ${result.stdout}`);
  execFileSync(
    'npm',
    [
      'publish',
      process.env.TARBALL,
      '--access',
      'public',
      '--provenance',
      '--tag',
      process.env.NPM_TAG,
    ],
    { stdio: 'inherit' },
  );
}
