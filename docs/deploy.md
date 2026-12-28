# Deploying Kynes

Kynes is one process on one port. This page covers running it as a service, putting it on the internet safely, and what to check. Everything here is generic: use your own host names and addresses.

## Where it runs

Kynes needs to reach the Console (and the optional feed reader) and be reachable by your proxy or tunnel. It does **not** need to run on the game host, and keeping it off the game host is better: a flood or a compromise of the public page then does not start on the machine that runs the game. A small VM or container on the same private network as the Console is ideal.

```
 browsers -> reverse proxy or tunnel -> Kynes (:3102) --- Console key, private network ---> Console (:8088)
                                                      \--- feed token (optional) --------> feed reader
```

## Run it

### Docker

```
cp deploy/docker-compose.example.yml docker-compose.yml
docker compose up -d --build
```

The image holds the code only: no key and no map pictures (it does carry the small marker icons in `src/map/web/icons/`, which are part of the page; see `NOTICE`). The compose example mounts the key as a file and the pictures read-only, runs as an unprivileged user, drops all capabilities, and publishes the port on loopback only. The image has a health check on `/healthz`.

### systemd

```
useradd --system --home /var/lib/kynes --create-home --shell /usr/sbin/nologin kynes
git clone <this repository> /opt/kynes && cd /opt/kynes
git fetch --tags && git checkout --detach vX.Y.Z    # a final release tag on production (a candidate tag only on a test target); write down the tag and `git rev-parse HEAD`
npm ci --omit=dev
install -d -o root -g kynes -m 0750 /etc/kynes
install -o root -g kynes -m 0640 .env.example /etc/kynes/kynes.env     # then edit it
install -o kynes -g kynes -m 0400 /dev/stdin /etc/kynes/api.key        # paste the Console key, Ctrl-D
cp deploy/kynes.service /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now kynes
curl -s http://127.0.0.1:3102/healthz                                   # {"ok":true}
```

With `KYNES_BASE_PATH` set (see [map.md](map.md)), the address is under the prefix: `curl -s http://127.0.0.1:3102/kynes/healthz`. The Docker image's own health check reads the same setting, so it follows the prefix; any other check you wrote (a proxy's, a monitor's) must be changed to `<prefix>/healthz`, because `/healthz` is a 404 then.

To update, check out the new final tag the same way, `npm ci --omit=dev`, restart the service, and write down the new tag and commit; rolling back is checking out the previous tag you wrote down. Releases and tags: [RELEASING.md](RELEASING.md).

`deploy/kynes.service` is hardened (no new privileges, strict file-system protection, no capabilities, IPv4/IPv6 only). The file `systemd/mentat-map.service` is the unit used by the original deployment, kept for installs that still use its name and paths; new installs should use `deploy/kynes.service`.

## Put it on the internet

Kynes listens on `127.0.0.1:3102` by default. Pick one:

### Reverse proxy (nginx example)

```
server {
  listen 443 ssl;
  server_name map.example.org;
  # certificate lines here

  location / {
    proxy_pass http://127.0.0.1:3102;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_http_version 1.1;
    proxy_buffering off;          # the live stream is server-sent events
    proxy_read_timeout 1h;
  }
}
```

Set `KYNES_CLIENT_IP_HEADER=x-forwarded-for` and `KYNES_CLIENT_IP_HEADER_OVERWRITTEN=1` **only** because every request really goes through this proxy and the proxy overwrites that header (`$remote_addr`, not `$proxy_add_x_forwarded_for`). Otherwise a visitor could forge the header and dodge the per-address limits. Kynes refuses to start when the header is named without the second setting. It accepts only an IP address from the header, and when the header holds a list it uses the last entry (the one the proxy added), never the first. Caddy and Traefik work the same way: pass the stream through unbuffered and set the header.

### Tunnel

A tunnel service (for example Cloudflare Tunnel or a similar product) that forwards a public host name to `http://<kynes-host>:3102` works too. Set `KYNES_CLIENT_IP_HEADER` to the header your tunnel uses for the visitor's address (Cloudflare uses `cf-connecting-ip`) and `KYNES_CLIENT_IP_HEADER_OVERWRITTEN=1` (the tunnel overwrites that header on every request), and bind Kynes to the address the tunnel connects to (`KYNES_HOST`).

When Kynes listens on a LAN address (`KYNES_HOST` not loopback), **firewall the port so only the proxy or tunnel host can reach it**. Kynes trusts the visitor-address header, so a host that can reach the port directly could forge it and defeat every rate limit.

### Request budgets

Every visitor address has a budget of `KYNES_STATIC_RATE` requests a minute (default `600`, range 10 to 100000) for the page, scripts, pictures and `/healthz`; one page load is about 100 requests, so the default allows several loads a minute. `/api/map/*` has its own budget (240 a minute) and is not counted here. Sign-in has a separate budget of 20 a minute that covers only the two Steam routes (`/auth/steam/login` and `/auth/steam/return`); they are not counted here either. Sign-out (`/auth/logout`) has no budget of its own, and any other path under `/auth/` is not a route, so it is counted against this budget like any other file request. A request path that contains a `..` segment (also written `%2e%2e`) is refused with `400` before anything else. Over the budget Kynes answers `429` with `Retry-After: 30`. The setting cannot be turned off: `0`, `off`, a number out of range or any other value that is not a plain whole number (for example `0600`) stops the service at start. A blank value counts as not given, like every other setting, so it means the default.

