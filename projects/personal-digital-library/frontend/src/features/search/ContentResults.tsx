import { Link } from 'react-router-dom';
import { GlassCard } from '../../components/Glass';
import type { DocumentRecord } from '../../types/document';
import type { ContentResult } from './textSearch';

/** Matches found inside document text. Text is rendered by React (escaped), never as HTML. */
export function ContentResults({ results, documents }: { results: ContentResult[]; documents: readonly DocumentRecord[] }) {
  const byId = new Map(documents.map((d) => [d.id, d]));
  const visible = results.filter((r) => byId.has(r.documentId));
  if (visible.length === 0) return null;
  return (
    <section className="section" aria-labelledby="content-results-heading">
      <h2 id="content-results-heading">Matches inside documents</h2>
      <ul className="result-list">
        {visible.map((r) => {
          const doc = byId.get(r.documentId)!;
          return (
            <li key={r.documentId}>
              <GlassCard className="result">
                <h3 className="result__title">{doc.title}</h3>
                <p className="muted">
                  {r.pageHits} matching {doc.format === 'pdf' ? (r.pageHits === 1 ? 'page' : 'pages') : 'document'}
                </p>
                {r.matches.map((m) => (
                  <p key={m.page} className="result__snippet">
                    <Link to={`/read/${doc.id}?page=${m.page}`}>{doc.format === 'pdf' ? `Page ${m.page}` : 'Open'}</Link>{' '}
                    {m.before}
                    <mark>{m.match}</mark>
                    {m.after}
                  </p>
                ))}
              </GlassCard>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
