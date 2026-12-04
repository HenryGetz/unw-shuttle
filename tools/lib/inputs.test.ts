import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { discoverGpxFiles } from './inputs';

const roots: string[] = [];

function makeRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'unw-gpx-'));
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('discoverGpxFiles', () => {
  it('finds GPX files recursively, case-insensitively, and in stable order', () => {
    const root = makeRoot();
    mkdirSync(join(root, 'nested'));
    writeFileSync(join(root, 'b.gpx'), 'b');
    writeFileSync(join(root, 'A.GPX'), 'a');
    writeFileSync(join(root, 'nested', 'c.gpx'), 'c');
    writeFileSync(join(root, 'notes.txt'), 'not a track');

    expect(discoverGpxFiles(root)).toEqual([
      join(root, 'A.GPX'),
      join(root, 'b.gpx'),
      join(root, 'nested', 'c.gpx'),
    ]);
  });

  it('returns an empty list when the runs directory does not exist', () => {
    expect(discoverGpxFiles(join(makeRoot(), 'missing'))).toEqual([]);
  });
});
