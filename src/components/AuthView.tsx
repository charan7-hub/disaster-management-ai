import { useState, type FormEvent } from 'react';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { api, setAuthToken } from '../lib/api';
import type { PublicUser, UserRole } from '../types/resqnet';

interface AuthViewProps {
  initialMode: 'login' | 'register';
  hasExistingUsers: boolean;
  onBack: () => void;
  onAuthenticated: (user: PublicUser) => void;
}

const ROLE_OPTIONS: { value: UserRole; label: string; description: string }[] = [
  { value: 'ADMIN', label: 'Administrator', description: 'Full platform configuration, user roles, and all workflows' },
  { value: 'DISASTER_COORDINATOR', label: 'Disaster Coordinator', description: 'Disasters, AI orchestration, and relief order approvals' },
  { value: 'WAREHOUSE_MANAGER', label: 'Warehouse Manager', description: 'Depots, inventory replenishment, and stock reservations' },
  { value: 'FLEET_MANAGER', label: 'Fleet Manager', description: 'Vehicles, GPS tracking, and dispatch transitions' },
  { value: 'FIELD_OPERATOR', label: 'Field Operator', description: 'Incident reporting and emergency supply requests' },
];

export function AuthView({ initialMode, hasExistingUsers, onBack, onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>(
    !hasExistingUsers ? 'register' : initialMode,
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>(hasExistingUsers ? 'DISASTER_COORDINATOR' : 'ADMIN');
  const [seedDemo, setSeedDemo] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login({ email, password });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else {
        const res = await api.register({ name, email, password, role, seedDemo });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 px-6 py-10">
      <div className="mx-auto max-w-lg">
        <button
          type="button"
          onClick={onBack}
          className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to overview
        </button>

        <div className="rounded-xl border border-slate-200 bg-white p-8">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="h-5 w-5 text-sky-700" />
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">RESQNET AI</span>
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-slate-900">
            {mode === 'login' ? 'Sign in to Command Center' : 'Create Operations Account'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {mode === 'login'
              ? 'Access live disaster monitoring, Open-Meteo weather, inventory, and AI relief coordination.'
              : 'Register an operational role and optionally load the labeled flood-response demo scenario.'}
          </p>

          <div className="mt-6 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Account
            </button>
          </div>

          {!hasExistingUsers && (
            <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900">
              First-run workspace setup: create the initial Administrator account below and keep the demo flood scenario
              checked for a ready-to-explore hackathon setup.
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-semibold text-slate-700">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ananya Sharma"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700">
                Work Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="coordinator@agency.org"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700">
                Password {mode === 'register' && '(minimum 8 characters)'}
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>

            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="auth-role" className="block text-xs font-semibold text-slate-700">
                    Operational Role
                  </label>
                  <select
                    id="auth-role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                  >
                    {ROLE_OPTIONS.filter((r) => !hasExistingUsers || r.value !== 'ADMIN').map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label} — {opt.description}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={seedDemo}
                    onChange={(e) => setSeedDemo(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                  />
                  <span>
                    <strong className="font-semibold text-slate-900">Load Flood Response Demo Scenario</strong>
                    <span className="block text-slate-500">
                      Seeds 1 flood event, 3 affected villages, 3 warehouses, 5 simulated vehicles, supplies, and
                      emergency requests (labeled DEMO DATA).
                    </span>
                  </span>
                </label>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors"
            >
              {loading
                ? 'Processing...'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create Account & Enter Command Center'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
