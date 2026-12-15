import { accessReady, isAttendee, isOrganiser, isStaff } from '../lib/auth';
import type { Session } from '../lib/useSession';
import { AppLink } from './AppLink';
import { useEffect, useId, useRef, useState } from 'react';

export function AccountControls({
  session,
  onNavigate,
}: {
  session: Session;
  onNavigate?: () => void;
}) {
  if (!session.enabled) return null;
  const roles = [
    isAttendee(session.user) && 'Attendee',
    isOrganiser(session.user) && 'Organiser',
    isStaff(session.user) && 'Venue staff',
  ].filter(Boolean);
  return (
    <div className="account-controls" aria-label="Pilot account">
      {(session.user || session.error || !session.ready) && (
        <div className="account-summary" role="status">
          <span className="account-indicator">
            {session.error
              ? 'Sign-in unavailable'
              : !session.ready
                ? 'Loading account...'
                : session.user
                  ? accessReady(session.user)
                    ? 'Signed in'
                    : 'Access not ready'
                  : 'Your account'}
          </span>
          {!session.error &&
            session.ready &&
            roles.map((role) => (
              <span className="role-badge" key={String(role)}>
                {role}
              </span>
            ))}
        </div>
      )}
      <div className="action-row account-actions">
        {session.user ? (
          <button className="secondary" onClick={() => void session.signOut()}>
            Sign out
          </button>
        ) : (
          <>
            <button
              className="secondary"
              disabled={!session.ready}
              onClick={() => void session.signIn()}
            >
              Sign in
            </button>
            <button
              disabled={!session.ready}
              onClick={() => {
                if (session.register()) onNavigate?.();
              }}
            >
              Create account
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function AccountGuidance({ session }: { session: Session }) {
  if (
    !session.enabled ||
    (!session.error &&
      (!session.ready || (session.user && accessReady(session.user))))
  )
    return null;
  return (
    <aside className="account-guidance" aria-label="Account guidance">
      {session.error ? (
        <p role="alert">
          Sign-in is unavailable. Check the pilot configuration and try again.
        </p>
      ) : session.user ? (
        <p>
          Access is not ready. Your account has no recognised group yet. Contact
          the operator to verify attendee access, then sign out and sign in
          again; do not create another account.
        </p>
      ) : (
        <>
          <p>Sign in to make or retrieve an attendee reservation.</p>
          <p>
            Create an Attendee or Organiser account, confirm your email, then
            sign in. Venue-staff accounts are created by the operator.
          </p>
        </>
      )}
    </aside>
  );
}

export function AccountHeader({
  session,
  path = '/',
}: {
  session: Session;
  path?: string;
}) {
  const header = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);
  useEffect(() => {
    const element = header.current;
    if (!element) return;
    const measure = () =>
      document.documentElement.style.setProperty(
        '--header-height',
        `${element.getBoundingClientRect().height}px`,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty('--header-height');
    };
  }, []);
  return (
    <>
      <header className="site-header" ref={header}>
        <nav
          className="topbar"
          aria-label="Main"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && menuOpen) {
              closeMenu();
              menuButton.current?.focus();
            }
          }}
        >
          <AppLink className="brand" href="/" onClick={closeMenu}>
            <span className="brand-mark" aria-hidden="true">
              e
            </span>
            EventSphere
          </AppLink>
          <button
            ref={menuButton}
            className="secondary nav-toggle"
            aria-expanded={menuOpen}
            aria-controls={menuId}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? 'Close menu' : 'Menu'}
          </button>
          <div
            id={menuId}
            className={`nav-content${menuOpen ? ' is-open' : ''}`}
          >
            <div className="page-links">
              <AppLink
                href="/"
                aria-current={path === '/' ? 'page' : undefined}
                onClick={closeMenu}
              >
                Home
              </AppLink>
              {isOrganiser(session.user) && (
                <AppLink
                  href="/organiser"
                  aria-current={path === '/organiser' ? 'page' : undefined}
                  onClick={closeMenu}
                >
                  Manage events
                </AppLink>
              )}
              {isAttendee(session.user) && (
                <AppLink
                  href="/my-bookings"
                  aria-current={path === '/my-bookings' ? 'page' : undefined}
                  onClick={closeMenu}
                >
                  My bookings &amp; tickets
                </AppLink>
              )}
            </div>
            <span className="nav-note">
              A little discovery. A shared experience.
            </span>
            <AccountControls session={session} onNavigate={closeMenu} />
          </div>
        </nav>
      </header>
      <AccountGuidance session={session} />
    </>
  );
}
