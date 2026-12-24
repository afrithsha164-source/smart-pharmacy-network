import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  Phone,
  Plus,
  Minus,
  RotateCcw,
  Store,
  LocateFixed,
  Navigation,
  Clock,
  Radar,
  Star,
  ExternalLink,
  Crosshair,
} from "lucide-react";

function offsetLatByKm(lat, km) {
  return lat + km / 111.32;
}

function approxDistanceKm(a, b) {
  const dLat = (b.lat - a.lat) * 111.32;
  const dLng = (b.lng - a.lng) * 111.32 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dLat, dLng);
}

function estimateTravelLabel(distanceKm) {
  if (distanceKm === null || distanceKm === undefined) return null;
  const driveMin = Math.max(1, Math.round((distanceKm / 28) * 60));
  if (distanceKm <= 1.5) {
    const walkMin = Math.max(1, Math.round((distanceKm / 4.8) * 60));
    return `${walkMin} min walk · ${driveMin} min drive`;
  }
  return `~${driveMin} min drive`;
}

/**
 * Interactive Radar Map displaying MEDVOX network pharmacies, Google Places /
 * OpenStreetMap live pharmacies, concentric distance rings, and draggable user pin.
 */
export function PharmacyMap({
  pharmacies = [],
  selectedPharmacyId,
  onSelectPharmacy,
  onViewInventory,
  onRelocateUser,
  isPinMode = false,
  onTogglePinMode,
  referencePoint = { label: "Chennai Center", lat: 13.0827, lng: 80.2707 },
  userLocation = null,
  locationAccuracy = null,
  radiusKm = 10,
}) {
  const mapElementRef = useRef(null);
  const mapRef = useRef(null);
  const userLayerRef = useRef(null);
  const pharmacyLayerRef = useRef(null);
  const outerRingRef = useRef(null);
  const markersByIdRef = useRef(new Map());
  const prevSelectedIdRef = useRef(null);
  const lastCenteredLocRef = useRef(null);
  const onSelectPharmacyRef = useRef(onSelectPharmacy);
  const onRelocateUserRef = useRef(onRelocateUser);
  const isPinModeRef = useRef(isPinMode);

  onSelectPharmacyRef.current = onSelectPharmacy;
  onRelocateUserRef.current = onRelocateUser;
  isPinModeRef.current = isPinMode;

  const [radarSweepOn, setRadarSweepOn] = useState(false);
  const center = userLocation || referencePoint;

  const selectedPharmacy = useMemo(
    () => pharmacies.find((p) => p.id === selectedPharmacyId) || pharmacies[0] || null,
    [pharmacies, selectedPharmacyId]
  );

  const fitRadiusView = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    if (userLocation && outerRingRef.current) {
      map.fitBounds(outerRingRef.current.getBounds(), { padding: [24, 24], maxZoom: 14 });
    } else {
      map.setView([center.lat, center.lng], 13, { animate: true });
    }
  }, [userLocation, center.lat, center.lng]);

  useEffect(() => {
    if (!mapElementRef.current) return undefined;

    const map = L.map(mapElementRef.current, {
      scrollWheelZoom: false,
      zoomControl: false,
      preferCanvas: true,
    }).setView([center.lat, center.lng], userLocation ? 12 : 13);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);

    userLayerRef.current = L.layerGroup().addTo(map);
    pharmacyLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    map.on("click", (ev) => {
      if (isPinModeRef.current && onRelocateUserRef.current) {
        onRelocateUserRef.current({ lat: ev.latlng.lat, lng: ev.latlng.lng });
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
      userLayerRef.current = null;
      pharmacyLayerRef.current = null;
      outerRingRef.current = null;
      markersByIdRef.current.clear();
      lastCenteredLocRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!userLocation) {
      lastCenteredLocRef.current = null;
      mapRef.current?.setView([referencePoint.lat, referencePoint.lng], 13, { animate: true });
    }
  }, [referencePoint.lat, referencePoint.lng, userLocation]);

  // Update user location (draggable pin), concentric radar rings, and accuracy circle
  useEffect(() => {
    const userLayer = userLayerRef.current;
    const map = mapRef.current;
    if (!userLayer || !map) return;

    userLayer.clearLayers();
    outerRingRef.current = null;

    if (!userLocation) return;

    const ringSteps = [2, 5, 10].filter((km) => km < radiusKm);
    ringSteps.push(radiusKm);

    ringSteps.forEach((km) => {
      const isOuter = km === radiusKm;
      const circle = L.circle([userLocation.lat, userLocation.lng], {
        radius: km * 1000,
        color: isOuter ? "#059669" : "#10b981",
        weight: isOuter ? 2 : 1,
        opacity: isOuter ? 0.85 : 0.45,
        dashArray: isOuter ? "6 6" : "3 5",
        fillColor: "#34d399",
        fillOpacity: isOuter ? 0.06 : 0.02,
      }).addTo(userLayer);

      if (isOuter) {
        outerRingRef.current = circle;
      }

      L.marker([offsetLatByKm(userLocation.lat, km), userLocation.lng], {
        icon: L.divIcon({
          className: "medvox-ring-label",
          html: `<span>${km} km</span>`,
          iconSize: [40, 18],
          iconAnchor: [20, 9],
        }),
        interactive: false,
        zIndexOffset: 50,
      }).addTo(userLayer);
    });

    if (locationAccuracy && locationAccuracy < 5000) {
      L.circle([userLocation.lat, userLocation.lng], {
        radius: locationAccuracy,
        color: "#0ea5e9",
        weight: 1,
        fillColor: "#38bdf8",
        fillOpacity: 0.14,
      }).addTo(userLayer);
    }

    const userMarker = L.marker([userLocation.lat, userLocation.lng], {
      draggable: Boolean(onRelocateUserRef.current),
      icon: L.divIcon({
        className: "medvox-user-pulse",
        html: '<span class="medvox-user-pulse-dot"></span>',
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      }),
      zIndexOffset: 1500,
    })
      .bindTooltip("Your radar center (drag to adjust)")
      .addTo(userLayer);

    userMarker.on("dragend", () => {
      const pos = userMarker.getLatLng();
      onRelocateUserRef.current?.({ lat: pos.lat, lng: pos.lng });
    });

    if (outerRingRef.current) {
      const prev = lastCenteredLocRef.current;
      const movedFar = !prev || approxDistanceKm(prev, userLocation) > 0.6;
      if (movedFar) {
        lastCenteredLocRef.current = userLocation;
        map.fitBounds(outerRingRef.current.getBounds(), { padding: [24, 24], maxZoom: 14 });
      }
    }
  }, [userLocation, locationAccuracy, radiusKm]);

  // Re-fit bounds when radiusKm explicitly changes
  useEffect(() => {
    if (userLocation && outerRingRef.current && mapRef.current) {
      mapRef.current.fitBounds(outerRingRef.current.getBounds(), { padding: [24, 24], maxZoom: 14 });
    }
  }, [radiusKm]);

  // Build pharmacy markers only when the pharmacies array itself changes
  useEffect(() => {
    const pharmacyLayer = pharmacyLayerRef.current;
    if (!pharmacyLayer) return;

    pharmacyLayer.clearLayers();
    markersByIdRef.current.clear();

    pharmacies.forEach((pharmacy, index) => {
      const isGoogle = pharmacy.source === "google_places";
      const isOsm = pharmacy.source === "openstreetmap";
      const isSelected = pharmacy.id === selectedPharmacyId;
      const pinClasses = [
        "medvox-pharmacy-pin",
        isGoogle ? "is-google" : isOsm ? "is-live" : "",
        isSelected ? "is-selected" : "",
      ]
        .filter(Boolean)
        .join(" ");

      const marker = L.marker([pharmacy.latitude, pharmacy.longitude], {
        icon: L.divIcon({
          className: pinClasses,
          html: `<span>${index + 1}</span>`,
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        }),
        zIndexOffset: isSelected ? 1000 : isGoogle ? 300 : isOsm ? 150 : 250,
      }).addTo(pharmacyLayer);

      const sourceLabel = isGoogle
        ? "Google Places"
        : isOsm
        ? "Live OSM"
        : "MEDVOX Network";
      marker
        .bindTooltip(`${pharmacy.name} · ${pharmacy.distance_km} km (${sourceLabel})`)
        .on("click", () => onSelectPharmacyRef.current?.(pharmacy));

      markersByIdRef.current.set(pharmacy.id, marker);
    });
    prevSelectedIdRef.current = selectedPharmacyId;
  }, [pharmacies]);

  // Fast O(1) marker highlight + pan when selectedPharmacyId changes
  useEffect(() => {
    const map = mapRef.current;
    const prevId = prevSelectedIdRef.current;
    if (prevId && prevId !== selectedPharmacyId) {
      const prevMarker = markersByIdRef.current.get(prevId);
      if (prevMarker) {
        prevMarker.getElement()?.classList.remove("is-selected");
        prevMarker.setZIndexOffset(200);
      }
    }

    if (selectedPharmacyId) {
      const nextMarker = markersByIdRef.current.get(selectedPharmacyId);
      if (nextMarker) {
        nextMarker.getElement()?.classList.add("is-selected");
        nextMarker.setZIndexOffset(1000);
        if (map && prevId !== selectedPharmacyId) {
          map.panTo(nextMarker.getLatLng(), { animate: true });
        }
      }
    }

    prevSelectedIdRef.current = selectedPharmacyId;
  }, [selectedPharmacyId]);

  const directionsUrl = selectedPharmacy
    ? userLocation
      ? `https://www.google.com/maps/dir/?api=1&origin=${userLocation.lat},${userLocation.lng}&destination=${selectedPharmacy.latitude},${selectedPharmacy.longitude}`
      : `https://www.google.com/maps/search/?api=1&query=${selectedPharmacy.latitude},${selectedPharmacy.longitude}`
    : null;

  const hasGoogleItems = pharmacies.some((p) => p.source === "google_places");

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
        <div className="flex items-center gap-2">
          <Radar className="h-4 w-4 text-emerald-600" />
          <span className="text-sm font-semibold text-slate-900">
            Live Pharmacy Radar
          </span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
            {userLocation ? `${radiusKm} km rings` : "OpenStreetMap"}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {onTogglePinMode && (
            <button
              type="button"
              onClick={onTogglePinMode}
              aria-pressed={isPinMode}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                isPinMode
                  ? "border-sky-600 bg-sky-600 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              }`}
              title="Click on the map to set your exact location"
            >
              <Crosshair className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{isPinMode ? "Click Map..." : "Pin on Map"}</span>
            </button>
          )}
          {userLocation && (
            <>
              <button
                type="button"
                onClick={() => setRadarSweepOn((prev) => !prev)}
                aria-pressed={radarSweepOn}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  radarSweepOn
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                }`}
                title="Toggle radar sweep animation"
              >
                <Radar className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{radarSweepOn ? "Sweep On" : "Sweep Off"}</span>
              </button>
              <button
                type="button"
                onClick={fitRadiusView}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                title="Fit radius rings"
                aria-label="Center map on my radar radius"
              >
                <LocateFixed className="h-3.5 w-3.5 text-sky-600" />
                <span className="hidden sm:inline">My {radiusKm} km</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
            title="Zoom in"
            aria-label="Zoom in map"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
            title="Zoom out"
            aria-label="Zoom out map"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={fitRadiusView}
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
            title="Reset view"
            aria-label="Reset map view"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {isPinMode && (
        <div className="border-b border-sky-200 bg-sky-50 px-4 py-2 text-xs font-medium text-sky-900">
          Click anywhere on the map below (or drag the blue dot) to lock your exact location.
        </div>
      )}

      {/* Map Canvas + Radar Sweep Overlay */}
      <div className={`relative h-80 w-full bg-slate-100 sm:h-[430px] ${isPinMode ? "cursor-crosshair" : ""}`}>
        <div
          ref={mapElementRef}
          className="h-full w-full"
          aria-label="Radar map of nearby pharmacies and current location"
        />
        {userLocation && radarSweepOn && <div className="medvox-radar-sweep" aria-hidden="true" />}
        {pharmacies.length === 0 && (
          <div className="pointer-events-none absolute inset-0 z-[450] flex items-center justify-center bg-white/55 p-4 text-center backdrop-blur-[1px]">
            <p className="rounded-xl bg-white/95 px-4 py-2 text-xs font-medium text-slate-700 shadow-sm">
              No pharmacies match the current filter within {radiusKm} km.
            </p>
          </div>
        )}
      </div>

      {/* Legend Bar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 bg-slate-50/70 px-4 py-2 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-sky-600 ring-2 ring-sky-200" />
          Your Location (Draggable)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-700" />
          MEDVOX Network
        </span>
        {hasGoogleItems && (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-indigo-600" />
            Google Maps Live
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-sky-600" />
          OpenStreetMap Live
        </span>
      </div>

      {/* Selected Pharmacy Map Popup Strip */}
      {selectedPharmacy && (
        <div className="flex flex-col justify-between gap-3 border-t border-slate-200 bg-white px-4 py-3.5 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Store
                className={`h-4 w-4 shrink-0 ${
                  selectedPharmacy.source === "google_places"
                    ? "text-indigo-600"
                    : selectedPharmacy.source === "openstreetmap"
                    ? "text-sky-600"
                    : "text-emerald-600"
                }`}
              />
              <h4 className="truncate text-sm font-bold text-slate-900">
                {selectedPharmacy.name}
              </h4>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                {selectedPharmacy.distance_km} km
              </span>
              {selectedPharmacy.rating && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                  <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                  {selectedPharmacy.rating}
                  {selectedPharmacy.user_rating_count
                    ? ` (${selectedPharmacy.user_rating_count})`
                    : ""}
                </span>
              )}
              {selectedPharmacy.open_now === true && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                  Open Now
                </span>
              )}
              {selectedPharmacy.open_now === false && (
                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                  Closed
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-600">
              {selectedPharmacy.address_line}
              {selectedPharmacy.town && selectedPharmacy.source === "network"
                ? `, ${selectedPharmacy.town} ${selectedPharmacy.postal_code || ""}`
                : ""}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <span className="font-medium text-slate-700">
                {estimateTravelLabel(selectedPharmacy.distance_km)}
              </span>
              {selectedPharmacy.phone && (
                <a
                  href={`tel:${selectedPharmacy.phone}`}
                  className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-emerald-700"
                >
                  <Phone className="h-3 w-3" /> {selectedPharmacy.phone}
                </a>
              )}
              {selectedPharmacy.opening_hours && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" /> {selectedPharmacy.opening_hours}
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {directionsUrl && (
              <a
                href={directionsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <Navigation className="h-3.5 w-3.5 text-sky-600" />
                Directions
              </a>
            )}
            {selectedPharmacy.google_maps_uri && (
              <a
                href={selectedPharmacy.google_maps_uri}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <ExternalLink className="h-3.5 w-3.5 text-indigo-600" />
                Google Maps
              </a>
            )}
            {selectedPharmacy.source === "network" && onViewInventory && (
              <button
                type="button"
                onClick={() => onViewInventory(selectedPharmacy)}
                className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
              >
                View Medicines
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
