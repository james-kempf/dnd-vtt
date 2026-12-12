// Campaign route: joins the live session with the stored identity, then renders the shell.
import { Navigate, useParams } from 'react-router-dom';
import { useSession } from '../lib/session';
import Shell from '../components/Shell';
import { Card, Centered, Column, LinkButton, Text } from '../ui';

export default function Campaign() {
  const { campaignId } = useParams();
  const { identity, state, error } = useSession(Number(campaignId));

  if (!identity) return <Navigate to="/" replace />;
  if (state === 'loading') return <Centered height="full" tone="muted">Sitting down at the table…</Centered>;
  if (state === 'error') {
    return (
      <Centered height="full" pad="6" center>
        <Card pad="6" measure="md">
          <Column gap="md" align="start">
            <Text tone="parch">{error}</Text>
            <LinkButton href="/">Back to the lobby</LinkButton>
          </Column>
        </Card>
      </Centered>
    );
  }
  return <Shell />;
}
