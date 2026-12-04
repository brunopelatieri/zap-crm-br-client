#!/usr/bin/env node
// ============================================================
// Pack the Claude Desktop extension (.mcpb) — SPEC 090 M-15.
//
//   npm run pack:mcpb        (from mcp-server/)
//
// 1. Checks that manifest.json, server.json and package.json agree on
//    the version.
// 2. Builds dist/.
// 3. Stages a clean copy in .mcpb-build/ with production
//    dependencies only (npm ci --omit=dev, from package-lock.json).
// 4. Validates and packs it with the official MCPB CLI, run through
//    npx at a pinned version (no new dependency in package.json).
//
// Output: mcp-server/zap-crm-br-mcp-<version>.mcpb (git-ignored); the
// staging folder is removed at the end.
// Publishing or distributing the bundle is the maintainer's call.
// ============================================================

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MCPB_CLI = '@anthropic-ai/mcpb@2.1.2';
const STAGE_DIR = '.mcpb-build';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const readJson = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));

function run(command, args, cwd = root) {
  console.log(`> ${command} ${args.join(' ')}`);
  // npm / npx are .cmd shims on Windows and need a shell there; Node
  // wants the shell command as one string. Every argument here is a
  // fixed string or a path relative to cwd without spaces, so no
  // quoting is needed.
  const result =
    process.platform === 'win32'
      ? spawnSync([command, ...args].join(' '), {
          cwd,
          stdio: 'inherit',
          shell: true,
        })
      : spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.status !== 0) {
    console.error(`Failed: ${command} ${args.join(' ')}`);
    process.exit(result.status ?? 1);
  }
}

const pkg = readJson('package.json');
const manifest = readJson('manifest.json');
const server = readJson('server.json');
const versions = {
  'package.json': pkg.version,
  'manifest.json': manifest.version,
  'server.json': server.version,
  'server.json packages[0]': server.packages?.[0]?.version,
};
if (new Set(Object.values(versions)).size !== 1) {
  console.error('Version mismatch:', versions);
  process.exit(1);
}

run('npm', ['run', 'build']);

const stage = join(root, STAGE_DIR);
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage);
for (const file of [
  'manifest.json',
  'package.json',
  'package-lock.json',
  'README.md',
  'LICENSE',
]) {
  cpSync(join(root, file), join(stage, file));
}
cpSync(join(root, 'dist'), join(stage, 'dist'), {
  recursive: true,
  // Source maps and type declarations are of no use inside the bundle.
  filter: (src) => !/\.(map|d\.ts)$/.test(src),
});

run(
  'npm',
  ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'],
  stage
);

const output = `${pkg.name}-${pkg.version}.mcpb`;
run('npx', ['-y', MCPB_CLI, 'validate', join(STAGE_DIR, 'manifest.json')]);
run('npx', ['-y', MCPB_CLI, 'pack', STAGE_DIR, output]);

// The staging copy is only an input to `mcpb pack`. Leaving it behind
// would make the root's `prettier --check .` and eslint scan it.
rmSync(stage, { recursive: true, force: true });

if (!existsSync(join(root, output))) {
  console.error(`Expected ${output} was not produced.`);
  process.exit(1);
}
console.log(`\nPacked ${output}`);
