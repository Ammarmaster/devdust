import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatBytes, parseSize, parseAge, formatAge } from '../src/format.js';
import { matchRule } from '../src/rules.js';
import { scan } from '../src/scan.js';
import { parseArgs } from '../src/cli.js';
import { renderFrame } from '../src/ui.js';

const BIN = fileURLToPath(new URL('../bin/devdust.js', import.meta.url));

function file(root, rel, bytes = 0) {
  const p = path.join(root, rel);
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, 'x'.repeat(bytes));
}

function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'devdust-'));
  file(root, 'web/package.json', 2);
  file(root, 'web/node_modules/react/index.js', 1000);
  file(root, 'web/node_modules/react/node_modules/x/a.js', 500); // nested: counted, not listed
  file(root, 'web/build/keep.txt', 10); // build next to package.json is NOT touched
  file(root, 'web/.next/cache/a', 300);
  file(root, 'crate/Cargo.toml', 1);
  file(root, 'crate/target/debug/bin', 2000);
  file(root, 'py/.venv/pyvenv.cfg', 5);
  file(root, 'py/.venv/lib/site.py', 700);
  file(root, 'py/env/notes.md', 3); // no pyvenv.cfg: a normal folder, keep walking
  file(root, 'py/env/inner/package.json', 2);
  file(root, 'py/env/inner/node_modules/a.js', 50);
  file(root, 'app/pubspec.yaml', 1);
  file(root, 'app/build/flutter_assets/a', 400);
  file(root, 'app/android/build.gradle', 1);
  file(root, 'app/android/.gradle/cache', 600);
  file(root, 'dotnet/Api.csproj', 1);
  file(root, 'dotnet/bin/Debug/api.dll', 250);
  file(root, 'infra/main.tf', 2);
  file(root, 'infra/.terraform/providers/provider', 100);
  file(root, 'infra/terraform.tfstate', 5);
  file(root, 'infra/terraform.tfstate.backup', 5);
  file(root, 'infra/terraform.tfstate.d/staging/terraform.tfstate', 5);
  file(root, 'infra/.terraform.lock.hcl', 5);
  file(root, 'loose/.terraform/keep.txt', 10); // no .tf marker: untouched
  file(root, 'loose/target/notmine.txt', 10); // target without Cargo.toml / pom.xml: untouched
  file(root, 'repo/.git/node_modules/x', 10); // .git is never entered
  file(root, 'repo/package.json', 1);
  return root;
}

test('formatBytes', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(850 * 1024 * 1024), '850 MB');
  assert.equal(formatBytes(2.25 * 1024 ** 3), '2.3 GB');
});

test('parseSize and parseAge', () => {
  assert.equal(parseSize('100mb'), 100 * 1024 ** 2);
  assert.equal(parseSize('1.5GB'), 1.5 * 1024 ** 3);
  assert.equal(parseSize('2048'), 2048);
  assert.throws(() => parseSize('lots'));
  assert.equal(parseAge('30'), 30);
  assert.equal(parseAge('2w'), 14);
  assert.equal(parseAge('6m'), 180);
  assert.equal(parseAge('1y'), 365);
  assert.throws(() => parseAge('soon'));
});

test('formatAge', () => {
  assert.equal(formatAge(0), 'today');
  assert.equal(formatAge(5), '5d');
  assert.equal(formatAge(21), '3w');
  assert.equal(formatAge(200), '6mo');
  assert.equal(formatAge(800), '2y');
});

test('matchRule needs the right marker next to the folder', () => {
  assert.equal(matchRule('node_modules', new Set(['package.json']))?.type, 'node');
  assert.equal(matchRule('node_modules', new Set(['README.md'])), null);
  assert.equal(matchRule('target', new Set(['Cargo.toml']))?.type, 'rust');
  assert.equal(matchRule('target', new Set(['pom.xml']))?.type, 'maven');
  assert.equal(matchRule('build', new Set(['package.json'])), null);
  assert.equal(matchRule('bin', new Set(['Web.csproj']))?.type, 'dotnet');
  assert.equal(matchRule('target', new Set(['Cargo.toml']), ['node']), null);
  assert.equal(matchRule('.terraform', new Set(['main.tf']))?.type, 'terraform');
  assert.equal(matchRule('.terraform', new Set(['terraform.tfstate'])), null);
  assert.equal(matchRule('.terraform', new Set(['main.tf']), ['node']), null);
  assert.equal(matchRule('terraform.tfstate.d', new Set(['main.tf'])), null);
});

