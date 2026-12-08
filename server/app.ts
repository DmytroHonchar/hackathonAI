// HTTP API. Every route that touches user data filters by req.user.id,
// so one user can never read or change another user's bookings or chats.
import express, { type Request, type Response, type NextFunction } from 'express';
import { randomUUID, randomBytes } from 'node:crypto';
import { toProvider, distanceKm, type DB, type ProviderRow } from './db.ts';
import {
  authenticate, requireUser, createUser, findUserByEmail, verifyPassword,
  createSession, deleteSession, tokenFrom,
} from './auth.ts';
import { runTurn, AgentError, DEFAULT_LOCATION, type ModelFn } from './agent.ts';

const MAX_MESSAGE_CHARS = 1000;
const CHAT_PER_MINUTE = 8;        // per user
const CHAT_PER_DAY = 400;         // whole site, protects the free Groq quota
const AUTH_PER_15_MIN = 30;       // per IP, slows down password guessing

const STATUS_FLOW = ['pending', 'accepted', 'on_the_way', 'in_progress', 'completed'];

/** Tiny in-memory fixed-window rate limiter (fine for a single server). */
function limiter(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; reset: number }>();
  return (key: string) => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || h.reset < now) {
      hits.set(key, { count: 1, reset: now + windowMs });
      return true;
    }
    h.count++;
    return h.count <= limit;
  };
}

