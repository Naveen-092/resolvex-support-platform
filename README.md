# ResolveX

**Every issue has a solution.** ResolveX is a full-stack support workspace for customer questions and internal IT requests. It gives requesters a place to submit and follow tickets while support staff manage conversations, status and priority from one queue.

## What works in this version

- Customer registration and sign-in with bcrypt password hashing and 12-hour JWT sessions.
- Role separation for `CUSTOMER`, `AGENT` and `ADMIN`; API checks roles and ticket ownership.
- Customer ticket creation, search, status filtering and paginated API results.
- Explicit ticket state transitions, agent self-claim for unassigned work, and admin assignment to active agents.
- Agent queue access, status updates and private internal notes (filtered from customer API responses).
- Admin ticket assignment to active agents and cross-workspace overview aggregations from MongoDB.
- Ticket history, first response tracking, priority-based calendar-hour deadlines, and Socket.IO message events.
- Responsive sign-in, overview, request form, ticket list and conversation screens with loading, empty and error states.

This is a focused assessment MVP. File upload, SLA policy management and scheduled breach jobs, robust concurrent assignment/ID allocation, feedback submission, real-time notification persistence, complete admin user/category management, and broad automated end-to-end coverage are not implemented yet. The API exposes an event hook for public ticket messages, but the browser client currently refreshes ticket detail after sending; it does not establish a live Socket.IO connection. Deadlines use calendar hours and the current server API calculates first-response/resolution target from the configured static priority map. No business-hours calendar is included.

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

`User` stores identity, password hash, role, department, and active state. `Ticket` references its requester and assignee and embeds its conversation messages. `Notification` and `TicketHistory` are separate collections. Indexes support unique emails/ticket IDs and common queue filters. Message privacy is enforced when shaping customer responses.

## API overview

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | Register a customer or sign in |
| GET | `/api/auth/me` | Current authenticated profile |
| GET/POST | `/api/tickets` | Search/list or create tickets |
| GET/PATCH | `/api/tickets/:id` | Read or update ticket status, priority, or assignment |
| POST | `/api/tickets/:id/messages` | Add a public reply or staff-only note |
| GET | `/api/agents` | List active agents (admin only) |
| GET | `/api/analytics/overview` | MongoDB ticket/user aggregates (agent/admin) |
| GET | `/api/notifications` | Current user's notifications |
| GET | `/api/history/:ticketId` | Ticket audit history |

All ticket API routes require `Authorization: Bearer <token>`. Errors return a JSON `{ "error": "..." }` response. Registration always creates a customer; it cannot assign an admin role.

## Run locally

Requirements: Node.js 20+, npm, and MongoDB Community Server or a MongoDB URI.

1. Copy `server/.env.example` to `server/.env` and set `MONGODB_URI`, a long random `JWT_SECRET`, `CLIENT_URL`, plus a strong `ADMIN_EMAIL` and `ADMIN_PASSWORD` (at least 12 characters).
2. Install packages with `npm install` at the repository root, `npm --prefix server install`, and `npm --prefix client install`.
3. Seed local demo data with `npm run seed`.
4. Run the API and client with `npm run dev`.
5. Visit `http://localhost:5173`. API health is at `http://localhost:4000/api/health`.

The seed script only creates/updates its explicitly configured development administrator and demo users. It must not be run against a production database. Demo agents and customers use `DemoPass123!`; the admin uses the password supplied in `server/.env`.

## Tests and verification

- `npm test` runs the server's Node test runner and client Vitest suite.
- `npm run build` builds the Vite client.
- Manual flow to verify: register a customer, create a ticket, sign in as an agent to reply/change status/add a private note, then sign in as the customer to confirm the private note is absent.

The automated tests currently cover foundational SLA ordering and ID formatting only. Before production, add integration tests against a disposable MongoDB database, browser workflow tests, and concurrency tests for ticket IDs and assignment.

## Code0 development record

**Not yet completed.** The provided development environment does not expose the Code0 VS Code extension to this agent, and no Code0-assisted activity has been independently observed. This section intentionally does not claim tool usage. Before submission, use Code0 on 3–5 real tasks, independently validate its suggestions, and replace this note with the actual prompts, verification, and outcomes. Do not represent this README as meeting the assessment's Code0 evidence requirement until that is done.

## Limitations and next steps

- Add file storage with MIME/size validation and a production storage provider.
- Add persisted notification creation/read state and browser Socket.IO authentication/room subscription.
- Replace static SLA targets with admin-configurable policies and a scheduler; implement escalation and breach metrics.
- Add transactional/atomic ticket ID allocation and consistent assignment strategy.
- Add account, department, category, feedback and SLA configuration screens and APIs.
- Add screenshots after launching with seeded data. No screenshots are included in this initial source handoff.
- Add production deployment configuration, HTTPS, refresh token rotation and email verification.
