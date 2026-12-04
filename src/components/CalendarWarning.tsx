import type { CalendarCoverage } from '../lib/schedule';
import { formatDateKey } from '../lib/time';

export function CalendarWarning({ coverage }: { coverage: CalendarCoverage }) {
  if (coverage.known) return null;

  const end = formatDateKey(coverage.end, { weekday: false, year: true });

  return (
    <aside className="calendar-warning" role="status">
      <strong>Closure and finals calendar ends {end}.</strong> This date uses the regular weekday
      timetable without verified breaks or finals. Confirm with Public Safety before relying on it.
    </aside>
  );
}
