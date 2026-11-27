# Manos

**Book a local plumber, electrician or cleaner by describing the job in a chat.**

Manos is a two-sided marketplace for home services. Customers can talk to an AI concierge that finds suitable providers nearby and books one for them, or they can browse a map and book by hand. Providers can list their business, edit it, and accept and progress the bookings they receive.

**Stack:** React 18 · TypeScript · Vite · Tailwind CSS · Leaflet · Supabase (Postgres, pgvector, Auth, Storage, Edge Functions) · Groq (Llama 3.3 70B)

---

## What you can do

### As a customer

- **Chat with the concierge.** Type something like *"My fuse box keeps tripping and I need an electrician this evening"*. The concierge searches real listings, suggests two or three providers with a one-line reason each, and shows them as cards and on a map.
- **Book through the chat.** When you pick a provider, the concierge asks for anything still missing (time, address), one item at a time, then creates the booking.
- **Ask about a booking.** The concierge can look up the status of an existing booking.
- **Browse instead.** Filter providers by category, price, distance and emergency availability, see them on a map, open a profile and book with a form that suggests addresses as you type.
- **Track bookings.** Each booking has a status stepper: pending → accepted → on the way → in progress → completed. You can cancel while it is pending and mark it complete once the job is in progress.
- **Come back to a conversation.** Chats are saved as separate sessions with their full message history.

### As a provider

- **List a business** from the account page. Each account can own one listing.
- **Edit the listing:** name, category, description, price, location, service tags, languages and photos (uploaded to Supabase Storage). Saving a listing updates its search embedding, so the concierge can find it straight away.
- **Go live or pause,** and switch emergency call-outs on or off.
- **Manage incoming bookings:** accept or decline, then mark each job as on the way, in progress and completed.

---

## How the concierge works

```mermaid
sequenceDiagram
    participant U as Browser (React)
    participant D as dispatch (Edge Function)
    participant G as Groq · Llama 3.3 70B
    participant DB as Postgres + pgvector

    U->>D: last messages, location, session ID (with user JWT)
    D->>D: verify the user
    loop up to 6 model turns
        D->>G: system prompt + messages + tool definitions
        G-->>D: tool calls, or a final reply
        D->>DB: run each tool call
        DB-->>D: results (compact form goes back to the model)
    end
    D->>DB: save the exchange to the conversation history
    D-->>U: reply text + structured UI data (provider cards, booking, status)
```

The `dispatch` Edge Function runs a standard tool-calling loop against Groq's OpenAI-compatible API. The model has four tools:

| Tool | What it does |
|---|---|
| `search_providers` | Finds providers that match a plain-English request, with optional category, maximum price and emergency filters |
| `get_provider` | Returns the details of one provider |
| `create_booking` | Creates a pending booking with a provider, time, address and optional notes. The price is read from the provider's listing on the server |
| `get_booking_status` | Returns the status of one of the user's bookings |

The function returns two things: the text reply, and structured data that the frontend renders as provider cards, a map and a booking summary. The model never has to produce UI markup.

Design choices that keep it reliable and cheap:

- **The model cannot invent providers.** The system prompt requires a search before any recommendation, and every provider shown in the UI comes from the database, not from the model's text.
- **Small context.** Only the last six messages are sent, and tool results are trimmed to the fields the model needs (no embeddings, photos or coordinates).
- **Recovery.** Rate limits (HTTP 429) are retried with the `Retry-After` delay. A malformed tool call is retried once with an extra instruction. Low temperature (0.2) keeps tool arguments consistent.
- **User-scoped writes.** Bookings are created and read with the user's own token, so Postgres row-level security decides what the agent may touch.

## How search works

1. Every provider listing is turned into a 384-dimensional vector with Supabase's built-in `gte-small` embedding model and stored in a pgvector column.
2. The customer's request is embedded the same way inside the Edge Function.
3. The `match_providers` SQL function ranks listings by **70% semantic similarity and 30% proximity** (providers more than 20 km away get no proximity credit).
4. If nothing matches, `search_providers` falls back to filters only: category, emergency availability and distance.
5. Price and emergency filters are applied, and the top five go to the model and the UI.

The user's location comes from the address saved on the account page or from the browser's geolocation. Address search uses OpenStreetMap Nominatim.

## Data model and security

| Table | Purpose | Access |
|---|---|---|
| `providers` | Listings, location, price, rating, embedding | Everyone can read. Only the owner can insert or update their own listing |
| `bookings` | Customer, provider, time, address, status | Customers see their own bookings. Providers see and update bookings for their listing |
| `chat_sessions` | One row per conversation | Owner only |
| `conversations` | Messages within a session | Owner only |
| `provider-photos` (Storage) | Listing photos | Public read. Uploads only into the owner's own folder |

Row-level security is enabled on every table. Seeded listings have no owner, so no user can edit them.

---

## Demo data and current limits

- The database is seeded with **40 fictional providers in Liverpool** (15 plumbers, 13 electricians, 12 cleaners). Seeded providers have no owner account, so bookings with them stay pending unless you change the status in the database.
- To try the full two-sided flow, create a second account, list a business from the account page and book it from the first account.
- Status changes appear when the page is reloaded. There are no real-time updates, emails or push notifications yet.
- No payments.
- The concierge cannot cancel bookings. Customers cancel from the booking page.
- Paused listings are hidden from Browse, but the concierge's search does not yet check the `available` flag.
- There are no automated tests yet.

---

## Run it locally

`npm ci`, `npm run typecheck` and `npm run build` pass on Node.js 24. The Supabase steps below follow the migrations and functions in this repository but have not been re-run on a fresh project.

**You need:** Node.js 18 or later, the [Supabase CLI](https://supabase.com/docs/guides/cli), a Supabase project and a [Groq API key](https://console.groq.com/keys).

1. **Install the dependencies.**

   ```bash
   npm ci
   ```

2. **Add your Supabase details** to a `.env` file in the project root (it is git-ignored):

   ```
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon key>
   ```

3. **Create the database.** The migrations enable pgvector, create the tables, functions and security policies, set up photo storage and seed the demo providers.

   ```bash
   supabase init        # only if supabase/config.toml does not exist yet
   supabase link --project-ref <project-ref>
   supabase db push
   ```

4. **Deploy the Edge Functions** and give them the Groq key. Supabase supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` automatically.

   ```bash
   supabase secrets set GROQ_API_KEY=<your Groq key>
   supabase functions deploy dispatch
   supabase functions deploy embed-providers
   ```

5. **Embed the seeded providers** (once):

   ```bash
   curl -X POST "https://<project-ref>.supabase.co/functions/v1/embed-providers" \
     -H "Authorization: Bearer <anon key>"
   ```

6. **Start the app** and open the address Vite prints (usually http://localhost:5173):

   ```bash
   npm run dev
   ```

---

## Project structure

```
src/
  pages/            Landing, Concierge (chat), Browse, ProviderDetail, Bookings,
                    BookingDetail, ProviderDashboard, Settings, Login
  components/       Provider cards, Leaflet map, booking form, status stepper, filters
  components/provider/  Listing editor and incoming bookings for providers
  context/          Auth and provider-listing state
  lib/              Supabase client, dispatch API call, shared types
supabase/
  functions/dispatch/         AI concierge: tool-calling loop and tool handlers
  functions/embed-providers/  Creates and refreshes listing embeddings
  migrations/                 Schema, search functions, RLS policies, storage, seed data
```
