# Aegis Command Centre — context.md

## 1. Identity
- Name: `aegis-command-centre`, version `0.1.0`, private.
- Real-time emergency operations console (Next.js 14 + Supabase + Leaflet).
- Repo root: `G:\web\v2`. Default route `/` redirects to `/heatmap`.
- Title: "Aegis Command Centre". Description: "Real-time emergency operations console for the Aegis mesh network".
- README setup: `npm install`, `cp .env.example .env.local`, `npm run dev`. Build: `npm run build`, `npm start`.

## 2. Stack / toolchain
- Runtime: Node `24.x` (engines field, Vercel setting).
- Frontend: Next.js `14.2.13`, React `18.3.1`, React DOM `18.3.1`.
- Backend: `@supabase/supabase-js@^2.45.0`.
- Map: `leaflet@^1.9.4`, `@types/leaflet@^1.9.12`, `h3-js@^4.1.0`, OSM tiles `https://tile.openstreetmap.org/{z}/{x}/{y}.png`.
- Icons: `lucide-react@^0.441.0`.
- Styling: `tailwindcss@^3.4.12`, `autoprefixer@^10.4.20`, `postcss@^8.4.47`.
- Language: TypeScript `^5.6.2`, strict true, target ES2017, lib dom/dom.iterable/esnext, `jsx: preserve`, `moduleResolution: bundler`, path alias `@/* -> ./src/*`.
- Scripts: `dev: next dev`, `build: next build`, `start: next start`.
- Deploy: Vercel, framework preset Next.js, Node 24.x.
- Config files: `next.config.js` (empty, comment says strict type check stays on), `tailwind.config.ts`, `tsconfig.json`, `postcss.config.js`, `next-env.d.ts`, `.gitignore`, `.vercel/`, `.next/`.

## 3. Tailwind theme (`tailwind.config.ts`, `src/app/globals.css`)
- content: `./src/**/*.{ts,tsx}`.
- colors.ops: bg `#0b0f14`, panel `#111823`, line `#1f2a3a`, text `#dbe4f0`, dim `#8fa0b5`.
- colors.sev: critical `#ef4444`, moderate `#f59e0b`, low `#22c55e`.
- globals.css: tailwind base/components/utilities + body bg/text + `.leaflet-container` bg `#0b0f14` + inherit font.

## 4. Environment (`.env.example`, README Deploy)
- `NEXT_PUBLIC_SUPABASE_URL=https://hohtqhfvoeudftaalyqm.supabase.co`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxx`
- `OPENROUTESERVICE_API_KEY=` server-only, no `NEXT_PUBLIC_` prefix. Absent => honest ROUTING UNAVAILABLE state.
- `GEMINI_API_KEY=` server-only, no `NEXT_PUBLIC_` prefix. Absent => RULES fallback / AI UNAVAILABLE.
- Legacy `NEXT_PUBLIC_GRAPHHOPPER_KEY` commented out, unused since ORS switchover.
- Never commit `.env.local`. Vercel Production vars: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `OPENROUTESERVICE_API_KEY`, `GEMINI_API_KEY`.
- Health checks: `GET /api/route` -> `{ok, configured}`, `GET /api/incident-sitrep` -> `{ok, configured}`, `GET /api/suggest-title` -> `{ok, configured}`. Shell polls first two to show Routing READY/NO KEY and AI GEMINI/RULES.

## 5. File tree
```
src/
  app/
    layout.tsx
    page.tsx                 # redirect / -> /heatmap
    globals.css
    heatmap/page.tsx         # 374 lines
    victims/page.tsx         # 213 lines
    incidents/page.tsx       # 412 lines
    resources/page.tsx       # 225 lines
    routing/page.tsx         # 306 lines
    rescue-signal/page.tsx   # 203 lines
    api/route/route.ts       # ORS proxy
    api/suggest-title/route.ts
    api/incident-sitrep/route.ts
  components/
    providers.tsx            # AegisProvider, 245 lines
    shell.tsx                # sidebar+header, 195 lines
    ui.tsx                   # 81 lines
    leaflet-map.tsx          # 61 lines
    team-manager.tsx         # 170 lines
  lib/
    config.ts                # 21 lines
    geo.ts                   # 318 lines
    freshness.ts             # 23 lines
    queries.ts               # 195 lines
    incidents.ts             # 215 lines
    supabase/client.ts       # 15 lines
    ai/gemini.ts             # 56 lines
    ai/recommend.ts          # 39 lines
    realtime/subscribe.ts    # 54 lines
    routing/ors.ts           # 96 lines
  types/
    database.ts              # 166 lines
