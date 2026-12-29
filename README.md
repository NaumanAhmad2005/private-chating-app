# Blur Talk

Select **Enter Blur Talk** to open the global lounge without a login code, including in production. On mobile, use the back arrow to show Rooms. Choose **Create room** and pick a visibility.

- **Public** rooms appear for everyone.
- **Private** rooms are hidden. Choose and confirm a unique password of 12–128 characters. The password identifies the room, so use a long, unpredictable phrase you have never used elsewhere.
- In **Join room**, enter that password or paste a separate invite link. Opening the link also works. Both methods unlock earlier messages and files. Keep both secrets private.
- **Invite people → Change password** replaces both the password and the link. Existing members keep access. Create a new room to start with a different group.

Rooms close after 24 hours. New private rooms end-to-end encrypt messages, files and filenames in the browser. Room names, membership, timing and sizes remain visible to the service. Public rooms are readable by the service. One-to-one chats encrypt text only. Local preview links work on the same computer. See [security limits](docs/operations.md#room-invites) before sharing sensitive information.

Use the paperclip to attach up to four files. The app checks each upload against the server’s file limit. PNG, JPEG, WebP and GIF images appear in chat. Tap an image to enlarge it. Unscanned files carry a download warning. Download files only from senders you trust. See [storage options and limits](docs/operations.md#files).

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
