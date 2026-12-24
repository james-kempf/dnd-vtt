// A character sheet in its own browser window (Pop out). Joins the same campaign session as the table.
import { Navigate, useParams } from 'react-router-dom';
import { useSession } from '../lib/session';
import Sheet from './Sheet';
import { Box, Centered, P } from '../ui';

export default function SheetWindow() {
  const { campaignId, charId } = useParams();
  const { identity, state, error } = useSession(Number(campaignId));

  if (!identity) return <Navigate to="/" replace />;
  if (state === 'loading') return <Centered height="screen"><P tone="muted">Opening sheet…</P></Centered>;
  if (state === 'error') return <Centered height="screen"><P tone="parch">{error}</P></Centered>;
  return (
    <Box className="min-h-screen p-2 md:p-4">
      <Sheet charId={Number(charId)} variant="window" />
    </Box>
  );
}
