#!/usr/bin/env node
/**
 * Wrapper around `typeorm migration:create` / `migration:generate`.
 *
 * TypeORM names files `<timestamp>-<name>.ts`, but the app and the CLI
 * data-source only load `*.migration.ts`. This script runs TypeORM and then
 * renames the new file to `<timestamp>-<name>.migration.ts`.
 *
 * Usage:
 *   npm run migration:create -- <kebab-case-name>
 *   npm run migration:generate -- <kebab-case-name>
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const MIGRATIONS_DIR = path.join('src', 'database', 'migrations');
const DATA_SOURCE = path.join('src', 'database', 'data-source.ts');

const [command, name] = process.argv.slice(2);

if (!['create', 'generate'].includes(command)) {
  console.error('Usage: node scripts/migration.js <create|generate> <name>');
  process.exit(1);
}

if (!name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) {
  console.error(
    `Migration name is required and must be kebab-case, e.g.:\n` +
      `  npm run migration:${command} -- add-user-avatar`,
  );
  process.exit(1);
}

const listMigrations = () => new Set(fs.readdirSync(MIGRATIONS_DIR));
const before = listMigrations();

const typeormArgs = [
  `migration:${command}`,
  path.join(MIGRATIONS_DIR, name),
  ...(command === 'generate' ? ['-d', DATA_SOURCE] : []),
];

const result = spawnSync(
  process.execPath,
  [
    require.resolve('ts-node/dist/bin.js'),
    '-r',
    'tsconfig-paths/register',
    require.resolve('typeorm/cli.js'),
    ...typeormArgs,
  ],
  { stdio: 'inherit' },
);

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const created = [...listMigrations()].filter(
  (file) => !before.has(file) && /^\d+-.+\.ts$/.test(file),
);

for (const file of created) {
  if (file.endsWith('.migration.ts')) continue;

  const renamed = file.replace(/\.ts$/, '.migration.ts');
  fs.renameSync(
    path.join(MIGRATIONS_DIR, file),
    path.join(MIGRATIONS_DIR, renamed),
  );
  console.log(`Renamed to ${path.join(MIGRATIONS_DIR, renamed)}`);
}
