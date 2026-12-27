# Email Scheduler

A full-stack app for scheduling bulk email campaigns. You sign in with Google and upload a CSV of leads. Then you choose a start time, a delay between emails and an hourly sending limit. The system sends each email at the right moment, survives restarts, retries failures and never goes over the limit.

<<<<<<< HEAD
The platform allows users to create bulk email campaigns, schedule emails for a specific time, control the delay between individual emails, enforce per-sender hourly limits, and monitor scheduled and sent emails through a web dashboard.

## Features

- Google OAuth authentication
- Bulk email scheduling through CSV lead uploads
- BullMQ delayed jobs backed by Redis
- Configurable worker concurrency
- Configurable delay between emails
- Atomic per-sender hourly rate limiting using Redis Lua
- Automatic rescheduling when hourly limits are reached
- PostgreSQL-backed campaign and email job state
- Idempotency checks with `SENDING` / `SENT` states
- Graceful API and worker shutdown
- Ethereal SMTP integration
- Scheduled and sent email dashboards
- Loading, empty, and error states
- Persistent queue state across service restarts

---

## Architecture & Tech Stack

### Backend

- **Runtime:** Node.js
- **Language:** TypeScript
- **Framework:** Express.js
- **Database:** PostgreSQL
- **ORM:** Prisma
- **Queue:** BullMQ
- **Queue Storage:** Redis
- **SMTP:** Ethereal Email

### Frontend

- **Framework:** Next.js / React
- **Language:** TypeScript
- **Styling:** Tailwind CSS
- **Authentication:** NextAuth with Google OAuth
- **CSV Parsing:** PapaParse

### Infrastructure

- Docker
- PostgreSQL container
- Redis container

---

## System Architecture

The backend is intentionally split into two independent processes.
```mermaid
flowchart TD
    UI["Next.js UI<br/>Google OAuth"]
    API["Express API<br/>Campaign & Email APIs"]
    DB[("PostgreSQL<br/>Application State")]
    REDIS[("Redis")]
    QUEUE["BullMQ<br/>Delayed Queue"]
    WORKER["Worker Process<br/>Configurable Concurrency"]
    SMTP["Ethereal SMTP"]

    UI --> API
    API --> DB
    API --> QUEUE
    QUEUE --> REDIS
    WORKER --> QUEUE
    WORKER --> DB
    WORKER --> REDIS
    WORKER --> SMTP
```

### 1. Delayed Email Scheduling
We heavily utilize **BullMQ delayed jobs** rather than cron polling. Each email is enqueued with an exact timestamp (`scheduledAt`). BullMQ internally manages these in Redis and automatically activates them precisely when their delay expires.

### 2. Worker Concurrency
The system uses a dedicated Worker Process (`npm run worker`), isolated from the API. The number of simultaneous jobs the worker processes can be adjusted via the `WORKER_CONCURRENCY` environment variable.

### 3. Minimum Delay Between Emails
When a campaign is created, emails are spaced out based on the configured "delay between emails". The API computes a staggered timestamp for each lead, meaning that by default, jobs trickle into the active queue one by one, natively paced by BullMQ without requiring in-memory loops.

### 4. Atomic Hourly Rate Limiting
To enforce strict provider limits, the worker evaluates an **atomic Redis Lua script** before attempting SMTP delivery. 
- The Lua script is completely atomic and guarantees race-condition immunity across concurrent workers.
- It checks the hourly limit, increments the counter (if allowed), and sets a TTL of 1 hour on first use.

### 5. Rate-Limit Rescheduling
**When the limit is reached:** The job is **not dropped** or failed. Instead, the worker halts processing, calculates the exact time until the start of the next UTC hour, and uses BullMQ's `moveToDelayed` to reschedule the job. We correctly throw a `DelayedError` after `moveToDelayed` to prevent BullMQ from misinterpreting the state and throwing "Missing lock" errors. 
*(Note: As a trade-off, this bunches rate-limited jobs to fire concurrently at the exact start of the next hour up to the `WORKER_CONCURRENCY` limit).*

### 6. Multiple Senders
The system fully supports multiple simultaneous senders. Every scheduled campaign dynamically provisions a unique Ethereal SMTP account. The rate-limiting keys are strictly scoped to the combination of the `senderEmail` and the current UTC hour, isolating limits across independent campaigns.

### 7. Job State & Idempotency
Idempotency is built upon a defensive, state-driven approach:
1. When a job is picked up, it queries PostgreSQL to verify its status. If it's already `SENT`, it aborts immediately.
2. Just before invoking SMTP, the job enters a `SENDING` state in the database.
3. Upon success, it updates to `SENT`. Upon failure, it transitions to `FAILED`.
*(Note: Exactly-Once delivery is impossible with an external SMTP provider. There is an unavoidable crash window: If the process crashes immediately after Ethereal accepts the email but before PostgreSQL commits the `SENT` state, BullMQ will eventually recover the stalled job and resend the email, resulting in duplicate delivery).*

### 8. Graceful Shutdown
The API server strictly closes HTTP sockets and Prisma connections, while the Worker process gracefully drains active jobs (`emailWorker.close()`), disconnects Redis, and closes Prisma on `SIGINT`/`SIGTERM`.

