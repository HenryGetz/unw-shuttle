#!/usr/bin/env tsx
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { STAGING_LEAD_SECONDS, STAGING_MOVE_SECONDS } from '../src/lib/schedule';
import { aggregateRuns } from './lib/aggregate';
import { analyzeRun, type RunAnalysis } from './lib/analysis';
import { renderConsole } from './lib/console';
import { renderHtmlReport } from './lib/html';
import { parseGpx } from './lib/gpx';
import { DEFAULT_RUNS_DIR, discoverGpxFiles } from './lib/inputs';
import type { TuningOptions, TuningReport } from './lib/report';

const DEFAULT_JSON_REPORT = 'reports/tuning.json';
const DEFAULT_HTML_REPORT = 'reports/tuning.html';

const USAGE = `UNW Shuttle GPX tuning

Usage:
  pnpm tune [analyze] [gpx...] [options]

With no GPX paths, every .gpx under runs/ (recursively) is analyzed. Add a
recording to runs/ and rerun the command to include it in the averages. With no
output flags, the command updates ${DEFAULT_JSON_REPORT} and ${DEFAULT_HTML_REPORT}.

Options:
  --route auto|bypass|via       Route selection. Default: auto (lower median cross-track).
  --stop-radius <meters>        Stop proximity radius. Default: 45.
  --staging-lead-seconds <s>    App STAGING_LEAD_SECONDS comparison. Default: ${STAGING_LEAD_SECONDS}.
  --staging-move-seconds <s>    App STAGING_MOVE_SECONDS comparison. Default: ${STAGING_MOVE_SECONDS}.
  --deviation-threshold <m>     Sustained cross-track deviation threshold. Default: 25.
  --json <path>                 Write a stable machine-readable JSON report.
  --html <path>                 Write a self-contained printable HTML report.
  -h, --help                    Show this help.

Examples:
  pnpm tune
  pnpm tune analyze runs/2026-12-02.gpx
  pnpm tune runs/2026-12-02.gpx --html reports/2026-12-02.html --json reports/2026-12-02.json
`;

interface CliOptions {
  command: 'analyze';
  files: string[];
  autoDiscover: boolean;
  tuning: TuningOptions;
  json: string | null;
  html: string | null;
}

function isGpxPath(value: string): boolean {
  return value.toLowerCase().endsWith('.gpx');
}

class UsageError extends Error {}

function parseNumber(name: string, value: string | undefined, fallback: number, min: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min) {
    throw new UsageError(`${name} must be a number >= ${min} (received "${value}").`);
  }
  return parsed;
}

function parseCli(argv: string[]): CliOptions | null {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        route: { type: 'string', default: 'auto' },
        'stop-radius': { type: 'string', default: '45' },
        'staging-lead-seconds': { type: 'string', default: String(STAGING_LEAD_SECONDS) },
        'staging-move-seconds': { type: 'string', default: String(STAGING_MOVE_SECONDS) },
        'deviation-threshold': { type: 'string', default: '25' },
        json: { type: 'string' },
        html: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }

  if (parsed.values.help) return null;
  const positionals = parsed.positionals;
  let files: string[];
  if (positionals[0] === 'analyze') {
    files = positionals.slice(1);
  } else if (positionals.every(isGpxPath)) {
    files = positionals;
  } else {
    throw new UsageError(`Unknown command "${positionals[0]}". Expected "analyze" or GPX paths.`);
  }

  const route = String(parsed.values.route);
  if (route !== 'auto' && route !== 'via' && route !== 'bypass') {
    throw new UsageError(`--route must be auto, via, or bypass (received "${route}").`);
  }

  return {
    command: 'analyze',
    files,
    autoDiscover: files.length === 0,
    tuning: {
      route,
      stopRadiusMeters: parseNumber('--stop-radius', parsed.values['stop-radius'], 45, 1),
      stagingLeadSeconds: parseNumber(
        '--staging-lead-seconds',
        parsed.values['staging-lead-seconds'],
        STAGING_LEAD_SECONDS,
        0,
      ),
      stagingMoveSeconds: parseNumber(
        '--staging-move-seconds',
        parsed.values['staging-move-seconds'],
        STAGING_MOVE_SECONDS,
        1,
      ),
      deviationThresholdMeters: parseNumber(
        '--deviation-threshold',
        parsed.values['deviation-threshold'],
        25,
        1,
      ),
    },
    json: parsed.values.json ?? null,
    html: parsed.values.html ?? null,
  };
}

