"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import { config } from "@/lib/config";

/**
 * Client-only Leaflet host. Creates exactly one map per mount and tears it
 * down on unmount. Pages draw via onReady(map, L) to keep Leaflet out of SSR.
 */
export function LeafletHost({
  onReady,
  className,
}: {
  onReady: (map: import("leaflet").Map, L: typeof import("leaflet")) => void;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onReady);
  cb.current = onReady;

  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let dead = false;
    (async () => {
      const L = await import("leaflet");
      if (dead || !ref.current) return;
      map = L.map(ref.current, { zoomControl: true }).setView(
        [config.mapCenter.lat, config.mapCenter.lng],
        config.mapZoom,
      );
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "© OpenStreetMap contributors",
      }).addTo(map);
      cb.current(map, L);
    })();
    return () => {
      dead = true;
      if (map) map.remove();
    };
  }, []);

  return <div ref={ref} className={className ?? "h-[70vh] w-full rounded border border-ops-line"} />;
}

export function dotIcon(L: typeof import("leaflet"), color: string, label: string) {
  return L.divIcon({
    className: "",
    html: `<div title="${label}" style="background:${color};width:12px;height:12px;border-radius:50%;border:2px solid #0b0f14;box-shadow:0 0 4px ${color}"></div>`,
    iconSize: [12, 12],
  });
}

export function blockIcon(L: typeof import("leaflet"), label: string) {
  return L.divIcon({
    className: "",
    html: `<div title="${label}" style="color:#ef4444;font-weight:900;font-size:16px;line-height:16px;text-shadow:0 0 4px #000">✕</div>`,
    iconSize: [16, 16],
  });
}