### 9. Restart Persistence
Because all job data, including active delay timers, resides in Docker-backed Redis, a hard crash does not lose data. BullMQ's stalled job detection inherently recovers jobs that died mid-flight. *(Note: Restart persistence has been architecturally designed but relies on Docker volumes. Hard-kill restart persistence has NOT been manually tested and remains a manual verification item for deployment).*

---

## Environment Setup

### 10. Environment Setup

Create `.env.local` in `frontend/`:
```env
NEXTAUTH_URL=http://localhost:3000
NEXTAUTH_SECRET=your_secure_random_string_here
GOOGLE_CLIENT_ID=your_google_oauth_client_id
GOOGLE_CLIENT_SECRET=your_google_oauth_client_secret
```

Create `.env` in `backend/`:
```env
DATABASE_URL="postgresql://admin:password123@localhost:5433/email_scheduler?schema=public"
REDIS_HOST="localhost"
REDIS_PORT=6379
PORT=3001
WORKER_CONCURRENCY=5
=======
```
frontend/   Next.js 16 dashboard (Google sign-in, compose modal, scheduled/sent tables)
backend/    Express 5 API + BullMQ worker (TypeScript, Prisma 7, PostgreSQL, Redis)
docker-compose.yml   PostgreSQL 15 + Redis 7 for local development
>>>>>>> local-working-version
```

---

## Table of contents

1. [Quick start](#1-quick-start)
2. [How it works](#2-how-it-works)
3. [The tech stack: what, how, why, and why not something else](#3-the-tech-stack-what-how-why-and-why-not-something-else)
4. [Reliability features in detail](#4-reliability-features-in-detail)
5. [Configuration reference](#5-configuration-reference)
6. [API reference](#6-api-reference)
7. [Project structure](#7-project-structure)
8. [Troubleshooting](#8-troubleshooting)
9. [Known limitations](#9-known-limitations)
10. [Deploying to the cloud](#10-deploying-to-the-cloud)

---

## 1. Quick start

### Prerequisites

| Tool | Version | Why |
|---|---|---|
| Node.js | 20.19+ (22 or 24 recommended) | Runs the API, the worker and Next.js |
| Docker Desktop | any recent version | Runs PostgreSQL and Redis |
| A Google account | – | To create the OAuth client used for sign-in |

### Step 1: Create a Google OAuth client (one time)

1. Go to <https://console.cloud.google.com/> → **APIs & Services** → **Credentials** → **Create credentials** → **OAuth client ID**. If asked, set up the consent screen first and choose "External" with yourself as a test user.
2. Application type: **Web application**.
3. Authorized JavaScript origin: `http://localhost:3000`
4. Authorized redirect URI: `http://localhost:3000/api/auth/callback/google`
5. Copy the **Client ID** and **Client secret**.

### Step 2: Start PostgreSQL and Redis

From the repository root:

```bash
docker compose up -d --wait
```

`--wait` blocks until both containers pass their health checks. Postgres listens on `localhost:5433` and Redis on `localhost:6379`.

### Step 3: Configure environment files

```bash
# backend
cp backend/.env.example backend/.env

# frontend
cp frontend/.env.example frontend/.env.local
```

Then edit `frontend/.env.local` and set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `NEXTAUTH_SECRET`. To generate a secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

The defaults in `backend/.env.example` already match `docker-compose.yml`. `INTERNAL_API_KEY` must be **the same value** in both files.

### Step 4: Install and migrate the backend

```bash
cd backend
npm install            # also runs `prisma generate` (postinstall)
npm run db:migrate     # creates the tables in Postgres
```

### Step 5: Run the three processes (three terminals)

```bash
# Terminal 1: API (http://localhost:3001)
cd backend
npm run dev

# Terminal 2: worker (sends the emails)
cd backend
npm run worker

# Terminal 3: frontend (http://localhost:3000)
cd frontend
npm install
npm run dev
```

Open <http://localhost:3000>, sign in with Google, click **Compose New Email** and upload a CSV like this:

```csv
email
alice@example.com
bob@example.com
```

### Step 6: See the emails

No real mail is sent. By default the worker creates a throw-away **Ethereal** inbox. Every sent email prints a preview link in the worker terminal:

```
[worker] Sent 6f1c... to alice@example.com (<...@ethereal.email>) preview: https://ethereal.email/message/...
```

Open the link to see the message. The dashboard's **Sent Emails** tab updates on its own every 10 seconds.

### Production build (optional)

```bash
cd backend  && npm run build && npm run db:deploy && npm start        # API
cd backend  && npm run start:worker                                   # worker
cd frontend && npm run build && npm start                             # UI
```

Set `NODE_ENV=production` and a real `INTERNAL_API_KEY`. The API refuses to start in production without one.

### Useful commands

| Command (in `backend/`) | What it does |
|---|---|
| `npm run typecheck` | TypeScript check, no output files |
| `npm run db:studio` | Opens Prisma Studio, a web GUI for the database |
| `npm run db:generate` | Regenerates the Prisma client after editing `schema.prisma` |
| `docker compose down` | Stops the containers and keeps the data |
| `docker compose down -v` | Stops the containers and **deletes** all data |

---

## 2. How it works

### Architecture

