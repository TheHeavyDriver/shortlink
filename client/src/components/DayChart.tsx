import type { DayBucket } from '../types';

/** Hand-rolled click-per-day chart — small, dependency-free, and readable. */
export function DayChart({ buckets }: { buckets: DayBucket[] }) {
  const max = Math.max(...buckets.map((b) => b.count), 1);

  return (
    <div className="chart" role="img" aria-label="Clicks per day for the last 7 days">
      {buckets.map((b) => {
        const pct = Math.max(b.count > 0 ? 4 : 0, Math.round((b.count / max) * 100));
        return (
          <div
            className="chart-col"
            key={b.date}
            title={`${b.date}: ${b.count} click${b.count === 1 ? '' : 's'}`}
          >
            <span className="chart-count">{b.count > 0 ? b.count : ''}</span>
            <div className="chart-track">
              <div className="chart-bar" style={{ height: `${pct}%` }} />
            </div>
            <span className="chart-day">{shortDay(b.date)}</span>
          </div>
        );
      })}
    </div>
  );
}

function shortDay(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, m - 1, d, 12).toLocaleDateString(undefined, { weekday: 'short' });
}