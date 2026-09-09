<div align="center">

# 🛰️ AEGIS PROTOCOL

### Offline-First Disaster Response Ecosystem

**Mesh-networked emergency messaging for Android** &nbsp;+&nbsp; **A real-time command centre for rescue coordination**

*When infrastructure fails, communication and coordination should not.*

[![Platform](https://img.shields.io/badge/app-Android-3DDC84?logo=android&logoColor=white)](#-1-the-android-app)
[![Web](https://img.shields.io/badge/web-Next.js%2014-000000?logo=next.js&logoColor=white)](#-2-the-command-centre-website)
[![Backend](https://img.shields.io/badge/backend-Supabase-3ECF8E?logo=supabase&logoColor=white)](#-4-backend--data-layer)
[![Language](https://img.shields.io/badge/Kotlin-1.9.22-7F52FF?logo=kotlin&logoColor=white)](#-1-the-android-app)
[![Language](https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript&logoColor=white)](#-2-the-command-centre-website)
[![License](https://img.shields.io/badge/status-hackathon%20MVP-orange)](#-known-limitations--roadmap)

</div>

---

## 📖 Table of Contents

1. [What This Project Is](#-what-this-project-is)
2. [The Two Halves — App & Website, Explicitly](#-the-two-halves--app--website-explicitly)
3. [End-to-End Workflow](#-end-to-end-workflow)
4. [The Android App — Architecture](#-1-the-android-app)
5. [The Command Centre Website — Architecture](#-2-the-command-centre-website)
6. [Backend & Data Layer](#-4-backend--data-layer)
7. [Repository Layout](#-repository-layout)
8. [Getting Started](#-getting-started)
9. [Security Notes](#-security-notes)
10. [Known Limitations & Roadmap](#-known-limitations--roadmap)

---

## 🎯 What This Project Is

**Aegis Protocol** is a two-part disaster-response system built for the moment cellular networks go down:

| | |
|---|---|
| 📱 **The App** | An Android application that lets a victim send an SOS **with zero internet connection**, relays it phone-to-phone across a local mesh, and syncs it to the cloud the moment *any* device in the chain regains signal. |
| 🖥️ **The Website** | A live web console — the **Aegis Command Centre** — that rescue operators use to see every incoming SOS on a map, group related reports into incidents, route rescue vehicles around blocked roads, and send status updates back to victims. |

Neither half is optional — the app solves **communication**, the website solves **coordination**. Together they form one pipeline: *phone → mesh → cloud → operator → rescue → phone.*

---

## 🧩 The Two Halves — App & Website, Explicitly

> This project ships as **two separate codebases** that talk to each other only through Supabase. There is no shared runtime.

### 📱 App — `Chhakka-giri` (package `com.aegis.mobile`)
A native **Android** app (Kotlin + Jetpack Compose). Runs entirely offline. Its only outbound network call is a single HTTPS POST to one Supabase Edge Function when a gateway device regains internet.

### 🖥️ Website — `chhinara` — *"Aegis Command Centre"*
A **Next.js 14** web app (React 18 + TypeScript + Tailwind). Runs in the browser, reads/writes Supabase directly via the JS client, and subscribes to Supabase Realtime for live updates. This is the operator-facing side — it never talks to the Android app directly, only through the shared database.

Both halves are independently deployable: the app ships as an APK, the website deploys to Vercel (or any Node host).

---

## 🔄 End-to-End Workflow

This is the full journey of a single SOS, from a victim's thumb to a rescue team's arrival:

```text
 ┌────────────────────┐
 │   VICTIM (Android)  │  Creates SOS — text + GPS — entirely offline
 │   Room DB write      │  Stable message_id assigned; status = QUEUED
 └──────────┬──────────┘
            │ Nearby / BLE mesh (peer-to-peer, no internet)
            ▼
 ┌────────────────────┐
 │ INTERMEDIATE PHONES │  Forward the message; TTL decrements each hop;
 │   (Mesh Relay)       │  GCS filter drops already-seen packets
 └──────────┬──────────┘
            │
            ▼
 ┌────────────────────┐
 │   GATEWAY PHONE      │  Any device with mesh + internet becomes an uplink
 │   WorkManager sync    │  Batches queued SOS messages (≤ ~50–200 per call)
 └──────────┬──────────┘
            │ HTTPS POST (OkHttp)
            ▼
 ┌────────────────────┐
 │ SUPABASE EDGE FN     │  gateway-upload (Deno) — validates, dedupes by
 │ "gateway-upload"      │  message_id, upserts victim, inserts message
 └──────────┬──────────┘
            │
            ▼
 ┌────────────────────┐
 │     POSTGRESQL       │  victims · messages · incidents · rescue_teams ·
 │  (Supabase database)  │  road_blockages · resources · dispatches
 └──────────┬──────────┘
            │ Supabase Realtime (live subscription)
            ▼
 ┌────────────────────┐
 │  COMMAND CENTRE WEB  │  SOS appears on the heat map instantly.
 │     (Next.js)         │  Operator triages, links incidents, allocates
 │                       │  resources, reroutes vehicles around blockages.
 └──────────┬──────────┘
            │ Rescue Signal (status update written back to `messages`)
            ▼
 ┌────────────────────┐
 │ GATEWAY → MESH        │  Update flows back through the same relay path
 │ → VICTIM DEVICE        │  "Rescue Team dispatched. ETA 12 min."
 └────────────────────┘
```

**The rule that holds the whole system together:** a message is never silently lost. It is either delivered, or it sits queued on-device with a stable ID, waiting for the next retry. Nothing is ever double-counted either — `message_id` dedup on the backend guarantees that.

---

## 📱 1. The Android App

**Module:** `Chhakka-giri/app` · **Package:** `com.aegis.mobile` · **App ID:** `com.citchat.chhakka`
**Stack:** Kotlin 1.9.22 · Jetpack Compose + Material3 · Room 2.6.1 · WorkManager · OkHttp · Nearby Connections (P2P mesh) · minSdk 26 / target 34

### Layered Architecture

```text
┌───────────────────────────────────────────────────────────┐
│                     UI  (Jetpack Compose)                  │
│   TerminalScreen · MapScreen · PeersScreen · SosScreen ·    │
│                     GuideScreen  +  Theme                  │
└───────────────────────────┬─────────────────────────────────┘
                             │ StateFlow
┌───────────────────────────▼─────────────────────────────────┐
│              MessageRepository  +  IdentityManager           │
│  ┌─────────────────────┐  ┌───────────────────────────────┐ │
│  │   Room (local DB)     │  │  Mesh (Nearby Connections)     │ │
│  │  AppDatabase           │  │  NearbyMeshManager              │ │
│  │  MessageDao            │  │  BleMeshService (foreground)    │ │
│  │  Models.kt              │  │  TacticalCrypto (AES-GCM-256)   │ │
│  └─────────────────────┘  │  GeohashUtils · GcsFilter        │ │
│                             └───────────────────────────────┘ │
│  ┌─────────────────────────────────────────────────────────┐ │
│  │  Sync: SosSyncWorker (WorkManager, CONNECTED constraint)   │ │
│  │        → POST gateway-upload → Supabase                    │ │
│  └─────────────────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────┘
┌───────────────────────────────────────────────────────────────┐
│         AI Layer (pure Kotlin — zero Android dependencies)     │
│   IntentClassifier · KeywordIntentClassifier · EmergencyIntent │
│   MedicalProtocolRepository · ProtocolBundle · GuideTts         │
└───────────────────────────────────────────────────────────────┘
```

### Core Behaviors

| Capability | Detail |
|---|---|
| **Offline SOS** | Category (Medical / Flood / Evac / Collapse / Fire / custom) + GPS, saved to Room *before* any network call |
| **Stable Identity** | Every message gets a UUID `message_id` that survives storage, relay, and retry — the backend's only dedup key |
| **Mesh Relay** | Devices advertise/discover as `callsign|nodeId`; TTL (default 7) decrements per hop; `GcsFilter` drops duplicates already relayed |
| **Terminal Commands** | `/help /sos /join /msg /nick /geohash /peers /sync /clear /zeroize` across channels `#general #emergency #logistics #sector-9 #team-alpha` |
| **Crypto** | Per-channel AES-GCM-256 key (`TacticalCrypto`) — demo-grade, not per-device E2EE (see [Known Limitations](#-known-limitations--roadmap)) |
| **Sync Reliability** | `SosSyncWorker` retries automatically on connectivity change; batch upload; only IDs the backend *accepts* are marked `UPLOADED` |
| **Map** | OSMDroid radar rings at 100m / 500m / 1km / 2.5km / 5km, geohash grid P4–P8, `LOCK SECTOR` binds the terminal to a geohash channel |
| **Identity** | `IdentityManager` mints a stable `deviceId` / `victimId` / `@callsign`, persisted in `aegis_identity_prefs` |

---

## 🖥️ 2. The Command Centre Website

**Module:** `chhinara` — *Aegis Command Centre* · **Stack:** Next.js 14 (App Router) · React 18 · TypeScript · Tailwind CSS · Leaflet.js · `h3-js` · Supabase JS client

### Layered Architecture

```text
┌────────────────────────────────────────────────────────────────┐
│                        Pages  (App Router)                      │
│  /heatmap  /victims  /incidents  /resources  /routing            │
│  /rescue-signal                                                  │
│  Shell.tsx — nav, connection status, live alert banner            │
└──────────────────────────────┬───────────────────────────────────┘
                                │
┌──────────────────────────────▼───────────────────────────────────┐
│                      Shared Client Logic (src/lib)                │
│  queries.ts · incidents.ts · geo.ts · freshness.ts                │
│  realtime/subscribe.ts  →  Supabase Realtime channel subscriptions │
│  ai/recommend.ts  →  deterministic resource-allocation core        │
│  ai/gemini.ts     →  Gemini wrapper for titles + SITREP text        │
│  routing/ors.ts   →  OpenRouteService client                        │
└──────────────────────────────┬───────────────────────────────────┘
                                │
┌──────────────────────────────▼───────────────────────────────────┐
│                    Server-only API Routes (src/app/api)           │
│  /api/route            → road-blockage-aware rerouting (ORS)       │
│  /api/suggest-title     → Gemini: names a cluster of linked victims  │
│  /api/incident-sitrep   → Gemini: generates a situation report       │
│  /api/notify-hospital   → Nodemailer: emails a hospital/dispatch      │
└────────────────────────────────────────────────────────────────────┘
```

### The Six Console Pages

| # | Page | What It Does |
|---|---|---|
| 01 | **SOS Heat Map** | `h3-js` clusters SOS by severity (`ai_severity` from the messages table) at resolution 8; Leaflet renders the live map centered on the incident zone |
| 02 | **Victims** | Independent record per victim — status (`ACTIVE / RESCUED / SAFE / UNKNOWN`), first/last seen, hop count, linked incident |
| 03 | **Incidents** | Groups victims within `clusterRadiusM` (80m) and a 15-minute window into a candidate incident, **without ever deleting or merging individual victim records**; Gemini can suggest a title and generate a SITREP, both optional and cached |
| 04 | **Resources** | Ambulances, rescue teams, medical teams, shelters — availability tracked per incident |
| 05 | **Routing** | Calls `/api/route`, which buffers every active `road_blockages` row into a small avoidance polygon and asks OpenRouteService for a safe path; if the ORS key is missing, the UI reports **"ROUTING UNAVAILABLE"** — it never fabricates a route |
| 06 | **Rescue Signal** | Operator writes a `RESCUE_DISPATCH` message back into the `messages` table; it rides the same mesh path back to the victim's device; delivery is tracked through explicit states, never assumed |

### AI, Honestly

The resource-allocation engine in `lib/ai/recommend.ts` is **deterministic by default** — it ranks rescue teams by distance/capability/capacity and computes ambulance counts from the critical-victim count with plain arithmetic. Gemini (`gemini-3.5-flash`) is only layered on top to generate *wording* (a cluster title, a SITREP paragraph) — the priority score and team ranking never depend on it, and every AI route reports `configured: false` and degrades gracefully if `GEMINI_API_KEY` isn't set. This matches the project's own principle: **AI is advisory, a human always approves.**

> **Note on routing:** the live code uses **OpenRouteService (ORS)**, not GraphHopper — GraphHopper was an earlier plan and is now dead code (`NEXT_PUBLIC_GRAPHHOPPER_KEY` is present in `.env.example` only as an unused legacy comment).

---

## 🗄️ 4. Backend & Data Layer

Both the app and the website talk to the **same Supabase project** (`hohtqhfvoeudftaalyqm`, region `ap-south-1`, Postgres 17.6) — but neither talks to the database directly with elevated privileges.

```text
Android App  ──HTTPS──▶  Supabase Edge Function (gateway-upload, Deno)  ──▶  PostgreSQL
Command Centre Web  ──Supabase JS client (publishable key)──▶  PostgreSQL  ──Realtime──▶  Web
```

### Core Tables

| Table | Purpose |
|---|---|
| `messages` | Every SOS / broadcast / private / rescue-dispatch message; carries `ai_severity`, `ai_summary`, `status`, `hop_count`, `ttl` |
| `victims` | One row per victim; `status`, `latest_lat/lon`, `first_seen`/`last_seen`, `incident_id` |
| `incidents` / `incident_members` | Groups of related victims, with per-severity counters kept in sync on every membership write |
| `rescue_teams` | Team location, status, capacity, specialization |
| `road_blockages` | Active blockages consumed by the routing engine |
| `resources` | Ambulances, medical teams, shelters |
| `dispatches` | Vehicle dispatch lifecycle |
| `gateway_uploads` | A receipt row per batch upload — `received / accepted / duplicates / failed` |

### `gateway-upload` Edge Function (Deno)

- **In:** `{ gateway_device_id, messages: [{ message_id, victim_id?, origin_device_id, type, latitude?, longitude?, text, ttl?, hop_count?, created_at? }] }` (max 200/batch)
- **Pipeline:** collapse duplicate IDs within the batch → validate UUIDs/fields → check which `message_id`s already exist → insert-or-touch each victim (`first_seen` preserved) → bulk-insert messages (row-by-row fallback on conflict, `23505` = duplicate) → write a `gateway_uploads` receipt
- **Out:** `{ success, received, accepted, duplicates, failed, failed_ids[] }`
- **Security:** the service-role key lives server-side only, inside the Edge Function — it is never embedded in the APK or the browser bundle. The app authenticates with a legacy anon JWT; the website uses a `sb_publishable_` key. Row-Level Security is on.

---

## 📂 Repository Layout

```text
Chhakka-giri/                    ← the Android app
├── app/src/main/java/com/aegis/mobile/
│   ├── ui/screens/               Terminal, Map, Peers, Sos, Guide
│   ├── data/                     Room DB, DAOs, Repository, WorkManager sync
│   ├── mesh/                     Nearby Connections, BLE service, crypto, geohash
│   └── ai/                       Pure-Kotlin intent classification & medical protocols
├── supabase/functions/gateway-upload/   Deno Edge Function
└── APP_DOCUMENTATION.md

chhinara/                          ← the Command Centre website
├── src/app/
│   ├── heatmap/ victims/ incidents/ resources/ routing/ rescue-signal/
│   └── api/                       route · suggest-title · incident-sitrep · notify-hospital
├── src/components/                 shell.tsx, leaflet-map.tsx, team-manager.tsx, ui.tsx
├── src/lib/                        queries, incidents, geo, ai/, routing/, realtime/, supabase/
└── src/types/database.ts           Hand-written mirror of the live Postgres schema
```

---

## 🚀 Getting Started

### Website (`chhinara/`)

```bash
npm install
cp .env.example .env.local     # fill in Supabase + (optional) ORS / Gemini / SMTP keys
npm run dev                    # http://localhost:3000
```

Required env vars: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
Optional (feature degrades honestly if absent): `OPENROUTESERVICE_API_KEY`, `GEMINI_API_KEY`, `EMAIL_USER` / `EMAIL_PASS`.

### Android App (`Chhakka-giri/`)

```bash
# requires ANDROID_HOME + local.properties: sdk.dir=...
./gradlew.bat assembleDebug
# → app/build/outputs/apk/debug/app-debug.apk
```
CI: `.github/workflows/apk---builder.yml` builds the debug APK on every push to `main`/`master` (Temurin JDK 17).

---

## 🔐 Security Notes

- **No secrets in the client.** The Supabase service-role key never leaves the Edge Function; the app and website only ever hold publishable/anon keys.
- **Server-only AI & routing keys.** `GEMINI_API_KEY` and `OPENROUTESERVICE_API_KEY` are read only inside Next.js API routes — never prefixed with `NEXT_PUBLIC_`, never shipped to the browser.
- **Untrusted client input.** Coordinates and metadata from the app are treated as untrusted and validated server-side before insertion.
- **Message integrity.** Stable IDs + dedup + explicit status states + TTL/hop limits keep the relay layer honest.

---

## 🧭 Known Limitations & Roadmap

Being direct about what's *not* done yet:

- ❌ **No download path.** The app only uploads. A `gateway-pull` endpoint for `RESCUE_DISPATCH` messages is designed but not deployed — the Rescue Signal feature currently relies on the *next* mesh sync cycle rather than an active pull.
- ❌ **Demo-grade crypto.** `TacticalCrypto` derives its key from a static per-channel salt, not per-device end-to-end encryption.
- ❌ **Rectangular sectors, not real hexes.** The map uses geohash cells, not a true H3 hex-grid renderer (the website's clustering *does* use real H3, the app's map does not — the two aren't yet using the same spatial system).
- ⚠️ **Untested at real scale.** The physical 3-device mesh + gateway + reverse-sync field test described in the project's own `openspec` task list has not been run outside a single room.
- 🔜 **Planned:** production Gemini-based severity classification directly on incoming SOS text (today it's applied after the fact, and only the wording layer is Gemini-backed); Wear OS companion for hands-free SOS.

---

<div align="center">

**Aegis Protocol** — one Android app to keep communication alive when the network dies, one web console to turn that signal into a rescue.

</div>
