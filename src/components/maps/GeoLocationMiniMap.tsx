import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Copy,
  Check,
  ExternalLink,
  Plus,
  Minus,
  Crosshair,
  MapPin
} from 'lucide-react';
import {
  buildGoogleMapsCoordinateUrl,
  formatCoordinates,
  isValidCoordinatePair
} from '../../services/mapsService.ts';
import { GeotagStatus } from '../../types/index.ts';

export interface GeoLocationMiniMapProps {
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  geotagStatus?: GeotagStatus;
  label?: string;
  markerVariant?: 'house' | 'fat' | 'photo';
  heightClass?: string;
  compact?: boolean;
  showActions?: boolean;
  interactive?: boolean;
}

export const GeoLocationMiniMap: React.FC<GeoLocationMiniMapProps> = ({
  latitude,
  longitude,
  accuracyMeters,
  geotagStatus,
  label,
  markerVariant = 'photo',
  heightClass = 'h-36',
  compact = false,
  showActions = true,
  interactive = true
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const [copied, setCopied] = useState(false);
  const [tileWarning, setTileWarning] = useState(false);

  const isValid = isValidCoordinatePair(latitude, longitude);
  const latNum = isValid ? Number(latitude) : 0;
  const lngNum = isValid ? Number(longitude) : 0;

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || !isValid) return;

    // Clean up previous instance cleanly before re-initializing
    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
    }

    const map = L.map(container, {
      center: [latNum, lngNum],
      zoom: compact ? 16 : 17,
      zoomControl: false,
      attributionControl: false,
      dragging: interactive,
      scrollWheelZoom: false,
      doubleClickZoom: interactive,
      touchZoom: interactive
    });

    const tileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      crossOrigin: true
    });

    tileLayer.on('tileerror', () => {
      setTileWarning(true);
    });
    tileLayer.on('tileload', () => {
      setTileWarning(false);
    });
    tileLayer.addTo(map);

    const pinColor =
      markerVariant === 'house'
        ? '#059669'
        : markerVariant === 'fat'
        ? '#D97706'
        : '#58149C';

    const markerIcon = L.divIcon({
      className: 'morajaws-custom-map-pin',
      html: `<div style="width:28px;height:28px;border-radius:9999px;background:${pinColor};border:3px solid #ffffff;box-shadow:0 4px 10px rgba(11,18,34,0.45);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:11px;">●</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    });

    const marker = L.marker([latNum, lngNum], { icon: markerIcon }).addTo(map);
    if (label) {
      marker.bindTooltip(label, { direction: 'top', offset: [0, -14] });
    }

    if (typeof accuracyMeters === 'number' && accuracyMeters > 0 && accuracyMeters <= 2500) {
      L.circle([latNum, lngNum], {
        radius: accuracyMeters,
        color: pinColor,
        fillColor: pinColor,
        fillOpacity: 0.14,
        weight: 1.5,
        dashArray: '4 4'
      }).addTo(map);
    }

    mapInstanceRef.current = map;

    let rafId: number | null = null;
    const scheduleInvalidate = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        try {
          map.invalidateSize({ animate: false });
        } catch {}
      });
    };
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleInvalidate) : null;
    resizeObserver?.observe(container);
    window.addEventListener('orientationchange', scheduleInvalidate);
    scheduleInvalidate();

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('orientationchange', scheduleInvalidate);
      try {
        map.remove();
      } catch {}
      mapInstanceRef.current = null;
    };
  }, [isValid, latNum, lngNum, accuracyMeters, markerVariant, compact, interactive, label]);

  const handleZoomIn = (e: React.MouseEvent) => {
    e.stopPropagation();
    mapInstanceRef.current?.zoomIn();
  };

  const handleZoomOut = (e: React.MouseEvent) => {
    e.stopPropagation();
    mapInstanceRef.current?.zoomOut();
  };

  const handleRecenter = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!mapInstanceRef.current || !isValid) return;
    mapInstanceRef.current.setView([latNum, lngNum], compact ? 16 : 17, { animate: true });
  };

  const handleCopyCoords = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isValid) return;
    const text = formatCoordinates(latNum, lngNum);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  if (!isValid) {
    return (
      <div className="mj-tactile-well border border-dashed border-[#CBD5E1] dark:border-[#4B386B] p-3 flex items-center gap-2.5 text-[11px] text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
        <MapPin className="w-4 h-4 shrink-0 text-[var(--theme-primary)] dark:text-[#D8B4FE]" />
        <span>Koordinat GPS belum tersedia untuk peta lokasi ini.</span>
      </div>
    );
  }

  const googleMapsUrl = buildGoogleMapsCoordinateUrl(latNum, lngNum);
  const isWeak = geotagStatus === 'weak' || (typeof accuracyMeters === 'number' && accuracyMeters > 50);

  return (
    <div className="card-3d-lavender rounded-xl overflow-hidden">
      {/* Interactive Leaflet Map Viewport (bounded z-index so it never overlays modals) */}
      <div className={`relative w-full ${heightClass} bg-[var(--theme-bg-secondary)] dark:bg-[#160D29] isolate z-0`}>
        <div ref={mapContainerRef} className="w-full h-full z-0" />

        {tileWarning && (
          <div className="absolute inset-x-2 top-14 z-[450] px-2 py-1 rounded-md bg-white/95 dark:bg-[#160D29]/90 text-[var(--theme-text-primary)] dark:text-white border border-[var(--theme-border)] dark:border-transparent text-[10px] font-mono text-center pointer-events-none">
            Pin aktif di {formatCoordinates(latNum, lngNum)} (Layer peta offline)
          </div>
        )}

        {/* Map Zoom & Center Controls (horizontal 44x44px targets so compact h-28/h-36 viewports never clip) */}
        <div className="absolute top-2 right-2 z-[450] flex flex-row items-center gap-1.5">
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Zoom In"
            title="Zoom In"
            className="btn-3d-icon w-11 h-11 min-w-[44px] min-h-[44px] rounded-lg border-[#7135B5]/70 dark:border-[#A380FE]/70 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Zoom Out"
            title="Zoom Out"
            className="btn-3d-icon w-11 h-11 min-w-[44px] min-h-[44px] rounded-lg border-[#7135B5]/70 dark:border-[#A380FE]/70 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
          >
            <Minus className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleRecenter}
            aria-label="Pusatkan Pin"
            title="Pusatkan Pin"
            className="btn-3d-icon w-11 h-11 min-w-[44px] min-h-[44px] rounded-lg border-[#7135B5]/70 dark:border-[#A380FE]/70 !text-[var(--theme-primary-deep)] dark:!text-[#DAB9FF] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
          >
            <Crosshair className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Accuracy Indicator */}
        {typeof accuracyMeters === 'number' && (
          <span
            className={`absolute bottom-2 left-2 z-[450] px-2.5 py-1 rounded-md font-mono text-[11px] font-bold shadow-xs border backdrop-blur-xs tabular-nums ${
              isWeak
                ? 'bg-amber-50/95 text-amber-800 border-amber-300 dark:bg-amber-950/90 dark:text-amber-200 dark:border-amber-500/40'
                : 'bg-white/95 text-emerald-700 border-emerald-300 dark:bg-[#160D29]/90 dark:text-emerald-300 dark:border-emerald-500/40'
            }`}
          >
            GPS ±{Math.round(accuracyMeters)}m
          </span>
        )}
      </div>

      {/* Coordinate & Google Maps Action Bar */}
      {showActions && (
        <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 bg-[var(--theme-bg)] dark:bg-[#1E1238] border-t border-[var(--theme-border)] dark:border-[#35105E] text-xs">
          <div className="min-w-0 flex items-center gap-1.5 font-mono text-[var(--theme-text-primary)] dark:text-[#E8DDFF] truncate">
            <MapPin className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0" aria-hidden="true" />
            <span className="truncate font-semibold tabular-nums">{formatCoordinates(latNum, lngNum)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyCoords}
              aria-label={copied ? 'Koordinat disalin' : 'Salin koordinat'}
              className="btn-3d-lilac min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-lg font-semibold text-xs inline-flex items-center justify-center gap-1.5 border-[#7135B5]/70 dark:border-[#A380FE]/70 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
              title="Salin Koordinat"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300 shrink-0" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{copied ? 'Disalin' : 'Salin'}</span>
            </button>
            {googleMapsUrl && (
              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Buka koordinat di Google Maps"
                onClick={e => e.stopPropagation()}
                className="btn-3d-primary min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-lg font-bold text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#58149C] dark:focus-visible:outline-[#DAB9FF]"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Google Maps</span>
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
