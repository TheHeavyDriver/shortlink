import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError, shortUrlFor } from '../api';
import { useAi } from '../AiContext';
import type { LinkDetail } from '../types';
import { DayChart } from '../components/DayChart';
import { StatusBadge } from '../components/StatusBadge';

export function DetailPage() {
  const { id } = useParams();
  const linkId = Number(id);
  const navigate = useNavigate();
  const ai = useAi();

  const [detail, setDetail] = useState<LinkDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!Number.isInteger(linkId) || linkId <= 0) {
      setError('That link id is invalid.');
      setLoading(false);
      return;
    }
    setLoading(true);
    api
      .getLink(linkId)
      .then((d) => {
        setDetail(d);
        setError(null);
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Failed to load the link.'))
      .finally(() => setLoading(false));
  }, [linkId]);

  useEffect(load, [load]);

  async function toggleEnabled() {
    if (!detail) return;
    setActionError(null);
    try {
      const updated = await api.setEnabled(detail.link.id, !detail.link.enabled);
      setDetail((d) => (d ? { ...d, link: updated } : d));
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Update failed.');
    }
  }

  async function handleDelete() {
    if (!detail) return;
    if (!window.confirm(`Delete /r/${detail.link.slug} and all ${detail.link.clicks} recorded clicks? This cannot be undone.`)) {
      return;
    }
    setActionError(null);
    try {
      await api.deleteLink(detail.link.id);
      navigate('/');
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Delete failed.');
    }
  }

  async function handleSummarize() {
    if (!detail) return;
    setSummarizing(true);
    setSummaryError(null);
    setSummary(null);
    try {
      const { summary: text } = await api.summarizeClicks(detail.link.id);
      setSummary(text);
    } catch (err) {
      setSummaryError(err instanceof ApiError ? err.message : 'Summary failed. Try again in a moment.');
    } finally {
      setSummarizing(false);
    }
  }

  async function copyShortUrl() {
    const url = shortUrlFor(detail!.link.slug);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* user can copy manually */
    }
  }

  if (loading) return <div className="card list-state">Loading…</div>;
  if (error || !detail) {
    return (
      <div className="card list-state">
        {error ?? 'Link not found.'}{' '}
        <Link to="/" className="btn btn-ghost btn-sm">
          ← Back to links
        </Link>
      </div>
    );
  }

  const { link, clicksPerDay } = detail;
  const totalClicks = clicksPerDay.reduce((s, b) => s + b.count, 0);

  return (
    <div className="page">
      <Link to="/" className="back-link">
        ← All links
      </Link>

      <section className="card detail-card">
        <div className="detail-head">
          <div>
            <h1 className="detail-title">
              /r/{link.slug} <StatusBadge status={link.status} />
            </h1>
            <p className="detail-dest" title={link.destinationUrl}>
              → {link.destinationUrl}
            </p>
          </div>
          <div className="detail-actions">
            <div className="detail-url">
              <code>{shortUrlFor(link.slug)}</code>
            </div>
            <div className="btn-row">
              <button type="button" className="btn btn-secondary btn-sm" onClick={copyShortUrl}>
                {copied ? 'Copied ✓' : 'Copy'}
              </button>
              <a className="btn btn-ghost btn-sm" href={shortUrlFor(link.slug)} target="_blank" rel="noreferrer">
                Open
              </a>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={toggleEnabled}
                disabled={link.status === 'capped'}
                title={link.status === 'capped' ? 'A capped link is already stopped; delete it to remove it.' : undefined}
              >
                {link.enabled ? 'Disable' : 'Enable'}
              </button>
              <button type="button" className="btn btn-danger btn-sm" onClick={handleDelete}>
                Delete
              </button>
            </div>
            {actionError && (
              <div className="alert alert-error" role="alert">
                {actionError}
              </div>
            )}
          </div>
        </div>

        <dl className="stat-grid">
          <div className="stat">
            <dt>Total clicks</dt>
            <dd>{link.clicks}</dd>
          </div>
          <div className="stat">
            <dt>Click cap</dt>
            <dd>{link.maxClicks === null ? 'none' : link.maxClicks}</dd>
          </div>
          <div className="stat">
            <dt>Clicks · last 7 days</dt>
            <dd>{totalClicks}</dd>
          </div>
          <div className="stat">
            <dt>Created</dt>
            <dd>{new Date(link.createdAt).toLocaleDateString()}</dd>
          </div>
        </dl>
      </section>

      <section className="card">
        <h2 className="card-title">Clicks per day — last 7 days</h2>
        <DayChart buckets={clicksPerDay} />
        <p className="card-note">
          Bucketed in the server's local timezone{/* config.statsTimezone — server-side */}. Capped or disabled
          links keep their stats visible.
        </p>
      </section>

      {ai.available && (
        <section className="card">
          <div className="list-head">
            <h2 className="card-title">Plain-English summary</h2>
            {summary === null && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleSummarize} disabled={summarizing}>
                {summarizing ? 'Summarizing…' : '✨ Summarize performance'}
              </button>
            )}
          </div>
          {summaryError && (
            <div className="alert alert-error" role="alert">
              {summaryError}
            </div>
          )}
          {summary && <p className="ai-summary">{summary}</p>}
        </section>
      )}
    </div>
  );
}