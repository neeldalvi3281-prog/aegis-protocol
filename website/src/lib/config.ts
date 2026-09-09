export const config = {
  // ponytail: plain constants; no config framework for values that rarely change
  h3Resolution: 8,
  mapCenter: { lat: 23.026, lng: 72.581 } as { lat: number; lng: number }, // Shahpur, Ahmedabad
  mapZoom: 14,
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
  geminiModel: "gemini-3.5-flash",
  allocWeights: { capability: 50, capacity: 30, transit: 20 },
} as const;
