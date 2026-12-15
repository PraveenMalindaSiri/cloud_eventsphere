import { lazy, Suspense, useEffect, useState } from 'react';
import { AccountHeader } from './components/AccountControls';
import { BrowsePage } from './pages/BrowsePage';
import { BookingsPage } from './pages/BookingsPage';
import { OrganiserPanel } from './components/OrganiserPanel';
import { ProtectedPage } from './components/ProtectedPage';
import { AppLink } from './components/AppLink';
import HealthDiagnostics from './components/HealthDiagnostics';
import { useSession, type Session } from './lib/useSession';
import { usePath } from './lib/router';
import type { Receipt } from './lib/booking';
const preview =
  !import.meta.env?.VITE_DEPLOYMENT_ENV ||
  import.meta.env.VITE_DEPLOYMENT_ENV === 'preview';
const RegistrationPage = lazy(async () => ({
  default: (await import('./pages/RegistrationPage')).RegistrationPage,
}));
function Pages({ path, session }: { path: string; session: Session }) {
  const [recent, setRecent] = useState<Receipt>();
  useEffect(() => {
    document.getElementById('page-title')?.focus();
  }, [path]);
  if (path === '/register')
    return (
      <Suspense fallback={<p role="status">Loading registration…</p>}>
        <RegistrationPage session={session} />
      </Suspense>
    );
  if (path === '/')
    return <BrowsePage session={session} onReceipt={setRecent} />;
  if (path === '/organiser')
    return (
      <ProtectedPage session={session} role="organiser">
        <section className="account-page">
          <p className="eyebrow">MAKE SOMETHING HAPPEN</p>
          <h1 id="page-title" tabIndex={-1}>
            Manage events
          </h1>
          <OrganiserPanel session={session} />
        </section>
      </ProtectedPage>
    );
  if (path === '/my-bookings')
    return (
      <ProtectedPage session={session} role="attendee">
        <BookingsPage session={session} recent={recent} />
      </ProtectedPage>
    );
  if (path === '/auth/callback')
    return (
      <section className="notice">
        <h1 id="page-title" tabIndex={-1}>
          Completing sign in…
        </h1>
        <p>Please wait while your session is checked.</p>
      </section>
    );
  return (
    <section className="notice">
      <h1 id="page-title" tabIndex={-1}>
        Page not found
      </h1>
      <p>This address is not an EventSphere page.</p>
      <AppLink href="/">Back to Home</AppLink>
    </section>
  );
}
export default function App() {
  const session = useSession(),
    path = usePath();
  // Remount private views before an identity/token change can render stale data.
  const identity = JSON.stringify([
    session.user?.profile.iss,
    session.user?.profile.aud,
    session.user?.profile.sub,
    session.user?.access_token,
  ]);
  return (
    <main>
      <AccountHeader session={session} path={path} />
      {preview ? (
        <section className="notice">
          <h1 id="page-title" tabIndex={-1}>
            Frontend preview
          </h1>
          <p>
            EventSphere brings event discovery, bookings and tickets together.
          </p>
          <p>
            This preview has no connected catalogue or account services.
            Sign-up, sign-in, bookings and scanning require an authorised AWS
            deployment.
          </p>
        </section>
      ) : (
        <Pages key={identity} path={path} session={session} />
      )}
      <footer>
        <p>
          EventSphere <span aria-hidden="true">·</span> Discover what brings us
          together.
        </p>
        <p className="pilot-note">
          Demonstration catalogue with synthetic events.
        </p>
        {!preview && <HealthDiagnostics />}
      </footer>
    </main>
  );
}