```
 Browser
   │  (cookie session, same origin)
   ▼
┌──────────────────────────────┐
│  Next.js server  :3000       │  • Google sign-in (NextAuth)
│  /api/backend/* proxy        │  • checks the session, then forwards with
└──────────────┬───────────────┘    x-internal-api-key + x-user-id
               │ HTTP (server-to-server)
               ▼
┌──────────────────────────────┐        ┌──────────────────┐
│  Express API  :3001          │──SQL──▶│  PostgreSQL      │  source of truth:
│  validate (zod) → write rows │        │  users, campaigns│  campaigns + one row
│  → enqueue delayed jobs      │        │  email_jobs      │  per email + status
└──────────────┬───────────────┘        └────────▲─────────┘
               │ BullMQ (addBulk)                │ read row / update status
               ▼                                 │
┌──────────────────────────────┐        ┌────────┴─────────┐
│  Redis                       │◀──────▶│  Worker process  │──SMTP──▶ Ethereal
│  delayed jobs, rate counters │ BullMQ │  (BullMQ Worker) │          (or any SMTP)
└──────────────────────────────┘        └──────────────────┘
```

There are **three Node processes** (Next.js, API, worker) and **two data stores** (Postgres, Redis). The API and the worker are separate on purpose. Sending email is slow and can fail, so it should never block the event loop that answers HTTP requests. You can also run more worker processes to send faster, without touching the API.

### Life of a campaign

1. **Compose.** The browser parses the CSV with PapaParse. It finds an `email` column, or uses the first column, then trims, lowercases, validates and de-duplicates the addresses. It posts `{subject, body, leads, scheduledAt, delayMinutes, hourlyLimit}` to `/api/backend/campaigns`.
2. **Authenticate.** The Next.js route handler checks the NextAuth session. If the user is signed in, it forwards the request to Express, adding the shared secret and the **verified** user id and email. The browser can never pick a user id itself.
3. **Validate.** Express checks the secret, then validates the body with zod. Invalid input gets a `400` with readable messages.
4. **Persist atomically.** In **one database transaction**, the API creates the `Campaign` and one `EmailJob` row per lead with status `PENDING`. Each email gets its own time: `scheduledAt = start + index × delay`.
5. **Enqueue.** Before writing anything, the API checks that Redis answers within 3 s; if not, it returns `503` straight away. It then adds one **delayed BullMQ job** per row, in batches of 500 with `addBulk`. The BullMQ job id is the database row id. If Redis fails partway, every row that hasn't started is marked `FAILED` ("not scheduled") and the API returns `503` saying exactly how many were cancelled.
6. **Mark scheduled.** `PENDING → SCHEDULED`, guarded with `WHERE status = 'PENDING'` so it never overwrites a row the worker has already started.
7. **Wait.** Redis holds each job in a sorted set keyed by its due time. Nothing polls. When the time comes, BullMQ moves the job to the *wait* list and a free worker slot picks it up.
8. **Send.** The worker:
   - loads the row and its campaign from Postgres, and skips it if it is already `SENT`/`FAILED` (idempotency);
   - takes a slot from the **atomic per-sender hourly counter** in Redis. If the hour is full, it moves the job back to *delayed* until the next hour (it does not fail it);
   - marks the row `SENDING`, sends through SMTP, then marks it `SENT` with `sentAt`;
   - on an SMTP error, sets it back to `SCHEDULED` and lets BullMQ retry with exponential back-off. On the last attempt it marks it `FAILED` with the error message.
9. **Watch.** The dashboard polls `/emails/scheduled` and `/emails/sent` every 10 s. `SCHEDULED` rows that are past due show as **RATE LIMITED**.

### Status lifecycle

```
PENDING ──enqueued──▶ SCHEDULED ──picked up──▶ SENDING ──SMTP ok──▶ SENT
                          ▲                        │
                          └──── retry (back-off) ◀─┤ SMTP error
                                                   └── last attempt ──▶ FAILED
```

---

## 3. The tech stack: what, how, why, and why not something else

### Docker and Docker Compose

**What it is.** Docker runs software in *containers*: isolated, lightweight packages that hold a program and everything it needs. Docker Compose starts several containers together from one YAML file (`docker-compose.yml`).

**How we use it.** Compose runs **PostgreSQL 15** and **Redis 7** with:
- **named volumes** (`postgres_data`, `redis_data`), so data survives container restarts;
- **health checks** (`pg_isready`, `redis-cli ping`), so `docker compose up --wait` only returns once both are ready;
- ports bound to `127.0.0.1` only, so the database and Redis are not exposed to your network;
- Redis started with `--appendonly yes` (durable) and `--maxmemory-policy noeviction` (a BullMQ requirement; see the Redis section below).

Our own Node processes run directly on your machine. That gives instant hot-reload with `tsx watch` and `next dev`, and you can attach a debugger without rebuilding images.

**Why.** One command gives every developer the same Postgres and Redis versions on Windows, macOS and Linux. You don't install them, don't fight version conflicts, and `docker compose down -v` gives you a clean slate.

**Why not the alternatives?**
- *Install Postgres/Redis natively.* Redis has no official Windows build. Versions drift between machines, and uninstalling is messy.
- *Hosted services (Neon, Supabase, Upstash).* Fine for production, but they need sign-ups, internet access and secrets just to develop, and they're slower for local loops.
- *Podman / Vagrant VMs.* Podman would work (it reads the same compose file), but Docker Desktop is the most common tool. A full VM is much heavier than containers.

---

### PostgreSQL (the source of truth)

**What it is.** A mature, open-source relational database with ACID transactions.

