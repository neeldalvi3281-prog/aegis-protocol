export const config = {
  // ponytail: plain constants; no config framework for values that rarely change
  h3Resolution: 8,
  // SSIT (Shree Swaminarayan Institute of Technology), Bhat, Koteshwar, Gandhinagar
  mapCenter: { lat: 23.11517, lng: 72.63004 } as { lat: number; lng: number },
  // 13 (not 14) so the active SOS 6.3 km south-east in Vastral stays on screen at first load
  mapZoom: 13,
  freshness: { liveSec: 120, recentSec: 900 },
  sosLimit: 1500,
  victimLimit: 500,
  pageSize: 50,
  groupTimeWindowHrs: 2,
  blockageProximityM: 60,
  // UUID identifying Command-Centre-originated mesh messages
  commandDeviceId: "00000000-0000-4000-8000-000000000001",
  // PRD three-features tuning (one place, no magic numbers elsewhere)
  clusterRadiusM: 80,
  clusterWindowMin: 15,
  sitrepMessages: 15,
  sitrepCacheMs: 60000,
  // Ordered fallback: the first model that answers wins. gemini-3.5-flash (and 3.6/3.8)
  // return 429/503 "high demand" for this key, so proven-working models lead.
  geminiModels: ["gemini-3.1-flash-lite", "gemini-2.5-flash"],
  allocWeights: { capability: 50, capacity: 30, transit: 20 },
} as const;
