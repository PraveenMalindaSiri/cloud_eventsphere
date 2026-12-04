import type { ReactNode } from 'react';
import type { Session } from './useSession';
import { isAttendee, isOrganiser } from './auth';
export function ProtectedPage({
  session,
  role,
  children,
}: {
  session: Session;
  role: 'attendee' | 'organiser';
  children: ReactNode;
}) {
  if (!session.ready)
    return (
      <section className="panel" role="status">
        Loading your session…
      </section>
    );
  if (!session.enabled)
    return (
      <section className="panel">
        <h1>Account page unavailable locally</h1>
        <p>
          Use an approved AWS deployment to sign in. Local mode has no
          authentication bypass.
        </p>
      </section>
    );
  if (!session.user || session.user.expired)
    return (
      <section className="panel">
        <h1>Sign in to continue</h1>
        <p>This page is for your account.</p>
        <button onClick={() => void session.signIn()}>Sign in</button>
      </section>
    );
  if (
    !(role === 'attendee'
      ? isAttendee(session.user)
      : isOrganiser(session.user))
  )
    return (
      <section className="panel">
        <h1>
          {role === 'attendee' ? 'Attendee' : 'Organiser'} access required
        </h1>
        <p>
          This account does not have the required group. Account links do not
          grant access.
        </p>
      </section>
    );
  return children;
}
