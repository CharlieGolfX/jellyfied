// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error -- a plain script without type declarations
import { changelogSection as section } from './changelog-section.mjs';

const changelogSection = section as (changelog: string, version: string) => string | null;
const script = (name: string) => fileURLToPath(new URL(name, import.meta.url));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'jellyfied-scripts-'));
  mkdirSync(join(dir, 'assets'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const put = (name: string, content: string | Buffer) => writeFileSync(join(dir, name), content);

describe('the release notes of a version', () => {
  const changelog = [
    '# Changelog',
    '## [Unreleased]',
    '- Later',
    '## [1.10.0] - 2026-02-01',
    '### Added',
    '- Ten',
    '',
    '## [1.1.0] - 2026-01-01',
    '- One, see [the docs](docs/x.md)',
    '',
    '[1.10.0]: https://example.com/1.10.0',
  ].join('\n');

  it('are its section, without the heading, the next one or the links at the end', () => {
    expect(changelogSection(changelog, '1.10.0')).toBe('### Added\n- Ten');
    expect(changelogSection(changelog, '1.1.0')).toBe('- One, see [the docs](docs/x.md)');
  });

  it('are not those of a version that only begins the same', () => {
    expect(changelogSection(changelog, '1.1')).toBeNull();
    expect(changelogSection(changelog, '2.0.0')).toBeNull();
  });

  it('fail the release when the version has none', () => {
    const run = spawnSync('node', [script('changelog-section.mjs'), '0.0.0'], { encoding: 'utf8' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('0.0.0');
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
    expect(execFileSync('node', [script('changelog-section.mjs'), version], { encoding: 'utf8' }).trim()).not.toBe('');
  });
});

describe('precompressing the site', () => {
  it('writes a .gz next to what gets smaller by it, and to nothing the container rewrites', () => {
    const text = 'body { color: red }\n'.repeat(200);
    put('assets/a.css', text);
    put('assets/tiny.js', 'x');
    put('assets/noise.js', randomBytes(4096));
    put('assets/a.woff2', text);
    put('index.html', text);
    put('config.js', text);
    execFileSync('node', [script('precompress.mjs'), dir]);
    expect(gunzipSync(readFileSync(join(dir, 'assets/a.css.gz'))).toString()).toBe(text);
    for (const name of ['assets/tiny.js', 'assets/noise.js', 'assets/a.woff2', 'index.html', 'config.js'])
      expect(existsSync(join(dir, `${name}.gz`)), name).toBe(false);
  });
});

describe('the size budget', () => {
  // Random, so that it doesn't compress.
  const code = (kb: number) => `/*${randomBytes(kb * 512).toString('hex')}*/`;
  const check = () => {
    const env = { ...process.env };
    delete env.GITHUB_STEP_SUMMARY;
    return spawnSync('node', [script('bundle-size.mjs'), dir], { encoding: 'utf8', env });
  };
  beforeEach(() => {
    put('index.html', '<link rel="stylesheet" href="./assets/i.css"><script type="module" crossorigin src="./assets/i.js"></script>');
    put('assets/i.css', 'a{}');
    put('assets/i.js', 'import"./dep.js";import("./later.js")');
    put('assets/dep.js', 'export{}');
    put('assets/later.js', 'export{}');
  });

  it('is kept by a small site', () => {
    const run = check();
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('First load');
  });

  it('counts what is loaded at first, with what that imports, but not what is loaded later', () => {
    put('assets/later.js', code(300));
    expect(check().status).toBe(0);
    for (const name of ['dep.js', 'i.css']) put(`assets/${name}`, code(300));
    put('assets/later.js', 'export{}');
    const run = check();
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('first load is');
  });

  it('names a file that is too large on its own', () => {
    put('assets/later.js', code(500));
    const run = check();
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('later.js');
    expect(run.stderr).not.toContain('first load');
  });

  it('fails for a page without the app in it', () => {
    put('index.html', '<p>nothing</p>');
    expect(check().status).not.toBe(0);
  });
});
