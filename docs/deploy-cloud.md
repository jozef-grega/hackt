# Cloud deployment (future, not implemented)

> **Status: plan only.** Nothing in this document exists in the repository yet. The app today runs only on
> your Windows PC and listens on 127.0.0.1. The snippets below are examples to adapt, not files in the repo.
> Do not expose the app to the internet before the checklist at the end is done: it has no login.

## Why you might want this

Running 24/7 so alerts and data updates never miss because the PC was off. It is optional.

## Layout (Docker Compose)

One container runs the API and the worker, the built frontend is served by the API, and the SQLite file
lives on a volume.

Example `Dockerfile` (multi-stage):

```dockerfile
FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
COPY backend/ backend/
RUN pip install --no-cache-dir ./backend
COPY --from=web /web/dist frontend/dist
ENV ADVISOR_DATA_DIR=/data
VOLUME /data
EXPOSE 8000
CMD ["sh", "-c", "python -m app.jobs.worker & exec uvicorn app.api.main:app --host 0.0.0.0 --port 8000"]
```

Example `compose.yaml`:

```yaml
services:
  advisor:
    build: .
    restart: unless-stopped
    volumes:
      - advisor-data:/data
    env_file: .env              # secrets, never committed
    ports:
      - "127.0.0.1:8000:8000"   # loopback only; Tailscale or a tunnel reaches it from there
volumes:
  advisor-data:
```

The example `CMD` starts the worker in the background of the same shell, so nothing restarts it if it
crashes. For real use, run the worker as a second compose service (same image and volume, command
`python -m app.jobs.worker`) or use a small supervisor such as `tini` with `s6`/`supervisord`.

Code changes needed first (not done yet):

- The data folder is currently fixed to `<repo>/data` (`backend/app/config.py`). Add an environment
  override such as `ADVISOR_DATA_DIR`, as the example above assumes.
- The app code locates the built frontend at `<repo>/frontend/dist`; the example keeps that layout
  (`/app/frontend/dist`), but `REPO_ROOT` resolution inside the image must be checked.
- The PC pop-up channel is Windows-only. On Linux, turn off `notify_pc` and use ntfy.
- The worker and API both open the same SQLite file. This is fine for one container; do not run two
  copies. Postgres is only worth considering if you ever need more than one instance.

## Option A (recommended): Tailscale

[Tailscale](https://tailscale.com) makes a private network between your own devices. The server joins
it, and the app is reachable only from your PC and phone, with no public ports at all.

1. Create a Tailscale account and install it on the server, your PC and your phone.
2. Keep the compose port bound to `127.0.0.1` and publish it inside the tailnet with
   `tailscale serve --bg 8000`. This also gives you HTTPS with a certificate for the machine name.
3. Open `https://<machine>.<tailnet>.ts.net` from your devices.
4. Set `app_base_url` in Settings to that address so alert links open correctly on your phone.
5. Do not use Tailscale Funnel; it would make the app public.

## Option B: Cloudflare Tunnel with Cloudflare Access

For a small VPS or Azure Container Apps where you want a normal web address.

1. Run `cloudflared` next to the app and create a tunnel to `http://advisor:8000`. No inbound ports are
   opened on the server.
2. In Cloudflare Zero Trust, add an **Access** application for that hostname with a policy allowing only
   your own email, and require MFA.
3. Block direct access to the server's own address in its firewall.

Access in front of the app is a strong gate, but still add the app-level login below, in case the policy
is ever misconfigured.

## Before any exposure: checklist

1. **App login.** Add a passkey (WebAuthn) or TOTP login to the API, with sessions and rate limiting.
   Today every endpoint is open to whoever can reach the port.
2. **HTTPS only.** Terminate TLS at Tailscale, Cloudflare or a reverse proxy; redirect or refuse plain HTTP.
3. **Secrets.** Keep API keys (for example a future Claude key) in environment variables or the
   platform's secret store. Never put them in git or in the image. The ntfy topic is not an environment
   variable: it lives in the database's Settings table, so it is protected by the encrypted backups and
   by access to the database volume. Treat the volume like a secret.
4. **Encrypted nightly backups.** Take a consistent copy of the database, encrypt it, and store it off the
   server:

   ```sh
   sqlite3 /data/advisor.db ".backup '/tmp/advisor.db'"
   age -r "$BACKUP_PUBLIC_KEY" -o "advisor-$(date +%F).db.age" /tmp/advisor.db
   rm -f /tmp/advisor.db   # never leave the plaintext copy behind
   ```

   Keep 30 days, and test a restore at least once. Your trade log is the data you cannot rebuild.
5. **Update policy.** Rebuild the image monthly (or when a security advisory appears) so Python,
   Node and dependencies are patched. Pin versions, run the test suites before deploying, and keep
   the previous image so you can roll back. Back up before every upgrade.
6. **Monitoring.** The Dashboard already shows data-source failures. Add an external uptime check so you
   notice if the server itself is down.
