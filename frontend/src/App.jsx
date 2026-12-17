import { useState, useEffect, useCallback } from 'react';
import Dashboard from './components/Dashboard';
import Login from './components/Login';
import MessagesPage from './components/MessagesPage';
import SuperAdmin from './components/SuperAdmin';
import RiverbornMark from './components/RiverbornMark';
import { api } from './lib/api';
import { channelMeta } from './lib/channels';

const getRouteFromPath = (pathname) => (pathname === '/messages' ? 'messages' : 'dashboard');

/** Reads the result an account login leaves in the URL, then cleans the address bar. */
function takeConnectionNotice() {
  const params = new URLSearchParams(window.location.search);
  const connected = params.get('connected');
  const error = params.get('error');
  const taken = params.get('taken');
  if (!connected && !error) return null;
  window.history.replaceState({}, '', window.location.pathname);
  if (error) return { type: 'error', text: error };
  const label = channelMeta(connected).label;
  return taken
    ? { type: 'error', text: `${label} connected. Skipped, because another organization already connected them: ${taken}` }
    : { type: 'success', text: `${label} connected.` };
}

const NAV = [
  { route: 'dashboard', path: '/', label: 'Dashboard' },
  { route: 'messages', path: '/messages', label: 'Messages' },
];

function App() {
  const [session, setSession] = useState('loading');
  const [user, setUser] = useState(null);
  const [allowSignup, setAllowSignup] = useState(false);
  const [route, setRoute] = useState(() => getRouteFromPath(window.location.pathname));
  const [notice, setNotice] = useState(takeConnectionNotice);

  const loadSession = useCallback(() => {
    api('/api/auth/session')
      .then((data) => {
        setUser(data.user);
        setAllowSignup(data.allowSignup);
        setSession(data.authenticated ? 'active' : 'signed-out');
      })
      .catch(() => setSession('signed-out'));
  }, []);

  useEffect(() => {
    loadSession();
    const onExpired = () => setSession('signed-out');
    window.addEventListener('session-expired', onExpired);
    return () => window.removeEventListener('session-expired', onExpired);
  }, [loadSession]);

  // Keep the page in sync with browser back/forward navigation.
  useEffect(() => {
    const onPopState = () => setRoute(getRouteFromPath(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((path) => {
    window.history.pushState({}, '', path);
    setRoute(getRouteFromPath(path));
  }, []);

  const signOut = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setSession('signed-out');
  };

  if (session === 'loading') return <div className="min-h-screen bg-midnight" />;
  if (session === 'signed-out') return <Login onSuccess={loadSession} allowSignup={allowSignup} />;

  const isSuperAdmin = user?.role === 'super_admin';
  const organization = user?.organization;
  const isSuspended = organization && organization.status !== 'active';

  return (
    <div className="flex flex-col h-screen max-h-screen overflow-hidden bg-midnight">
      <header className="px-4 md:px-8 py-4 flex flex-wrap gap-3 justify-between items-center border-b border-border bg-surface-header backdrop-blur-md z-10 flex-shrink-0">
        <div className="flex items-center gap-3">
          <RiverbornMark size={38} className="shadow-[0_4px_20px_rgba(212,245,60,0.25)] rounded-[10px]" />
          <div className="flex flex-col leading-tight">
            <h1 className="text-xl font-bold tracking-tight text-frost">Sharathi</h1>
            <span className="text-[10px] font-semibold tracking-wider text-mist/70 uppercase">
              {isSuperAdmin ? 'Platform admin' : organization?.name}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {!isSuperAdmin && !isSuspended && (
          <nav className="flex items-center gap-1 p-1 rounded-xl bg-black/20 border border-border">
            {NAV.map((item) => (
              <button
                key={item.route}
                onClick={() => navigate(item.path)}
                aria-current={route === item.route ? 'page' : undefined}
                className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  route === item.route ? 'bg-lime text-forest' : 'text-mist/70 hover:text-frost'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
          )}
          <span className="hidden md:inline text-xs text-mist/60">{user?.email}</span>
          <button onClick={signOut} className="text-xs text-mist/70 hover:text-frost px-2 py-2">
            Sign out
          </button>
        </div>
      </header>

      {notice && (
        <div
          role="status"
          className={`px-4 md:px-8 py-2.5 flex justify-between gap-4 text-xs flex-shrink-0 ${
            notice.type === 'error' ? 'bg-red-500/15 text-red-200' : 'bg-emerald-500/15 text-emerald-200'
          }`}
        >
          <span className="break-words min-w-0">{notice.text}</span>
          <button onClick={() => setNotice(null)} className="font-semibold">
            Dismiss
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        {isSuperAdmin ? (
          <SuperAdmin />
        ) : isSuspended ? (
          <main className="flex-1 flex items-center justify-center p-8 text-sm text-mist/80 text-center">
            {organization.name} is suspended. Contact the platform admin.
          </main>
        ) : route === 'messages' ? (
          <MessagesPage />
        ) : (
          <Dashboard />
        )}
      </div>

      <footer className="px-8 py-3 text-center text-[11px] text-mist/50 border-t border-border flex-shrink-0">
        Built by <span className="text-lime font-semibold">Riverborn</span>
      </footer>
    </div>
  );
}

export default App;
