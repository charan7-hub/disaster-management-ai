import { useEffect, useState } from 'react';
import { api, setAuthToken } from './lib/api';
import { LandingPage } from './components/LandingPage';
import { AuthView } from './components/AuthView';
import { DashboardWorkspace } from './components/DashboardWorkspace';
import type { PublicUser } from './types/resqnet';

export default function App() {
  const [screen, setScreen] = useState<'loading' | 'landing' | 'auth' | 'workspace'>('loading');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [hasUsers, setHasUsers] = useState(true);
  const [currentUser, setCurrentUser] = useState<PublicUser | null>(null);

  useEffect(() => {
    api
      .authStatus()
      .then((res) => {
        setHasUsers(res.hasUsers);
        if (res.authenticated && res.user) {
          setCurrentUser(res.user);
          setScreen('workspace');
        } else {
          setScreen('landing');
        }
      })
      .catch(() => {
        setScreen('landing');
      });
  }, []);

  if (screen === 'loading') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <p className="font-display text-sm font-medium text-slate-600">Loading RESQNET AI...</p>
      </div>
    );
  }

  if (screen === 'workspace' && currentUser) {
    return (
      <DashboardWorkspace
        currentUser={currentUser}
        onLogout={async () => {
          await api.logout().catch(() => undefined);
          setAuthToken(null);
          setCurrentUser(null);
          setScreen('landing');
        }}
      />
    );
  }

  if (screen === 'auth') {
    return (
      <AuthView
        initialMode={authMode}
        hasExistingUsers={hasUsers}
        onBack={() => setScreen('landing')}
        onAuthenticated={(user) => {
          setCurrentUser(user);
          setHasUsers(true);
          setScreen('workspace');
        }}
      />
    );
  }

  return (
    <LandingPage
      onOpenAuth={(mode = 'login') => {
        setAuthMode(mode);
        setScreen('auth');
      }}
    />
  );
}
