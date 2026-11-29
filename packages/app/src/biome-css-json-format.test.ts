import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Resolve the workspace's own Biome binary: bare `npx biome` is non-hermetic
// and downloads an unrelated package when the binary isn't in the local
// node_modules (biome is hoisted to the workspace root).
const biomeBin = join(process.cwd(), '../../node_modules/@biomejs/biome/bin/biome');
const biome = (args: string) =>
  execSync(`node "${biomeBin}" ${args}`, {
    encoding: 'utf-8',
    cwd: process.cwd(),
  });

const biomeConfigPath = join(process.cwd(), 'biome.json');
const biomeConfig = JSON.parse(readFileSync(biomeConfigPath, 'utf-8'));

describe('biome.json CSS and JSON formatter configuration', () => {
  it('has css.formatter.enabled set to true', () => {
    expect(biomeConfig.css?.formatter?.enabled).toBe(true);
  });

  it('has css.formatter.indentStyle set to space', () => {
    expect(biomeConfig.css?.formatter?.indentStyle).toBe('space');
  });

  it('has css.formatter.indentWidth set to 2', () => {
    expect(biomeConfig.css?.formatter?.indentWidth).toBe(2);
  });

  it('has json.formatter.enabled set to true', () => {
    expect(biomeConfig.json?.formatter?.enabled).toBe(true);
  });

  it('has json.formatter.indentStyle set to space', () => {
    expect(biomeConfig.json?.formatter?.indentStyle).toBe('space');
  });

  it('has json.formatter.indentWidth set to 2', () => {
    expect(biomeConfig.json?.formatter?.indentWidth).toBe(2);
  });
});

describe('CSS files pass Biome format check', () => {
  it('index.css passes format check', () => {
    const result = biome('format index.css');
    expect(result).toContain('No fixes applied');
  }, 60_000);
});

describe('JSON files pass Biome format check', () => {
  const jsonFiles = ['tsconfig.json', 'package.json', 'metadata.json'];

  for (const file of jsonFiles) {
    it(`${file} passes format check`, () => {
      const result = biome(`format ${file}`);
      expect(result).toContain('No fixes applied');
    });
  }
});

describe('Full-project format idempotency', () => {
  it('running format --write twice produces zero diff on second run', () => {
    // First write
    biome('format --write .');

    // Second write — should report no fixes
    const result = biome('format --write .');
    expect(result).toContain('No fixes applied');
  }, 120_000);
});

describe('Lint still passes after CSS/JSON config changes', () => {
  it('bun run lint exits with code 0', () => {
    const result = execSync('bunx biome lint .', {
      encoding: 'utf-8',
      cwd: process.cwd(),
    });
    // Biome exits with code 0 when no lint errors
    expect(result).toBeDefined();
  }, 120_000);
});