<<<<<<< HEAD
### 16. Known Limitations & Production Trade-offs

This project satisfies the core requirements of the assignment. The following limitations were identified during the final engineering review and are intentionally documented rather than hidden.

#### Rate-Limited UI Status

The dashboard derives `RATE LIMITED` status when a job has a `SCHEDULED` database status but its scheduled timestamp has already passed.

This is sufficient for the assignment, but it cannot distinguish with certainty between:

- a job delayed because of the hourly rate limit
- a worker that is temporarily offline
- a stalled or heavily backlogged job

A production implementation should derive this state from the actual BullMQ job state rather than only from the database timestamp.

#### Shared Ethereal SMTP Transporter

The worker currently caches a single Ethereal SMTP transporter while campaigns store their own `senderEmail`.

Ethereal permits the current testing setup, but a production email provider would require sender-specific SMTP credentials or a managed pool of authenticated transporters.

The current design therefore demonstrates multi-sender rate-limit isolation, while SMTP credential isolation would be required for a production provider.

#### Exactly-Once Delivery

True exactly-once email delivery cannot be guaranteed with an external SMTP provider and a local PostgreSQL database.

There is an unavoidable failure window between:

1. SMTP accepting the email
2. PostgreSQL recording the job as `SENT`

If the worker crashes during this window, the job may be retried and the email may be delivered twice.

The implementation therefore provides practical idempotency rather than claiming strict exactly-once delivery.

#### Rate-Limit Rescheduling Bunching

When the hourly limit is reached, rate-limited jobs are rescheduled to the beginning of the next UTC hour.

If many jobs are rate-limited simultaneously, they may become eligible together at the next hour boundary. This can reduce the original spacing between emails and create a burst of work.

A production implementation could use a sliding-window rate limiter or calculate staggered retry times.

#### Large Campaign Ingestion

Campaign creation currently processes email jobs individually.

For very large campaigns, such as hundreds of thousands or millions of leads, this approach would not scale efficiently and could result in long API requests and database contention.

A production implementation would use batched database inserts and BullMQ `addBulk`, potentially moving campaign ingestion itself into an asynchronous workflow.

#### Restart Persistence Verification

BullMQ and Redis are configured to preserve delayed jobs across service restarts, and BullMQ provides stalled-job recovery for jobs that were active during a worker failure.

The architecture supports restart persistence, but a full hard-kill/restart recovery test was not performed as part of the assignment submission.

---

### 17. Project Structure
- `/backend`: Express API, Prisma schemas, BullMQ queue configuration, Lua scripts, and Worker logic.
- `/frontend`: Next.js application, React components, Tailwind styling, and PapaParse integration.
- `docker-compose.yml`: Redis and PostgreSQL infrastructure definition.

### 18. Engineering Notes
The architecture explicitly isolates the Worker process from the API process, ensuring background email processing does not interfere with the web server's request handling. BullMQ delayed jobs were favored over traditional cron-based scheduling to provide precise per-email scheduling through Redis, while avoiding custom sleep loops and in-memory timers in the worker.
=======
**How we use it.** It stores `User`, `Campaign` and `EmailJob`, with one row per email holding its recipient, `scheduledAt`, `status`, `sentAt` and `failedReason`. Campaign creation is one transaction. Status changes use guarded `UPDATE ... WHERE status = ...` statements. Indexes on `(status, scheduledAt)`, `(campaignId, status)` and `(userId, createdAt)` keep the dashboard queries fast.

**Why.** Email state is relational: a user has campaigns, and a campaign has emails. We also need things that are hard elsewhere: atomic multi-row inserts, foreign keys with cascade delete, and ad-hoc reporting ("how many failed per campaign?" is one `GROUP BY`). Redis loses data if it is misconfigured. Postgres is the durable record the system can always rebuild from (see *reconciliation* below).

**Why not the alternatives?**
- *MongoDB.* Its flexible documents don't help here, because the data is a fixed, relational shape. Postgres gives us transactions and joins with no extra work.
- *MySQL.* Would work too. Postgres has richer types (native enums, used for `JobStatus`), better concurrency for these status updates, and first-class Prisma support.
- *SQLite.* Simple, but it allows only one writer at a time, and the API and several workers write at once.
- *Redis only.* Redis is in-memory, and its durability depends on configuration. Using it as the only store of what was sent is risky, and you can't query it for reports.

---

### Prisma (ORM + migrations)

**What it is.** A TypeScript ORM. You describe tables in `prisma/schema.prisma`, and Prisma generates a **fully typed client** (`prisma.emailJob.findMany(...)`) plus SQL **migration files**.

**How we use it.**
- `schema.prisma` defines the models and the `JobStatus` enum.
- `prisma/migrations/*` holds versioned SQL, applied with `npm run db:migrate` (dev) or `npm run db:deploy` (production).
- `prisma generate` writes the client to `backend/generated/prisma`. It runs automatically after `npm install`.
- Prisma 7 uses a **driver adapter**: we create a `pg` connection pool ourselves and pass it in (`src/prismaClient.ts`). That way we control and close the pool.
- `prisma.config.ts` tells the CLI where the schema and migrations live and which `DATABASE_URL` to use.

**Why.** Type safety from the database to the API: if a column is renamed, `tsc` points to every place that breaks. Migrations are plain SQL files you can review in git. Transactions (`$transaction`), bulk inserts (`createMany`) and aggregates (`groupBy`) are short and typed.

