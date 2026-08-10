import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError, shortUrlFor } from '../api';
import { useAi } from '../AiContext';
import type { Link } from '../types';

interface Props {
  onCreated: () => void;
}

export function CreateForm({ onCreated }: Props) {
  const ai = useAi();
  const [destinationUrl, setDestinationUrl] = useState('');
  const [slug, setSlug] = useState('');
  const [maxClicks, setMaxClicks] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [success, setSuccess] = useState<Link | null>(null);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [suggesting, setSuggesting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!destinationUrl.trim()) return;
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    setCopied(false);
    try {
      const link = await api.createLink({
        destinationUrl: destinationUrl.trim(),
        slug: slug.trim() || undefined,
        maxClicks: maxClicks.trim() === '' ? undefined : Number(maxClicks),
      });
      setSuccess(link);
      setDestinationUrl('');
      setSlug('');
      setMaxClicks('');
      onCreated();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'slug_taken' && typeof err.extra.suggestion === 'string') {
        const suggestion = err.extra.suggestion as string;
        setError(`${err.message} Try the suggested alternative: `);
        setSuggestion(suggestion);
      } else {
        setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
        setSuggestion(null);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSuggest() {
    if (!destinationUrl.trim()) return;
    setSuggesting(true);
    setError(null);
    try {
      const { slug: suggested } = await api.suggestSlug(destinationUrl.trim());
      setSlug(suggested);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not suggest a slug.');
    } finally {
      setSuggesting(false);
    }
  }

  async function copyShortUrl() {
    if (!success) return;
    const url = shortUrlFor(success.slug);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable — the user can copy manually from the field */
    }
  }

  const slugId = 'create-slug';
  const capId = 'create-cap';

  return (
    <section className="card create-card">
      <h2 className="card-title">Create a short link</h2>
      <p className="card-sub">Paste a long campaign URL — a short link comes back, ready to share.</p>

      <form onSubmit={handleSubmit} className="create-form" noValidate>
        <label className="field field-main">
          <span className="field-label">Destination URL</span>
          <input
            type="url"
            className="input input-lg"
            placeholder="https://shop.example.com/collections/summer-2026/sale?utm_source=newsletter…"
            value={destinationUrl}
            onChange={(e) => setDestinationUrl(e.target.value)}
            required
            autoFocus
          />
        </label>

        <div className="field-row">
          <label className="field">
            <span className="field-label">
              Custom slug <span className="optional">(optional)</span>
            </span>
            <div className="slug-input">
              <span className="slug-prefix">/r/</span>
              <input
                id={slugId}
                className="input"
                placeholder="webinar, build-time…"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                pattern="[A-Za-z0-9_-]{1,60}"
                title="Letters, numbers, hyphens and underscores only (max 60)"
              />
              {ai.available && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleSuggest}
                  disabled={suggesting || !destinationUrl.trim()}
                  title="Suggest a slug from the destination page title (AI)"
                >
                  {suggesting ? 'Thinking…' : '✨ Suggest'}
                </button>
              )}
            </div>
          </label>

          <label className="field">
            <span className="field-label">
              Click cap <span className="optional">(optional)</span>
            </span>
            <input
              id={capId}
              type="number"
              min={1}
              step={1}
              className="input"
              placeholder="e.g. 500"
              value={maxClicks}
              onChange={(e) => setMaxClicks(e.target.value)}
            />
            <span className="field-hint">Stops redirecting with 410 once reached.</span>
          </label>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
            {suggestion && (
              <button
                type="button"
                className="suggested-slug"
                onClick={() => {
                  setSlug(suggestion);
                  setError(null);
                  setSuggestion(null);
                }}
                title="Use this slug instead"
              >
                {suggestion}
              </button>
            )}
          </div>
        )}

        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={submitting || !destinationUrl.trim()}>
            {submitting ? 'Creating…' : 'Create short link'}
          </button>
        </div>
      </form>

      {success && (
        <div className="result" role="status">
          <div className="result-head">
            <strong>Your short link is ready</strong>
            <span className="status status-active">active</span>
          </div>
          <div className="result-url-row">
            <code className="result-url">{shortUrlFor(success.slug)}</code>
            <button type="button" className="btn btn-secondary btn-sm" onClick={copyShortUrl}>
              {copied ? 'Copied ✓' : 'Copy'}
            </button>
            <a className="btn btn-ghost btn-sm" href={shortUrlFor(success.slug)} target="_blank" rel="noreferrer">
              Open
            </a>
          </div>
          <div className="result-meta">
            → {success.destinationUrl}
            {success.maxClicks !== null && <> · capped at {success.maxClicks} clicks</>}
          </div>
        </div>
      )}
    </section>
  );
}