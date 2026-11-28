import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
if (event.ref !== 'refs/heads/main' || event.deleted) {
  throw new Error('Release preparation only supports pushes to main');
}
const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
const before = event.before;
let previous;
if (before && !/^0+$/.test(before)) {
  // Compare the entire push, not just HEAD^ (a push may contain multiple commits).
  // Missing history is an error, never an excuse to publish.
  const files = execFileSync('git', ['ls-tree', '--name-only', before, '--', 'package.json'], {
    encoding: 'utf8',
  }).trim();
  if (files) {
    previous = JSON.parse(
      execFileSync('git', ['show', `${before}:package.json`], { encoding: 'utf8' }),
    ).version;
  }
}
const output = (key, value) => appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
if (previous === manifest.version) {
  output('changed', 'false');
  console.log(`Version unchanged: ${manifest.version}`);
} else {
  const version = manifest.version;
  // Build metadata is intentionally unsupported: '+' is not valid in Docker tags.
  const number = '(?:0|[1-9]\\d*)';
  const identifier = '(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)';
  const semver = new RegExp(
    `^${number}\\.${number}\\.${number}(?:-${identifier}(?:\\.${identifier})*)?$`,
  );
  if (typeof version !== 'string' || version.length > 127 || !semver.test(version)) {
    throw new Error('Expected a SemVer version without build metadata, at most 127 characters');
  }
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  if (lock.version !== version || lock.packages?.['']?.version !== version) {
    throw new Error('package-lock.json version must match package.json');
  }
  const changelog = readFileSync('CHANGELOG.md', 'utf8').replace(/\r\n/g, '\n');
  const sections = [...changelog.matchAll(/^## (.+)$/gm)];
  const matches = sections.filter((section) => {
    const heading = section[1];
    return (
      heading === version ||
      heading.startsWith(`${version} — `) ||
      heading === `[${version}]` ||
      heading.startsWith(`[${version}] - `)
    );
  });
  if (matches.length !== 1) {
    throw new Error(
      `CHANGELOG.md must contain exactly one explicit version heading for ${version}`,
    );
  }
  const section = matches[0];
  const next = sections.find((candidate) => candidate.index > section.index);
  const notes = changelog.slice(section.index + section[0].length, next?.index).trim();
  if (!notes || !/^[-*] \S/m.test(notes)) {
    throw new Error(`CHANGELOG entry for ${version} must contain detailed bullet points`);
  }
  // Relative documentation links must work on a GitHub Release page.
  const repository = process.env.GITHUB_REPOSITORY;
  const sha = process.env.GITHUB_SHA;
  const linkedNotes = notes.replace(
    /(\]\()(docs\/[^)\s]+)(\))/g,
    `$1https://github.com/${repository}/blob/${sha}/$2$3`,
  );
  writeFileSync('release-notes.md', `${linkedNotes}\n`);
  output('changed', 'true');
  output('version', version);
  output('prerelease', String(version.includes('-')));
  output('npm_tag', version.includes('-') ? 'next' : 'latest');
  output('image', `ghcr.io/${repository.toLowerCase()}`);
  console.log(`Release prepared: ${previous ?? '(no previous package)'} → ${version}`);
}