**Why not the alternatives?**
- *Raw SQL with `pg`.* Fast and flexible, but you get no types: every query result is `any` unless you write the types by hand, and you manage migrations yourself.
- *TypeORM / Sequelize.* Older, decorator- or class-based, with weaker type inference and known migration pitfalls.
- *Drizzle.* A strong, lighter SQL-first alternative. Prisma was chosen for its migration workflow and Prisma Studio GUI. Drizzle would be a valid swap.
- *Knex.* A query builder with no generated types.

---

### Redis

**What it is.** An extremely fast in-memory data store with built-in data structures (lists, sorted sets, hashes) and server-side **Lua scripting**.

**How we use it.** For two things:
1. **BullMQ's storage.** Every queued and delayed job lives in Redis. Delayed jobs sit in a sorted set ordered by due time.
2. **Rate-limit counters.** One key per sender per hour: `rate_limit:<sender>:<hourStartMs>`. It is incremented by a Lua script that Redis runs **atomically**: check-and-increment can't race, even with 50 concurrent workers. The key expires on its own after the hour.

Configured with **AOF persistence** (`appendonly yes`), so scheduled jobs survive a Redis crash or restart, and **`noeviction`**, so Redis returns an error instead of silently deleting queue data when memory is full.

**Why.** A scheduler needs microsecond-fast "what is due now?" lookups and atomic counters shared by every worker process. Redis does both natively and is the backend BullMQ is built for.

**Why not the alternatives?**
- *Postgres as the queue (polling `SELECT ... FOR UPDATE SKIP LOCKED`, or pg-boss).* This works and means one less service. But polling adds latency and database load, and exact-to-the-second delayed jobs plus atomic sliding counters are things Redis does natively.
- *RabbitMQ.* A great message broker, but it has no built-in delayed jobs without plugins, and a rate-limit counter would still need another store.
- *Kafka.* Built for event streaming and huge throughput, not per-message delays. Much heavier to run.
- *Memcached.* Has no persistence, sorted sets or scripting.

---

### BullMQ (the job queue)

**What it is.** A Node.js job-queue library on top of Redis. It supports delayed jobs, retries with back-off, concurrency, stalled-job recovery, rate limiting and events.

**How we use it.**
- **Queue** (`src/queue/emailQueue.ts`): the API calls `addBulk` with one job per email. Each job has `delay = scheduledAt − now`, `jobId = <database row id>` (re-adding the same id does nothing, so enqueueing is idempotent), `attempts: 3`, exponential `backoff`, `removeOnComplete`, and failed jobs kept for 7 days.
- **Worker** (`src/queue/emailWorker.ts`): a separate process. `concurrency: WORKER_CONCURRENCY` controls how many emails it sends in parallel.
- **Rescheduling**: when a sender's hour is full, the worker calls `job.moveToDelayed(nextHour)` and throws BullMQ's `DelayedError`. That signals "I re-scheduled this myself", so the job is not counted as failed.
- **Stalled-job recovery**: if a worker dies mid-job, BullMQ notices the expired lock and hands the job to another worker.
- **Reconciliation**: on startup the worker re-adds every `PENDING`/`SCHEDULED` database row to the queue. Ids that are already queued are ignored, so this is safe. It repairs Redis if its data was ever lost.

**Why.** Delayed jobs mean **no cron and no polling**. Each email wakes up at exactly its time, whether that's 3 seconds or 3 weeks away, and the whole schedule lives in Redis, not in process memory. Restarting the API or worker loses nothing.

**Why not the alternatives?**
- *`setTimeout` in the API.* Every timer is lost when the process restarts, it only uses one CPU, and it has no retries.
- *node-cron / OS cron + DB polling.* Resolution is coarse (each minute), it loads the database, and you build locking, retries and back-off yourself.
- *Bull (v3) / Bee-Queue / Agenda.* Bull is BullMQ's predecessor and is in maintenance mode. Bee-Queue lacks robust delayed-job and rate features. Agenda uses MongoDB and polling.
- *Cloud queues (AWS SQS, Google Cloud Tasks).* Excellent in production, but they tie you to a vendor and can't run locally without emulators. SQS also caps message delays at 15 minutes.
- *Temporal.* Very powerful for workflows, but far more infrastructure than "send an email at time T" needs.

---

### Express 5 (the API)

**What it is.** The most widely used minimal HTTP framework for Node.js.

**How we use it.** Two routers (`/api/campaigns`, `/api/emails`) behind `requireUser` middleware, a 5 MB JSON body limit so big CSVs fit, a `/health` endpoint, and a single JSON error handler. Express 5 sends errors thrown in async handlers to that handler automatically.

**Why.** Small, familiar, with a huge ecosystem. This API has five endpoints, so a bigger framework would add more concepts than value.

**Why not the alternatives?** *NestJS* adds modules, dependency injection and decorators, which is overkill for this size. *Fastify* is faster per request, but email sending is limited by SMTP and Redis, not HTTP parsing. *Next.js API routes only* would put the long-lived worker and the HTTP layer in one deployment, while a standalone Express app keeps the backend independent of the UI.

---

### Next.js 16 + React 19 (the frontend)

**What it is.** A React framework with file-based routing, server-side route handlers and an optimized production build (Turbopack).

