# Van Explorer — Device Setup Guide (Parents)

How to get the child version working on the family's phones and tablets before a drive.
Written for a homelab deployment behind HTTPS. Background and planned improvements (e.g.
per-child discoveries, old-tablet hardening) are tracked in
[`docs/upgrade-backlog.md`](upgrade-backlog.md) (U-001, U-002).

## 1. Before you leave — all devices

Do these once per trip (or per device the first time):

1. **Use the HTTPS address, at the root of the hostname.**
   Open `https://your-van-host/` — not `http://<lan-ip>:3000` and not a sub-path like
   `https://host/van-explorer/`. Geolocation and offline caching only work on a trusted
   `https://` origin, and the production session cookie is `Secure` (so login will not
   stick over plain HTTP).
2. **Trust the certificate on every device.**
   Use a publicly trusted certificate (e.g. Let's Encrypt DNS-01) so nothing else is
   needed. If you use an internal/self-signed CA, install and trust the CA on each device
   first — otherwise GPS permission prompts and offline caching fail silently (see the
   per-device sections).
3. **Create child accounts.** In the Parent Manager → **Manage Users**, add one `child`
   account per kid (or reuse one). Child logins go straight to the Child View and cannot
   edit trips.
4. **Start the trip run.** Parent Manager → Trip List → **Start Trip Run** on the trip you
   want to drive. There is only **one active run at a time** family-wide — starting another
   ends the current one. A child device with no active run shows "🚐 No active trip
   started yet".
5. **Load every device once while online.** Open the site, log in as the child, and let
   the Child View load the map and trip. This caches the app shell (service worker in
   production) and the active run (IndexedDB) so the app still opens when the signal drops.
   Check that the map tiles appear once too — tiles are **not** cached for offline use.
6. **Check the road network path.** The homelab URL must be reachable from cellular data
   (public reverse proxy) or connect each device to WireGuard/Tailscale before leaving.
7. **Turn off Private Browsing / Incognito** for the trip tab — private tabs have no
   persistent storage, so the offline fallback will not work.
8. **Know that run state is shared for now.** All devices see the same active run; a POI
   discovered or choice selected on one device shows on the others. Per-child state is
   planned in `docs/upgrade-backlog.md` U-001.

## 2. Per-device setup

### iPad / iPhone (Safari)

- **Minimum:** iPadOS/iOS 14 or newer (the child view uses modern DOM/module features).
- **Location permissions:**
  - Settings → Privacy & Security → Location Services → **on**.
  - Inside Location Services → **Safari Websites** → **While Using the App** and enable
    **Precise Location**.
  - When the Child View first opens, Safari asks for location — tap **Allow**.
- **Certificate:** if your homelab uses an internal CA, install the CA profile and then
  enable full trust under Settings → General → About → **Certificate Trust Settings**.
  Without a trusted certificate, Safari blocks geolocation and the offline service worker.
- **Connection:** Wi-Fi-only iPads have **no GPS chip** — they use Wi-Fi positioning. On a
  phone hotspot in a moving van there may be no Wi-Fi networks to locate against, so
  accuracy can be worse than the app's 10 000 m limit and it will sit on
  "Waiting for GPS…". Cellular iPads behave much better; for a Wi-Fi iPad, plan on
  **Use Demo Mode** (see §4) — or enable **Shared GPS** (§5), in which case the iPad
  follows a parent phone's position and no longer needs its own location permission.
- **Handy:** Safari → Share → **Add to Home Screen** for a one-tap launcher (this is a
  bookmark shortcut; there is no installable PWA manifest yet).

### Kindle Fire (Silk)

- **Expect the most limitations.** Kindle Fire tablets have **no GPS hardware**; Silk can
  only offer network/Wi-Fi/IP location, which may be unavailable or too coarse. Expect
  "Waiting for GPS…" or the permission overlay, and use **Use Demo Mode** as the fallback.
  With **Shared GPS** enabled (§5), a Kindle can follow a parent phone's position instead
  of relying on its own location at all.
- **Browser version:** the Child View needs a Chromium 86+ engine. Use a Fire OS 8 tablet
  with an up-to-date **Silk** browser; on older Fire OS (5/6/7) the page may fail to
  render the child view — test before the drive and update Silk in the Appstore if
  possible.
- **Location permissions:** check Settings for a Location toggle (if your Fire OS version
  has one) and allow location when Silk prompts.
- **Certificate:** publicly trusted certificates are strongly recommended — Silk's
  handling of user-installed CA certificates is unreliable. If you must use an internal
  CA, install it via Settings → Security & Privacy → Install a certificate and test.
- **Screen:** use landscape orientation and close extra Silk tabs for the best fit.

### Android phone (Chrome) — e.g. Pixel

- **Most reliable "just works" device.** Full geolocation and service-worker support.
- **Location permissions:**
  - Android Settings → Location → **on** (and Google Location Accuracy on).
  - Chrome → site settings for your van URL → Location → **Allow** (Precise Location on).
  - Tap **Allow** on the prompt when the Child View opens.
- **Certificate:** must be trusted by Chrome (public CA preferred; a user-installed CA
  works if installed under Settings → Security → Install a CA certificate).
- **Keep it in the foreground:** run polling pauses while the tab is hidden, and Android
  throttles background location. Keep the tab open and the screen on (or increase the
  screen timeout); "Add to Home screen" gives a quick shortcut.

## 3. Pre-drive smoke test (do on each device)

1. Open the `https://` URL → log in with the child account → you land on the Child View
   (map + trip). If you see "🚐 No active trip started yet", start the run from the
   parent device first.
2. Tap **Allow** on the location prompt. The van marker should appear near your real
   location and the "Where we are / Next stop / How long?" dashboard should fill in.
3. Tap a mystery (❓) POI: in range (within its unlock radius) opens the card; far away
   shows the locked card. Check any images load.
4. Airplane mode on → reload → the app should still open with the yellow
   "Offline mode — showing saved trip data" banner and the cached trip. Map tiles will be
   blank; turn airplane mode off afterwards.
5. Leave the app open for a minute and confirm the van marker/dashboard do not freeze
   (checks that location is actually flowing).

## 4. What the on-screen messages mean

| Message | Meaning | What to do |
| --- | --- | --- |
| **Waiting for GPS…** (yellow bar) | The device is not producing a usable fix: no fix yet, or the fix was rejected because its accuracy is worse than 10 000 m or it is older than 120 s. Common on Wi-Fi iPads and Kindle Fire. | Move where there is a better signal; check OS/browser location permissions; tap **Use Demo Mode** to preview the drive without GPS. |
| **Waiting for shared GPS…** (yellow bar) | Shared GPS mode is on but no fresh shared position has arrived (parent beacon tab closed, OwnTracks stopped/offline, or no run active). | Reopen the Child View on a parent's phone (beacon) or check OwnTracks connectivity/battery; the app dead-reckons briefly, then waits. **Use Demo Mode** still works locally. |
| **OH NO! THE VAN LOST ITS MAP!** | Location permission was denied/blocked (browser error code 1). | Fix location permissions for the browser/site, then **Try Again**; **Use Demo Mode** is also offered. |
| **Offline mode — showing saved trip data** | The server could not be reached; the app is showing the last cached run. | Reconnect (cellular/VPN). Discoveries and choices made offline are queued and sync when the connection returns. |
| **🚐 No active trip started yet** | No run is active on the server. | Parent: Trip List → **Start Trip Run**. |
| POI card says it is locked | You are outside the POI's unlock radius. | Drive closer (in real GPS mode). |

> **About Demo Mode:** it is a manual, local-only simulation of driving along the route.
> It is great for checking the map, stops, cards, and time display when a device has no
> GPS, but it **never writes discoveries, choices, or progress to the server** — the other
> devices and the parent's live run panel will not see it. It is not a fallback for a
> device that must contribute live position.

## 5. Shared GPS from a parent phone (OwnTracks)

Instead of each device producing its own GPS fix, one GPS source on a parent's phone can
drive every child device — including Wi-Fi iPads and Kindle Fire tablets that have no GPS.

**Turn it on (parent device):**

1. Parent Manager → open the live run panel (`#/parent/run`).
2. In **Shared GPS (parent phone)**, choose **Shared GPS from parent phone** (the default is
   Device GPS, which keeps the original per-device behaviour).
3. The panel shows an **OwnTracks webhook URL**. Use **Copy** to grab it; only a parent can
   view or rotate this token.

**Two ways to supply the shared position:**

- **In-app beacon (no extra app):** with shared mode on, open the Child View on a parent's
  phone that has GPS and keep the tab open. Its own fixes update the run and every child
  device follows them within ~5 s.
- **OwnTracks HTTP mode (phone can be locked):**
  1. Install **OwnTracks** on a parent's phone.
  2. OwnTracks → Preferences → Connection → Mode: **HTTP**.
  3. Paste the webhook URL from the live-run panel and save.
  4. Start a trip run. Whenever OwnTracks reports a location (use **Publish location** for an
     immediate test), the run position updates and tablets follow within ~5 s.

**Requirements and behaviour:**

- The phone must reach the homelab over **HTTPS** (public reverse proxy, or an always-on VPN
  such as WireGuard/Tailscale). A plain-HTTP LAN address is not reliable for OwnTracks.
- Keep battery optimizations **disabled for OwnTracks** so the OS does not suspend it in the
  background, and configure OwnTracks' own monitoring mode so it reports while driving.
- **Behind Authelia/Authentik (`AUTH_MODE=proxy`/`both`):** add a reverse-proxy bypass rule
  for `/api/hooks/*`, because OwnTracks posts without a session. The app itself does not
  require a session on that path.
- **If the shared source stops** (OwnTracks killed/offline, or the beacon tab closed),
  devices dead-reckon briefly from the last known speed and then show
  **Waiting for shared GPS…** — they do not stay stuck on a stale marker.
- **Demo Mode** overrides shared following until reload and remains local-only (it never
  writes run state). Rotating the token invalidates the old URL immediately, so update
  OwnTracks after rotating.

## 6. Known limitations today (and where they are tracked)

- Discoveries and choices are shared per run, not per child — see
  [`upgrade-backlog.md`](upgrade-backlog.md) **U-001**.
- Old Kindle Fire / Silk rendering, configurable accuracy threshold, clearer GPS hints,
  and a proper PWA manifest/icon are tracked as **U-002 Scope B**.
- GPS-less tablets (Wi-Fi iPads, Kindle Fire) cannot contribute their own position; use
  **Shared GPS** (§5) to follow a parent's phone, or Demo Mode. Field verification of the
  shared-GPS path is still tracked under **U-006** in
  [`upgrade-backlog.md`](upgrade-backlog.md).
- Offline: the app shell, the last loaded run, and viewed images are cached; **OSM map
  tiles are not** and `/api` JSON is network-only (with the cached-run fallback).
- No installable PWA: "Add to Home Screen" adds a shortcut, not a standalone app.
