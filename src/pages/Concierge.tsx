import { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { Send, MapPin, ExternalLink, AlertCircle, SquarePen, MessageSquare, X, Sparkles, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { readLocation } from '../lib/location';
import { api } from '../lib/api';
import { callDispatch, DispatchError } from '../lib/dispatch';
import ProviderCard from '../components/ProviderCard';
import ProviderMap from '../components/ProviderMap';
import BookingStatusStepper from '../components/BookingStatusStepper';
import BookingModal from '../components/BookingModal';
import type { ChatMessage, DispatchUi, DispatchUiProviderItem, DispatchUiBooking, DispatchUiStatus, Provider } from '../lib/types';

type BookingStatus = 'pending' | 'accepted' | 'on_the_way' | 'in_progress' | 'completed' | 'cancelled';

interface ChatSession {
  id: string;
  title: string;
  created_at: string;
  last_message_at: string;
}

const QUICK_PROMPTS = [
  'My kitchen sink is leaking',
  'I need an electrician this week',
  'Deep clean my 2-bed flat',
  'Emergency plumber tonight',
];

function TypingIndicator() {
  return (
    <div className="flex items-center gap-1.5 px-4 py-3 bg-surface border border-line rounded-3xl rounded-tl-md w-fit shadow-soft">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-2 h-2 bg-clay/60 rounded-full animate-bounce"
          style={{ animationDelay: `${i * 150}ms`, animationDuration: '900ms' }}
        />
      ))}
    </div>
  );
}

/** Minimal, safe rendering for the assistant's replies: **bold** and "- " bullet lines. */
function RichText({ text }: { text: string }) {
  const renderInline = (line: string, key: number) =>
    line.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
      part.startsWith('**') && part.endsWith('**') && part.length > 4
        ? <strong key={`${key}-${j}`} className="font-semibold">{part.slice(2, -2)}</strong>
        : <span key={`${key}-${j}`}>{part}</span>
    );
  return (
    <div className="flex flex-col gap-1">
      {text.split('\n').map((raw, i) => {
        const line = raw.trimEnd();
        if (!line.trim()) return <div key={i} className="h-1" />;
        const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
        if (bullet) {
          return (
            <div key={i} className="flex gap-2 pl-1">
              <span className="text-clay">•</span>
              <span>{renderInline(bullet[1], i)}</span>
            </div>
          );
        }
        return <p key={i}>{renderInline(line, i)}</p>;
      })}
    </div>
  );
}

