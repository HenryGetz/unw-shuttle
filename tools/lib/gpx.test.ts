import { describe, expect, it } from 'vitest';
import { GpxParseError, parseGpx } from './gpx';

function track(pointXml: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>test</name><trkseg>${pointXml}</trkseg></trk>
</gpx>`;
}

const P1 = `<trkpt lat="45.0337" lon="-93.1678"><ele>297.8</ele><time>2026-12-02T15:50:00Z</time></trkpt>`;
const P2 = `<trkpt lat="45.0338" lon="-93.1677"><time>2026-12-02T15:50:02Z</time></trkpt>`;
const P3 = `<trkpt lat="45.0339" lon="-93.1676"><ele>298.1</ele><time>2026-12-02T15:50:04Z</time></trkpt>`;
const P4 = `<trkpt lat="45.0340" lon="-93.1675"><time>2026-12-02T15:50:06Z</time></trkpt>`;

describe('parseGpx', () => {
  it('parses namespaced points, reversed attributes, whitespace, and optional elevation', () => {
    const xml = track(`
      <gpx:trkpt lon='-93.1678' lat = '45.0337'>
        <gpx:ele> 297.8 </gpx:ele>
        <gpx:time>2026-12-02T15:50:00Z</gpx:time>
      </gpx:trkpt>
      ${P2}${P3}${P4}
    `);

    const parsed = parseGpx(xml, 'test.gpx');

    expect(parsed.sourceName).toBe('test.gpx');
    expect(parsed.points).toHaveLength(4);
    expect(parsed.points[0]).toMatchObject({ lat: 45.0337, lon: -93.1678, ele: 297.8, index: 0 });
    expect(parsed.points[1].ele).toBeNull();
    expect(parsed.points[3].timeMs - parsed.points[0].timeMs).toBe(6000);
  });

  it('rejects a document without a GPX root', () => {
    expect(() => parseGpx('<trkpt lat="1" lon="1" />')).toThrow(GpxParseError);
  });

  it('rejects missing coordinates and invalid values', () => {
    expect(() => parseGpx(track(`<trkpt lon="-93"><time>2026-12-02T15:50:00Z</time></trkpt>${P2}${P3}${P4}`))).toThrow(
      /missing lat/,
    );
    expect(() =>
      parseGpx(track(`<trkpt lat="91" lon="-93"><time>2026-12-02T15:50:00Z</time></trkpt>${P2}${P3}${P4}`)),
    ).toThrow(/outside/);
  });

  it('rejects missing and malformed timestamps', () => {
    expect(() => parseGpx(track(`<trkpt lat="45" lon="-93" />${P2}${P3}${P4}`))).toThrow(/missing <time>/);
    expect(() =>
      parseGpx(track(`<trkpt lat="45" lon="-93"><time>not-a-date</time></trkpt>${P2}${P3}${P4}`)),
    ).toThrow(/invalid time/);
  });

  it('rejects duplicate or backwards timestamps', () => {
    expect(() => parseGpx(track(`${P1}${P1}${P3}${P4}`))).toThrow(/duplicate timestamp/);
    expect(() =>
      parseGpx(track(`${P1}<trkpt lat="45" lon="-93"><time>2026-12-02T15:49:59Z</time></trkpt>${P3}${P4}`)),
    ).toThrow(/goes backwards/);
  });

  it('rejects tracks that are too short or too brief', () => {
    expect(() => parseGpx(track(P1 + P2 + P3))).toThrow(/too short \(3 points/);
    const brief = `
      <trkpt lat="45.0337" lon="-93.1678"><time>2026-12-02T15:50:00Z</time></trkpt>
      <trkpt lat="45.0338" lon="-93.1677"><time>2026-12-02T15:50:01Z</time></trkpt>
      <trkpt lat="45.0339" lon="-93.1676"><time>2026-12-02T15:50:02Z</time></trkpt>
      <trkpt lat="45.0340" lon="-93.1675"><time>2026-12-02T15:50:03Z</time></trkpt>`;
    expect(() => parseGpx(track(brief))).toThrow(/need at least 5s/);
  });
});