openspec/
  config.yaml                # schema: spec-driven, no custom context
  specs/app-shell/spec.md
  specs/data-foundation/spec.md
  specs/incident-management/spec.md
  specs/rescue-routing/spec.md
  specs/rescue-signal/spec.md
  specs/resource-allocation/spec.md
  specs/sos-heatmap/spec.md
  specs/victim-intelligence/spec.md
  changes/archive/2026-09-04-aegis-command-centre/{proposal.md,design.md,tasks.md,specs/...}
```

## 6. Central config (`src/lib/config.ts`)
- `h3Resolution: 8`
- `mapCenter: { lat: 23.026, lng: 72.581 }` Shahpur, Ahmedabad, `mapZoom: 14`
- `freshness: { liveSec: 120, recentSec: 900 }`
- `sosLimit: 1500`, `victimLimit: 500`, `pageSize: 50`
- `groupTimeWindowHrs: 2`, `blockageProximityM: 60`
- `commandDeviceId: 00000000-0000-4000-8000-000000000001` — Command-Centre-originated mesh messages
- `clusterRadiusM: 80`, `clusterWindowMin: 15`, `sitrepMessages: 15`, `sitrepCacheMs: 60000`
- `geminiModel: gemini-3.5-flash`
- `allocWeights: { capability: 50, capacity: 30, transit: 20 }`

## 7. Data model (`src/types/database.ts` — mirror of live Supabase hohtqhfvoeudftaalyqm)
- VictimStatus: ACTIVE | RESCUED | SAFE | UNKNOWN
- MessageType: SOS | BROADCAST | PRIVATE | RESCUE_DISPATCH
- Severity: CRITICAL | MODERATE | LOW
- MessageStatus: NEW | READ | ACKNOWLEDGED | DELIVERED
- IncidentStatus: OPEN | TRIAGED | RESCUE_DISPATCHED | RESCUE_EN_ROUTE | ON_SCENE | RESOLVED
- TeamStatus: AVAILABLE | EN_ROUTE | ON_SITE | BUSY | OFFLINE
- BlockageStatus: BLOCKED | REOPENED
- DispatchStatus: CREATED | QUEUED | SENT_TO_GATEWAY | RELAYED | DELIVERED | DELIVERY_UNCONFIRMED
- ResourceType: AMBULANCE | RESCUE_TEAM | MEDICAL_TEAM | SHELTER
- SuggestionAction: CREATE_NEW | MERGE_EXISTING; SuggestionStatus: PENDING | ACCEPTED | REJECTED | SUPERSEDED
- ConnectionState: LIVE | CONNECTING | RECONNECTING | OFFLINE | STALE
- Freshness: LIVE | RECENT | STALE | UNKNOWN
- `Victim(victim_id, first_seen, last_seen, latest_latitude, latest_longitude, status, created_at, updated_at, incident_id, device_id, hop_count)` — NO severity column.
- `SosMessage(message_id, victim_id, origin_device_id, gateway_device_id, message_type, created_at, latitude, longitude, text, ttl, hop_count, ai_severity, ai_summary, status, received_at, destination_device_id)`
- `Incident(incident_id, title, incident_type, latitude, longitude, radius, victim_count, critical_count, moderate_count, low_count, status, created_at, updated_at)`
- `IncidentMember(incident_id, victim_id, confidence, linked_at)`
- `RescueTeam(team_id, name, latitude, longitude, status, capacity, specialization, assigned_incident_id, vehicle_type, updated_at)`
- `RoadBlockage(blockage_id, road_id, road_name, latitude, longitude, reason, severity, status, created_at)`
- `ResourceRow(resource_id, resource_type, name, quantity, available, deployed, location, status, updated_at)`
- `Dispatch(dispatch_id, incident_id, team_id, status, route JSON, created_at, updated_at, victim_id)`
- `GatewayUpload(upload_id, gateway_device_id, received_at, message_count, accepted_count, duplicate_count, failed_count)`
- `IncidentSuggestion(suggestion_id, action, target_incident_id, suggested_title, suggested_incident_type, confidence_score, justification, victim_ids[], source_message_ids[], status, created_at, reviewed_at, reviewed_by)`
- `VictimView = Victim + { severity: Severity|null, ai_summary: string|null }` derived from latest SOS.

## 8. Supabase client (`src/lib/supabase/client.ts`)
- Singleton `getSupabase()`: `createClient(url, key, { realtime: { params: { eventsPerSecond: 20 } } })`.
- Uses only `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Throws if missing. No service-role key.

