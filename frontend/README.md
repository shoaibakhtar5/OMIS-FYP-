# OMIS frontend

The web app for OMIS (Organizational Meeting Intelligence System): React, Vite and TypeScript, with React Router, CSS modules, and Vitest with React Testing Library for tests.

The app runs without the backend. A built-in mock backend answers every endpoint in `backend/openapi.yaml` and applies the same role and organization rules the server will enforce.

## Run it

Requires Node.js 20 or newer (CI uses Node 24).

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

| Command                           | What it does                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------- |
| `npm run dev`                     | Dev server with hot reload                                                   |
| `npm run lint`                    | ESLint                                                                       |
| `npm run test`                    | All tests once (Vitest)                                                      |
| `npm run test:watch`              | Tests in watch mode                                                          |
| `npm run coverage`                | Tests with a coverage summary; the HTML report goes to `coverage/index.html` |
| `npm run format` / `format:check` | Prettier                                                                     |
| `npm run build`                   | Type-check and production build into `dist/`                                 |

Every pull request runs install, format check, lint, tests with coverage, and build in GitHub Actions (`.github/workflows/ci.yml`).

## Mock mode

Mock mode is on by default, so no server is needed.

- **Sign in:** use one of the demo accounts below. Any password of 8 or more characters works.

  | E-mail              | Name         | Role                                             |
  | ------------------- | ------------ | ------------------------------------------------ |
  | admin@omis.test     | Sana Malik   | Super Admin (owner of the platform, no org)      |
  | ceo@omis.test       | Ayesha Khan  | CEO of Nexora Technologies                       |
  | pm@omis.test        | Bilal Ahmed  | Project Manager                                  |
  | employee@omis.test  | Hamza Raza   | Employee                                         |
  | hr@omis.test        | Fatima Noor  | HR Manager                                       |
  | marketing@omis.test | Usman Tariq  | Marketing Manager                                |
  | saffron@omis.test   | Zainab Iqbal | CEO of Saffron Studio, suspended: cannot sign in |

- **Platform model (docs/ISSUES.md #23):** the Super Admin runs OMIS and approves organizations (Organizations screen, with two requests waiting). An organization asks to join from **Request access** on the login page. The CEO and the HR Manager manage the organization's users; only the CEO changes the settings.

- **Wrong password:** `wrong-password` always fails, so you can try the error and lockout messages. It is also refused as the current password on the Profile page.
- **Switching roles:** the **Dev** switcher in the top bar changes role without signing out. It appears only in mock mode.
- **Demo data:** meetings in every status, live and uploaded recordings, transcripts in English, Urdu and mixed, and tasks in every status. The data lives in memory, so a page reload resets it.
- **Simulated processing:** a new upload, or a live meeting that the host ends, moves one processing step forward each time its status is polled.
- **Demo audio:** the mock has no real recordings, so the playback link (EP-23) is a short tone clip built in the browser from the transcript timings (`src/mocks/demoAudio.ts`), one tone per passage and a different pitch per speaker. "Play from here" therefore lands on the right passage.
- **Source:** `src/mocks/` (`handlers.ts` answers the requests; `data.ts` and `users.ts` hold the demo data).

## Connect to the real API

Settings are read from `.env` in the **repository root**, shared with the backend. Copy `.env.example` to `.env` and set:

```bash
VITE_API_BASE_URL=http://localhost:8000/api/v1
VITE_MOCK_AUTH=false
VITE_MOCK_MEETINGS=false
VITE_MOCK_RECORDINGS=false
VITE_MOCK_TASKS=false
VITE_MOCK_DASHBOARD=false
```

Restart `npm run dev` after changing `.env`. The step-by-step guide, with a checklist per group, is [docs/integration.md](../docs/integration.md).

- **What goes to the server:** each group whose flag is `false` sends the endpoints the backend already serves. They are listed by number in `REAL_ENDPOINTS` in `src/api/config.ts`, and each endpoint's group is set by `groupOf`. Each request is matched to its endpoint, so `GET /meetings/{id}` (EP-15) can be real while `GET /meetings/{id}/analysis` (EP-26) is still mocked. While `VITE_MOCK_AUTH` is `true`, every group stays on the mock, because the real server does not accept the mock's sign-in tokens.
- **What stays on the mock:** the groups whose flag is `true`, and every endpoint the backend has not built yet (today: analysis, dashboard, search, notifications and the live room). When a backend package is merged, add its EP numbers to `REAL_ENDPOINTS`.
- **Mixed screens:** on a mocked screen, the user signed in on the real server takes the place of the demo user with the same role. Mocked screens such as the dashboard still show demo meetings; their links open "This meeting does not exist", because the real server does not know the demo ids. Starting a real meeting or uploading to it waits for the matching backend endpoints.
- **Demo accounts:** the `@omis.test` accounts exist only in the mock. On the real server (until it has the platform model, ISSUES #23), register an organization through the API docs and invite users (the server refuses reserved domains such as `.test` and `.local`).
- **Backend not running:** the backend must allow `http://localhost:5173` in `CORS_ORIGINS`, which is the default. To start it, run `docker compose up --build` from the repo root; if a local PostgreSQL already uses port 5432, set `DB_HOST_PORT=5433` in `.env`. The API docs are at `http://localhost:8000/api/v1/docs`.

How the client talks to the server (`src/api/client.ts`):

- JSON requests with `Authorization: Bearer <access token>`.
- **Tokens:**
  - The access token (30 minutes) is kept in memory only.
  - The refresh token (7 days) is kept in sessionStorage, or in localStorage when "Keep me signed in" is ticked.
  - The client refreshes the access token shortly before it expires, and once more after any 401 response.
- **Errors:** server errors arrive as `{ code, message, details? }` and become an `ApiRequestError` with the same fields. Screens choose their message by `code`.

## Folder layout

```
frontend/
  index.html
  vite.config.ts      Vite and Vitest settings (test setup, coverage)
  src/
    main.tsx          entry point
    api/              API client, endpoint list (endpoints.ts), tokens, one module per area
    components/       shared UI: Button, Input, Modal, Table, Tabs, Charts, ProcessingStatus, ...
    hooks/            useAsync, useCurrentUser, useTheme, useMediaCheck
    layouts/          app shell: sidebar, top bar, menu per role (navigation.ts)
    lib/              plain logic with unit tests: validation, task rules, processing steps, dates
    live/             live room behind a RoomProvider interface, with a mock provider
    mocks/            mock backend and demo data
    pages/            one folder per area: admin, dashboard, live, meetings, record, search, tasks
    routes/           routes, role guard (RequireRole), route table with roles per screen
    styles/           design tokens (tokens.css) and global styles
    test/             test helpers (renderApp)
    types/            TypeScript types matching backend/openapi.yaml
```

A few conventions:

- **Roles per screen** live in `src/routes/routeTable.ts`. `src/routes/roleAccess.test.tsx` checks every screen against the SRS permission matrix for all six roles.
- **Colors** come only from `src/styles/tokens.css`, for both light and dark themes. Text colors meet WCAG AA contrast, and form borders and the focus ring reach 3:1.
- **Rules** such as allowed task transitions, the two processing paths (live and upload) and form validation live in `src/lib/` or `src/types/`, not inside components, so they can be unit-tested.
- **Tests** sit next to the code they test (`*.test.ts` / `*.test.tsx`).

## Screen status

Every screen of SDS 3.6.2 (SC-01 to SC-16) is built. What each one has, and the few points that wait for a contract change with the backend, are in [docs/screen-status.md](../docs/screen-status.md).
