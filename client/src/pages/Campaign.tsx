// Campaign route: joins the live session with the stored identity, then renders the shell.
import { Navigate, useParams } from 'react-router-dom';
import { useSession } from '../lib/session';
import Shell from '../components/Shell';

export default function Campaign() {
  const { campaignId } = useParams();
  const { identity, state, error } = useSession(Number(campaignId));

  if (!identity) return <Navigate to="/" replace />;
  if (state === 'loading') return <div className="h-full grid place-items-center text-muted">Sitting down at the table…</div>;
  if (state === 'error') {
    return (
      <div className="h-full grid place-items-center p-6 text-center">
        <div className="panel p-6 max-w-md">
          <p className="text-parch mb-3">{error}</p>
          <a className="btn" href="/">Back to the lobby</a>
        </div>
      </div>
    );
  }
  return <Shell />;
}