## 9. Queries (`src/lib/queries.ts`)
- Fixed selects: `VICTIM_COLS`, `MSG_COLS`.
- `withSeverity(victims, messages)`: latest SOS per victim_id by created_at.
- `getActiveVictims()`: victims status ACTIVE, order last_seen asc, limit victimLimit.
- `getAllVictims()`: order updated_at desc, limit victimLimit.
- `getCriticalVictims()`: getAllVictims + getRecentSosMessages + withSeverity + victimComparator sort.
- `getRecentSosMessages(limit=sosLimit)`: messages type SOS, order created_at desc.
- `getVictimTimeline(victimId)`: messages victim_id=, order created_at asc.
- `getIncidents()`: order updated_at desc, limit 200. `getIncidentDetails(id)`: .single().
- `getIncidentMembers(id)`: members + batched `in(victim_id)` victims fetch, no N+1.
- `getAvailableRescueTeams()`: all rescue_teams order updated_at desc (filtering in geo logic).
- `getResources()`: order resource_type. `getActiveRoadBlockages()`: all + filter BLOCKED. `getAllRoadBlockages()`.
- `getDispatches(incidentId?)`: order created_at desc limit 200, optional eq incident_id.
- `getRescueSignals(victimId?, limit 100)`: type RESCUE_DISPATCH, order created_at desc.
- `getGatewayHealth()`: gateway_uploads order received_at desc limit 20 -> {uploads, activeGateways: distinct gateway_device_id, freshest: uploads[0].received_at}.

## 10. Geo logic (`src/lib/geo.ts`)
- `haversineM(aLat,aLng,bLat,bLng)`, `severityRank = {CRITICAL:0,MODERATE:1,LOW:2}`.
- `aggregateH3(messages, victimIncident: Map<victim_id, incident_id|null>, res=h3Resolution)`: SOS-only with lat/lng, `latLngToCell` + `cellToBoundary`, returns HeatCell{id, polygon, sos, victims Set, critical/moderate/low, oldest/newest, incidentIds Set}.
- `suggestGroups(victims, radiusM=80, windowHrs=groupTimeWindowHrs)`: candidates = unlinked ACTIVE with coords; pairwise haversine <= radiusM and |last_seen delta| <= windowHrs; >=2 => group {victimIds, confidence=max(0.4,1-maxD/(radius*2)), centerLat/Lng}; sorted size desc. Advisory only.
- `rankTeams(teams, lat, lng, need=rescue)`: filter AVAILABLE only; score = (AVAILABLE?0:100)+(assigned?20:0)+(dist==null?50:min(50,distKm))-specHit*5-min(10,capacity/2); lower better; reason string available/distance/spec/capacity/assignment.
- `victimComparator(a,b)`: severity rank -> ACTIVE first -> last_seen asc (longest waiting).
- `severityOfIncident({critical_count, moderate_count})`: CRITICAL if >0 else MODERATE if >0 else null.
- `fleetOverview(teams)`: bucket by vehicle_type/specialization (ambulance / medical / rescue_team); deployed = EN_ROUTE/ON_SITE/BUSY; returns 3 buckets {key,total,available,deployed,offline,units[],freshest}. Source rescue_teams, never static seed.
- Allocator: `CAPABILITY_MAP` BUILDING_COLLAPSE->[heavy rescue,search & rescue,general rescue], FIRE->[fire suppression,fire truck,general rescue], MEDICAL->[medical,ambulance,general rescue], ROAD_ACCIDENT->[heavy rescue,medical,general rescue], FLOOD->[water rescue,general rescue], EARTHQUAKE->[heavy rescue,search & rescue,general rescue], UNKNOWN/UNCLASSIFIED->[general rescue]; `capabilityScore` 1/0.5/0; `capacityRequired(critical)`: >=10=>8, >=6=>6, >=3=>4 else 2; `confidenceLabel`: >=0.9 HIGH, >=0.7 MEDIUM else LOW; `allocate(incident{incident_type,latitude,longitude,critical_count}, teams, etaByTeam?)`: eligible AVAILABLE+unassigned; capability 0-50 + capacity 0-30 + transit 0-20 (transit=20*(1-min(1,dist/10000)), 0 if unknown); fallback best-effort + capacityShortage=true if none meet required.

