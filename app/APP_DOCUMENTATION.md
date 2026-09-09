# AEGIS PROTOCOL — Mobile App Documentation

> Offline-first tactical mesh messenger + SOS beacon system for disaster scenarios
> where the internet is down. Phones form a peer-to-peer mesh over
> Bluetooth / Wi-Fi Direct, and any node that regains internet acts as a
> **gateway**, uploading queued SOS reports to the cloud backend.
>
> - Package: `com.citchat.chhakka` · Namespace: `com.aegis.mobile`
> - Version: `1.0.0` (versionCode 1) · minSdk 26 · target/compileSdk 34
> - Stack: Kotlin · Jetpack Compose (Material 3) · Room · WorkManager ·
>   Google Nearby Connections (P2P_CLUSTER) · OSMDroid · OkHttp · Supabase

---

## 1. Features

### 1.1 Tactical Terminal (home screen)
- Monospace command-line style chat UI; every message is persisted in the
  local Room database and rendered from it (offline-capable).
- Built-in commands:
  - `/help` — command index
  - `/sos <text>` — dispatch an emergency SOS beacon
  - `/join <#channel>` — switch tactical frequency
  - `/msg <@callsign> <text>` — send a direct message
  - `/nick <callsign>` — update tactical handle
  - `/geohash [sector]` — query GPS sector or lock a target sector
  - `/peers` — list active mesh nodes
  - `/sync` — manually force a gateway SOS upload check
  - `/clear` — clear the terminal display buffer
  - `/zeroize` — emergency wipe of all local storage + identities
- Five default encrypted channels: `#general`, `#emergency`, `#logistics`,
  `#sector-9`, `#team-alpha`.

### 1.2 SOS distress beacons
- Big SOS screen with one-tap categories (Medical, Flood/Water, Evac,
  Structural Collapse, Fire, custom text) + live GPS fix attached.
- Every SOS is stored locally as `ALERT_CRITICAL`, broadcast over the mesh,
  and queued for cloud upload with store-and-forward semantics
  (`QUEUED → SENT → UPLOADED`).

### 1.3 Tactical geohash radar (map)
- Dark-mode OpenStreetMap layer (OSMDroid, MAPNIK tiles) with cyan tactical tint.
- Radar range rings (100 m / 500 m / 1 km / 2.5 km / 5 km), crosshair, GPS reticle.
- Rectangular **geohash sector grid** (3×3 neighbor cells) with precision
  selector (P4–P8, ~39 km down to ~38 m) and `LOCK SECTOR` to bind the
  terminal frequency to a geographic sector.
- Geohash search dialog + presets (GPS, SF/NYC/London/Tokyo sectors).
- Peer markers and SOS beacon markers overlaid on the canvas.

### 1.4 Mesh peers view
- Live list of connected nodes: callsign, node ID, RSSI, hop count, key
  fingerprint, battery — fed by `NearbyMeshManager.connectedPeers`.

### 1.5 Offline P2P mesh networking
- Google Nearby Connections, `P2P_CLUSTER` strategy: simultaneous advertising
  + discovery as `callsign|nodeId` under service `com.crisisnet.tactical.mesh`.
- Protocol headers `AEGIS_P2P_V2` (current) with `CRISIS_P2P_V1` fallback.
- Store-and-forward relay with TTL (default 7) and hop counting; duplicate
  suppression via processed-ID set + Golomb-Coded Set (`GcsFilter`) gossip filter.
- Foreground `BleMeshService` (notification channel `aegis_mesh_channel`) keeps
  the relay alive; high-importance channel `aegis_sos_channel` for SOS alerts.

### 1.6 Security
- Channel messages encrypted with **AES-GCM-256**; per-channel keys derived via
  `SHA-256("CRISIS_NET_SALT_V1::<channel>")` (`TacticalCrypto`).
- Identity keys/fingerprints shown per peer; `/zeroize` purges Room storage and
  rotates all identities.
- Android backup rules + data-extraction rules configured; EncryptedSharedPreferences
  dependency (`security-crypto`) present.

### 1.7 Gateway cloud sync (internet bridge)
- When any node has internet, `SosSyncWorker` (WorkManager, `CONNECTED`
  constraint) POSTs pending SOS batches (≤50) to the Supabase
  `gateway-upload` edge function, which **deduplicates** by `message_id` and
  returns `{ received, accepted, duplicates, failed, failed_ids }`.
- Phone marks only server-accepted rows `UPLOADED`; failures stay queued for retry.
- Every batch is logged as a receipt row in `gateway_uploads`.

### 1.8 Stable identities
- `IdentityManager` (SharedPreferences `aegis_identity_prefs`) mints stable
  **UUID** `deviceId` / `victimId`, `nodeId`, and `@callsign`; short `DEV-…` /
  `VIC-…` labels are display-only. Old non-UUID values auto-migrate.

### 1.9 Build & CI
- Gradle wrapper committed (`gradlew.bat`, Gradle 8.4, AGP 8.3.2, Kotlin 1.9.22,
  KSP `1.9.22-1.0.17`, Java 17).
