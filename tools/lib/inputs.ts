import { readdirSync } from 'node:fs';
import { join } from 'node:path';

export const DEFAULT_RUNS_DIR = 'runs';

export function discoverGpxFiles(root = DEFAULT_RUNS_DIR): string[] {
  const files: string[] = [];

  const visit = (directory: string): void => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }

    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(path);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.gpx')) {
        files.push(path);
      }
    }
  };

  visit(root);
  return files.sort((a, b) => a.localeCompare(b));
}