test('scan finds exactly the regenerable folders', async () => {
  const root = fixture();
  try {
    const found = await scan(root);
    const byRel = Object.fromEntries(found.map((t) => [t.rel, t]));
    assert.deepEqual(Object.keys(byRel).sort(), [
      'app/android/.gradle',
      'app/build',
      'crate/target',
      'dotnet/bin',
      'infra/.terraform',
      'py/.venv',
      'py/env/inner/node_modules',
      'web/.next',
      'web/node_modules',
    ]);
    assert.equal(byRel['web/node_modules'].bytes, 1500);
    assert.equal(byRel['web/node_modules'].files, 2);
    assert.equal(byRel['crate/target'].type, 'rust');
    assert.equal(byRel['app/build'].type, 'flutter');
    assert.equal(byRel['app/android/.gradle'].type, 'gradle');
    assert.equal(byRel['infra/.terraform'].type, 'terraform');
    assert.equal(byRel['infra/.terraform'].rebuild, 'terraform init');
    assert.equal(byRel['infra/.terraform'].bytes, 100);
    assert.ok(byRel['web/node_modules'].mtimeMs > 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('parseArgs', () => {
  const o = parseArgs(['~/code', '--older-than', '3m', '--min-size=200mb', '-t', 'node,rust', '--list']);
  assert.equal(o.root, '~/code');
  assert.equal(o.olderThan, 90);
  assert.equal(o.minSize, 200 * 1024 ** 2);
  assert.deepEqual(o.only, ['node', 'rust']);
  assert.equal(o.list, true);
  assert.throws(() => parseArgs(['--only', 'cobol']));
  assert.throws(() => parseArgs(['--nope']));
});

test('renderFrame fits the terminal', () => {
  const t = { rel: 'a/node_modules', type: 'node', bytes: 2 * 1024 ** 3, mtimeMs: Date.now(), status: 'ready', selected: true };
  const lines = renderFrame({ root: '/x', list: [t], cursor: 0, offset: 0, scanning: false, dirs: 10, tick: 0, sort: 'size', mode: 'list', pending: [], freed: 0, staleDays: 30, message: '' }, 80, 20);
  assert.equal(lines.length, 20);
  assert.ok(lines.some((l) => l.includes('a/') && l.includes('node_modules')));
});

test('CLI --delete --yes removes matches and keeps everything else', () => {
  const root = fixture();
  try {
    const dry = spawnSync(process.execPath, [BIN, root, '--only', 'rust', '--delete', '--dry-run'], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    assert.equal(dry.status, 0, dry.stderr);
    assert.ok(existsSync(path.join(root, 'crate/target')));

    const json = spawnSync(process.execPath, [BIN, root, '--json', '--min-size', '1kb'], { encoding: 'utf8' });
    const rows = JSON.parse(json.stdout);
    assert.deepEqual(rows.map((r) => path.basename(r.path)).sort(), ['node_modules', 'target']);

    const res = spawnSync(process.execPath, [BIN, root, '--only', 'node,rust', '--delete', '--yes'], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /freed/);
    assert.ok(!existsSync(path.join(root, 'web/node_modules')));
    assert.ok(!existsSync(path.join(root, 'crate/target')));
    assert.ok(existsSync(path.join(root, 'web/package.json')));
    assert.ok(existsSync(path.join(root, 'web/build/keep.txt')));
    assert.ok(existsSync(path.join(root, 'py/.venv')));
    assert.ok(existsSync(path.join(root, 'loose/target/notmine.txt')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Terraform cleanup preserves configuration, lockfile and default local/workspace state', () => {
  const root = fixture();
  try {
    const args = [BIN, root, '--only', 'terraform'];
    const listing = spawnSync(process.execPath, [...args, '--json'], { encoding: 'utf8' });
    assert.equal(listing.status, 0, listing.stderr);
    const rows = JSON.parse(listing.stdout);
    assert.equal(rows.length, 1);
    assert.equal(path.basename(rows[0].path), '.terraform');
    assert.equal(rows[0].type, 'terraform');

    const dry = spawnSync(process.execPath, [...args, '--delete', '--dry-run'], { encoding: 'utf8' });
    assert.equal(dry.status, 0, dry.stderr);
    assert.ok(existsSync(path.join(root, 'infra/.terraform/providers/provider')));

    const result = spawnSync(process.execPath, [...args, '--delete', '--yes'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!existsSync(path.join(root, 'infra/.terraform')));
    for (const rel of [
      'infra/main.tf',
      'infra/.terraform.lock.hcl',
      'infra/terraform.tfstate',
      'infra/terraform.tfstate.backup',
      'infra/terraform.tfstate.d/staging/terraform.tfstate',
      'loose/.terraform/keep.txt',
    ]) {
      assert.ok(existsSync(path.join(root, rel)), rel);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
