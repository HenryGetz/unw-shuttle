#!/usr/bin/env tsx
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { STAGING_LEAD_SECONDS, STAGING_MOVE_SECONDS } from '../src/lib/schedule';
import { aggregateRuns } from './lib/aggregate';
import { analyzeRun, type RunAnalysis } from './lib/analysis';
import { renderConsole } from './lib/console';
import { renderHtmlReport } from './lib/html';
import { parseGpx } from './lib/gpx';
import type { TuningOptions, TuningReport } from './lib/report';

const USAGE = `UNW Shuttle GPX tuning

Usage:
  pnpm tune analyze <gpx...> [options]

Commands:
  analyze    Analyze one or more GPX recordings against the baked route and schedule.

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
  pnpm tune analyze runs/2026-12-02.gpx
  pnpm tune analyze runs/2026-12-02.gpx --html reports/2026-12-02.html --json reports/2026-12-02.json
`;

interface CliOptions {
  command: 'analyze';
  files: string[];
  tuning: TuningOptions;
  json: string | null;
  html: string | null;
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
  const [command, ...files] = parsed.positionals;
  if (command === undefined) throw new UsageError('Missing command. Expected "analyze".');
  if (command !== 'analyze') throw new UsageError(`Unknown command "${command}". Expected "analyze".`);
  if (files.length === 0) throw new UsageError('Expected at least one GPX file.');

  const route = String(parsed.values.route);
  if (route !== 'auto' && route !== 'via' && route !== 'bypass') {
    throw new UsageError(`--route must be auto, via, or bypass (received "${route}").`);
  }

  return {
    command: 'analyze',
    files,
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

  const seen = new Set<string>();
  const analyses: RunAnalysis[] = [];
  const errors: TuningReport['errors'] = [];

  for (const file of options.files) {
    const absolute = resolve(file);
    if (seen.has(absolute)) {
      errors.push({ sourceFile: file, message: 'Duplicate input file.' });
      continue;
    }
    seen.add(absolute);
    try {
      const xml = readFileSync(file, 'utf8');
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
  };

  console.log(renderConsole(report));

  try {
    if (options.json) {
      writeOutput(options.json, `${JSON.stringify(report, null, 2)}\n`);
      console.log(`Wrote JSON: ${options.json}`);
    }
    if (options.html) {
      writeOutput(options.html, renderHtmlReport(report, analyses));
      console.log(`Wrote HTML: ${options.html}`);
    }
  } catch (error) {
    console.error(`Failed to write report: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }

  return errors.length === 0 ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