- GitHub Actions (`.github/workflows/apk---builder.yml`): builds debug APK on
  every push to `main`/`master` (Temurin JDK 17) and uploads it as artifact `kotlin-apk`.
- Repo hygiene: `.gitignore` (build outputs, `.gradle/`, `local.properties`,
  IDE files), `.gitattributes` (LF/CRLF normalization).

---

## 2. Architecture

### 2.1 Layer diagram

```
┌────────────────────────── UI (Jetpack Compose, Material 3) ──────────────────────────┐
│ MainActivity (nav: terminal/map/peers/sos + header)                                  │
│ TerminalScreen · MapScreen · PeersScreen · SosScreen · Theme (CrisisNetTheme)        │
└──────────────────────────────────┬───────────────────────────────────────────────────┘
                                   │ StateFlow
┌────────────────────────── Domain / Repository ───────────────────────────────────────┐
│ MessageRepository: message flows, channels, SOS dispatch, command parser, sync trigger│
│ IdentityManager: stable UUID identities + display labels                             │
└──────────────┬──────────────────────────────────────────────┬────────────────────────┘
               │                                              │
┌──────────────▼──────────────┐                ┌──────────────▼────────────────────────┐
│ LOCAL STORE (Room)          │                │ MESH (Nearby Connections)             │
│ AppDatabase "aegis_database"│                │ NearbyMeshManager (P2P_CLUSTER)       │
│ MessageDao: messages table  │                │ BleMeshService (foreground relay)     │
│ Flow<List<TacticalMessage>> │                │ TacticalCrypto (AES-GCM-256)          │
└─────────────────────────────┘                │ GeohashUtils · GcsFilter · Geo TTL    │
                                               └──────────────┬────────────────────────┘
                                                              │ internet available
                                               ┌──────────────▼────────────────────────┐
                                               │ GATEWAY SYNC (WorkManager + OkHttp)   │
                                               │ SosSyncWorker → POST gateway-upload   │
                                               └──────────────┬────────────────────────┘
                                                              ▼
                                               ┌───────────────────────────────────────┐
                                               │ CLOUD (Supabase "Aegis protocol")     │
                                               │ Edge fn gateway-upload (dedup owner)  │
                                               │ Tables: messages · victims ·          │
                                               │ gateway_uploads · incidents · …       │
                                               └───────────────────────────────────────┘
```

### 2.2 Module map (source of truth)

| Area | Files |
|---|---|
| Entry / app class | `MainActivity.kt`, `AegisApplication.kt` (notification channels) |
| UI screens | `ui/screens/{TerminalScreen,MapScreen,PeersScreen,SosScreen}.kt`, `ui/theme/Theme.kt` |
| Local data | `data/{Models,MessageDao,AppDatabase,MessageRepository,IdentityManager,SosSyncWorker}.kt` |
| Mesh + crypto | `mesh/{NearbyMeshManager,BleMeshService,TacticalCrypto,GeohashUtils,GcsFilter}.kt` |
| Cloud function | `supabase/functions/gateway-upload/{index.ts,deno.json}` (deployed, JWT on) |
| Backend schema | Supabase Postgres `public.*` (see §2.4) |
| CI | `.github/workflows/apk---builder.yml` |

### 2.3 Data model (phone)

- `TacticalMessage` (`@Entity messages`): `id` (UUID PK), `type`
  (`CHANNEL_BROADCAST | DIRECT_MESSAGE | SYSTEM_NOTICE | COMMAND_ECHO | ALERT_CRITICAL`),
  `channel`, `senderHandle/senderId`, `recipientHandle/recipientId`,
  `victimId`, `originDeviceId`, `latitude/longitude`, `text`, `rawCiphertext`,
  `timestamp`, `encryption` (`AES_GCM_256 | RSA_2048_E2EE | PLAINTEXT_SYS`),
  `isOutgoing`, `status` (`QUEUED | SENT | RELAYED | UPLOADED | DELIVERED`),
  `ttl`, `hopCount`, `securityHash`.
- `MessageDao`: reactive `getAllMessages()` Flow, `getPendingSosMessages()`
  (`ALERT_CRITICAL` AND `status != UPLOADED`), `markAsUploaded(ids)`,
  `markAsRelayed(id)`, `deleteAllMessages()`.
- `AppDatabase` v2 (`aegis_database`), destructive migration fallback.

### 2.4 Data model (cloud — Supabase `hohtqhfvoeudftaalyqm`, ap-south-1)

