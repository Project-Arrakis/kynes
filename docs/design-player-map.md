# Design: the player map (Steam sign-in)

Status: design note for #179. **Nothing in this note is built, and nothing is switched on by it.** It records what exists on `main` today (checked against the code, not remembered), what is still missing, the rules the missing parts must keep, and the order of work. Where something could not be checked it says UNKNOWN. A strong-model read of this note by someone other than its author comes before any code.

## 1. The two maps

- **The public map.** Anonymous. No player data of any kind.
- **The player map.** The same page, plus what one signed-in player may see of their own: their bases, their vehicles and, later, their own location, and the bases another player has shared with them (added by name). Nothing else of anybody else's.

Sign-in is Steam only (operator decision, 2026-12-23). There is no Discord sign-in and no Discord-to-Steam link in Kynes.

## 2. What exists today

Checked on `main` (sign-in: `src/map/auth.js`; the route: `src/map/server.js`; the Console client: `src/map/ownedSource.js`; the page: `src/map/web/js/main.js`).

- Sign-in goes to Steam's own OpenID page. The service asks Steam to confirm the return, checks the address, a nonce used once, and a signed state cookie that ties the login to the browser that started it.
- The 17-digit id is hashed (SHA-256) at once and dropped. The browser holds **one `HttpOnly` cookie with an opaque random session id and its signature**. The hash, a CSRF token and the expiry live in the service's memory under that id. **The hash does not reach the browser** (#184, merged). The first draft of this design said it did; that was true of an older build and is corrected here.
- `GET /api/map/me` says whether the visitor is signed in and carries the CSRF token only. `GET /api/map/owned` needs the session, is `no-store`, is limited to 12 a minute per session, and asks the Console with the hash in a request header (never the URL) and a **separate key** whose only scope is `ownedmap:read`; the service refuses to start if that key equals the public key. The answer is copied field by field (kind, map, x, y, z, a short id and name; at most 200 points) and handed only to that session.
- The page draws what the last poll returned and **clears the marks after a failed poll** instead of keeping the old ones (#184, `test/map-owned-stale.test.js`).
- Sign-out is the one POST: it needs the CSRF token and this site's own `Origin`, and deletes the session on the server.
- Limits: 20 sign-in requests a minute per address; Steam is called at most 60 times a minute in all and one visitor may spend five of them (#190, open at the time of writing); at most five sessions per account and 10,000 in all.
- Tests: `test/map-auth.test.js` (isolation of two players, forged and expired cookies, refusals), `test/map-auth-e2e.test.js` (the whole sign-in over real TLS against a stand-in Steam, with a cookie jar that honours `Secure`, `HttpOnly`, `Path`, `Max-Age`, `SameSite` and the `__Host-`/`__Secure-` prefixes). One real-Steam run in a real browser is **not** in CI and stays a manual, recorded step.
- Off by default: it is on only when `KYNES_PUBLIC_URL`, `KYNES_SESSION_SECRET_FILE` and `KYNES_OWNED_KEY_FILE` are all set.

## 3. What is missing

1. **The player's own location** (a Console change in the fork, then the page).
2. **A keyed identifier** in place of the plain SHA-256 (decision of 2026-12-23: required before any location is served; section 5).
3. **Switching sign-in on at the public host** (the operator's words, one host step at a time; section 8).
4. **A signed-in test for each thing a player sees**, including the own-location answer and its empty states (section 4).
5. **Honest empty texts** (no base, no vehicle, no character) that do not say which of these it is.

## 4. What each visitor sees

| | Signed out | Signed in |
|---|---|---|
| Public layers | yes | yes |
| `/api/map/me` | `signedIn: false`, no token | `signedIn: true` and the CSRF token |
| `/api/map/owned` | 401 | own bases and vehicles and the bases shared with them; later one `self` position |
| A base another player has shared with the visitor: its name and position | never | yes |
| Any other base, any vehicle, position or name of another player | never | never |
| Players and vehicles in the public stream | off unless an operator names them in `KYNES_PUBLIC_KINDS` | same |

A shared base is decided by the Console's own list (its `access` field); Kynes adds nothing to it, and the owner's name or id is neither sent nor shown. Each cell is a test (several exist; the `self` rows are new with the code that adds them). "Never" includes the cases that leak by difference: a player with no character, an unknown player and a player with no places get the **same** answer shape, and the page text for them is the same.

## 5. The identifier: hashed Steam id only

Rules, all already true except the last:

- Only the hash identifies a player. Never the 17-digit id, never a character name (a name is not unique and is not a login). No lookup, search or match by name anywhere.
- The hash never reaches the browser (cookie, header, body, URL, page link, storage), a log line, an error message or a metric.
- The hash goes to the Console only in a request header over the pinned or private link; the answer cache is keyed by it and lives in memory.
- **Unkeyed SHA-256 is a pseudonym, not a protection.** Steam ids come from a small space and are often public, so anyone holding the owned key and a player's public id can compute that player's hash and ask for their places. While the answer is bases and vehicles that is an accepted limit; **once a location is served it is not.** Decision (2026-12-23): the keyed hash comes first.

Design of the keyed hash (to be confirmed by the independent read; the Console half is a separate change in the Console fork):

- `account = HMAC-SHA256(key, steam_id)`, hex. `key` is a new random secret of at least 32 bytes, held as a `.age` file by **both** the Console and Kynes, never in an environment variable, never logged, mode 0400, never the same file as the owned key or the session secret.
- Kynes computes it at sign-in and sends it as it sends the hash now; the Console recomputes the same value from each stored id when it looks a character up. Nothing is stored in the new form, so **rotating the key needs no data migration**: change it on both sides and restart both; every session is lost on restart anyway.
- Without the key, a holder of the owned key learns nothing about whose hash is whose.
- A key that differs between the two sides looks like "no character" for everybody. A start-time self-check (the Console answers a known test value) is proposed so a mismatch is loud, not silent; this is an open question for the review (section 9).

## 6. The player's own location

- **Today:** `/api/map/owned` returns bases and vehicles only.
- **Source:** the character's own row and its online state in the Console. The routes that list positions of players (`/api/map/players`, the realtime stream) return everyone and **must not be used**.
- **Needed (Console fork, separate change):** one more field, `self` (map, x, y, z, online, time read), in the same answer under the same scope; one row; absent when the player has no spawned character (the same `found: false` as an unknown player).
- **Freshness: UNKNOWN.** How often the game saves a character's position was not established. Until it is measured the page says "last saved position" with its age, never "live". A live position (the realtime stream) is a later option; whether its object id equals the character id is UNKNOWN.
- **Never invented:** no extrapolation, no smoothing across a gap. Offline: "last position when you left". Older than a limit (set after measuring): greyed with its age, or not shown.
- UNKNOWN: whether one account can hold several characters (the lookup takes the first).

## 7. The intel rule

The word "intel" is not defined anywhere in the repository, so this section states the rule as this note reads it: **what the page tells one visitor about other people's whereabouts is nothing, and what it tells a player about themself must not become a way to learn about others.** Concretely:

1. The public map shows no player, vehicle, base owner or position (the default public kinds exclude them, and the page's own hidden-kinds list drops them again even if a Console sends them).
2. A signed-in answer contains only that player's own rows. There is no "nearby", no "visible from here", no count of others.
3. The own-location answer is per session, `no-store`, never merged into the shared snapshot, the public stream, a cache keyed by map, a status counter or a page link. A shared page link never carries a position or an account value.
4. No difference in timing, size, status or wording tells a visitor whether some other person plays, has a character or has places (section 4).
5. The page can be seen by whoever looks at the player's screen. That is accepted and said in the sign-in text; it is not a leak of the service.
6. The words "Intel" on the map (the Intel pickup group) are a game item class and have nothing to do with this rule.

If the author of the rule means something else, this section is the one to correct.

## 8. Switching it on (operator words needed for each host step)

The three settings together: `KYNES_PUBLIC_URL` (the bare https origin of the public page, on its own host name with no path prefix, so the cookie keeps the `__Host-` prefix), `KYNES_SESSION_SECRET_FILE`, `KYNES_OWNED_KEY_FILE` (a Console key with only `ownedmap:read`); secrets as `.age` files; the visitor-address header settings, or all visitors behind a proxy share one sign-in budget. A host rehearsal comes first, off the public host: the key's scope (the owned route answers, the player and public routes refuse it), the start refusals, the `.age` decrypt, that a rotation signs everyone out, that removing the settings turns sign-in off, and whether Steam accepts the test return address (UNKNOWN). No host step is part of this note.

## 9. Failure modes

| What fails | What the visitor sees | What must hold |
|---|---|---|
| Steam unreachable or refuses | "Steam sign-in did not complete. Nothing was saved." No cookie. | The public map is unaffected. |
| Console down, key revoked or scope removed | 503 on `/api/map/owned`; the page clears its marks and stays signed in | No last-known mark is drawn (done, #184). |
| Session expired, restart, sign-out elsewhere | 401, signed-out view | A restart signs everyone out (memory only). |
| Stolen cookie | works until expiry or sign-out | Sign-out deletes the session on the server; cut-off for everyone by restart or secret rotation. Short expiry is the bound. |
| Login CSRF, cookie tossing from a sibling host | refused | Own host, `__Host-` cookie, state cookie, `Origin` check; with a path prefix only `__Secure-` is possible and is weaker (a reason to give the player map its own host). |
| Rate limits hit | "slow down" (429) | One visitor cannot use the whole Steam budget (#190). |
| No base, no vehicle | places text that does not say "none exist" or "no character" | Same shape as an unknown player. |
| Key mismatch between Console and Kynes (keyed hash) | everyone looks like "no character" | A start-time self-check (open question). |
| Position stale or unknown | "last saved position" with its age, or nothing | Never "live", never extrapolated. |

STRIDE in one paragraph. Spoofing: Steam's confirmation plus nonce plus bound state. Tampering: the service is read-only toward the Console; the cookie holds an id and a signature only. Repudiation: no hash in any log, so nothing to repudiate or to leak; the refusal reason code is logged. Information disclosure: the three top risks are (1) the owned key and the session secret unlock any player's places and, later, position (bound by the keyed hash, file modes, `.age`, a separate host, never logged), (2) the plain hash (closed by section 5), (3) screen sharing (accepted, said in words). Denial of service: the limits above. Elevation: a key with the single scope `ownedmap:read`; the service refuses to start if it equals the public key.

## 10. Order of work

Each step is one concern and one PR; steps marked **T** are Tier 1 (auth, identity, player data) and need an independent strong-model review.

0. An independent strong-model read of this note. Open question for it: the key self-check, and whether the `self` position may be served at all before its freshness is measured.
1. **T** Console fork: the keyed hash and the `self` position in the owned answer (one change, one scope). Fork only; the production Console update is an operator step.
2. **T** Kynes: compute the keyed hash; read `self` field by field; draw it with its age; empty states; signed-in and signed-out tests for every row of section 4.
3. Docs: the switch-on runbook for the host (section 8).
4. Operator steps, one at a time, each with their words: the production Console update, the owned key, the secrets, the configuration, the restart, the switch-on.

Already done (not repeated here): the cookie no longer carries the hash, the real-cookie end-to-end test, the marks clearing after a failed poll, the per-visitor share of the Steam budget (open as #190). Separate: the sign-in link inside a frame (#143, open).