function writeOutput(path: string, contents: string): void {
  mkdirSync(dirname(resolve(path)), { recursive: true });
  writeFileSync(path, contents, 'utf8');
}

function main(argv: string[]): number {
  let options: CliOptions | null;
  try {
    options = parseCli(argv);
  } catch (error) {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
    console.error(USAGE);
    return 2;
  }
  if (!options) {
    console.log(USAGE);
    return 0;
  }

  if (options.json && options.html && resolve(options.json) === resolve(options.html)) {
    console.error('Error: --json and --html must be different paths.');
    return 2;
  }

  const files = options.autoDiscover ? discoverGpxFiles() : options.files;
  if (options.autoDiscover) {
    if (files.length === 0) {
      console.error(
        `No GPX files found under ${DEFAULT_RUNS_DIR}/. Add a recording there or pass explicit paths.`,
      );
      return 2;
    }
    console.log(
      `Using ${files.length} GPX file${files.length === 1 ? '' : 's'} from ${DEFAULT_RUNS_DIR}/.\n`,
    );
  }

  const seenPaths = new Set<string>();
  const seenContent = new Map<string, string>();
  const analyses: RunAnalysis[] = [];
  const errors: TuningReport['errors'] = [];
  const skipped: TuningReport['skipped'] = [];

  for (const file of files) {
    const absolute = resolve(file);
    if (seenPaths.has(absolute)) {
      errors.push({ sourceFile: file, message: 'Duplicate input file.' });
      continue;
    }
    seenPaths.add(absolute);
    try {
      const xml = readFileSync(file, 'utf8');
      const contentHash = createHash('sha256').update(xml).digest('hex');
      const firstSource = seenContent.get(contentHash);
      if (firstSource !== undefined) {
        skipped.push({
          sourceFile: file,
          message: `Duplicate GPX content (same as ${firstSource}); skipped.`,
        });
        continue;
      }
      seenContent.set(contentHash, file);
      const track = parseGpx(xml, file);
      analyses.push(analyzeRun(track, options.tuning, file));
    } catch (error) {
      errors.push({
        sourceFile: file,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (analyses.length === 0) {
    for (const error of errors) console.error(`${error.sourceFile}: ${error.message}`);
    for (const skip of skipped) console.error(`${skip.sourceFile}: ${skip.message}`);
    return 1;
  }

  const report: TuningReport = {
    schemaVersion: 1,
    tool: 'unw-shuttle-tune',
    generatedAt: new Date().toISOString(),
    options: options.tuning,
    runs: analyses.map((analysis) => analysis.report),
    aggregate: aggregateRuns(
      analyses.map((analysis) => analysis.report),
      options.tuning.stagingLeadSeconds,
      options.tuning.stagingMoveSeconds,
    ),
    errors,
    skipped,
  };

  console.log(renderConsole(report));

  const writeJson = options.json ?? (options.html === null ? DEFAULT_JSON_REPORT : null);
  const writeHtml = options.html ?? (options.json === null ? DEFAULT_HTML_REPORT : null);

  try {
    if (writeJson) {
      writeOutput(writeJson, `${JSON.stringify(report, null, 2)}\n`);
      console.log(`Wrote JSON: ${writeJson}`);
    }
    if (writeHtml) {
      writeOutput(writeHtml, renderHtmlReport(report, analyses));
      console.log(`Wrote HTML: ${writeHtml}`);
    }
  } catch (error) {
    console.error(`Failed to write report: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }

  return errors.length === 0 ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
