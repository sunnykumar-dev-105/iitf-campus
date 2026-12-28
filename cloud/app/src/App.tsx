import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import type { Backend } from './data/backend';
import { explain } from './data/backend';
import { DataProvider } from './data/context';
import { LocalBackend } from './data/local/localBackend';
import { SupabaseBackend, cloudConfigured, supabase } from './data/cloud/supabaseBackend';
import { Shell } from './ui/Shell';
import { ErrorState, Loading } from './ui/ui';
import { Onboarding, Start } from './Start';
import Today from './pages/Today';

const Atlas = lazy(() => import('./pages/Atlas'));
const Spaces = lazy(() => import('./pages/Spaces'));
import Care from './pages/Care';
const Evidence = lazy(() => import('./pages/Evidence'));
const Plan = lazy(() => import('./pages/Plan'));
const Roadmap = lazy(() => import('./pages/Roadmap'));
const Missions = lazy(() => import('./pages/Missions'));
const Performance = lazy(() => import('./pages/Performance'));
const Lab = lazy(() => import('./pages/Lab'));
const Verify = lazy(() => import('./pages/Verify'));
const Approvals = lazy(() => import('./pages/Approvals'));
const Workspace = lazy(() => import('./pages/Workspace'));

const MODE_KEY = 'iitf-mode';
type State =
  | { kind: 'loading' }
  | { kind: 'start'; notice?: string }
  | { kind: 'onboarding'; email: string }
  | { kind: 'ready'; backend: Backend }
  | { kind: 'error'; message: string };

const params = new URLSearchParams(location.search);
if (params.has('invite')) sessionStorage.setItem('iitf-invite', params.get('invite')!);
// The fictional demo is the default entry. ?signin (or the older ?start, or an invitation) opens the
// sign-in screen instead and forgets an earlier demo choice, so a confirmation link lands in the workspace.
const wantsSignIn = ['signin', 'start', 'invite'].some((k) => params.has(k));
if (wantsSignIn) localStorage.removeItem(MODE_KEY);

export default function App() {
  const [state, setState] = useState<State>({ kind: 'loading' });

  const openCloud = useCallback(async (session: Session) => {
    try {
      const b = await SupabaseBackend.open(session);
      if (!b.identity()) { setState({ kind: 'onboarding', email: session.user.email ?? '' }); return; }
      sessionStorage.removeItem('iitf-invite');
      localStorage.setItem(MODE_KEY, 'cloud');
      setState({ kind: 'ready', backend: b });
    } catch (e) { setState({ kind: 'error', message: explain(e) }); }
  }, []);

  const openDemo = useCallback(async () => {
    try {
      const b = await LocalBackend.open();
      localStorage.setItem(MODE_KEY, 'demo');
      setState({ kind: 'ready', backend: b });
    } catch (e) { setState({ kind: 'error', message: `The demo needs browser storage (IndexedDB), which is unavailable here: ${explain(e)}` }); }
  }, []);

  useEffect(() => {
    let unsub = () => {};
    (async () => {
      if (cloudConfigured()) {
        const sb = supabase();
        const { data } = await sb.auth.getSession();
        const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
          if (event === 'SIGNED_IN' && session) openCloud(session);
          if (event === 'SIGNED_OUT') setState({ kind: 'start' });
        });
        unsub = () => sub.subscription.unsubscribe();
        if (data.session && localStorage.getItem(MODE_KEY) !== 'demo') return openCloud(data.session);
      }
      if (!wantsSignIn) return openDemo();
      setState({ kind: 'start', notice: sessionStorage.getItem('iitf-invite') ? 'You have an invitation. Sign in (or create an account) with the email address it was sent to.' : undefined });
    })();
    return () => unsub();
  }, [openCloud, openDemo]);

  if (state.kind === 'loading') return <Loading label="Opening IITF Campus…" />;
  if (state.kind === 'error') return <div className="mx-auto max-w-xl p-6"><ErrorState message={state.message} onRetry={() => location.reload()} /></div>;
  if (state.kind === 'start') return <Start onDemo={openDemo} notice={state.notice} />;
  if (state.kind === 'onboarding') {
    return <Onboarding email={state.email} invite={sessionStorage.getItem('iitf-invite')} onDone={async () => {
      const { data } = await supabase().auth.getSession();
      if (data.session) openCloud(data.session);
    }} />;
  }
  return (
    <DataProvider backend={state.backend}>
      <BrowserRouter basename="/app">
        <Shell>
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/" element={<Today />} />
              <Route path="/atlas" element={<Atlas />} />
              <Route path="/spaces" element={<Spaces />} />
              <Route path="/care" element={<Care />} />
              <Route path="/evidence" element={<Evidence />} />
              <Route path="/plan" element={<Plan />} />
              <Route path="/roadmap" element={<Roadmap />} />
              <Route path="/missions" element={<Missions />} />
              <Route path="/performance" element={<Performance />} />
              <Route path="/lab" element={<Lab />} />
              <Route path="/verify" element={<Verify />} />
              <Route path="/approvals" element={<Approvals />} />
              <Route path="/workspace" element={<Workspace />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </Shell>
      </BrowserRouter>
    </DataProvider>
  );
}

function NotFound(): ReactNode {
  return <div className="py-10 text-center"><h1 className="text-2xl font-semibold">Page not found</h1><p className="mt-2 text-sm text-muted">That address is not part of the app.</p><Navigate to="/" replace /></div>;
}
