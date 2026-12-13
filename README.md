# ResolveX

**Every issue has a solution.** ResolveX is a full-stack support workspace for customer questions and internal IT requests. It gives requesters a place to submit and follow tickets while support staff manage conversations, status and priority from one queue.

## Live demo

- **Application:** [resolvex-support-platform.onrender.com](https://resolvex-support-platform.onrender.com)
- **API health:** [resolvex-api-9de6.onrender.com/api/health](https://resolvex-api-9de6.onrender.com/api/health)

The free API may take about a minute to wake after inactivity. This is a demo; don’t enter sensitive personal or payment information. Uploaded files may not persist across free-service restarts or redeploys.

## Features

- Customer registration and sign-in with bcrypt password hashing and 12-hour JWT sessions.
- Role separation for `CUSTOMER`, `AGENT` and `ADMIN`; API checks roles and ticket ownership.
- Customer ticket creation, search, status filtering, dashboard counts across all customer tickets, and paginated ticket lists.
- Explicit ticket state transitions, agent self-claim for unassigned work, and admin assignment to active agents.
- Agent queue access, status updates and private internal notes (filtered from customer API responses).
- Admin ticket assignment to active agents and cross-workspace overview aggregations from MongoDB.
- Admin account creation and activation management, support category management, and configurable SLA targets.
- Ticket history with private-note events omitted from customer history, authenticated file attachments, customer satisfaction feedback, and persistent notifications.
- Priority-based first-response and resolution deadlines, scheduled warnings and escalation for both SLA targets, and authenticated Socket.IO ticket rooms and live notifications.
- Remember-me sessions, visible expiry handling, ticket priority controls for support staff, and a help center with distinct destinations for tracking, creating, and urgent requests.
- Responsive sign-in, overview, request form, ticket list and conversation screens with loading, empty and error states.

This is an assessment MVP. SLA deadlines use calendar time, not business hours. Uploads are stored on the API server's local disk; production deployments should use managed object storage and add file-content inspection. Email delivery, password reset, department administration and broad browser end-to-end coverage are outside this version.

## Screenshots

These screens use the local demo data seeded by `npm run seed`.

### Customer dashboard

![ResolveX customer dashboard](docs/screenshots/customer-dashboard.png)

### Ticket creation

![ResolveX ticket creation form](docs/screenshots/ticket-creation.png)

### Administrator overview

![ResolveX administrator dashboard](docs/screenshots/admin-dashboard.jpg)

### Agent ticket conversation

![ResolveX agent ticket conversation](docs/screenshots/agent-ticket-detail.jpg)

## Stack and architecture

- **Client:** React, Vite, React Router, Axios, Framer Motion, Lucide. Responsive custom CSS provides the visual system.
- **Server:** Node.js, Express, Mongoose, MongoDB, JWT, bcrypt, Zod, Helmet, express-rate-limit, Socket.IO.
- **Data flow:** React pages → Axios API client → Express routes/middleware → Mongoose models → MongoDB. Business validation and authorization live on the server.

```text
client/src/{App.jsx,api.js,styles.css}
             │ REST /api + Socket.IO
server/src/{app.js,server.js,models.js}
             │ Mongoose
          MongoDB
```

### Data model

`User` stores identity, password hash, role, department, and active state. `Ticket` references its requester and assignee and embeds its conversation messages. `TicketCounter` atomically allocates ticket IDs. `Notification` and `TicketHistory` are separate collections. Indexes support unique emails/ticket IDs and common queue filters. Message privacy is enforced when shaping customer responses.

## API overview

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | Register a customer or sign in |
| GET | `/api/auth/me` | Current authenticated profile |
| GET | `/api/dashboard/customer` | Customer ticket totals, status counts, and six most recent tickets |
| GET/POST | `/api/tickets` | Search/list or create tickets |
| GET/PATCH | `/api/tickets/:id` | Read or update ticket status, priority, or assignment |
| POST | `/api/tickets/:id/messages` | Add a public reply or staff-only note |
| POST | `/api/tickets/:id/attachments` | Upload an authorized ticket attachment |
| GET/DELETE | `/api/tickets/:id/attachments/:attachmentId` | Download or remove an authorized attachment (uploader/admin removal) |
| POST | `/api/tickets/:id/feedback` | Submit customer satisfaction feedback after resolution |
| GET/POST/PATCH | `/api/users` | List, create and update accounts (admin only) |
| GET/POST/PATCH | `/api/categories` | Read and manage support categories |
| GET/PUT | `/api/sla-policies` | Read or configure priority SLA targets |
| GET | `/api/agents` | List active agents (admin only) |
| GET | `/api/analytics/overview` | MongoDB ticket/user aggregates (agent/admin) |
| GET/PATCH/POST | `/api/notifications` | List notifications and mark one or all read |
| GET | `/api/history/:ticketId` | Ticket audit history |

All ticket API routes require `Authorization: Bearer <token>`. Errors return a JSON `{ "error": "..." }` response. Registration always creates a customer; it cannot assign an admin role.

## Run locally

Requirements: Node.js 20+, npm, and MongoDB Community Server or a MongoDB URI.

1. If `server/.env` does not exist, copy `server/.env.example` to `server/.env` and set `MONGODB_URI`, a long random `JWT_SECRET`, `CLIENT_URL`, plus a strong `ADMIN_EMAIL` and `ADMIN_PASSWORD` (at least 12 characters).
2. Start MongoDB. If you installed it without a Windows service, open a terminal in the repository and run this command; leave that terminal open:

   ```powershell
   & "C:\Program Files\MongoDB\Server\8.0\bin\mongod.exe" --dbpath "$PWD\work\mongodb-data" --bind_ip 127.0.0.1 --port 27017
   ```

   In another terminal, confirm it responds:

   ```powershell
   mongosh "mongodb://127.0.0.1:27017/resolvex" --quiet --eval "db.runCommand({ping:1})"
   ```

3. Install packages with `npm install` at the repository root, `npm --prefix server install`, and `npm --prefix client install`.
4. Seed local demo data with `npm run seed`.
5. Run the API and client with `npm run dev`.
6. Visit `http://localhost:5173`. API health is at `http://localhost:4000/api/health`.

The seed script only creates/updates its explicitly configured development administrator and demo users. It must not be run against a production database. Demo agents and customers use `DemoPass123!`; the admin uses the password supplied in `server/.env`.

## Optional live deployment (Render + MongoDB Atlas)

This is a public assessment demo. Use a dedicated Atlas database and demo accounts; do not enter real customer or payment information.

1. Create an Atlas cluster and a database user. Add the Render API service's outbound IP ranges to the Atlas project's IP access list. Keep the database user's role limited to the ResolveX database.
2. In Render, create a **Web Service** from this GitHub repository for the API:
   - Root directory: `server`
   - Build command: `npm ci`
   - Start command: `npm start`
   - Health check path: `/api/health`
   - Environment variables: `MONGODB_URI`, a strong `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (at least 12 characters), and `CLIENT_URL` (set this after creating the frontend).
3. Create a **Static Site** from the same repository for React:
   - Root directory: `client`
   - Build command: `npm ci && npm run build`
   - Publish directory: `dist`
   - Environment variables: `VITE_API_URL=https://<api-host>/api` and `VITE_SOCKET_URL=https://<api-host>`.
   - Add a rewrite from `/*` to `/index.html` so React Router paths work when refreshed.
4. Copy the frontend's public URL into the API's `CLIENT_URL` variable, then redeploy the API. This must be the frontend origin only, without a path or trailing slash.
5. Seed the dedicated Atlas database once using the seed script and the same Atlas URI/admin credentials. Never point the seed script at a production database.
6. Verify `/api/health`, register/sign in, create a ticket, reply as an agent, and test the Socket.IO notifications. Check that the app works after refreshing a nested route.

The API stores attachments on local disk. Free Render services can sleep when idle and lose local file changes on spin-down/redeploy, so attachment retention is not guaranteed there. Use persistent or object storage if uploaded files must survive. Review the host's current plan limits before deploying.

## Tests and verification

- `npm test` runs the server's Node test runner and client Vitest suite.
- `npm run build` builds the Vite client.
- Manual flow to verify: register a customer, create a ticket, sign in as an agent to reply/change status/add a private note, then sign in as the customer to confirm the private note is absent.

The automated tests cover SLA ordering, ticket ID formatting, status transitions, ticket access policy, customer history filtering, seeded timestamp order, and the unauthenticated sign-in screen. Before production, add integration tests against a disposable MongoDB database, browser workflow tests, and concurrency tests for ticket IDs and assignment.

## Code0 development record

### Activity 1 — Review message privacy and ticket access

- **Prompt:** “Trace how ticket messages are saved and how private notes are hidden from customers. Point out the backend checks involved and any gaps. Don’t modify the code.”
- **How Code0 helped:** Traced the message creation, ticket serialization, history route and Socket.IO room join. It flagged that customer history revealed `INTERNAL_NOTE` events and that signed-in sockets could join guessed ticket rooms.
- **Independent verification:** I checked `POST /api/tickets/:id/messages`, `serializeTicket()`, `GET /api/history/:ticketId`, and the Socket.IO join handler in the source. I confirmed both findings and added unit tests for customer history filtering and role/ownership/assignment-based socket access.
- **Outcome:** Customers no longer receive internal-note history events. Socket connections now verify the active account and role, and ticket room joins require ticket access. The server test suite passes.

### Activity 2 — Review seed reruns and timestamps

- **Prompt:** “Review `server/src/seed.js` for rerun safety after a partial failure and for correct Mongoose timestamp handling. Explain how you would verify it; don’t modify files.”
- **How Code0 helped:** Confirmed that stable email/ticket ID upserts make the seed resumable, and flagged that failed runs could skip MongoDB disconnect. It also caught that generated `updatedAt` values could precede `createdAt`.
- **Independent verification:** I inspected the user and ticket upsert filters, `$setOnInsert`, schema timestamps, and operation options. I added a test over all 15 demo timestamp pairs and ran the server/client tests and seed syntax check. The developer reran `npm run seed` against local MongoDB after the earlier partial seed; it completed and reported 3 agents, 5 customers, and 15 tickets.
- **Outcome:** The seed now disconnects in a `finally` block, preserves explicit demo timestamps with per-operation `timestamps: false`, and produces `updatedAt >= createdAt`. The local seed command completed successfully after the earlier partial run.

### Activity 3 — Expand ticket access helper tests

- **Prompt:** “Expand the tests for `server/src/ticketAccess.js`. Add tests for both plain ID references and populated references with `_id`, covering ticket owners, non-owners, assigned and unassigned tickets, admins, and unknown roles. Modify tests only; don’t change the access helper.”
- **How Code0 helped:** Added a table-driven test matrix for customer ownership, assigned-agent access, unassigned-agent access, admin access, and unknown roles using both plain IDs and populated `_id` references.
- **Independent verification:** I reviewed the diff and confirmed this activity changed only `server/src/app.test.js`; `server/src/ticketAccess.js` was not modified. I ran `npm test` independently.
- **Outcome:** All 6 server tests and the 1 client test pass.

The README now records three Code0 activities, meeting the requested activity count.

## Limitations and next steps

- Replace local disk uploads with managed object storage and inspect file content as well as extension/MIME metadata.
- Add broader concurrency coverage for ticket allocation and assignment across multiple server instances.
- Add department administration, email delivery, password reset and production deployment configuration.
- Add HTTPS, refresh token rotation and email verification before production use.