| Table | Purpose | Key columns |
|---|---|---|
| `messages` | SOS reports from gateways | `message_id` PK (uuid), `victim_id` FK, `origin_device_id`, `gateway_device_id` (uuid), `message_type` (SOS/BROADCAST/PRIVATE/RESCUE_DISPATCH), `latitude/longitude`, `text`, `ttl`, `hop_count`, `status` (NEW/READ/ACKNOWLEDGED/DELIVERED), `received_at` |
| `victims` | Deduped victim registry | `victim_id` PK, `device_id` (text), `latest_latitude/longitude`, `status` (ACTIVE/RESCUED/SAFE/UNKNOWN), `first_seen`, `last_seen` |
| `gateway_uploads` | Per-batch upload receipts | `upload_id` PK, `gateway_device_id`, `message_count`, `accepted_count`, `duplicate_count`, `failed_count`, `received_at` |
| `incidents`, `incident_members` | Grouped multi-victim incidents | counters, confidence links |
| `rescue_teams`, `dispatches`, `resources`, `road_blockages` | Response coordination | team status, dispatch states, depot inventory |

### 2.5 Edge function contract (`gateway-upload`, v3, `verify_jwt: true`)

- **Request:** `POST /functions/v1/gateway-upload`
  headers `apikey` + `Authorization: Bearer <anon JWT>` + `X-Aegis-Gateway`;
  body `{ gateway_device_id: UUID, messages: [{ message_id, victim_id?, origin_device_id, type, latitude?, longitude?, text, ttl?, hop_count?, created_at? }] }` (max 200/batch).
- **Dedup pipeline:** in-batch `message_id` collapse → field/UUID validation →
  DB existence check (`SELECT … WHERE message_id IN (…)`) → victim insert-or-touch
  (`first_seen` preserved) → message insert (row-by-row fallback isolates bad rows;
  `23505` race counted as duplicate) → `gateway_uploads` receipt row.
- **Response:** `{ success, received, accepted, duplicates, failed, failed_ids[] }`
  — the phone marks only non-failed IDs `UPLOADED`.

---

## 3. Workflows

### 3.1 SOS end-to-end (primary workflow)
1. User taps SOS category (or types `/sos <text>`) → GPS attached
   (`23.0622°N, 72.6498°E`-style fix).
2. `MessageRepository.sendSos()` builds `ALERT_CRITICAL` (`#emergency`,
   `AES_GCM_256`, `ttl=7`) → Room insert → mesh broadcast (`target ALL`).
3. `triggerSosSync()` enqueues `SosSyncWorker` (requires `CONNECTED`).
4. Worker reads `getPendingSosMessages()`, POSTs batches of ≤50 to
   `gateway-upload` with `X-Aegis-Gateway` + JWT headers.
5. Function validates → dedups → upserts victim → inserts messages → receipt row.
6. Worker marks accepted IDs `UPLOADED`; failures/`failed_ids` stay queued → `Result.retry()`.
7. Rescue side observes `public.messages` (`status=NEW`) / `gateway_uploads`.

### 3.2 Mesh receive + relay (offline workflow)
1. Nearby Connections payload arrives → header check (`AEGIS_P2P_V2`).
2. `processedMessageIds` + `GcsFilter` drop duplicates → decrypt channel payload.
3. `repository.receiveIncomingMessage()` → Room insert → UI updates live via Flow.
4. If `ALERT_CRITICAL`, this node also triggers its own gateway sync (each node
   is a potential uploader — hence server-side dedup).
5. TTL decremented, re-broadcast while `ttl > 0` and peer set non-empty.

### 3.3 Sector lock workflow
`MapScreen` (precision P4–P8 → geohash of map center → 3×3 neighbor chips) →
`LOCK SECTOR` → terminal frequency bound to `#<geohash>` → subsequent messages
tagged to that sector channel (AES-GCM locked).

### 3.4 Boot / permissions workflow
`MainActivity.onCreate` → Room + `MessageRepository` + `NearbyMeshManager`
wiring → runtime permission batch (Bluetooth scan/advertise/connect, Nearby Wi-Fi,
fine/coarse location) → `startMesh()` + GPS updates → Compose nav.

### 3.5 Build & release workflow
Local: `gradlew.bat assembleDebug` (needs `ANDROID_HOME` + `local.properties`
`sdk.dir`) → `app/build/outputs/apk/debug/app-debug.apk` (~18 MB).
CI: push to `main` → GitHub Actions builds + uploads `kotlin-apk` artifact.

---

## 4. Verification cheat-sheet

- **Phone logs:** `adb logcat -s SosSyncWorker` → `Found N pending` →
  `Uploading batch` → `Gateway response (200)` → `Marked N as UPLOADED`.
- **Local DB:** Android Studio App Inspection → `aegis_database` → `messages.status`.
- **Cloud DB:** Table Editor / SQL on `messages` (newest first) +
  `gateway_uploads` receipts; test rows are tagged `[HITMAP-SEED]`.
- **Map ≠ cloud proof:** map markers render from local Room; cloud delivery is
  confirmed only via the tables/receipts above.

## 5. Known limits / next steps

- Download path missing: app uploads SOS but never pulls cloud state back
  (map/rescue view, `NEW → ACKNOWLEDGED` transitions).
- No hex hit-map renderer yet (sectors are rectangular geohash cells).
- `TacticalCrypto` uses a static salt-derived channel key (demo-grade, not per-device E2EE).
- `BleMeshService.sendSos` uses legacy `sos-<ts>-<rand>` IDs (not UUID) — prefer repository path.
