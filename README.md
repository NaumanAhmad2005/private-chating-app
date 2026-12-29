# Blur Talk

Select **Enter Blur Talk** to open the global lounge. On mobile, use the back arrow to show Rooms. Choose **Create room** and pick a visibility.

- **Public** rooms appear for everyone.
- **Private** rooms are hidden. The creator gets a room code and an invite link. Choose **Join room** to paste either, or open the link and confirm. Everyone who joins can read earlier messages. Only share invites with people you trust.
- Use **Invite** in a private room you created to copy or replace the invitation. Save the code before refreshing. Replacing it disables both old formats but keeps current members.

Rooms close after 24 hours. The service can read room messages and files. For browser-encrypted one-to-one text, choose someone from Members. Local preview links work on the same computer.

## Local setup

Use Node 22.24 or compatible newer LTS, npm and PostgreSQL 17. Run from the repository root. Use a fresh checkout for npm ci because this repository historically tracked dependencies and generated output. npm ci replaces node_modules.

```sh
npm ci
cp .env.example .env
docker compose up -d --wait db
npm run migrate
npm run dev
```

Open http://localhost:3000. Use a second browser profile for another member. With an existing PostgreSQL server, skip Compose and use a dedicated database in DATABASE_URL. The migration needs permission to create tables and indexes. Root .env is optional with Compose defaults. The old server/.env is ignored. Vite proxies HTTP and WebSocket traffic to 127.0.0.1:3001. Adjust the proxy if changing that port.

For the built app use `npm run build` then `npm start` and visit http://127.0.0.1:3001. This uses local configuration unless NODE_ENV is explicitly production. The build goes into client/build. Do not serve the obsolete tracked client/dist or expose the repository root. The server only serves the new build.

## Checks

Use a **disposable local database and file root**. Start the built app with the same environment as the tests. Tests create real sessions and messages. The integration test runs the expiry sweep. Use development mode with the defaults. Chrome must be installed for Playwright. Leave port 3002 free for the temporary second server.

```sh
npm test
npm run test:browser
```

The browser test writes screenshots to test-results. For load testing use a separate fresh database, raise JOINS_PER_MINUTE to 2000 on the test server only, and ensure a file descriptor limit above 2048. On macOS with the app running on port 3001 run

```sh
SERVER_PID=$(lsof -tiTCP:3001 -sTCP:LISTEN) npm run load
```

Or set SERVER_PID directly to the Node process ID on a system with compatible ps time and rss fields. The benchmark only targets loopback. Its arrays give count and p50, p95, p99 milliseconds. See [acceptance targets](docs/acceptance.md), [measured results and release gaps](docs/report.md) and [architecture, privacy and operations](docs/operations.md).
