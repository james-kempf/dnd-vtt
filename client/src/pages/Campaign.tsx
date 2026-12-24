// Campaign route: joins the live session with the stored identity, then renders the shell.
import { Navigate, useParams } from 'react-router-dom';
import { useSession } from '../lib/session';
import Shell from '../components/Shell';
import { buttonClass, Card, Centered, Column, P } from '../ui';

export default function Campaign() {
  const { campaignId } = useParams();
  const { identity, state, error } = useSession(Number(campaignId));

  if (!identity) return <Navigate to="/" replace />;
  if (state === 'loading') return <Centered height="full"><P tone="muted">Sitting down at the table…</P></Centered>;
  if (state === 'error') {
    return (
      <Centered height="full">
        <Card measure="md">
          <Column gap="md" align="start">
            <P tone="parch">{error}</P>
            {/* A plain link, not a router link: it reloads the app. */}
            <a href="/" className={buttonClass()}>Back to the lobby</a>
          </Column>
        </Card>
      </Centered>
    );
  }
  return <Shell />;
}
