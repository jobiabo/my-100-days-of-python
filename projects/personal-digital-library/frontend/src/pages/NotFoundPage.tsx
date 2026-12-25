import { Link } from 'react-router-dom';
import { EmptyState } from '../components/States';

export function NotFoundPage() {
  return (
    <div className="page">
      <EmptyState icon="alert" title="Page not found" actions={<Link className="btn btn--secondary" to="/">Back to Home</Link>}>
        That address doesn’t exist in PDL.
      </EmptyState>
    </div>
  );
}
