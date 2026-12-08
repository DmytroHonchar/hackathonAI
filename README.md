# Manos

**Book a local plumber, electrician or cleaner in Liverpool by describing the job in a chat.**

Manos is a portfolio demo of an AI booking assistant. You type something like *"my kitchen sink is leaking"*. The assistant searches nearby providers and shows them as numbered cards on a map. It then books the one you pick once you confirm. You can also browse and book by hand, and follow each booking through its status.

**Stack:** React 18 · TypeScript · Vite · Tailwind CSS · Leaflet / OpenStreetMap · Node 24 · Express 5 · SQLite (`node:sqlite`) · Groq (`gpt-oss-120b`)

> Demo only: the 40 providers are fictional and no payments are taken.

---

## Features

- **AI assistant.** It finds providers that fit the job, compares the top three by price, rating, distance, emergency cover and language, and books one in the same conversation. It works in English, Ukrainian, Polish and Spanish.
- **Explore.** Filter by trade, price, distance and 24h cover, sort the results and view them on a map. Filters live in the URL, so Back keeps them.
- **Booking form.** Pick a day and time (past slots are disabled) and enter an address with suggestions as you type.
- **Bookings.** Each booking shows its progress through pending → accepted → on the way → in progress → completed. You can cancel while it is pending or accepted. A *Simulate next step* button stands in for the provider.
- **Saved conversations.** Each chat is stored on the server with its messages and the cards that were on screen.
- **Accounts.** Sign up with email and password, or try the demo as a private guest account that is deleted after 24 hours.

## How the assistant works

```mermaid
sequenceDiagram
    participant U as Browser (React)
    participant S as Server (Express)
    participant G as Groq · gpt-oss-120b
    participant DB as SQLite

    U->>S: POST /api/chat (message, session id, location)
    S->>S: authenticate, rate-limit, validate
    S->>DB: load this chat's history and the cards on screen
    loop up to 6 model turns
        S->>G: system prompt + history + tool definitions
        G-->>S: tool calls or a final reply
        S->>DB: run each tool for this user only
    end
    S->>DB: save the exchange (only if it succeeded)
    S-->>U: reply + UI data (cards, quote, booking, status)
```

The model can only act through six tools, and the server checks every argument:

| Tool | What it does |
|---|---|
| `search_providers` | Ranks available providers by match with the request (50%), distance (30%) and rating (20%), with optional trade, price and emergency filters |
| `get_provider` | Details of one provider |
| `create_booking` | Prepares a quote. Nothing is booked until the user says "yes" |
| `list_my_bookings` | The user's recent bookings |
| `get_booking_status` | Status of one booking |
| `cancel_booking` | Asks the user to confirm. The server cancels only after a "yes" |

**Guard rails**

- **The model never writes to the database.** Bookings and cancellations are applied by the server, and only after the user confirms.
- **Facts come from the database, not the model.** The comparison list, quote and receipt are written by the server from stored data, so a price, rating or date can't be made up.
- **Ids are checked.** Provider ids must come from the cards on screen. Every booking query is scoped to the signed-in user.
- **Dates are checked.** Times must be in the future, and "tomorrow" is checked against the real London calendar.
- **History stays on the server.** Conversations are loaded from the database, not from the browser, so a client can't inject fake history.
- **Limits.** 8 chat messages per minute per user, a daily cap for the whole site, and throttled login attempts. Prompt-injection attempts and off-topic requests are refused.
- **Graceful when busy.** If Groq is rate-limited, the server falls back to `gpt-oss-20b`, retries, and shows a clear error with a Retry button.

## Run it locally

Requires **Node 22.18+** (Node 24 recommended). The server runs TypeScript directly, with no build step.

```bash
npm install
cp .env.example .env      # then paste your free Groq key from https://console.groq.com/keys
npm run dev               # API on :3001, website on http://localhost:5173
```

The SQLite database (`data/manos.db`) is created and seeded on first start. Delete the `data/` folder to reset it. Without a Groq key everything works except the assistant.

| Script | |
|---|---|
| `npm run dev` | API (with auto-restart) and Vite dev server |
| `npm test` | 20 server tests (in-memory database, scripted fake model) |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |
| `npm run build` then `npm start` | Production: one Node process serves the API and the built site |

GitHub Actions runs typecheck, lint, tests and build on every push.

## Project layout

```
server/
  index.ts        starts the server, serves the built site in production
  app.ts          REST API: auth, providers, bookings, chat
  agent.ts        the AI assistant: prompt, tools, tool-calling loop, guard rails
  auth.ts         scrypt password hashing, session tokens, guest accounts
  db.ts           SQLite schema and seeding (providers.seed.json)
  *.test.ts       API and assistant tests
src/
  pages/          Landing, Login, Concierge (chat), Browse, ProviderDetail, Bookings, BookingDetail, Settings
  components/     cards, map, booking form, status stepper
  lib/            API client, types, location helpers
```

## Credits

Photos from [Unsplash](https://unsplash.com). Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