**How we use it.** The App Router pages are `/` (sign-in) and `/dashboard` (tables + compose modal). The **route handler** `src/app/api/backend/[...path]/route.ts` acts as a *backend-for-frontend*: it checks the session on the server and proxies to Express. The browser only ever talks to its own origin, so the Express API needs no CORS and is never exposed to the browser.

**Why.** One framework covers the UI, the server-side auth check and the proxy, with TypeScript throughout.

**Why not the alternatives?** *Vite + React SPA*: we'd need a separate server for OAuth callbacks and the proxy. *Remix/React Router 7*: equally capable, but Next.js has the largest ecosystem and works best with NextAuth.

---

### NextAuth.js (Auth.js v4): Google sign-in

**What it is.** An authentication library for Next.js that implements OAuth flows, sessions and CSRF protection.

**How we use it.** A Google provider with JWT sessions stored in an encrypted, http-only cookie. The Google account id (`token.sub`) becomes our `User.id`. The proxy calls `getServerSession()` to read the verified user on the server.

**Why.** Correct OAuth is easy to get wrong (state, PKCE, token handling). NextAuth does it in about 20 lines of config, and users don't need a new password.

**Why not the alternatives?** *Clerk / Auth0* are hosted and paid, and add a vendor dependency. *Hand-rolled OAuth* is risky. *Email/password* means storing hashes, adding reset flows, and more attack surface.

---

### Nodemailer + Ethereal (sending email)

**What it is.** Nodemailer is the standard Node SMTP client. **Ethereal** is a free fake SMTP service: it accepts mail and shows it in a web inbox, but never delivers it.

**How we use it.** `src/mailer.ts` builds one cached SMTP transport per worker. If `SMTP_HOST/USER/PASS` are set, it uses that server. Otherwise it creates an Ethereal test account automatically and logs a preview URL for every message.

**Why.** Safe for development and demos: you can't accidentally email 5,000 real people. Moving to a real provider (SES, SendGrid, Postmark, Gmail SMTP) only means setting four env variables.

**Why not the alternatives?** Provider SDKs (SendGrid/SES APIs) tie the code to one vendor, while SMTP works with all of them. *MailHog/Mailpit* would also work locally, but they're one more container to run.

---

### Smaller pieces

| Tool | Role | Why this one |
|---|---|---|
| **TypeScript** | Types for both apps | Catches API/DB mismatches at compile time |
| **zod** | Validates the request body (emails, dates, numeric ranges) | Declarative, gives readable errors, infers TS types |
| **ioredis** | Redis client for the rate-limit Lua script | Same client BullMQ uses internally; supports `eval` |
| **tsx** | Runs TypeScript directly in dev (`tsx watch`) | Instant restarts, no build step; `tsc` is only used for production builds |
| **PapaParse** | CSV parsing in the browser | Handles quotes, BOMs and odd line endings that `split(',')` gets wrong |
| **Tailwind CSS 4** | Styling | Utility classes, no CSS files to maintain |
| **axios** | HTTP client in the UI | Typed errors and response data |
| **react-hot-toast** | Success/error toasts | Tiny, no setup |
| **date-fns** | Date formatting | Tree-shakeable, immutable |

---

## 4. Reliability features in detail

