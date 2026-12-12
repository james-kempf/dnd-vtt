// A character sheet in its own browser window (Pop out). Joins the same campaign session as the table.
import { Navigate, useParams } from 'react-router-dom';
import { useSession } from '../lib/session';
import Sheet from './Sheet';

export default function SheetWindow() {
  const { campaignId, charId } = useParams();
  const { identity, state, error } = useSession(Number(campaignId));

  if (!identity) return <Navigate to="/" replace />;
  if (state === 'loading') return <div className="h-screen grid place-items-center text-muted">Opening sheet…</div>;
  if (state === 'error') return <div className="h-screen grid place-items-center p-6 text-parch">{error}</div>;
  return (
    <div className="min-h-screen p-2 md:p-4">
      <Sheet charId={Number(charId)} variant="window" />
    </div>
  );
}
