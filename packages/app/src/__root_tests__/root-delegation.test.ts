import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('root package.json delegation', () => {
  const rootPkgPath = resolve(__dirname, '..', '..', '..', '..', 'package.json');

  it('root package.json uses bun run --filter for delegated scripts', () => {
    const content = readFileSync(rootPkgPath, 'utf-8');
    const pkg = JSON.parse(content);
    const scripts = pkg.scripts;

    expect(scripts.dev).toContain('--filter');
    expect(scripts.build).toContain('--filter');
    expect(scripts.test).toContain('--filter');
  });
});