export function createApp(opts: { db: DB; model: ModelFn | null }) {
  const { db, model } = opts;
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '50kb' }));
  app.use('/api', authenticate(db));

  const authLimit = limiter(AUTH_PER_15_MIN, 15 * 60_000);
  const chatLimit = limiter(CHAT_PER_MINUTE, 60_000);
  const dailyLimit = limiter(CHAT_PER_DAY, 86_400_000);

  const authGuard = (req: Request, res: Response, next: NextFunction) => {
    if (!authLimit(req.ip ?? 'unknown')) {
      res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.', code: 'rate_limited' });
      return;
    }
    next();
  };

  // ── Health ──
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ai: model ? 'configured' : 'missing GROQ_API_KEY' });
  });

  // ── Auth ──
  app.post('/api/auth/signup', authGuard, (req, res) => {
    const email = String(req.body?.email ?? '').trim();
    const password = String(req.body?.password ?? '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return void res.status(400).json({ error: 'Enter a valid email address.' });
    if (password.length < 8) return void res.status(400).json({ error: 'Password must be at least 8 characters.' });
    if (findUserByEmail(db, email)) return void res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
    const user = createUser(db, email, password);
    res.status(201).json({ token: createSession(db, user.id), user });
  });

  app.post('/api/auth/login', authGuard, (req, res) => {
    const email = String(req.body?.email ?? '');
    const password = String(req.body?.password ?? '');
    const row = findUserByEmail(db, email);
    if (!row || row.is_guest || !verifyPassword(password, row.password_hash)) {
      return void res.status(401).json({ error: 'Wrong email or password.' });
    }
    res.json({ token: createSession(db, row.id), user: { id: row.id, email: row.email, is_guest: false } });
  });

  // "Try the demo": a fresh private guest account per visitor, deleted after 24h.
  app.post('/api/auth/demo', authGuard, (_req, res) => {
    const user = createUser(db, `guest-${randomBytes(4).toString('hex')}@demo.manos`, randomBytes(24).toString('hex'), true);
    res.status(201).json({ token: createSession(db, user.id), user });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = tokenFrom(req);
    if (token) deleteSession(db, token);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireUser, (req, res) => {
    res.json({ user: req.user });
  });

  // ── Providers (public) ──
  app.get('/api/providers', (req, res) => {
    const where = ['available = 1'];
    const params: Array<string | number> = [];
    const category = String(req.query.category ?? '');
    if (['plumber', 'electrician', 'cleaner'].includes(category)) { where.push('category = ?'); params.push(category); }
    const maxPrice = Number(req.query.max_price);
    if (maxPrice > 0) { where.push('price_from <= ?'); params.push(maxPrice); }
    if (req.query.emergency === 'true') where.push('emergency = 1');

    const lat = Number(req.query.lat) || DEFAULT_LOCATION.lat;
    const lng = Number(req.query.lng) || DEFAULT_LOCATION.lng;
    const rows = db.prepare(`SELECT * FROM providers WHERE ${where.join(' AND ')} ORDER BY rating DESC`).all(...params) as unknown as ProviderRow[];
    res.json(rows.map((r) => {
      const p = toProvider(r);
      return { ...p, distance_km: distanceKm(lat, lng, p.lat, p.lng) };
    }));
  });

  app.get('/api/providers/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM providers WHERE id = ?').get(String(req.params.id)) as ProviderRow | undefined;
    if (!row) return void res.status(404).json({ error: 'Provider not found.' });
    res.json(toProvider(row));
  });

  // ── Bookings ──
  const bookingSelect = `
    SELECT b.*, json_object(
      'id', p.id, 'name', p.name, 'category', p.category, 'photo_url', p.photo_url, 'price_from', p.price_from,
      'rating', p.rating, 'review_count', p.review_count, 'lat', p.lat, 'lng', p.lng, 'city', p.city,
      'description', p.description, 'emergency', p.emergency, 'languages', json(p.languages)
    ) AS provider
    FROM bookings b JOIN providers p ON p.id = b.provider_id`;
  const parseBooking = (row: Record<string, unknown>) => {
    const provider = JSON.parse(row.provider as string);
    return { ...row, provider: { ...provider, emergency: provider.emergency === 1 } };
  };

  app.get('/api/bookings', requireUser, (req, res) => {
    const rows = db.prepare(`${bookingSelect} WHERE b.user_id = ? ORDER BY b.created_at DESC`).all(req.user!.id);
    res.json(rows.map((r) => parseBooking(r as Record<string, unknown>)));
  });

  app.get('/api/bookings/:id', requireUser, (req, res) => {
    const row = db.prepare(`${bookingSelect} WHERE b.id = ? AND b.user_id = ?`).get(String(req.params.id), req.user!.id);
    if (!row) return void res.status(404).json({ error: 'Booking not found.' });
    res.json(parseBooking(row as Record<string, unknown>));
  });

  app.post('/api/bookings', requireUser, (req, res) => {
    const { provider_id, scheduled_for, address, notes } = req.body ?? {};
    const when = new Date(String(scheduled_for ?? ''));
    if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() - 5 * 60_000) {
      return void res.status(400).json({ error: 'Pick a date and time in the future.' });
    }
    if (String(address ?? '').trim().length < 6) return void res.status(400).json({ error: 'Enter the full address.' });
    const provider = db.prepare('SELECT price_from, available FROM providers WHERE id = ?').get(String(provider_id)) as
      { price_from: number; available: number } | undefined;
    if (!provider || !provider.available) return void res.status(400).json({ error: 'This provider is not taking bookings.' });

    const id = randomUUID();
    db.prepare('INSERT INTO bookings (id, user_id, provider_id, scheduled_for, address, notes, price) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, req.user!.id, String(provider_id), when.toISOString(), String(address).trim(), notes ? String(notes).slice(0, 500) : null, provider.price_from);
    res.status(201).json({ id });
  });

  // Customers can cancel, mark complete, or (demo only, since the pros are fictional) move the job one step on.
  app.patch('/api/bookings/:id', requireUser, (req, res) => {
    const action = String(req.body?.action ?? '');
    const row = db.prepare('SELECT status FROM bookings WHERE id = ? AND user_id = ?').get(String(req.params.id), req.user!.id) as
      { status: string } | undefined;
    if (!row) return void res.status(404).json({ error: 'Booking not found.' });

    let next: string | null = null;
    if (action === 'cancel' && ['pending', 'accepted'].includes(row.status)) next = 'cancelled';
    if (action === 'complete' && row.status === 'in_progress') next = 'completed';
    if (action === 'advance') {
      const i = STATUS_FLOW.indexOf(row.status);
      if (i >= 0 && i < STATUS_FLOW.length - 1) next = STATUS_FLOW[i + 1];
    }
    if (!next) return void res.status(400).json({ error: `Can't ${action} a booking that is ${row.status}.` });
    db.prepare('UPDATE bookings SET status = ? WHERE id = ?').run(next, String(req.params.id));
    res.json({ id: String(req.params.id), status: next });
  });

  // ── Chat ──
  app.get('/api/chat/sessions', requireUser, (req, res) => {
    res.json(db.prepare(`SELECT id, title, created_at, last_message_at FROM chat_sessions
                         WHERE user_id = ? ORDER BY last_message_at DESC LIMIT 30`).all(req.user!.id));
  });

  app.post('/api/chat/sessions', requireUser, (req, res) => {
    const raw = String(req.body?.title ?? 'New chat').trim() || 'New chat';
    const title = raw.length > 40 ? `${raw.slice(0, 40)}…` : raw;
    const id = randomUUID();
    db.prepare('INSERT INTO chat_sessions (id, user_id, title) VALUES (?, ?, ?)').run(id, req.user!.id, title);
    res.status(201).json({ id, title });
  });

  app.get('/api/chat/sessions/:id/messages', requireUser, (req, res) => {
    const rows = db.prepare(`
      SELECT m.role, m.content, m.ui, m.created_at FROM messages m
      JOIN chat_sessions s ON s.id = m.session_id
      WHERE m.session_id = ? AND s.user_id = ? ORDER BY m.id`).all(String(req.params.id), req.user!.id) as Array<{ ui: string | null }>;
    // Saved cards are a snapshot: refresh photos from the providers table so old chats stay current.
    const photo = db.prepare('SELECT photo_url FROM providers WHERE id = ?');
    const status = db.prepare('SELECT status FROM bookings WHERE id = ? AND user_id = ?');
    res.json(rows.map((r) => {
      const ui = r.ui ? JSON.parse(r.ui) : null;
      if (ui?.providers) {
        ui.providers = ui.providers.map((pr: { id: string; photo_url: string | null }) => ({
          ...pr,
          photo_url: (photo.get(pr.id) as { photo_url: string | null } | undefined)?.photo_url ?? pr.photo_url,
        }));
      }
      // Keep the historic reply, but show the current status in the interactive panel.
      for (const item of [ui?.booking, ui?.status]) {
        if (!item) continue;
        const current = status.get(item.booking_id ?? item.id, req.user!.id);
        if (current) item.status = current.status;
      }
      return { ...r, ui };
    }));
  });

  app.post('/api/chat', requireUser, async (req, res) => {
    const user = req.user!;
    const message = String(req.body?.message ?? '').trim();
    const sessionId = String(req.body?.session_id ?? '');
    const loc = req.body?.user_location;

    if (!model) return void res.status(503).json({ error: 'The assistant is not configured: GROQ_API_KEY is missing on the server.', code: 'not_configured' });
    if (!message) return void res.status(400).json({ error: 'Message is empty.', code: 'bad_request' });
    if (message.length > MAX_MESSAGE_CHARS) return void res.status(400).json({ error: `Please keep messages under ${MAX_MESSAGE_CHARS} characters.`, code: 'too_long' });
    const session = db.prepare('SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?').get(sessionId, user.id);
    if (!session) return void res.status(404).json({ error: 'Chat not found.', code: 'bad_request' });
    if (!chatLimit(user.id)) return void res.status(429).json({ error: "You're sending messages quickly. Please wait a minute.", code: 'rate_limited' });
    if (!dailyLimit('global')) return void res.status(429).json({ error: 'The demo has reached its daily AI limit. Please try again tomorrow.', code: 'daily_limit' });

    try {
      const location = Number.isFinite(loc?.lat) && Number.isFinite(loc?.lng) ? { lat: loc.lat, lng: loc.lng } : undefined;
      res.json(await runTurn({ db, model, user, sessionId, message, location }));
    } catch (err) {
      if (err instanceof AgentError) return void res.status(err.status).json({ error: err.message, code: err.code });
      console.error('[chat] unexpected error:', err);
      res.status(500).json({ error: 'Something went wrong. Please try again.', code: 'internal' });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}