## 11. Freshness (`src/lib/freshness.ts`)
- `freshnessOf(lastSeen, now=Date.now())`: null/NaN/negative => UNKNOWN; <=liveSec LIVE; <=recentSec RECENT; else STALE.
- `ageLabel()`: `<60s => Ns ago`, `<60m => Nm ago`, `<48h => Nh ago`, else Nd ago; null => unknown.

## 12. Incident writes (`src/lib/incidents.ts` — single membership-write path)
- `createIncident({title, incident_type=UNCLASSIFIED, latitude, longitude, radius=80})` -> incident_id, status OPEN.
- `linkVictim(incidentId, victimId, confidence=0.9)`: upsert incident_members onConflict incident_id,victim_id + victims.incident_id update + syncCounters.
- `unlinkVictim()`: delete member + null victims.incident_id where matches + syncCounters.
- `syncIncidentCounters(incidentId)`: recount victim_count + critical/moderate/low from latest SOS per member (limit 1000).
- `setIncidentStatus(incidentId, status)`.
- `getSuggestions(status=PENDING)`: incident_suggestions order created_at desc limit 50, optional eq status.
- `setSuggestionStatus(id, status, patch)`: sets reviewed_at now.
- `acceptSuggestion(s, opts)`: MERGE only; throws "ACCEPT needs lat/lng — use acceptSuggestionAt" for CREATE_NEW.
- `acceptSuggestionAt(s, {lat,lng}, opts)`: CREATE_NEW; MERGE delegates to acceptSuggestion.
- `previewPurge(incidentId)`: counts victims/messages/members/dispatches (read-only).
- `purgeIncident(incidentId)`: RPC `delete_incident_cascade(p_incident_id)` atomic, returns PurgeCounts.

## 13. Realtime (`src/lib/realtime/subscribe.ts` + `src/components/providers.tsx`)
- 9 tables: messages, victims, incidents, incident_members, incident_suggestions, rescue_teams, dispatches, road_blockages, resources.
- `subscribeTables(sb, onRow, onState)`: channel `aegis:<table>`, postgres_changes event *, CONNECTING -> LIVE when all 9 SUBSCRIBED, CHANNEL_ERROR/TIMED_OUT -> RECONNECTING, CLOSED -> OFFLINE. Returns unsubscribe.
- `AegisProvider`: refresh() parallel fetch victims/sos/signals/incidents/teams/blockages/resources/dispatches/gateway + members limit 2000 + pending suggestions limit 50. Merge helper with ID_KEY map + caps: sos 1500, victims 600, incidents/dispatches 300, signals/blockages 200, others 100. CRITICAL SOS INSERT after mount => alert max 5. Suggestions filtered PENDING, blockages BLOCKED. incident_members/gateway_uploads trigger full refresh. victims memo = withSeverity(victimsBase, sos). Exposes victims/sos/signals/incidents/members/suggestions/teams/blockages/resources/dispatches/uploads/activeGateways/gatewayFreshest/connection/backendError/lastUpdate/alerts/dismissAlert/refresh. Catches missing backend => OFFLINE, never white-screen.

