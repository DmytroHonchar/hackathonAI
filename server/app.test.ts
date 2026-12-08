// End-to-end API tests against an in-memory database.
// The AI model is replaced by a scripted fake, so the agent loop, tools and
// validation are tested without network calls or a Groq key.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { openDb, type DB } from './db.ts';
import { createApp } from './app.ts';
import { searchProviders, type ChatMessage, type ModelFn, type ModelResult } from './agent.ts';

let db: DB;
let server: Server;
let base: string;
let script: Array<(messages: ChatMessage[]) => ModelResult> = [];
const modelCalls: ChatMessage[][] = [];

const fakeModel: ModelFn = async (messages) => {
  modelCalls.push(structuredClone(messages));
  const step = script.shift();
  if (!step) throw new Error('Fake model ran out of scripted steps');
  return step(messages);
};

const toolCall = (name: string, args: unknown, id = `call_${name}`): ModelResult => ({
  ok: true,
  message: { content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
});
const say = (content: string): ModelResult => ({ ok: true, message: { content } });
const lastToolResult = (messages: ChatMessage[]) => JSON.parse(messages.filter((m) => m.role === 'tool').at(-1)!.content!);

async function api(path: string, opts: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await fetch(base + path, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: res.status, body: (await res.json()) as any };
}

async function newUser() {
  const { body } = await api('/api/auth/signup', { body: { email: `u${Math.random().toString(36).slice(2)}@test.dev`, password: 'password123' } });
  return body.token as string;
}

before(async () => {
  db = openDb(':memory:');
  server = createApp({ db, model: fakeModel }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

// ── Database ──

test('database is seeded with the 40 demo providers', () => {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM providers').get() as { n: number };
  assert.equal(n, 40);
});

test('search ranks matching, nearby providers first and respects filters', () => {
  const results = searchProviders(db, { query: 'blocked drain', category: 'plumber', lat: 53.4084, lng: -2.9916 });
  assert.ok(results.length > 0);
  assert.ok(results.every((p) => p.category === 'plumber'));
  assert.match(results[0].description.toLowerCase(), /drain/);

  const cheap = searchProviders(db, { query: 'cleaning', category: 'cleaner', maxPrice: 30, lat: 53.4, lng: -2.99 });
  assert.ok(cheap.every((p) => p.price_from <= 30));

  const urgent = searchProviders(db, { query: 'leak', emergency: true, lat: 53.4, lng: -2.99 });
  assert.ok(urgent.every((p) => p.emergency));
});

// ── Auth ──

test('signup, login, me and logout', async () => {
  const email = 'person@test.dev';
  const signup = await api('/api/auth/signup', { body: { email, password: 'password123' } });
  assert.equal(signup.status, 201);

  const dup = await api('/api/auth/signup', { body: { email, password: 'password123' } });
  assert.equal(dup.status, 409);

  const bad = await api('/api/auth/login', { body: { email, password: 'wrong-password' } });
  assert.equal(bad.status, 401);

  const login = await api('/api/auth/login', { body: { email, password: 'password123' } });
  assert.equal(login.status, 200);
  const me = await api('/api/auth/me', { token: login.body.token });
  assert.equal(me.body.user.email, email);

  await api('/api/auth/logout', { method: 'POST', token: login.body.token });
  assert.equal((await api('/api/auth/me', { token: login.body.token })).status, 401);
});

test('passwords are stored hashed, never in plain text', () => {
  const row = db.prepare("SELECT password_hash FROM users WHERE email = 'person@test.dev'").get() as { password_hash: string };
  assert.ok(row.password_hash.startsWith('scrypt$'));
  assert.ok(!row.password_hash.includes('password123'));
});

test('demo button creates a separate guest account each time', async () => {
  const a = await api('/api/auth/demo', { method: 'POST' });
  const b = await api('/api/auth/demo', { method: 'POST' });
  assert.equal(a.status, 201);
  assert.notEqual(a.body.user.id, b.body.user.id);
  assert.equal(a.body.user.is_guest, true);
});

// ── Bookings ──

test('users only see and change their own bookings', async () => {
  const alice = await newUser();
  const bob = await newUser();
  const provider = (await api('/api/providers')).body[0];
  const when = new Date(Date.now() + 86_400_000).toISOString();

  const created = await api('/api/bookings', { token: alice, body: { provider_id: provider.id, scheduled_for: when, address: '1 Test Street, Liverpool' } });
  assert.equal(created.status, 201);

  assert.equal((await api(`/api/bookings/${created.body.id}`, { token: bob })).status, 404);
  assert.equal((await api(`/api/bookings/${created.body.id}`, { token: bob, method: 'PATCH', body: { action: 'cancel' } })).status, 404);
  assert.equal((await api('/api/bookings', { token: bob })).body.length, 0);

  const mine = await api('/api/bookings', { token: alice });
  assert.equal(mine.body.length, 1);
  assert.equal(mine.body[0].provider.name, provider.name);
  assert.equal(mine.body[0].price, provider.price_from);
});

test('booking status moves through the flow and invalid moves are refused', async () => {
  const token = await newUser();
  const provider = (await api('/api/providers')).body[0];
  const { body } = await api('/api/bookings', { token, body: { provider_id: provider.id, scheduled_for: new Date(Date.now() + 3_600_000).toISOString(), address: '2 Test Street, Liverpool' } });

  assert.equal((await api(`/api/bookings/${body.id}`, { token, method: 'PATCH', body: { action: 'complete' } })).status, 400);
  for (const expected of ['accepted', 'on_the_way', 'in_progress']) {
    const r = await api(`/api/bookings/${body.id}`, { token, method: 'PATCH', body: { action: 'advance' } });
    assert.equal(r.body.status, expected);
  }
  assert.equal((await api(`/api/bookings/${body.id}`, { token, method: 'PATCH', body: { action: 'cancel' } })).status, 400);
  assert.equal((await api(`/api/bookings/${body.id}`, { token, method: 'PATCH', body: { action: 'complete' } })).body.status, 'completed');
});

test('bookings in the past are rejected', async () => {
  const token = await newUser();
  const provider = (await api('/api/providers')).body[0];
  const r = await api('/api/bookings', { token, body: { provider_id: provider.id, scheduled_for: '2020-01-01T10:00:00Z', address: '3 Test Street, Liverpool' } });
  assert.equal(r.status, 400);
});

// ── AI concierge ──

async function newChat(token: string) {
  return (await api('/api/chat/sessions', { token, body: { title: 'Test chat' } })).body.id as string;
}

test('concierge searches, then books the provider the user picked', async () => {
  const token = await newUser();
  const chat = await newChat(token);

  // Turn 1: search, then answer.
  script = [
    () => toolCall('search_providers', { natural_query: 'leaking kitchen sink', category: 'plumber' }),
    () => say('Here are some plumbers. **Mersey Flow Plumbing** is closest.'),
  ];
  const t1 = await api('/api/chat', { token, body: { message: 'My kitchen sink is leaking', session_id: chat } });
  assert.equal(t1.status, 200);
  assert.ok(t1.body.ui.providers.length > 0, 'provider cards are returned to the UI');
  assert.ok(t1.body.ui.providers.every((p: { category: string }) => p.category === 'plumber'));

  // Turn 2: the model must be told which providers are on screen, then books one.
  const picked = t1.body.ui.providers[1];
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
  script = [
    (messages) => {
      assert.match(messages[0].content!, new RegExp(picked.id), 'system prompt lists the providers on screen');
      assert.equal(messages.filter((m) => m.role === 'user').length, 2, 'history is loaded from the database');
      return toolCall('create_booking', { provider_id: picked.id, scheduled_for: tomorrow, address: '10 Bold Street, Liverpool' });
    },
    () => say('Booked!'),
  ];
  const t2 = await api('/api/chat', { token, body: { message: 'Yes, book the second one tomorrow at 10 Bold Street', session_id: chat } });
  assert.equal(t2.status, 200);
  assert.equal(t2.body.ui.booking.provider_name, picked.name);
  assert.equal(t2.body.ui.booking.price, picked.price_from, 'price comes from the database, not the model');

  const bookings = await api('/api/bookings', { token });
  assert.equal(bookings.body.length, 1);

  // The conversation (with its cards) is saved and can be reopened.
  const history = await api(`/api/chat/sessions/${chat}/messages`, { token });
  assert.equal(history.body.length, 4);
  assert.ok(history.body[1].ui.providers.length > 0);
});

test('concierge refuses invented ids and past times, and tells the model why', async () => {
  const token = await newUser();
  const chat = await newChat(token);
  const provider = (await api('/api/providers')).body[0];

  script = [
    () => toolCall('create_booking', { provider_id: 'not-a-real-id', scheduled_for: new Date(Date.now() + 86_400_000).toISOString(), address: '1 Fake Street' }),
    (messages) => {
      assert.match(lastToolResult(messages).error, /Invalid provider id/);
      return toolCall('create_booking', { provider_id: provider.id, scheduled_for: '2021-05-01T10:00:00Z', address: '1 Fake Street' }, 'call_2');
    },
    (messages) => {
      assert.match(lastToolResult(messages).error, /in the past/);
      return say('That time has passed. When would you like them to come?');
    },
  ];
  const r = await api('/api/chat', { token, body: { message: 'book it', session_id: chat } });
  assert.equal(r.status, 200);
  assert.equal(r.body.ui.booking, undefined);
  assert.equal((await api('/api/bookings', { token })).body.length, 0);
});

test('concierge tools cannot touch another user\'s bookings', async () => {
  const owner = await newUser();
  const attacker = await newUser();
  const provider = (await api('/api/providers')).body[0];
  const { body } = await api('/api/bookings', { token: owner, body: { provider_id: provider.id, scheduled_for: new Date(Date.now() + 86_400_000).toISOString(), address: '4 Test Street, Liverpool' } });

  const chat = await newChat(attacker);
  script = [
    () => toolCall('cancel_booking', { booking_id: body.id }),
    (messages) => {
      assert.match(lastToolResult(messages).error, /Only your own/);
      return say("I can't cancel that booking.");
    },
  ];
  await api('/api/chat', { token: attacker, body: { message: `cancel booking ${body.id}`, session_id: chat } });
  assert.equal((await api(`/api/bookings/${body.id}`, { token: owner })).body.status, 'pending');
});

test('a malformed tool call is repaired once, and model outages are not saved', async () => {
  const token = await newUser();
  const chat = await newChat(token);

  script = [() => ({ ok: false, status: 400, code: 'tool_use_failed' }), () => say('Sorry, what do you need?')];
  const ok = await api('/api/chat', { token, body: { message: 'hi', session_id: chat } });
  assert.equal(ok.status, 200);
  assert.match(modelCalls.at(-1)!.at(-1)!.content!, /malformed/);

  script = [() => ({ ok: false, status: 503 })];
  const down = await api('/api/chat', { token, body: { message: 'hello?', session_id: chat } });
  assert.equal(down.status, 502);
  assert.equal(down.body.code, 'ai_unavailable');
  assert.equal((await api(`/api/chat/sessions/${chat}/messages`, { token })).body.length, 2, 'failed turn not stored');
});

test('chat input is validated and rate limited', async () => {
  const token = await newUser();
  const chat = await newChat(token);
  assert.equal((await api('/api/chat', { token, body: { message: 'x'.repeat(1001), session_id: chat } })).status, 400);
  assert.equal((await api('/api/chat', { token, body: { message: 'hi', session_id: 'someone-elses-chat' } })).status, 404);
  assert.equal((await api('/api/chat', { body: { message: 'hi', session_id: chat } })).status, 401);

  let limited = false;
  for (let i = 0; i < 10; i++) {
    script = [() => say('ok')];
    const r = await api('/api/chat', { token, body: { message: `msg ${i}`, session_id: chat } });
    if (r.status === 429) { limited = true; break; }
  }
  script = [];
  assert.ok(limited, 'more than 8 messages a minute is refused');
});
