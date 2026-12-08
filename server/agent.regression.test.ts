import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.ts';
import { createUser } from './auth.ts';
import { runTurn, type ModelResult } from './agent.ts';

function fixture() {
  const db = openDb(':memory:');
  const user = createUser(db, 'qa@example.invalid', 'qa-local-only');
  const sessionId = 'test-conversation';
  db.prepare('INSERT INTO chat_sessions (id, user_id, title) VALUES (?, ?, ?)').run(sessionId, user.id, 'QA');
  const now = new Date('2026-12-08T12:00:00Z');
  const turn = (message: string, ...responses: ModelResult[]) =>
    runTurn({ db, user, sessionId, message, now, model: async () => {
      const result = responses.shift();
      assert.ok(result, 'Unexpected model call');
      return result;
    } });
  return { db, turn };
}

const call = (name: string, args: object): ModelResult => ({
  ok: true, message: { content: null, tool_calls: [{ id: name, type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
});
const say = (content: string): ModelResult => ({ ok: true, message: { content } });

test('a quote binds the date, amount and provider; cancellation needs its own fresh confirmation', async (t) => {
  const { db, turn } = fixture();
  t.after(() => db.close());
  const provider = db.prepare('SELECT id FROM providers WHERE available=1 LIMIT 1').get()!;
  const details = { provider_id: provider.id, address: '18 Hope Street', scheduled_for: '2026-12-09T15:00:00Z' };
  const quote = await turn('18 Hope Street', call('create_booking', details));
  assert.match(quote.reply, /Wednesday 9 December at 15:00/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM bookings').get()?.n, 0);
  const booked = await turn('yes');
  assert.equal(booked.ui.booking?.scheduled_for, new Date(details.scheduled_for).toISOString());
  const id = booked.ui.booking!.id;
  const readStatus = () => db.prepare('SELECT status FROM bookings WHERE id=?').get(id)?.status;
  const ask = () => turn('cancel that booking', call('cancel_booking', { booking_id: id }));
  assert.equal((await ask()).ui.cancelRequest?.id, id);
  assert.equal(readStatus(), 'pending');
  await turn('no', say('Keeping your appointment.'));
  await turn('yes', say('What would you like to do?'));
  assert.equal(readStatus(), 'pending');
  await ask();
  assert.equal((await turn('yes')).ui.status?.status, 'cancelled');
  assert.equal(readStatus(), 'cancelled');
});

test('search displays real comparisons, keeps the request language and explicitly clears unmatched results', async (t) => {
  const { db, turn } = fixture();
  t.after(() => db.close());
  const search = call('search_providers', { category: 'electrician', natural_query: 'lighting' });
  const result = await turn('Fit new light fixtures', search, say('Найкращий рейтинг!'));
  for (const [i, p] of result.ui.providers!.slice(0, 3).entries()) {
    assert.ok(result.reply.includes(`#${i + 1} **${p.name}** · £${p.price_from}/h · ${p.rating.toFixed(1)}★`));
  }
  assert.match(result.reply, /Which one would you like to book/);
  const ua = await turn('Мені потрібен електрик', search, say('English answer?'));
  assert.match(ua.reply, /Кого бажаєте/);
  const empty = await turn('Under £20', call('search_providers', { category: 'electrician', max_price: 20 }), say('No matches.'));
  assert.deepEqual(empty.ui.providers, []);
  const persisted = db.prepare("SELECT ui FROM messages WHERE role='assistant' ORDER BY id DESC LIMIT 1").get();
  assert.deepEqual(JSON.parse(String(persisted?.ui)).providers, []);
});

test('dated prose cannot attach an incorrect English weekday to 9 December', async (t) => {
  const { db, turn } = fixture();
  t.after(() => db.close());
  const reply = await turn('Tomorrow at 3pm', say('Thursday 9 December at 15:00, Thursday 9 December 2026.'));
  assert.doesNotMatch(reply.reply, /Thursday/);
  assert.match(reply.reply, /Wednesday, 9 December 2026/);
});

test('everyday confirmations book; anything with a "no" does not', async (t) => {
  const { db, turn } = fixture();
  t.after(() => db.close());
  const provider = db.prepare('SELECT id FROM providers WHERE available=1 LIMIT 1').get()!;
  const details = { provider_id: provider.id, address: '18 Hope Street', scheduled_for: '2026-12-09T15:00:00Z' };
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM bookings').get()?.n;

  for (const no of ['no', "no, don't book it", 'wait, not that one', 'ні', 'nie']) {
    await turn('book it', call('create_booking', details));
    await turn(no);
    assert.equal(count(), 0, `"${no}" must not book`);
  }
  let expected = 0;
  for (const yes of ['Yes, confirm', 'yeah go ahead', 'Sure!', 'ok', 'Так', 'tak', 'Sí, por favor']) {
    await turn('book it', call('create_booking', details));
    const r = await turn(yes);
    expected++;
    assert.equal(count(), expected, `"${yes}" should book`);
    assert.ok(r.ui.booking);
  }
});

test('server-written replies follow the conversation language', async (t) => {
  const { db, turn } = fixture();
  t.after(() => db.close());
  const search = call('search_providers', { category: 'plumber', natural_query: 'leak' });
  assert.match((await turn('Potrzebuję hydraulika, cieknie kran', search, say('x'))).reply, /Którego fachowca/);
  const provider = db.prepare('SELECT id FROM providers WHERE available=1 LIMIT 1').get()!;
  const quote = await turn('Ten drugi, jutro o 10, Bold Street 5', call('create_booking', { provider_id: provider.id, address: 'Bold Street 5, Liverpool', scheduled_for: '2026-12-09T10:00:00Z' }));
  assert.match(quote.reply, /Zarezerwować/);
  assert.match((await turn('Tak')).reply, /Zarezerwowano/);
});

test('"tomorrow" is checked against the real calendar, in any language', async (t) => {
  const { db, turn } = fixture();
  t.after(() => db.close());
  const provider = db.prepare('SELECT id FROM providers WHERE available=1 LIMIT 1').get()!;
  const wrong = { provider_id: provider.id, address: 'Bold Street 3, Liverpool', scheduled_for: '2026-12-12T12:00:00Z' };
  const right = { ...wrong, scheduled_for: '2026-12-09T12:00:00Z' };
  // The model first picks the 12th ("о 12" means "at 12"); the server corrects it.
  const r = await turn('Другий, завтра о 12, вул. Bold Street 3', call('create_booking', wrong), call('create_booking', right));
  assert.equal(r.ui.bookingRequest?.scheduled_for, '2026-12-09T12:00:00.000Z');
  assert.match(r.reply, /Забронювати/);
});

test('declining a cancellation keeps the booking and says so plainly', async (t) => {
  const { db, turn } = fixture();
  t.after(() => db.close());
  const provider = db.prepare('SELECT id FROM providers WHERE available=1 LIMIT 1').get()!;
  await turn('book it', call('create_booking', { provider_id: provider.id, address: '18 Hope Street', scheduled_for: '2026-12-09T15:00:00Z' }));
  const id = (await turn('yes')).ui.booking!.id;
  await turn('cancel it', call('cancel_booking', { booking_id: id }));
  const kept = await turn('no, keep it');
  assert.equal(kept.reply, 'OK, your booking stays as it is.');
  assert.equal(db.prepare('SELECT status FROM bookings WHERE id=?').get(id)?.status, 'pending');
});