## 14. AI (`src/lib/ai/gemini.ts`, `src/lib/ai/recommend.ts`)
- `geminiText(prompt, maxTokens=2048, jsonMode=false)`: POST `generativelanguage.googleapis.com/v1beta/models/<geminiModel>:generateContent?key=`, 25s abort, temp 0.2, responseMimeType application/json if jsonMode; 400/401/403 => config error, 429 => rate limit. `extractJson()` first {...} slice. `isGeminiConfigured()`.
- `recommend(incident, teams, aiText=null)`: rankTeams[0]; priority VERY HIGH if critical>=5, HIGH if critical>=2 or victims>=5 else MODERATE; resources `Ambulances ×min(3,ceil(critical/2)) · Rescue ×1 (+Medical ×1 if critical>0)`; reason aiText or best-team sentence; source ai/deterministic. Never auto-dispatches.
- `POST /api/suggest-title`: 503 if no Gemini; validates victim_ids>=2 UUID + center lat/lng; caps texts 15x200, nearby 10, source_ids 15; prompt forces CREATE_NEW|MERGE_EXISTING JSON with title<=10 words; validates action/target-in-nearby/title<=120/type/conf 0-1/justification<=500; inserts incident_suggestions, returns row. 400 INVALID_REQUEST, 502 UPSTREAM on AI/store fail.
- `POST /api/incident-sitrep`: 503 if no Gemini; validates incident_id UUID; loads incident counts + member ids + last sitrepMessages SOS; null if none; cache sig `ids:newest:len` TTL sitrepCacheMs; prompt forces exactly 3 declarative sentences (physical, casualty, grounded); returns {sitrep, messageCount, updatedAt}.

## 15. Routing (`src/lib/routing/ors.ts`, `src/app/api/route/route.ts`)
- `POST /api/route {start:{latitude,longitude}, destination:{...}}`: 503 NOT_CONFIGURED if no ORS key; 400 INVALID_REQUEST; loads BLOCKED roads limit 200; input-hash cache (round 1e5 + block sig) TTL 60s max 50; buffers each blockage to 12-vertex polygon radius 30m (AVOID_RADIUS_M) with cos-lat correction; ORS `driving-car/geojson` + avoid_polygons; 20s timeout => 503 UNAVAILABLE; 401/403 => 500 CONFIG; 429 => RATE_LIMIT; 404/no-rout regex => 404 NO_ROUTE; else 502 UPSTREAM; returns {provider:openrouteservice, profile:driving-car, distance_m, duration_s, geometry LineString, bbox, blocked_count, avoided[], calculated_at}.
- Client `calcRoute(from{lat,lng}, to)`: POST /api/route, throws RoutingError(code,message), converts [lng,lat]->[lat,lng], throws NO_ROUTE if empty. Codes: NOT_CONFIGURED|INVALID_REQUEST|NO_ROUTE|RATE_LIMIT|CONFIG|UPSTREAM|UNAVAILABLE.
- `touchesBlockages(points, blockages, tol=blockageProximityM)`: sample every len/200, haversine <= tol.
- `RouteResult{points, distanceM, etaS, avoided, onRouteBlocked, generatedAt, source:openrouteservice, payload}` persisted to dispatches.route (no secrets).

## 16. App shell (`src/app/layout.tsx`, `src/components/shell.tsx`, `src/components/ui.tsx`)
- layout.tsx: html lang en, AegisProvider > Shell > children, metadata title/description.
- Shell nav (single nav system): 01 /heatmap SOS Heat Map (Flame), 02 /victims Victims (Users), 03 /incidents Incidents (TriangleAlert), 04 /resources Resources (Boxes), 05 /routing Routing (RouteIcon), 06 /rescue-signal Rescue Signal (Radio). Sidebar hidden on mobile, header mobile nav row same 6.
- Header: AEGIS COMMAND CENTRE + Backend ONLINE/OFFLINE dot + ConnDot + upd age + Counters Critical(active critical)/Incidents(unresolved)/Teams(available)/Gateways.
- Sidebar SYSTEM STATUS: Backend/Database (backendError?OFFLINE:ONLINE), Realtime (connection), Gateway (age or UNKNOWN), Routing (…/READY/NO KEY via GET /api/route), AI (…/GEMINI/RULES via GET /api/incident-sitrep).
- Banners: critical SOS non-blocking dismissible deep-link OPEN VICTIM (/victims?victim=); backend lost amber + RETRY; realtime non-LIVE dim banner.
- ui.tsx: SeverityBadge red/amber/green/slate, FreshBadge dot+freshness+age, ConnDot, Empty, Degraded amber+retry, shortId #XXXX, VictimLink, IncidentLink.