function formatTime(date: Date) {
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function formatRelativeTime(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const min = Math.floor(diff / 60000);
  const hr = Math.floor(min / 60);
  const days = Math.floor(hr / 24);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min}m ago`;
  if (hr < 24) return `${hr}h ago`;
  if (days < 7) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export default function Concierge() {
  const { user } = useAuth();
  const location = useLocation();
  const initialMessage = (location.state as { initialMessage?: string })?.initialMessage;

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<(ChatMessage & { ts: Date })[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [failedText, setFailedText] = useState<string | null>(null);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | undefined>();
  const [mobileSidebar, setMobileSidebar] = useState(false);

  const [panelProviders, setPanelProviders] = useState<DispatchUiProviderItem[]>([]);
  const [panelBooking, setPanelBooking] = useState<DispatchUiBooking | null>(null);
  const [panelStatus, setPanelStatus] = useState<DispatchUiStatus | null>(null);
  const [highlightedProvider, setHighlightedProvider] = useState<string | null>(null);
  const [mobilePanel, setMobilePanel] = useState(false);
  const [bookingProvider, setBookingProvider] = useState<DispatchUiProviderItem | null>(null);
  const navigate = useNavigate();

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const sentInitial = useRef(false);
  // Set when we create a session ourselves, so the session effect doesn't wipe the optimistic message.
  const viewVersion = useRef(0);
  const activeSession = useRef<string | null>(null);
  const justCreatedSession = useRef<string | null>(null);

  useEffect(() => {
    const stored = readLocation(user?.id);
    if (stored) {
      setUserLocation({ lat: stored.lat, lng: stored.lng });
    } else {
      navigator.geolocation?.getCurrentPosition(
        (pos) => setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => setUserLocation(undefined)
      );
    }
  }, [user?.id]);

  const loadSessions = useCallback(async (): Promise<ChatSession[]> => {
    if (!user) return [];
    const list = await api<ChatSession[]>('/chat/sessions').catch(() => [] as ChatSession[]);
    setSessions(list);
    return list;
  }, [user]);

  const loadSessionMessages = useCallback(async (sessionId: string) => {
    const version = viewVersion.current;
    setHistoryLoaded(false);
    setMessages([]);
    type Row = { role: string; content: string; ui: DispatchUi | null; created_at: string };
    const rows = await api<Row[]>(`/chat/sessions/${sessionId}/messages`).catch(() => [] as Row[]);
    if (version !== viewVersion.current) return;
    setMessages(
      rows.map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
        ts: new Date(m.created_at),
      }))
    );
    // Restore the results panel from what the assistant last showed in this conversation.
    let providers: DispatchUiProviderItem[] = [];
    let booking: DispatchUiBooking | null = null;
    let status: DispatchUiStatus | null = null;
    for (const row of rows) {
      const ui = row.ui as DispatchUi | null;
      if (ui?.providers) { providers = ui.providers; booking = null; status = null; }
      if (ui?.booking) { booking = ui.booking; status = null; }
      if (ui?.status) {
        status = ui.status;
        if (booking?.id === status.booking_id) booking = { ...booking, status: status.status };
      }
    }
    setPanelProviders(providers);
    setPanelBooking(booking);
    setPanelStatus(status);
    setHistoryLoaded(true);
  }, []);

  useEffect(() => {
    if (!user) return;
    let current = true;
    const version = viewVersion.current;
    loadSessions().then((list) => {
      if (!current || version !== viewVersion.current) return;
      if (initialMessage && !sentInitial.current) {
        setHistoryLoaded(true);
      } else if (list.length > 0) {
        activeSession.current = list[0].id;
        setCurrentSessionId(list[0].id);
      } else {
        setHistoryLoaded(true);
      }
    });
    return () => { current = false; };
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!currentSessionId) return;
    if (justCreatedSession.current === currentSessionId) {
      justCreatedSession.current = null;
      return;
    }
    setPanelProviders([]);
    setPanelBooking(null);
    setPanelStatus(null);
    setHighlightedProvider(null);
    setError('');
    setFailedText(null);
    loadSessionMessages(currentSessionId);
  }, [currentSessionId, loadSessionMessages]);

  const sendMessage = useCallback(async (text: string, sessionId: string) => {
    if (!user) return;
    const version = viewVersion.current;
    setLoading(true);
    setError('');
    setFailedText(null);
    try {
      const response = await callDispatch(text, sessionId, userLocation);
      if (viewVersion.current !== version) {
        if (activeSession.current === sessionId) await loadSessionMessages(sessionId);
        return;
      }
      if (response.reply) {
        setMessages((prev) => [...prev, { role: 'assistant', content: response.reply, ts: new Date() }]);
      }
      if (response.ui.providers) {
        setPanelProviders(response.ui.providers);
        setPanelStatus(null);
        setPanelBooking(null);
        setHighlightedProvider(null);
        setMobilePanel(response.ui.providers.length > 0);
      }
      if (response.ui.booking) { setPanelStatus(null); setPanelBooking(response.ui.booking); setMobilePanel(true); }
      const status = response.ui.status;
      if (status) {
        setPanelStatus(status);
        setPanelBooking((booking) => booking?.id === status.booking_id ? { ...booking, status: status.status } : booking);
        setMobilePanel(true);
      }
    } catch (err) {
      if (version !== viewVersion.current) return;
      setError(err instanceof DispatchError || err instanceof Error ? err.message : 'Something went wrong.');
      setFailedText(text);
    } finally {
      if (version === viewVersion.current) setLoading(false);
    }
  }, [user, userLocation, loadSessionMessages]);

  useEffect(() => {
    if (!historyLoaded || !initialMessage || sentInitial.current || !user) return;
    sentInitial.current = true;
    navigate(location.pathname, { replace: true, state: null });
    const version = viewVersion.current;
    (async () => {
      const title = initialMessage.length > 40 ? initialMessage.slice(0, 40) + '…' : initialMessage;
      const data = await api<{ id: string }>('/chat/sessions', { body: { title } }).catch(() => null);
      if (version !== viewVersion.current) return;
      if (!data) { setError("Could not start a conversation. Please try again."); return; }
      const sid = data.id as string;
      activeSession.current = sid;
      justCreatedSession.current = sid;
      setCurrentSessionId(sid);
      const userMsg: ChatMessage & { ts: Date } = { role: 'user', content: initialMessage, ts: new Date() };
      setMessages([userMsg]);
      await sendMessage(initialMessage, sid);
      loadSessions();
    })();
  }, [historyLoaded, initialMessage, user, sendMessage, loadSessions, navigate, location.pathname]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function startNewChat() {
    viewVersion.current++;
    activeSession.current = null;
    setLoading(false);
    setMobilePanel(false);
    setInput('');
    setCurrentSessionId(null);
    setMessages([]);
    setPanelProviders([]);
    setPanelBooking(null);
    setPanelStatus(null);
    setHighlightedProvider(null);
    setError('');
    setFailedText(null);
    setHistoryLoaded(true);
    setMobileSidebar(false);
  }

  async function selectSession(sessionId: string) {
    if (activeSession.current !== sessionId) {
      viewVersion.current++;
      activeSession.current = sessionId;
      setLoading(false);
      setInput('');
      setMobilePanel(false);
    }
    setCurrentSessionId(sessionId);
    setMobileSidebar(false);
  }

  async function submitText(text: string) {
    if (!text || loading || !user) return;
    setInput('');
    const version = viewVersion.current;
    let sid = currentSessionId;
    if (!sid) {
      setLoading(true);
      const title = text.length > 40 ? text.slice(0, 40) + '…' : text;
      const data = await api<{ id: string }>('/chat/sessions', { body: { title } }).catch(() => null);
      if (version !== viewVersion.current) return;
      if (!data) { setLoading(false); setError("Couldn't start a new chat. Please try again."); return; }
      sid = data.id as string;
      activeSession.current = sid;
      justCreatedSession.current = sid;
      setCurrentSessionId(sid);
    }
    setMessages((prev) => [...prev, { role: 'user', content: text, ts: new Date() }]);
    await sendMessage(text, sid);
    loadSessions();
  }

  async function retryFailed() {
    if (!failedText || !currentSessionId || loading) return;
    await sendMessage(failedText, currentSessionId);
    loadSessions();
  }

  function handleSend() {
    submitText(input.trim());
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  const hasPanel = panelProviders.length > 0 || panelBooking || panelStatus;

  const sessionsList = (
    <>
      <div className="p-3 border-b border-line flex-shrink-0">
        <button onClick={startNewChat} className="btn-clay w-full py-2.5 text-sm">
          <SquarePen size={15} /> New chat
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1">
        {sessions.length === 0 && <p className="text-ink-faint text-xs px-3 py-2">No conversations yet</p>}
        {sessions.map((s) => (
          <button
            key={s.id}
            onClick={() => selectSession(s.id)}
            className={`w-full text-left px-3 py-2.5 rounded-2xl text-sm transition-colors ${
              currentSessionId === s.id ? 'bg-clay-tint text-clay-dark' : 'text-ink-soft hover:bg-sand'
            }`}
          >
            <p className="truncate font-semibold leading-snug">{s.title}</p>
            <p className="text-xs text-ink-faint mt-0.5">{formatRelativeTime(s.last_message_at)}</p>
          </button>
        ))}
      </div>
    </>
  );

  const panelContent = (
    <>
      {panelBooking && (
        <div className="card rounded-3xl p-5 animate-fadeIn">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-lg font-semibold text-ink flex items-center gap-2">
              <CheckCircle2 size={18} className="text-agave" /> Booking details
            </h3>
            <span className="chip bg-agave-tint text-agave-dark capitalize">{panelBooking.status}</span>
          </div>
          <div className="grid grid-cols-2 gap-4 text-sm mb-4">
            <div><p className="text-ink-faint text-xs mb-0.5">Provider</p><p className="text-ink font-semibold">{panelBooking.provider_name}</p></div>
            <div><p className="text-ink-faint text-xs mb-0.5">Starting hourly rate</p><p className="text-ink font-semibold">£{panelBooking.price}/h</p></div>
            <div><p className="text-ink-faint text-xs mb-0.5">When</p><p className="text-ink font-semibold">{new Date(panelBooking.scheduled_for).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</p></div>
            <div><p className="text-ink-faint text-xs mb-0.5">Address</p><p className="text-ink font-semibold truncate">{panelBooking.address}</p></div>
          </div>
          <Link to={`/bookings/${panelBooking.id}`} className="btn-clay w-full py-2.5 text-sm">
            View booking <ExternalLink size={14} />
          </Link>
        </div>
      )}

      {panelStatus && (
        <div className="card rounded-3xl p-5">
          <h3 className="font-display text-lg font-semibold text-ink mb-5">Booking status</h3>
          <BookingStatusStepper status={panelStatus.status as BookingStatus} />
        </div>
      )}

      {panelProviders.length > 0 && (
        <div>
          <h3 className="text-ink-faint text-xs font-bold uppercase tracking-wider mb-3">
            {panelProviders.length} matching pros
          </h3>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 mb-4">
            {panelProviders.map((p, i) => (
              <ProviderCard
                key={p.id}
                index={i + 1}
                provider={p}
                highlighted={highlightedProvider === p.id}
                onClick={() => setHighlightedProvider(p.id === highlightedProvider ? null : p.id)}
                onBook={() => setBookingProvider(p)}
              />
            ))}
          </div>
          <ProviderMap
            providers={panelProviders}
            userLocation={userLocation}
            highlightedId={highlightedProvider}
            onMarkerClick={setHighlightedProvider}
            height="280px"
          />
        </div>
      )}
    </>
  );

  return (
    <div className="flex overflow-hidden h-[calc(100dvh-64px-64px)] md:h-[calc(100dvh-64px)]">
      {/* Sessions sidebar — desktop */}
      <div className="hidden md:flex flex-col w-52 flex-shrink-0 border-r border-line bg-canvas">
        {sessionsList}
      </div>

      {/* Chat panel */}
      <div className="flex flex-col flex-1 md:flex-none md:w-[22rem] lg:w-[26rem] border-r border-line bg-canvas">
        {/* Mobile top bar */}
        <div className="md:hidden flex items-center gap-2 px-3 py-2.5 border-b border-line flex-shrink-0">
          <button onClick={() => setMobileSidebar(true)} className="flex items-center gap-1.5 text-ink-soft hover:text-ink text-sm font-medium transition-colors">
            <MessageSquare size={15} /> Chats
          </button>
          <span className="flex-1 text-ink-faint text-sm truncate text-center">
            {currentSessionId ? sessions.find((s) => s.id === currentSessionId)?.title ?? '' : 'New chat'}
          </span>
          <button aria-label="New chat" onClick={startNewChat} className="text-clay hover:text-clay-dark transition-colors"><SquarePen size={16} /></button>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
          {messages.length === 0 && !loading && historyLoaded && (
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-4 py-10 px-2">
              <div className="w-16 h-16 bg-clay-tint rounded-3xl grid place-items-center">
                <Sparkles size={28} className="text-clay" />
              </div>
              <div>
                <h2 className="font-display text-2xl font-semibold text-ink">How can I help?</h2>
                <p className="text-ink-soft text-sm max-w-xs mt-1.5 leading-relaxed">
                  Describe what you need and I’ll find, compare and book the right local pro for you.
                </p>
              </div>
              <div className="flex flex-col gap-2 w-full max-w-xs mt-2">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    onClick={() => submitText(q)}
                    className="text-left text-sm text-ink bg-surface border border-line hover:border-clay/40 rounded-2xl px-4 py-3 transition-all hover:shadow-soft"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, i) => (
            <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-fadeIn`}>
              <div className={`max-w-[85%] px-4 py-3 text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-clay text-white rounded-3xl rounded-br-md'
                  : 'bg-surface border border-line text-ink rounded-3xl rounded-bl-md shadow-soft'
              }`}>
                {msg.role === 'assistant'
                  ? <RichText text={msg.content} />
                  : <p className="whitespace-pre-wrap">{msg.content}</p>}
                <p className={`text-[11px] mt-1.5 ${msg.role === 'user' ? 'text-white/60 text-right' : 'text-ink-faint'}`}>{formatTime(msg.ts)}</p>
              </div>
            </div>
          ))}

          {loading && <div className="flex justify-start"><TypingIndicator /></div>}

          {error && (
            <div className="flex items-center gap-2 text-coral text-sm bg-coral-tint border border-coral/20 rounded-2xl px-3 py-2.5">
              <AlertCircle size={16} className="flex-shrink-0" />
              <span className="flex-1">{error}</span>
              {failedText && (
                <button onClick={retryFailed} disabled={loading} className="font-semibold underline underline-offset-2 disabled:opacity-50">
                  Retry
                </button>
              )}
            </div>
          )}

          {/* Mobile: view results button */}
          {hasPanel && (
            <button onClick={() => setMobilePanel(true)} className="md:hidden btn-agave w-full py-2.5 text-sm">
              <MapPin size={15} /> View {panelProviders.length > 0 ? `${panelProviders.length} results` : 'results'}
            </button>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        {user ? (
          <div className="p-3 border-t border-line flex-shrink-0">
            <div className="flex items-end gap-2 bg-surface border border-line rounded-3xl px-3 py-2 focus-within:border-clay focus-within:ring-4 focus-within:ring-clay/10 transition-all">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Describe what you need…"
                rows={1}
                maxLength={1000}
                className="flex-1 bg-transparent text-ink text-sm placeholder:text-ink-faint focus:outline-none resize-none max-h-32 leading-relaxed pt-1.5"
              />
              <button
                aria-label="Send message"
                onClick={handleSend}
                disabled={!input.trim() || loading}
                className="flex-shrink-0 w-9 h-9 bg-clay hover:bg-clay-dark disabled:opacity-40 text-white rounded-full grid place-items-center transition-all active:scale-95"
              >
                <Send size={15} />
              </button>
            </div>
          </div>
        ) : (
          <div className="p-5 border-t border-line text-center flex-shrink-0">
            <p className="text-ink-soft text-sm mb-3">Sign in to chat with your assistant.</p>
            <Link to="/login" state={{ initialMessage }} className="btn-clay px-6 py-2.5 text-sm">Sign in</Link>
          </div>
        )}
      </div>

      {/* Action panel — desktop */}
      <div className="hidden md:flex flex-col flex-1 overflow-y-auto p-5 gap-5">
        {!hasPanel ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center gap-4 px-6">
            <div className="w-20 h-20 bg-surface border border-line rounded-4xl grid place-items-center shadow-soft">
              <MapPin size={30} className="text-ink-faint" />
            </div>
            <div>
              <p className="font-display text-xl font-semibold text-ink mb-1">Your results appear here</p>
              <p className="text-ink-soft text-sm max-w-xs">Ask me to find someone — I’ll show ranked pros, a live map and one-tap booking.</p>
            </div>
          </div>
        ) : (
          panelContent
        )}
      </div>

      {/* Mobile results drawer */}
      {mobilePanel && hasPanel && (
        <div className="md:hidden fixed inset-0 z-50 bg-canvas flex flex-col animate-fadeIn">
          <div className="flex items-center justify-between p-4 border-b border-line flex-shrink-0">
            <h2 className="font-display text-lg font-semibold text-ink">Results</h2>
            <button aria-label="Close results" onClick={() => setMobilePanel(false)} className="w-9 h-9 rounded-full bg-sand grid place-items-center"><X size={18} className="text-ink" /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-5">{panelContent}</div>
        </div>
      )}

      {bookingProvider && (
        <BookingModal
          provider={bookingProvider as unknown as Provider}
          onClose={() => setBookingProvider(null)}
          onBooked={(id) => { setBookingProvider(null); navigate(`/bookings/${id}`); }}
        />
      )}

      {/* Mobile sessions drawer */}
      {mobileSidebar && (
        <div className="md:hidden fixed inset-0 z-50 bg-ink/30 backdrop-blur-sm" onClick={() => setMobileSidebar(false)}>
          <div className="absolute left-0 top-0 bottom-0 w-72 bg-canvas border-r border-line flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-line flex-shrink-0">
              <h3 className="font-display font-semibold text-ink">Conversations</h3>
              <button aria-label="Close chats" onClick={() => setMobileSidebar(false)} className="text-ink-soft hover:text-ink transition-colors"><X size={18} /></button>
            </div>
            {sessionsList}
          </div>
        </div>
      )}
    </div>
  );
}
