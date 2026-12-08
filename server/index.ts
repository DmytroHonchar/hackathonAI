// Starts the server. In production it also serves the built website from dist/.
import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from './db.ts';
import { purgeOldGuests } from './auth.ts';
import { groqModel, MODEL } from './agent.ts';
import { createApp } from './app.ts';

const PORT = Number(process.env.PORT ?? 3001);
const db = openDb();
purgeOldGuests(db);
setInterval(() => purgeOldGuests(db), 3_600_000).unref();

const apiKey = process.env.GROQ_API_KEY?.trim();
if (!apiKey || apiKey === 'paste-your-groq-key-here') {
  console.warn('\n⚠  GROQ_API_KEY is not set. The site works, but the AI chat will not.\n   Put your key in the .env file (see .env.example) and restart.\n');
}
const app = createApp({ db, model: apiKey && apiKey !== 'paste-your-groq-key-here' ? groqModel(apiKey) : null });

const dist = join(process.cwd(), 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  // Single-page app: every non-API path gets index.html.
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

app.listen(PORT, () => {
  console.log(`Manos API on http://localhost:${PORT}  (model: ${MODEL})`);
});