**Who counts as one visitor.** A budget is kept per visitor address only when `KYNES_CLIENT_IP_HEADER` and `KYNES_CLIENT_IP_HEADER_OVERWRITTEN=1` are both set (see above). Without them, every request that comes through the proxy or tunnel arrives from the proxy's own address, so all visitors share one budget: 600 a minute in total, and the same for the API's 240. A header that is present but does not hold an IP address counts as the socket address. **This matters most for sign-in:** one visitor may spend only five of the 60 Steam calls a minute (an IPv6 /48 fifteen), so without the header everyone behind the proxy or tunnel is one visitor and shares five Steam calls a minute: one person making five failed returns a minute can block every sign-in. The service says so in its log at start when sign-in is on and `KYNES_CLIENT_IP_HEADER` is not set (`map.signin_no_client_ip_header`, no address in the line).

**Accepted limits of the sign-in budget (#255).** The budget stops one visitor from using up the Steam allowance; it does not stop a crowd. Four IPv6 /48 prefixes (for example free tunnel-broker prefixes) or twelve IPv4 addresses can still use all 60 calls in a minute and refuse everyone else's sign-in for that minute. A carrier or campus /48 shares its 15 calls a minute, so one abuser there blocks only that prefix. Teredo and hex-mapped IPv4 addresses collapse to one key, so they can only lock themselves out: the group that shares that key (the other users of the same Teredo server, or of the same IPv4 address in its mapped form), not other visitors. These are accepted: a refused sign-in is retried a minute later, and no session or data is at risk.

Connections from the machine itself are exempt, so a health check or cut-over script that polls `/healthz` and pictures from the Kynes host never trips the budget. A connection counts as local when its socket's remote address is loopback (`127.0.0.0/8`, `::1`) or equals the address it connected to, **and the request carries no trusted client-address header value** (#8). A proxy or tunnel program on the same machine that connects over loopback names its visitor in `KYNES_CLIENT_IP_HEADER`, so its requests are limited per visitor like any other; a health check sends no such header and stays exempt. The header can only take the exemption away from a local caller: it never makes a connection from another host exempt, and a header whose value is not an IP address (or that is sent while `KYNES_CLIENT_IP_HEADER` is not set) changes nothing. A same-host proxy therefore needs `KYNES_CLIENT_IP_HEADER` and `KYNES_CLIENT_IP_HEADER_OVERWRITTEN=1` set to be limited per visitor; without them its requests are local and not counted, as before.

**Check this before you update if your proxy sits in a chain on the same machine.** A tunnel that connects to a local web server (nginx, for example) which sets the trusted header from ITS OWN peer puts the previous hop, `127.0.0.1`, in the header. Those requests were unlimited before and now share ONE budget: 600 requests a minute is about six page loads a minute for every visitor together. The header must carry the real visitor's address: pass the tunnel's own visitor header through the local server (do not overwrite it with the peer address), or raise `KYNES_STATIC_RATE`. A proxy on another host is unchanged. Only the static budget has this exemption; the API and sign-in limits are untouched.

## Keys and secrets

- The Console key goes in a file readable only by the service user (mode `0400`). It is read at start and held in memory; it is never put in an environment variable by Kynes and never logged (the log redacts it).
- Any secret file whose name ends in `.age` is decrypted once at start with the `age` program and the service's own identity (`KYNES_AGE_IDENTITY_FILE`, mode `0400`, not in the same folder as the encrypted file). The plaintext is never written out. See [map.md](map.md#age-encrypted-secret-files).
- Rotate the key in the Console, replace the file, restart.

## Encrypted private links

Plain `http` to the Console is accepted only for localhost, a private address or an internal host name. For anything more, use `https`, and consider pinning the Console's certificate (`KYNES_CONSOLE_CERT_FILE`): Kynes then uses TLS 1.3 only and trusts only that certificate. See [map.md](map.md#encrypted-private-links-tls-13-pinned-certificate).

## Check it

- `curl -s http://127.0.0.1:3102/healthz` answers `{"ok":true}` (`<prefix>/healthz` if you set `KYNES_BASE_PATH`).
- `curl -s http://127.0.0.1:3102/api/map/config` lists the maps and which pictures it found.
- The log (stdout, one JSON line per event) shows `map.listening` at start, and `map.deprecated_settings` if you still use the old names.
- Open the page, pick a map, and find a worm the game also shows: the dot should be in the same place.

## Roll back

Stop the service (`systemctl disable --now kynes` or `docker compose down`) and remove the public host name from your proxy or tunnel. Nothing else depends on Kynes.
