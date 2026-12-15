# Cardial SCM Automation

Hourly branch fulfilment reports from **OTO**, rendered as images and sent to WhatsApp numbers and groups through your existing **GOWA** server.

- **At branch:** pending orders in `branchAssigned` right now.
- **Completed:** shipments created (`searchingDriver` / `shipmentCreated`) since 00:00.
- **Rejected:** `notAvailableBR` since 08:00, credited to the branch that rejected the order.

Everything is configured in the web UI: OTO token, GOWA connection, branches, supervisors, regions, recipients, report templates, schedule, hold times, send order and users.

## Deploy on Coolify

The app runs as one container. GOWA stays as its own Coolify resource.

1. **New resource:** Coolify → Project → *+ New* → *Public/Private Repository* → `omarsharafeldinm/cardialauto`, branch `claude/cardial-scm-automation` (or `main` once merged).
2. **Build pack:** *Dockerfile*. Port: **8080**.
3. **Persistent storage:** add a volume mounted at **`/app/data`**. It holds the database, the encryption secret and the report images. Without it, every redeploy starts from zero.
4. **Environment variables** (optional):
   | Variable | Purpose |
   |---|---|
   | `APP_SECRET` | Key that encrypts stored secrets. If empty, one is generated into `/app/data/.app-secret`. If you set it, never change it. |
   | `TZ` | Defaults to `Asia/Riyadh`. |
   | `LOG_LEVEL` | `info` (default) or `debug`. |
5. **Domain:** set e.g. `https://scm.cardial.sa`. The health check is `GET /api/health`.
6. **Deploy.** Open the domain. The first screen creates the **administrator** and is shown only once. There is no public sign-up; the admin creates other users in *Users*.

### Connect it

1. **Settings → OTO:** paste the refresh token (OTO → Settings → API Integrations). Press **Test connection**, then **Sync branch list** and **Full re-sync**.
2. **Settings → WhatsApp (GOWA):**
   - **URL:** if both apps are on the same Coolify server and network, use GOWA's internal URL (`http://<gowa-container-name>:3000`). Otherwise use its public URL.
   - **User / password:** the values from GOWA's `APP_BASIC_AUTH` (`user:pass`).
   - **Device ID:** press *Load devices* and pick one, or create one and link it with *Show QR code*.
   - Press **Test connection**, then send a **test message**.
3. **Recipients:** add a number (`9665…`) or press *Load groups* to pick a group. Choose which images each recipient gets, then press *Send sample images*.
4. **Schedule & sequence:** turn on automatic sending (hourly by default). Set the first and last report time, the days and the **hold times**. Choose whether the summary is sent first or last, and drag the regions into the send order.
5. Optional: **Settings → OTO → Webhooks.** Set the public URL and press *Register in OTO* for instant status updates. Polling every 15 minutes already keeps the data current.

## Development

```bash
npm install
npm run dev:mock    # mock OTO :4010 and GOWA :4020
npm run dev         # API :8080 and UI :5173
npm test            # unit and integration tests
npm run test:e2e    # browser tests
```
