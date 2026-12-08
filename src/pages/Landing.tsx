import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  ArrowRight, Search, Star, CheckCircle2, Sparkles, MapPin, CalendarCheck, Clock, Wrench, Database, ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { CATEGORIES } from '../lib/categories';
import Logo from '../components/Logo';

export default function Landing() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [query, setQuery] = useState('');

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (query.trim()) navigate('/app', { state: { initialMessage: query.trim() } });
    else navigate('/browse');
  }

  const EXAMPLES = [
    'My kitchen sink is leaking',
    'Fit new light fixtures',
    'Deep clean before I move out',
  ];

  return (
    <div className="min-h-screen">
      {/* ── Top bar ── */}
      <header className="sticky top-0 z-40 bg-canvas/85 backdrop-blur-lg border-b border-line">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between">
          <Logo size={30} />
          <div className="flex items-center gap-2">
            <Link to="/browse" className="hidden sm:inline-flex text-ink-soft hover:text-ink text-sm font-semibold px-3 py-2 transition-colors">
              Explore
            </Link>
            {user ? (
              <Link to="/app" className="btn-clay px-4 py-2 text-sm">Open app <ArrowRight size={15} /></Link>
            ) : (
              <>
                <Link to="/login" className="hidden sm:inline-flex text-ink-soft hover:text-ink text-sm font-semibold px-3 py-2 transition-colors">Sign in</Link>
                <Link to="/login" className="btn-clay px-4 py-2 text-sm">Get started</Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* ── Hero ── */}
      <section className="max-w-6xl mx-auto px-5 pt-12 pb-8 md:pt-20 md:pb-16">
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-12 items-center">
          <div>
            <span className="chip bg-agave-tint text-agave-dark mb-5">
              <MapPin size={13} /> Local pros in Liverpool · portfolio demo
            </span>
            <h1 className="font-display text-[2.8rem] leading-[1.02] sm:text-6xl font-semibold text-ink tracking-[-0.02em]">
              Good hands,
              <br />
              <span className="text-clay">close to home.</span>
            </h1>
            <p className="text-ink-soft text-lg mt-5 max-w-md leading-relaxed">
              Describe the job in plain words. An AI concierge searches local plumbers, electricians and cleaners, compares them, and books the one you pick.
            </p>

            {/* Search */}
            <form onSubmit={handleSubmit} className="mt-7 max-w-lg">
              <div className="flex items-center gap-2 bg-surface border border-line rounded-full pl-5 pr-2 py-2 shadow-card focus-within:border-clay focus-within:ring-4 focus-within:ring-clay/10 transition-all">
                <Search size={19} className="text-ink-faint flex-shrink-0" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="What do you need done?"
                  className="flex-1 bg-transparent text-ink placeholder:text-ink-faint text-[15px] py-2 focus:outline-none min-w-0"
                />
                <button aria-label="Find a pro" type="submit" className="btn-clay px-5 py-2.5 text-sm flex-shrink-0">
                  <span className="hidden sm:inline">Find a pro</span>
                  <ArrowRight size={16} className="sm:hidden" />
                  <ArrowRight size={16} className="hidden sm:inline" />
                </button>
              </div>
              <div className="flex items-center gap-2 mt-3 flex-wrap">
                <span className="text-ink-faint text-xs font-medium flex items-center gap-1">
                  <Sparkles size={12} className="text-clay" /> Try:
                </span>
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => navigate('/app', { state: { initialMessage: ex } })}
                    className="text-xs font-medium text-ink-soft bg-surface border border-line hover:border-clay/40 hover:text-clay-dark px-3 py-1.5 rounded-full transition-all"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </form>

            <p className="mt-8 text-ink-faint text-xs max-w-md leading-relaxed">
              Demo project: the 40 providers are fictional and no payments are taken. Try it without signing up.
            </p>
          </div>

          {/* Hero visual — product-forward, no stock */}
          <div className="relative hidden lg:block">
            <div className="absolute -inset-6 bg-gradient-to-br from-marigold/15 via-clay/10 to-agave/10 rounded-[2.5rem] blur-xl" />
            <div className="relative card p-5 rounded-[2rem] shadow-lift">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-soft mb-3">
                <Sparkles size={14} className="text-clay" /> Your assistant found 3 pros nearby
              </div>
              <div className="space-y-2.5">
                {[
                  { n: 'Mersey Flow Plumbing', r: 4.8, km: 3.1, p: 55, u: 'https://images.unsplash.com/photo-1676210134188-4c05dd172f89?w=160&h=160&fit=crop&crop=faces,center&auto=format&q=75', em: true },
                  { n: 'Bright Spark Liverpool', r: 4.9, km: 0.9, p: 60, u: 'https://images.unsplash.com/photo-1621905251189-08b45d6a269e?w=160&h=160&fit=crop&crop=faces,center&auto=format&q=75', em: false },
                  { n: 'Toxteth Tidy Team', r: 4.5, km: 2.0, p: 28, u: 'https://images.unsplash.com/photo-1686178827149-6d55c72d81df?w=160&h=160&fit=crop&crop=faces,center&auto=format&q=75', em: false },
                ].map((m) => (
                  <div key={m.u} className="flex items-center gap-3 bg-canvas/70 border border-line rounded-2xl p-3">
                    <img src={m.u} className="w-11 h-11 rounded-xl object-cover" alt="" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1 text-ink font-semibold text-sm">
                        {m.n}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-ink-soft">
                        <span className="flex items-center gap-0.5"><Star size={11} className="text-marigold fill-marigold" />{m.r}</span>
                        <span>· {m.km} km · from £{m.p}</span>
                      </div>
                    </div>
                    {m.em && <span className="chip bg-coral-tint text-coral text-[10px] px-2 py-1">24h</span>}
                  </div>
                ))}
              </div>
              <button onClick={() => navigate('/browse')} className="btn-clay w-full mt-4 py-2.5 text-sm">
                Compare & book <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </div>
      </section>


      {/* ── Categories ── */}
      <section className="max-w-6xl mx-auto px-5 py-10">
        <div className="flex items-end justify-between mb-5">
          <div>
            <h2 className="font-display text-3xl font-semibold text-ink">Popular near you</h2>
            <p className="text-ink-soft text-sm mt-1">Three trades, 40 demo providers across Liverpool.</p>
          </div>
          <Link to="/browse" className="hidden sm:inline-flex items-center gap-1.5 text-clay-dark font-semibold text-sm hover:gap-2.5 transition-all">
            See all <ArrowRight size={15} />
          </Link>
        </div>
        <div className="grid sm:grid-cols-3 gap-4">
          {CATEGORIES.map((c) => {
            const Icon = c.icon;
            return (
              <Link
                key={c.id}
                to={`/browse?category=${c.id}`}
                className="group relative overflow-hidden rounded-3xl border border-line bg-surface p-6 hover:shadow-card hover:-translate-y-0.5 transition-all"
              >
                <div className={`absolute inset-0 bg-gradient-to-br ${c.gradient} opacity-0 group-hover:opacity-100 transition-opacity`} />
                <span className={`relative w-12 h-12 rounded-2xl ${c.tintBg} grid place-items-center mb-4`}>
                  <Icon size={22} className={c.tintText} />
                </span>
                <h3 className="relative font-display text-xl font-semibold text-ink">{c.plural}</h3>
                <p className="relative text-ink-soft text-sm mt-1">{c.blurb}</p>
              </Link>
            );
          })}
        </div>
      </section>

      {/* ── Meet your assistant ── */}
      <section className="max-w-6xl mx-auto px-5 py-12">
        <div className="rounded-[2.25rem] border border-line bg-gradient-to-br from-surface to-sand p-7 md:p-12 grid md:grid-cols-2 gap-10 items-center">
          <div>
            <span className="chip bg-clay-tint text-clay-dark mb-4"><Sparkles size={13} /> Your AI assistant</span>
            <h2 className="font-display text-3xl md:text-4xl font-semibold text-ink leading-tight">
              Skip the search. Just ask.
            </h2>
            <p className="text-ink-soft mt-3 leading-relaxed max-w-md">
              Describe the problem in your own words. The assistant searches the demo listings, explains its picks, and books only after you confirm.
            </p>
            <ul className="mt-5 space-y-2.5">
              {[
                'Finds and ranks pros by fit, distance and rating',
                'Remembers the cards on screen: "book the second one" just works',
                'Books, checks status and cancels, always asking you first',
                'Replies in your language',
              ].map((f) => (
                <li key={f} className="flex items-center gap-2.5 text-sm text-ink">
                  <CheckCircle2 size={17} className="text-agave flex-shrink-0" /> {f}
                </li>
              ))}
            </ul>
            <Link to="/app" className="btn-clay mt-7 px-5 py-3 text-sm">
              <Sparkles size={16} /> Ask the assistant
            </Link>
          </div>

          {/* mini chat */}
          <div className="card rounded-3xl p-5 shadow-lift">
            <div className="flex justify-end mb-3">
              <p className="bg-clay text-white text-sm rounded-2xl rounded-br-md px-4 py-2.5 max-w-[85%] leading-relaxed">
                My kitchen sink is leaking, can someone come today?
              </p>
            </div>
            <div className="flex justify-start mb-3">
              <p className="bg-sand text-ink text-sm rounded-2xl rounded-bl-md px-4 py-2.5 max-w-[90%] leading-relaxed border border-line">
                Here are 3 plumbers nearby. #1 Mersey Flow Plumbing offers same-day emergency call-outs from £55.
              </p>
            </div>
            <div className="flex items-center gap-3 bg-canvas/70 border border-line rounded-2xl p-3">
              <img src="https://images.unsplash.com/photo-1676210134188-4c05dd172f89?w=160&h=160&fit=crop&crop=faces,center&auto=format&q=75" className="w-11 h-11 rounded-xl object-cover" alt="" />
              <div className="flex-1">
                <div className="flex items-center gap-1 text-ink font-semibold text-sm">Mersey Flow Plumbing</div>
                <div className="text-xs text-ink-soft flex items-center gap-1"><Star size={11} className="text-marigold fill-marigold" /> 4.8 · 3.1 km · from £55</div>
              </div>
              <span className="chip bg-coral-tint text-coral text-[10px] px-2 py-1"><Clock size={10} /> Today</span>
            </div>
          </div>
        </div>
      </section>

      {/* ── How it works ── */}
      <section className="max-w-6xl mx-auto px-5 py-10">
        <h2 className="font-display text-3xl font-semibold text-ink text-center mb-8">Booking a pro, the easy way</h2>
        <div className="grid sm:grid-cols-3 gap-5">
          {[
            { n: '1', icon: Search, t: 'Describe the job', d: 'Type it to the assistant, or browse and filter by trade, price, distance and 24h cover.' },
            { n: '2', icon: Star, t: 'Compare', d: 'Ranked cards with price, rating and distance, plus a map of where each pro is.' },
            { n: '3', icon: CalendarCheck, t: 'Book and track', d: 'Pick a time and address, then follow the job from pending to completed.' },
          ].map((s) => {
            const Icon = s.icon;
            return (
              <div key={s.n} className="card p-6 rounded-3xl">
                <div className="flex items-center gap-3 mb-3">
                  <span className="w-9 h-9 rounded-full bg-clay text-white grid place-items-center font-display font-semibold">{s.n}</span>
                  <Icon size={20} className="text-clay" />
                </div>
                <h3 className="font-display text-xl font-semibold text-ink">{s.t}</h3>
                <p className="text-ink-soft text-sm mt-1.5 leading-relaxed">{s.d}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Trust band ── */}
      <section className="max-w-6xl mx-auto px-5 py-10">
        <div className="grid sm:grid-cols-3 gap-4">
          {[
            { icon: Wrench, t: 'Tool-calling AI agent', d: 'The model can only search, book and cancel through validated server tools. It cannot invent providers.' },
            { icon: Database, t: 'One-file database', d: 'SQLite on a small Node server. Each visitor gets a private guest account.' },
            { icon: ShieldCheck, t: 'Guard rails', d: 'Confirm-before-booking, per-user rate limits and checks so users only see their own data.' },
          ].map((v) => {
            const Icon = v.icon;
            return (
              <div key={v.t} className="flex gap-3.5">
                <span className="w-11 h-11 rounded-2xl bg-agave-tint grid place-items-center flex-shrink-0"><Icon size={20} className="text-agave-dark" /></span>
                <div>
                  <h3 className="font-semibold text-ink text-[15px]">{v.t}</h3>
                  <p className="text-ink-soft text-sm mt-0.5 leading-relaxed">{v.d}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>


      {/* ── Footer ── */}
      <footer className="border-t border-line mt-6">
        <div className="max-w-6xl mx-auto px-5 py-10 flex flex-col sm:flex-row items-center justify-between gap-4">
          <Logo size={26} />
          <p className="text-ink-faint text-sm">Portfolio demo · Photos from Unsplash · Maps © OpenStreetMap</p>
          <div className="flex items-center gap-4 text-sm text-ink-soft">
            <Link to="/browse" className="hover:text-ink transition-colors">Explore</Link>
            <Link to="/app" className="hover:text-ink transition-colors">Assistant</Link>
            {!user && <Link to="/login" className="hover:text-ink transition-colors">Sign in</Link>}
          </div>
        </div>
      </footer>
    </div>
  );
}
