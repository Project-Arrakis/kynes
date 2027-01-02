# Security Policy

## Supported versions

Security fixes go to `main` first and are released as the next patch version. Run the latest release or `main`.

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability, a leaked key or private deployment details.

Use GitHub's private vulnerability reporting for this repository (the Security tab, "Report a vulnerability"). If that is not available, send a private message to the repository owner through their GitHub profile. Please include:

- the affected commit or release;
- the component and what an attacker gains;
- steps to reproduce;
- whether any key, token, address or player data appears in logs or screenshots (redact it first).

## What the service is designed to protect

Kynes serves a public page and holds a read-only Console key. Its design rules, which a report can show broken:

- **Allow-lists at ingest.** Only the listed live kinds and fixed-place types are kept. Players and vehicles are off by default.
- **Actor routes are never called.** The service does not request the Console routes that return players, bases, storage or vehicles; fixed-place rows are copied field by field.
- **Read-only.** It only issues `GET` requests to the Console and the optional feed. It accepts `GET` and `HEAD` from visitors, plus one `POST` (sign-out) that needs a CSRF token and the site's own `Origin`.
- **Keys stay private.** Key files are read at start (optionally decrypted with `age`), held in memory, sent only to the configured Console or feed address (never along a redirect), and redacted from logs and errors.
- **Sign-in is optional.** The Steam id is hashed at once and dropped; the session is one `HttpOnly`, `SameSite=Lax` cookie holding only an opaque random id, and the hash stays in the service's memory (a restart signs everyone out); a signed-in visitor sees their own places and, where the Console reports them, the bases shared with them (name and position, which the owner and the others they are shared with can see too), and nobody else's.
- **Strict page policy.** No inline script or style (CSP), per-address and global stream limits.

Known limit: in the Console today, a `maps:read` key can also read the Console's player, base and storage map routes, which Kynes never calls. Keep the key file private and rotate the key if the host may be compromised.

## If a key is exposed

1. Revoke the key in the Console and create a new one with the same scopes (`maps:read`, `realtime:read`).
2. Replace the key file and restart the service.
3. If the session secret was exposed, replace it too; this signs every visitor out.
4. Treat the old key as compromised even if no misuse is visible.

## Scans

Every pull request runs unit tests, the dependency audit, Semgrep, gitleaks, Trivy (filesystem and image) and the Dockerfile lint. Findings of medium severity or above are fixed in the same pull request or recorded with evidence and an owner.
