// A character sheet in its own browser window (Pop out). Joins the same campaign session as the table.
import { Navigate, useParams } from 'react-router-dom';
import { useSession } from '../lib/session';
import Sheet from './Sheet';
import { Box, Centered } from '../ui';

export default function SheetWindow() {
  const { campaignId, charId } = useParams();
  const { identity, state, error } = useSession(Number(campaignId));

  if (!identity) return <Navigate to="/" replace />;
  if (state === 'loading') return <Centered height="screen" tone="muted">Opening sheet…</Centered>;
  if (state === 'error') return <Centered height="screen" pad="xl" tone="parch">{error}</Centered>;
  return (
    <Box height="screen" pad="window">
      <Sheet charId={Number(charId)} variant="window" />
    </Box>
  );
}