| Concern | How it's handled |
|---|---|
| **Scheduling without polling** | BullMQ delayed jobs in a Redis sorted set; each job wakes up at its own `scheduledAt`. |
| **Delay between emails** | The API spaces jobs out: email *i* is due at `start + i × delay`. |
| **Hourly limit per sender** | Atomic Lua check-and-increment on `rate_limit:<sender>:<hour>`. When the limit is hit, the job goes back to *delayed* until the next hour instead of failing. The sender is the signed-in user's email. |
| **Concurrency** | `WORKER_CONCURRENCY` jobs per worker process. Run more workers to scale; the Redis limiter is shared, so limits still hold. |
| **Retries** | `JOB_ATTEMPTS` (default 3) with exponential back-off from `JOB_BACKOFF_MS`. `FAILED` is written only after the last attempt. |
| **Idempotency** | BullMQ `jobId` = DB row id (duplicate adds are ignored). The worker skips rows already `SENT`/`FAILED`. After SMTP succeeds the worker never rethrows, so a DB hiccup can't cause a retry that sends twice. |
| **Atomic campaign creation** | One DB transaction for all rows. Redis is checked first (fast `503` if it's down). If enqueueing fails partway, rows that haven't started are cancelled (`FAILED`) and the response says how many. Requests never hang: producer calls have timeouts. |
| **Crash in the middle of a send** | BullMQ stalled-job detection re-runs it (at-least-once delivery). If BullMQ gives up on a job that keeps stalling, the periodic reconcile marks its row `FAILED` instead of leaving it stuck in `SENDING`. |
| **Restart / Redis data loss** | Redis AOF persistence, plus **reconciliation** at worker start and every 5 minutes: it re-adds every `PENDING`/`SCHEDULED` row from Postgres and cleans up abandoned `SENDING` rows. |
| **Upgrades** | Jobs queued by an older version (different job data shape) are recognised or skipped safely; a missing id is never passed to a database filter. |
| **Graceful shutdown** | Ctrl+C / SIGTERM: the API stops accepting requests and closes Redis and the DB pool. The worker finishes in-flight sends, then closes. Both force-exit after a timeout. |
| **Security** | Only the Next.js server can call the API (shared secret). The user id comes from the verified session, and every query is filtered by that user. No CORS. With the development default key, the API listens on `127.0.0.1` only. Docker ports are bound to localhost. |

---

## 5. Configuration reference

### `backend/.env`

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | – (required) | Postgres URL. The compose default is `postgresql://user:password@localhost:5433/email_scheduler?schema=public` |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` | `localhost` / `6379` / – | Redis connection |
| `REDIS_URL` | – | Hosted Redis in one URL (`rediss://` = TLS). Replaces the three settings above |
| `DATABASE_POOL_MAX` | `5` | Postgres connections per process |
| `PORT` | `3001` | API port |
| `HOST` | `127.0.0.1` with the dev key, else `0.0.0.0` | Interface the API binds to |
| `INTERNAL_API_KEY` | dev default | Shared secret with the frontend. **Required** when `NODE_ENV=production` |
| `WORKER_CONCURRENCY` | `5` | Parallel sends per worker process |
| `JOB_ATTEMPTS` | `3` | Send attempts before `FAILED` |
| `JOB_BACKOFF_MS` | `30000` | Base for exponential retry back-off |
| `MAX_LEADS_PER_CAMPAIGN` | `10000` | Upper bound on leads in one request |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | – / `587` / – / – | Real SMTP server. Leave empty to auto-create an Ethereal inbox |
| `EMAIL_PROVIDER` | `smtp` | `smtp` (the settings above) or `brevo` (Brevo's HTTP API, real delivery) |
| `BREVO_API_KEY` / `BREVO_SENDER_EMAIL` / `BREVO_SENDER_NAME` | – | Required for `brevo` (the name is optional). The sender must be verified in Brevo |
| `BREVO_DAILY_LIMIT` | `300` | Brevo emails per UTC day before the fallback worker takes over |
| `WORKER_ROLE` | `primary` | `fallback` = only send while Brevo's quota is used up |
| `RUN_WORKER_IN_API` | `false` | `true` = run the worker inside the API process |

### `frontend/.env.local`

| Variable | Description |
|---|---|
| `NEXTAUTH_URL` | `http://localhost:3000` in development |
| `NEXTAUTH_SECRET` | Random string used to encrypt session cookies |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | From the Google Cloud OAuth client |
| `BACKEND_URL` | Where the Next.js server reaches Express (default `http://localhost:3001`) |
| `INTERNAL_API_KEY` | Must equal the backend's value |
| `ALLOWED_EMAILS` | Comma-separated Google addresses that may sign in. Empty = anyone |

---

## 6. API reference

The browser calls these through `/api/backend/<path>`. The Next.js proxy adds authentication and forwards them to `http://localhost:3001/api/<path>`. Calling Express directly requires the `x-internal-api-key` and `x-user-id` headers.

| Method & path | Description |
|---|---|
| `GET /health` | Liveness check (no auth) |
| `POST /api/campaigns` | Body: `{ subject, body, leads: string[], scheduledAt: ISO string, delayMinutes?: number, hourlyLimit?: number }`. Returns `201 { campaignId, totalScheduled, duplicatesRemoved, senderEmail }`, `400` for validation errors, `503` if Redis is down |
| `GET /api/campaigns` | The user's last 100 campaigns with `statusCounts` |
| `GET /api/emails/scheduled?limit=200` | `PENDING` / `SCHEDULED` / `SENDING` emails, each with a `displayStatus` (`RATE LIMITED` when past due). The `X-Total-Count` header holds the full count |
| `GET /api/emails/sent?limit=200` | `SENT` / `FAILED` emails, newest first, including `failedReason`. The `X-Total-Count` header holds the full count |

---

## 7. Project structure

```
backend/
  prisma/schema.prisma           data model (User, Campaign, EmailJob, JobStatus)
  prisma/migrations/             versioned SQL migrations
  prisma.config.ts               Prisma CLI config (schema path, DATABASE_URL)
  clean_db.ts                    `npm run clean`: deletes ALL campaigns and queued jobs
  src/index.ts                   Express app, error handler, graceful shutdown
  src/config.ts                  env parsing and validation
  src/prismaClient.ts            Prisma client on a pg pool (driver adapter)
  src/mailer.ts                  sending: Brevo API or SMTP / Ethereal
  src/middleware/auth.ts         shared-secret + user identity check
  src/routes/campaign.ts         create/list campaigns (zod, transaction, addBulk)
  src/routes/emails.ts           scheduled / sent lists
  src/queue/emailQueue.ts        BullMQ queue + enqueue helpers
  src/queue/emailWorker.ts       the worker process
  src/queue/rateLimiter.ts       atomic Redis Lua hourly limiter
  src/queue/brevoQuota.ts        Brevo daily quota, primary/fallback handover
  src/queue/reconcile.ts         re-sync Postgres → Redis (worker start + every 5 min)
frontend/
  src/app/page.tsx               sign-in page
  src/app/dashboard/             protected dashboard
  src/app/api/auth/[...nextauth] NextAuth handler
  src/app/api/backend/[...path]  session-checked proxy to Express
  src/lib/auth.ts                NextAuth options
  src/lib/api.ts                 axios instance (/api/backend)
  src/hooks/useEmailList.ts      polling list hook
  src/components/                compose modal, tables, shared states
docker-compose.yml               Postgres + Redis
```

---

## 8. Troubleshooting

| Symptom | Fix |
|---|---|
| `Cannot find module '../generated/prisma'` | Run `npm run db:generate` in `backend/` (normally `npm install` does this) |
| `DATABASE_URL is not set` | Create `backend/.env` from `.env.example` |
| `P1001: Can't reach database server` / `ECONNREFUSED 6379` | Start Docker Desktop, then `docker compose up -d --wait` |
| `password authentication failed for user` | Your `DATABASE_URL` doesn't match `docker-compose.yml`. If you changed the credentials after the first start, run `docker compose down -v` to re-initialise |
| Dashboard shows "Unauthorized" | `INTERNAL_API_KEY` differs between `backend/.env` and `frontend/.env.local` |
| "Cannot reach the backend API" | The API isn't running, or `BACKEND_URL` is wrong |
| Google error `redirect_uri_mismatch` | Add `http://localhost:3000/api/auth/callback/google` to the OAuth client |
| Emails stay "SCHEDULED" | Start the worker: `npm run worker` |
| Emails show "RATE LIMITED" | Working as intended. The sender hit its hourly limit; they go out next hour |

---

## 9. Known limitations

- **At-least-once, not exactly-once.** If the worker crashes *after* SMTP accepts a message but *before* Postgres records `SENT`, the job is retried and that one email can be sent twice. No system can avoid this with an external SMTP server.
- **Fixed hourly windows.** The limit resets at the top of each UTC hour, and emails throttled in one hour all become eligible at the start of the next one (see `nextAttemptAt` in `rateLimiter.ts`).
- **Per-sender, not per-campaign, counters.** Two campaigns from the same user share one hourly counter; each checks it against its own `hourlyLimit`.
- **Plain-text bodies only**, with no templating or per-lead personalisation yet.
- **Lists are capped** at 200 rows per tab (`?limit=` up to 500). The UI shows "Showing 200 of N", and there's no paging yet.
- **Docker Desktop must be running** before `docker compose up`. On a fresh install, open it once and finish its setup (WSL 2 / terms).

---

## 10. Deploying to the cloud

| Part | Runs on | Plan |
|---|---|---|
| Frontend (Next.js) | Vercel | Free |
| API + worker in one process | Render web service | Free |
| Redis | Render Key Value | Free (no persistence; the worker rebuilds the queue from Postgres) |
| PostgreSQL | Supabase | Free |
| Email | Brevo API, then Ethereal from your PC | Free, 300 real emails/day |

### How email sending is shared

```
Brevo quota left  ->  cloud worker sends through Brevo      (real delivery)
Brevo quota used  ->  worker on your PC sends via Ethereal  (test inbox, NOT delivered)
PC worker is off  ->  emails wait for the daily reset, then go out through Brevo
```

A flag in Redis decides whose turn it is, so the two workers never both send. **Emails sent by the fallback show as SENT but never reach the recipient**, unless you put a real SMTP server in `backend/.env.cloud`. To have every email really delivered, don't run the fallback.

### Steps

Do these in order. Pushing to `main` comes last, because it triggers a deploy.

1. **Supabase.** Create a project with the Data API turned **off** (this app doesn't use it, and it would expose the tables). Under **Connect**, copy the **Session pooler** string (port 5432) and add `?uselibpqcompat=true&sslmode=require` to the end.
2. **Brevo.** Verify a sender under **Senders**, create an **API key** (not an SMTP key), and turn off IP blocking for API keys under **Security > Authorized IPs**. Gmail and other free addresses are replaced with a `brevosend.com` address; use your own domain to avoid that.
3. **Render Key Value.** Free plan, same region as the web service, maxmemory policy **noeviction**. Copy the **Internal** URL.
4. **Render web service.** Root directory `backend`.
   - Build command: `npm ci --include=dev && npm run build && npm run db:deploy`
   - Start command: `npm start`
   - Health check path: `/health`
   - Environment: `NODE_ENV=production`, `DATABASE_URL`, `REDIS_URL` (internal), `INTERNAL_API_KEY` (new random value), `RUN_WORKER_IN_API=true`, `EMAIL_PROVIDER=brevo`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`
5. **Vercel.** Root directory `frontend`. Environment: `NEXTAUTH_URL` (your Vercel address), `NEXTAUTH_SECRET` (new random value), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `BACKEND_URL` (the Render address), `INTERNAL_API_KEY` (same as Render), `ALLOWED_EMAILS`.
6. **Google Cloud Console.** Add `https://<your-app>.vercel.app/api/auth/callback/google` as a second redirect URI.
7. **Push to `main`.** Render creates the tables and starts the API; Vercel builds the site.

### Running the fallback worker on your PC

Copy `backend/.env.cloud.example` to `backend/.env.cloud`. Fill in the Supabase URL and the **External** Key Value URL, and add your IP address to the Key Value access list. Then:

```bash
cd backend
npm run worker:fallback
```

It stays on standby until Brevo's quota runs out.

### Limits of the free setup

- Render's free service **sleeps after 15 minutes** without traffic. Nothing is sent while it sleeps; overdue emails go out when someone opens the dashboard.
- The first request after a sleep takes about a minute.
- For on-time sending, run "npm run start:worker" as a paid Render background worker and set "RUN_WORKER_IN_API=false".
>>>>>>> local-working-version
