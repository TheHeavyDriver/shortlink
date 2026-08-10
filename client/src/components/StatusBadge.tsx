import type { LinkStatus } from '../types';

const LABELS: Record<LinkStatus, string> = {
  active: 'active',
  capped: 'capped',
  disabled: 'disabled',
};

export function StatusBadge({ status }: { status: LinkStatus }) {
  return (
    <span className={`status status-${status}`} title={explain(status)}>
      <span className="status-dot" aria-hidden="true" />
      {LABELS[status]}
    </span>
  );
}

function explain(status: LinkStatus): string {
  switch (status) {
    case 'active':
      return 'Redirecting normally';
    case 'capped':
      return 'Reached its click limit — returns 410, stats still visible';
    case 'disabled':
      return 'Manually disabled — returns 410, stats still visible';
  }
}