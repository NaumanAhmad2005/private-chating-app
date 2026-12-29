# Blur Talk development

Follow README.md for commands, docs/operations.md for boundaries and docs/report.md for measured results. Run commands from the npm workspace root. Preserve existing user changes including tracked generated files. Never use client/dist as deployment output.

Server entry and session handling live in server/src/index.js. Chat authorization and transactional events are in chat.js, private storage in files.js and schema in server/migrations. Keep operations authorized server-side and never log payloads. Client state and recovery live in client/src/hooks/useSocket.js. App.jsx contains the responsive screens. Browser key handling lives in utils/encryption.js. Keep the service worker restricted to static assets.
