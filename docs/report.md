# Upgrade report

The previous client-selected recovery name, RAM store, modal DMs and inline images have been replaced by a verified-grant boundary, cookie session, PostgreSQL migration, notification fanout, responsive conversation screens and authenticated HTTP file storage. The redesigned interface includes generated local avatars, themes, a campus illustration, a searchable directory, report and block actions, in-app notifications, replies, typing, per-room drafts and unread counts capped visually at 99+. The old tracked dependencies and client/dist were left in place and excluded from the new deployment path.

## Encrypted private rooms

The build and four integration cases passed. Checks covered both entry methods, invalid credentials, stored ciphertext, tamper rejection, file access, cross-process delivery and replacement credentials. The Chrome journey tested password entry, wrong-password handling, invitation links, history after reload and decrypted file contents. These functional checks do not constitute a security audit. Earlier results below apply to earlier versions.

## Original private rooms

The build, four integration tests and the three-profile Chrome journey passed. The checks covered private room discovery denial, room code and link entry, returning after reload, invite replacement, nonmember file and message denial, private report redaction, cross-process delivery and expiry. The first test attempts reused a message ID across rooms and matched two welcome elements. The test fixtures and selectors were corrected and the entire suite passed. The load measurements below predate private rooms.

## Single-community update

The single-community version removed institute selection and added public rooms alongside the lounge and private messages. The updated build, three integration cases and Chrome journeys passed. Tests cover creation from a 320 px mobile layout, discovery on desktop, live delivery, history after reload, duplicate and invalid names, expiry and cross-process blocking. The measurements below predate this update.

## Measured load

[Targets recorded before testing](acceptance.md). Both local runs passed the short gate. One Node 22.24.0 server, separate Node driver and PostgreSQL 17.12 on the same Intel Core i9-9980HK Mac, 16 logical CPUs, 64 GiB, Darwin 25.6.0. The database used a local Unix socket. The app used HTTP and WebSocket loopback, mock joins and private local filesystem storage with scanning disabled. Docker was unavailable, so testing used a temporary PostgreSQL binary. No public deployment.

Both runs connected 500 of 500 clients. Each sent 600 global posts in total at 10 per second across rotating clients. All 300,000 expected deliveries arrived exactly once. There were zero failed acknowledgments, unexpected disconnects or transfer failures. A separate concurrent workload uploaded and downloaded 60 unlinked 256 KiB text files through authenticated owner requests. Bytes were compared. The private recipient path was exercised separately by integration tests.

| Measurement | Initial run | Repeat after server updates |
|---|---:|---:|
| Measured window including drain | 61.41 s | 61.41 s |
| Ack p50 / p95 / p99 (ms) | 4.53 / 8.73 / 9.95 | 4.63 / 9.20 / 16.32 |
| Delivery p50 / p95 / p99 (ms) | 15.10 / 23.50 / 25.94 | 16.43 / 34.17 / 44.35 |
| File round trip p50 / p95 / p99 (ms) | 35.01 / 37.29 / 70.11 | 35.94 / 67.49 / 69.40 |
| Server CPU, one core average | 23.11% | 26.23% |
| Server RSS, sampled peak | 130.93 MiB | 136.66 MiB |

The driver uses one monotonic clock for send and receive. ps samples the Node server once per second, excluding driver and database resources. The ramp is excluded from CPU and memory measurements. This does not simulate 500 rendered browsers, full directory and history polling, sustained churn, full-size uploads, TLS latency, malware scanning or multi-host saturation. Repeat in staging with realistic institute traffic, longer soak, reconnect storms and service failures.

## Release limits and reproduction

- Start with the example environment and choose Enter Blur Talk. Access is simulated. Configure real issuer integration and scoped single-use codes before admitting members. Set production mode with incomplete configuration and startup fails closed. Use the [deployment checklist](operations.md).
- Clear browser site data or move to another profile and reopen. Old sessions and DM keys cannot be recovered. Deny IndexedDB or Web Crypto and private text is unavailable. Share a file in a DM and the service can inspect its contents. No independent public-key verification or anonymity guarantee.
- Try a draft upload after one hour. The expired attachment must be removed and re-uploaded. Remove an uploaded file before sending and it still occupies quota until cleanup. Download an uncommon container variant and detection may reject it at upload. Real antivirus, shared storage, backup expiry and recovery need operator validation.
- Open 100 different DMs in a session. Further conversations are refused at either participant's cap. Reconnect after more than 40 new posts and use earlier history to see the gap. Disconnect during an unacknowledged send and retry the same draft. Reloading discards unsent drafts. Presence after disconnect can be stale for a lease plus polling delay.
- Browser widths are emulated in desktop Chrome. Physical keyboards, iOS/Safari, Android installation, screen reader behavior and accessibility conformance were not certified. The build emits a stale Browserslist data advisory. No external deployment or live institute credentials were used.

## Original upgrade verification

- npm run build passed in the isolated install and workspace. The original project tracks platform-specific dependencies. Verification used a separate install from the workspace manifests and added only missing dependency directories locally. Use npm ci in a clean checkout for deployment.
- npm test passed all three integration cases. Covered campus and shared-channel isolation, nonce reuse, unauthorized DM history, reconnect recovery, owner-only staging, private attachment downloads, invalid uploads, cleanup, blocks, logout, one-time grant redemption, moderation and report redaction. A second Node process using the same database on the same machine delivered an allowed shared message to one institute and excluded the other. A first test used GET for a POST endpoint. The test was corrected and rerun.
- npm run test:browser passed with isolated Chrome profiles. Verified join, directory search, encrypted DM exchange, mobile back navigation, a reply, a long attachment name, read receipt, draft switching, recovery after reload, dark mode and the offline retry screen. Checked horizontal layout at widths 320, 768, 1280 and 1600 px and a 320 by 480 private conversation. Inspected screenshots of desktop and mobile layouts.
