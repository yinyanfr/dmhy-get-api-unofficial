import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, expect, it } from 'vitest';

const directories: string[] = [];
const prepare = resolve('scripts/prepare-release.mjs');
const publish = resolve('scripts/publish-npm.mjs');
const sha = 'a'.repeat(40);
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function fixture(version = '2.0.0') {
  const cwd = mkdtempSync(join(tmpdir(), 'dmhy-release-test-'));
  directories.push(cwd);
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '--quiet');
  git('config', 'user.name', 'Release Test');
  git('config', 'user.email', 'release@example.invalid');
  writeFileSync(
    join(cwd, 'package.json'),
    JSON.stringify({ name: 'test-package', version: '1.0.0' }),
  );
  git('add', 'package.json');
  git('commit', '--quiet', '-m', 'baseline');
  const before = git('rev-parse', 'HEAD');
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'test-package', version }));
  writeFileSync(
    join(cwd, 'package-lock.json'),
    JSON.stringify({ version, packages: { '': { version } } }),
  );
  writeFileSync(
    join(cwd, 'CHANGELOG.md'),
    `# Changelog\n\n## ${version} — 待发布\n\n### 新增\n\n- Detailed feature.\n- [Migration](docs/migration.md).\n\n### 修复\n\n- Detailed fix.\n\n## 1.0.0 — 2022-05-27\n\n- Old feature.\n`,
  );
  const eventPath = join(cwd, 'event.json');
  writeFileSync(eventPath, JSON.stringify({ ref: 'refs/heads/main', before }));
  const outputPath = join(cwd, 'output');
  const run = () =>
    spawnSync(process.execPath, [prepare], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_EVENT_PATH: eventPath,
        GITHUB_OUTPUT: outputPath,
        GITHUB_REPOSITORY: 'Owner/Repo',
        GITHUB_SHA: sha,
      },
    });
  return { cwd, git, before, eventPath, outputPath, run };
}

it('extracts only the requested version, preserves all details and fixes documentation links', () => {
  const f = fixture();
  expect(f.run().status).toBe(0);
  expect(readFileSync(f.outputPath, 'utf8')).toContain(
    'changed=true\nversion=2.0.0\nprerelease=false\nnpm_tag=latest\nimage=ghcr.io/owner/repo\n',
  );
  const notes = readFileSync(join(f.cwd, 'release-notes.md'), 'utf8');
  expect(notes).toContain('### 新增');
  expect(notes).toContain('### 修复');
  expect(notes).toContain(`https://github.com/Owner/Repo/blob/${sha}/docs/migration.md`);
  expect(notes).not.toContain('Old feature');
});

it('skips unchanged versions before requiring changelog or lock validation', () => {
  const f = fixture('1.0.0');
  rmSync(join(f.cwd, 'CHANGELOG.md'));
  expect(f.run().status).toBe(0);
  expect(readFileSync(f.outputPath, 'utf8')).toBe('changed=false\n');
});

it('compares against the push base rather than just the last commit', () => {
  const f = fixture();
  f.git('add', '.');
  f.git('commit', '--quiet', '-m', 'bump');
  writeFileSync(join(f.cwd, 'extra'), 'another commit');
  f.git('add', 'extra');
  f.git('commit', '--quiet', '-m', 'docs');
  expect(f.run().status).toBe(0);
  expect(readFileSync(f.outputPath, 'utf8')).toContain('changed=true');
});

it('uses next for prereleases and accepts bracketed version headings', () => {
  const f = fixture('2.1.0-rc.1');
  writeFileSync(
    join(f.cwd, 'CHANGELOG.md'),
    '## [2.1.0-rc.1] - 2026-11-28\n\n- Preview feature.\n',
  );
  expect(f.run().status).toBe(0);
  expect(readFileSync(f.outputPath, 'utf8')).toContain('prerelease=true\nnpm_tag=next');
});

it.each(['2.0.0+build', '02.0.0', '2.0.0-01', 'latest', '2.0.0\ninjected=true'])(
  'rejects unsupported or unsafe version %s',
  (version) => {
    const f = fixture(version);
    expect(f.run().status).not.toBe(0);
    expect(existsSync(f.outputPath)).toBe(false);
  },
);

it.each([
  '## Unreleased\n\n- Not a versioned entry.\n',
  '## 2.0.0\n\n',
  '## 2.0.0\n\n- One.\n\n## 2.0.0 — duplicate\n\n- Two.\n',
])('fails closed for missing, empty or ambiguous version notes', (changelog) => {
  const f = fixture();
  writeFileSync(join(f.cwd, 'CHANGELOG.md'), changelog);
  expect(f.run().status).not.toBe(0);
});

it('rejects an out-of-sync package lock', () => {
  const f = fixture();
  writeFileSync(join(f.cwd, 'package-lock.json'), '{"version":"1.0.0","packages":{}}');
  expect(f.run().stderr).toContain('package-lock.json version must match');
});

it('does not treat unavailable push history as a new package', () => {
  const f = fixture();
  writeFileSync(f.eventPath, JSON.stringify({ ref: 'refs/heads/main', before: sha }));
  expect(f.run().status).not.toBe(0);
});

it('handles a newly created main branch', () => {
  const f = fixture();
  writeFileSync(f.eventPath, JSON.stringify({ ref: 'refs/heads/main', before: '0'.repeat(40) }));
  expect(f.run().status).toBe(0);
});

it.each([
  ['missing', 'sha512-current', true, true],
  ['exists', 'sha512-current', true, false],
  ['exists', 'sha512-other', false, false],
  ['network', '', false, false],
  ['auth', '', false, false],
] as const)(
  'npm publication handles %s (%s) without real network access',
  (mode, integrity, success, published) => {
    const f = fixture();
    const bin = join(f.cwd, 'bin');
    mkdirSync(bin);
    writeFileSync(
      join(bin, 'npm'),
      `#!${process.execPath}
const fs = require('node:fs');
if (process.argv[2] === 'publish') {
  fs.writeFileSync('published.json', JSON.stringify(process.argv.slice(2)));
} else {
  const mode = process.env.MOCK_MODE;
  if (mode === 'exists') console.log(JSON.stringify(process.env.MOCK_INTEGRITY));
  else {
    console.log(JSON.stringify({error:{code:mode === 'missing' ? 'E404' : mode === 'auth' ? 'E401' : 'ECONNRESET'}}));
    process.exitCode = 1;
  }
}
`,
      { mode: 0o755 },
    );
    const result = spawnSync(process.execPath, [publish], {
      cwd: f.cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        VERSION: '2.0.0',
        TARBALL: 'test-package-2.0.0.tgz',
        INTEGRITY: 'sha512-current',
        NPM_TAG: 'latest',
        MOCK_MODE: mode,
        MOCK_INTEGRITY: integrity,
      },
    });
    expect(result.status === 0).toBe(success);
    expect(existsSync(join(f.cwd, 'published.json'))).toBe(published);
    if (published) {
      expect(JSON.parse(readFileSync(join(f.cwd, 'published.json'), 'utf8'))).toEqual([
        'publish',
        'test-package-2.0.0.tgz',
        '--access',
        'public',
        '--provenance',
        '--tag',
        'latest',
      ]);
    }
  },
);