## 17. Map host (`src/components/leaflet-map.tsx`)
- `LeafletHost({onReady, className})`: client-only, dynamic import leaflet, one map per mount setView mapCenter/zoom, OSM tileLayer maxZoom 19, cb onReady(map,L), map.remove on unmount. Default class h-[70vh] w-full rounded border.
- `dotIcon(color,label)`, `blockIcon(label)` divIcons.

## 18. Pages
- `/heatmap` (HeatmapInner + Suspense): filters severity set default all 3, time 1h/6h/24h/all default 24h, victim/incident/team status default ALL, victim-id search 300ms debounce, toggles heat/victims/blocked default true; filteredSos by time+severity+id; visibleVictims by status/severity/id/bounds slice 500; cells = aggregateH3(filteredSos, victim->incident map); deep-links ?victim= ?incident= (setView 16 for victim); draw: moveend bounds, layerGroup redraw on data/filter change: H3 polygons (red if critical>0 else amber if moderate>0 else green, 0.45/0.3 opacity) click=>CellPanel, victim circleMarkers (8px critical else 5px) click=>VictimPanel, incident dashed circles + INC badges click=>IncidentPanel, team ambulance emoji, blocked X. Left FILTERS + counts (SOS/unique victims/H3 cells/incidents). Right CellPanel (sos/victims/C/M/L/incidents/oldest HH:MM/newest/priority VERY HIGH if critical>=3 or sos>=10 else HIGH if critical>=1 or sos>=5 else MODERATE + up to 8 victims + 4 incidents)/VictimPanel/IncidentPanel or Empty.
- `/victims`: sorted victimComparator + status/severity filters + pagination pageSize 50; sel = ?victim= or first row; timeline via getVictimTimeline on sel change; actions: ACK (latest NEW -> ACKNOWLEDGED), status flip (victims table only), linkVictim select (confidence 1.0), links VIEW ON MAP/OPEN INCIDENT/SEND RESCUE SIGNAL/DISPATCH RESCUE; detail grid status/freshness/location/first/last/device/hops/incident/AI severity + ai_summary quote; timeline list type/severity/status/hops/text/summary; related dispatches victim_id match + signals.
- `/incidents`: sel = ?incident= or incidents[0]; selMembers/selVictims/selTeams/selDispatches memos; nearBlocked top 3 by haversine; suggestions2 = suggestGroups(victims, clusterRadiusM, clusterWindowMin/60) minus dismissed; SITREP fetch POST /api/incident-sitrep per sel change (loading/error/text+count+updatedAt); run() wrapper busy/notice/refresh; openConfirm previewPurge -> confirmPurge purgeIncident RPC; acceptSuggestion deterministic create+link; analyzeGroup POST /api/suggest-title with victim_ids/texts<=15/center/nearby<=10/source_ids -> refresh; acceptAi (mean lat/lng of victims or sel or mapCenter) / rejectAi; UI: AI suggestion queue sky (title+confidence+MERGE/NEW+justification+victims+edit title/type+ACCEPT/REJECT), deterministic queue amber (newTitle input + count/confidence+ACCEPT->CREATE/AI TITLE/REJECT), incident list (title/status/counts/updated/HH:MM + DELETE), confirm DELETE FOREVER box with counts, detail (type/status/center/radius/counts/age, SITREP advisory box, lifecycle buttons, members+UNLINK, assigned teams, dispatches, nearest blocked, links ROUTE/RESOURCES/SIGNAL).
- `/resources`: sel incident default ?incident= or first unresolved; alloc = allocate(sel,teams) memo; fleet = fleetOverview memo; shelter = resources find SHELTER; elapsed min since created; ambulance shortage required min(3,ceil(critical/2)) vs available; ETA effect POST /api/route for best team only (idle/loading/unavailable, min/km); approve(teamId): re-read team status+assignment, throw stale if not AVAILABLE/unassigned, insert dispatch CREATED, guarded update team EN_ROUTE+assigned, incident RESCUE_DISPATCHED, verdict approved; UI: fleet 4 cards (3 LIVE buckets + STATIC shelter or Empty), INCIDENT DEMAND select + victims/dispatches/assigned/elapsed + shortage warnings, RECOMMENDED RESPONSE ADVISORY (best name/spec/score, ETA/distance, WHY reasons + 50/30/20 breakdown or NO AVAILABLE shortage, team override select, APPROVE & DISPATCH/REJECT, ranking top 6) + TeamManager.
- `/routing`: state incidentId (?incident=)/teamId/route/previous/routingState idle|loading|ok|no-route|unavailable|rate-limit|config/routeError/invalidated/calcSig/blockSig; draw map click sets draft blockage; blockSig = sorted blockage_id+status; invalidated when blockSig != calcSig; redraw blocked X + incident circle/badge + team ambulance + previous grey dashed + current green + fitBounds; calculate() calcRoute + avoided=blocked + previous save; persistDispatch(withRoute): insert dispatch + team EN_ROUTE + incident RESCUE_DISPATCHED; saveBlockage (road_id slug, reason default Operator reported) / reopen (REOPENED); UI ROUTE INPUTS selects + CALCULATE/RECALCULATE, ROUTE panel per state (ok shows distance km/ETA min/avoided/generated + previous INVALID/SUPERSEDED comparison + APPROVE & CREATE DISPATCH; unavailable/config/rate-limit shows MANUAL DISPATCH NO ROUTE; no-route MANUAL DISPATCH), ROAD BLOCKAGES list + draft form.
- `/rescue-signal`: mode victim|incident (default incident if ?incident=), victimId (?victim=), incidentId, scope TARGETED|BROADCAST, text default TEMPLATES[0], priority HIGH, eta 12; TEMPLATES x4; transportOf DELIVERED->DELIVERED, ACKNOWLEDGED->RELAYED, READ->SENT TO GATEWAY else QUEUED; latestByVictim from sos newest-first; broadcastVictims = incident members if BROADCAST; send(): body text+ETA+priority, targets [victimId] or broadcast list, skip no-latest (no known gateway, never fake), insert messages message_id randomUUID origin commandDeviceId gateway latest.gateway destination latest.origin type RESCUE_DISPATCH lat/lng victim-or-latest ttl 20 hops 0 status NEW; notice sent/skipped; shown filtered max 50; related dispatches by incidentId. Path: Command Centre -> Supabase -> gateway pull -> mesh -> victim. Browser never contacts mesh.
- `TeamManager`: map click coords + lat/lng text, fields name required/vehicle select/specialization/capacity/status; insert rescue_teams (capacity max(1,floor)); flipStatus (AVAILABLE clears assigned_incident_id); roster sorted STATUS_RANK AVAILABLE0 EN_ROUTE1 ON_SITE2 BUSY3 OFFLINE4 + name; draws circleMarkers green AVAILABLE else amber + draft pin.

## 19. Invariants
- Severity derives from latest SOS, never stored on victims.
- Incident counters recomputed from membership + severities.
- AI outputs advisory only, require human ACCEPT/APPROVE. No auto-create/auto-dispatch/auto-merge anywhere.
- Routing never invents geometry/distance/ETA; explicit NOT_CONFIGURED/NO_ROUTE/RATE_LIMIT/CONFIG/UNAVAILABLE states with manual dispatch fallback.
- Rescue signals never fake delivery; skip if no known gateway path; DELIVERY UNCONFIRMED unless DELIVERED.
- Realtime caps prevent DOM blowup; viewport culling on heatmap.
- Server-only keys never in bundle; client uses publishable key only.
- Victims never merged/deleted by linking; purge only via atomic RPC with preview confirm.

## 20. Openspec / git
- Openspec 8 specs + archive 2026-09-04 proposal/design/tasks.
- Git log: `38dd2eb Degrade gracefully when backend env is missing; ignore .vercel`, `d7428c4 Initial commit: Aegis command centre`.
