import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Sparkles, MapPin, CalendarCheck, ArrowLeft, PlayCircle } from 'lucide-react';
import Logo from '../components/Logo';

export default function Login() {
  const navigate = useNavigate();
  const { state } = useLocation();
  function resume() {
    if (typeof state?.bookProvider === 'string') {
      navigate('/provider/' + encodeURIComponent(state.bookProvider), { replace: true, state: { book: true } });
    } else {
      navigate('/app', { replace: true, state: { initialMessage: state?.initialMessage } });
    }
  }
  const [tab, setTab] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const { login, signup, tryDemo } = useAuth();

  async function signInDemo() {
    setError('');
    setLoading(true);
    try {
      await tryDemo();
      resume();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo sign-in failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (tab === 'signin') {
        await login(email, password);
      } else {
        await signup(email, password);
      }
      resume();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      {/* Brand panel */}
      <div className="hidden lg:flex flex-col justify-between bg-agave text-white p-12 relative overflow-hidden">
        <div className="absolute -right-20 -top-20 w-80 h-80 rounded-full bg-white/10 blur-3xl" />
        <div className="absolute -left-16 bottom-10 w-64 h-64 rounded-full bg-marigold/20 blur-3xl" />
        <Link to="/" className="relative w-fit"><Logo size={32} tone="onDark" /></Link>
        <div className="relative">
          <h1 className="font-display text-5xl font-semibold leading-[1.05]">Good hands,<br />close to home.</h1>
          <p className="text-white/80 mt-4 max-w-sm leading-relaxed">Describe the job in a chat. An AI concierge finds nearby plumbers, electricians and cleaners and books one for you.</p>
          <div className="mt-8 space-y-3">
            {[
              { icon: Sparkles, t: 'AI concierge with real tool calls, no made-up providers' },
              { icon: MapPin, t: 'Ranked search by job, distance and rating' },
              { icon: CalendarCheck, t: 'Bookings tracked from pending to completed' },
            ].map((v) => {
              const Icon = v.icon;
              return (
                <div key={v.t} className="flex items-center gap-3 text-white/90 text-sm">
                  <span className="w-9 h-9 rounded-2xl bg-white/15 grid place-items-center flex-shrink-0"><Icon size={17} /></span>
                  {v.t}
                </div>
              );
            })}
          </div>
        </div>
        <p className="relative text-white/60 text-sm">Portfolio demo · Liverpool</p>
      </div>

      {/* Form */}
      <div className="flex flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm">
          <Link to="/" className="lg:hidden inline-flex items-center gap-1.5 text-ink-soft hover:text-ink text-sm mb-8">
            <ArrowLeft size={16} /> Back home
          </Link>
          <div className="lg:hidden mb-6"><Logo size={30} /></div>

          <h2 className="font-display text-3xl font-semibold text-ink">
            {tab === 'signin' ? 'Welcome back' : 'Create your account'}
          </h2>
          <p className="text-ink-soft text-sm mt-1.5 mb-6">
            {tab === 'signin' ? 'Sign in to book pros and manage your jobs.' : 'Create an account to book local pros and track your jobs.'}
          </p>

          {(
            <>
              <button onClick={signInDemo} disabled={loading} className="btn-agave w-full py-3.5 text-base mb-2">
                <PlayCircle size={18} /> Try the demo account
              </button>
              <p className="text-ink-faint text-xs text-center mb-6">No sign-up needed. You get a private guest account that is deleted after 24 hours.</p>
              <div className="flex items-center gap-3 mb-6 text-ink-faint text-xs">
                <div className="flex-1 h-px bg-line" /> or use your own account <div className="flex-1 h-px bg-line" />
              </div>
            </>
          )}

          {/* Tabs */}
          <div className="inline-flex bg-sand rounded-full p-1 mb-6 w-full">
            {(['signin', 'signup'] as const).map((t) => (
              <button
                key={t}
                onClick={() => { setTab(t); setError(''); }}
                className={`flex-1 py-2.5 rounded-full text-sm font-semibold transition-all ${
                  tab === t ? 'bg-surface text-ink shadow-soft' : 'text-ink-soft hover:text-ink'
                }`}
              >
                {t === 'signin' ? 'Sign in' : 'Sign up'}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div>
              <label htmlFor="email" className="text-ink font-semibold text-sm mb-1.5 block">Email</label>
              <input id="email" autoComplete="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required className="field" />
            </div>
            <div>
              <label htmlFor="password" className="text-ink font-semibold text-sm mb-1.5 block">Password</label>
              <input id="password" autoComplete={tab === 'signup' ? 'new-password' : 'current-password'} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required minLength={tab === 'signup' ? 8 : 1} className="field" />
            </div>

            {error && <p role="alert" className="text-coral text-sm bg-coral-tint border border-coral/20 rounded-2xl px-3 py-2.5">{error}</p>}

            <button type="submit" disabled={loading} className="btn-clay py-3.5 text-base mt-1">
              {loading ? 'Please wait…' : tab === 'signin' ? 'Sign in' : 'Create account'}
            </button>
          </form>

          <p className="text-ink-faint text-xs text-center mt-5">
            Portfolio demo. Providers are fictional and no payments are taken.
          </p>
        </div>
      </div>
    </div>
  );
}
