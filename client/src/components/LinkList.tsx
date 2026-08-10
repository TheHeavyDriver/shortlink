import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import type { ListResult } from '../types';
import { StatusBadge } from './StatusBadge';

interface Props {
  /** Changing this value refetches the list (e.g. after a create). */
  refreshKey: number;
}

const PAGE_SIZE = 10;

export function LinkList({ refreshKey }: Props) {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<ListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Reset page to 1 whenever a new search starts; avoids reading a stale page.
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .listLinks({ search: debounced, page, pageSize: PAGE_SIZE })
      .then((res) => {
        if (cancelled) return;
        setResult(res);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : 'Failed to load links.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, page, refreshKey]);

  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;

  return (
    <section className="card list-card">
      <div className="list-head">
        <h2 className="card-title">Your links</h2>
        <input
          ref={searchInputRef}
          type="search"
          className="input input-search"
          placeholder="Search by slug or destination URL…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search links"
        />
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="list-state">Loading…</div>
      ) : !result || result.items.length === 0 ? (
        <div className="list-state">
          {debounced ? 'No links match your search.' : 'No links yet — create your first one above.'}
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Short link</th>
                  <th>Destination</th>
                  <th className="num">Clicks</th>
                  <th>Cap</th>
                  <th>Status</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((link) => (
                  <tr key={link.id}>
                    <td>
                      <Link to={`/links/${link.id}`} className="table-slug">
                        /r/{link.slug}
                      </Link>
                    </td>
                    <td>
                      <span className="table-dest" title={link.destinationUrl}>
                        {link.destinationUrl}
                      </span>
                    </td>
                    <td className="num">
                      {link.clicks}
                      {link.maxClicks !== null && (
                        <span className="muted"> / {link.maxClicks}</span>
                      )}
                    </td>
                    <td>{link.maxClicks === null ? <span className="muted">—</span> : link.maxClicks}</td>
                    <td>
                      <StatusBadge status={link.status} />
                    </td>
                    <td className="muted">{new Date(link.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pagination">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              ← Prev
            </button>
            <span className="pagination-info">
              Page {page} of {totalPages} · {result.total} link{result.total === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next →
            </button>
          </div>
        </>
      )}
    </section>
  );
}