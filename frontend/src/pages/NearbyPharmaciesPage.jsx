import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  MapPin,
  Search,
  X,
  Phone,
  Clock,
  ShoppingCart,
  PackagePlus,
  ShieldAlert,
  ExternalLink,
  Radar,
  RefreshCw,
  Store,
  Navigation,
  Radio,
  AlertTriangle,
  Crosshair,
  LocateFixed,
} from "lucide-react";
import { pharmaciesApi } from "../services/api";
import { useOrderDraft } from "../context/OrderDraftContext";
import { PharmacyMap } from "../components/map/PharmacyMap";
import { PharmacyCard } from "../components/pharmacy/PharmacyCard";
import { AvailabilityBadge, PrescriptionBadge } from "../components/common/StatusBadge";
import { CardSkeletonList, LoadingState } from "../components/common/LoadingState";
import { EmptyState } from "../components/common/EmptyState";
import { ErrorState } from "../components/common/ErrorState";
import { RequestMedicineModal } from "../components/pharmacy/RequestMedicineModal";
import { formatCurrency } from "../utils/currency";
import { TAMIL_NADU_CITIES } from "../constants/tamilNaduCities";

const DEFAULT_RADIUS_KM = 10;
const RADIUS_OPTIONS = [2, 5, 10];
const PINNED_LOCATION_KEY = "medvox_pinned_location";

function readPinnedLocation() {
  try {
    const raw = window.localStorage.getItem(PINNED_LOCATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      typeof parsed?.lat === "number" &&
      typeof parsed?.lng === "number" &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lng)
    ) {
      return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function savePinnedLocation(data) {
  try {
    if (data) {
      window.localStorage.setItem(PINNED_LOCATION_KEY, JSON.stringify(data));
    } else {
      window.localStorage.removeItem(PINNED_LOCATION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function distanceBetweenLocations(first, second) {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(second.lat - first.lat);
  const longitudeDelta = toRadians(second.lng - first.lng);
  const latitudeOne = toRadians(first.lat);
  const latitudeTwo = toRadians(second.lat);
  const distance =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(latitudeOne) * Math.cos(latitudeTwo) * Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(distance), Math.sqrt(1 - distance));
}

function findNearestCity(location, towns) {
  return towns.reduce((nearest, town) => {
    const distanceKm = distanceBetweenLocations(location, {
      lat: town.reference_lat,
      lng: town.reference_lng,
    });
    return !nearest || distanceKm < nearest.distanceKm
      ? { name: town.town, distanceKm }
      : nearest;
  }, null);
}

function formatCoords(location) {
  if (!location) return "—";
  const latDir = location.lat >= 0 ? "N" : "S";
  const lngDir = location.lng >= 0 ? "E" : "W";
  return `${Math.abs(location.lat).toFixed(4)}° ${latDir}, ${Math.abs(location.lng).toFixed(4)}° ${lngDir}`;
}

export function NearbyPharmaciesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialPharmacyId = searchParams.get("pharmacyId");
  const initialPinned = useMemo(() => readPinnedLocation(), []);

  const [towns, setTowns] = useState([]);
  const [selectedTown, setSelectedTown] = useState("all");
  const [locationQuery, setLocationQuery] = useState("");
  const [medicineFilter, setMedicineFilter] = useState("");
  const [debouncedMedicineFilter, setDebouncedMedicineFilter] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sourceTab, setSourceTab] = useState("all"); // 'all' | 'network' | 'live'
  const [radiusKm, setRadiusKm] = useState(DEFAULT_RADIUS_KM);
  const [openNowOnly, setOpenNowOnly] = useState(false);
  const [sortBy, setSortBy] = useState("distance"); // 'distance' | 'rating' | 'open'

  const [userLocation, setUserLocation] = useState(
    initialPinned ? { lat: initialPinned.lat, lng: initialPinned.lng } : null
  );
  const [locationAccuracy, setLocationAccuracy] = useState(initialPinned ? 50 : null);
  const [locationSource, setLocationSource] = useState(initialPinned ? "manual" : "gps");
  const [locationLabel, setLocationLabel] = useState(initialPinned?.label || "");
  const [googlePlacesEnabled, setGooglePlacesEnabled] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(initialPinned ? new Date() : null);
  const [isTrackingLocation, setIsTrackingLocation] = useState(!initialPinned);
  const [isRefreshingGps, setIsRefreshingGps] = useState(false);
  const [isPinMode, setIsPinMode] = useState(false);
  const [locationError, setLocationError] = useState("");

  // Exact area / pincode calibration search
  const [areaQuery, setAreaQuery] = useState("");
  const [areaSuggestions, setAreaSuggestions] = useState([]);
  const [searchingArea, setSearchingArea] = useState(false);
  const [showAreaSuggestions, setShowAreaSuggestions] = useState(false);

  const watchIdRef = useRef(null);
  const lastLocationUpdateRef = useRef(0);
  const locationAccuracyRef = useRef(initialPinned ? 50 : null);
  const userLocationRef = useRef(
    initialPinned ? { lat: initialPinned.lat, lng: initialPinned.lng } : null
  );
  const locationSourceRef = useRef(initialPinned ? "manual" : "gps");
  const hasLoadedOnceRef = useRef(false);

  userLocationRef.current = userLocation;
  locationSourceRef.current = locationSource;

  const [networkPharmacies, setNetworkPharmacies] = useState([]);
  const [livePharmacies, setLivePharmacies] = useState([]);
  const [liveStatus, setLiveStatus] = useState("idle");
  const [liveNotice, setLiveNotice] = useState("");

  const [selectedPharmacyId, setSelectedPharmacyId] = useState(
    initialPharmacyId ? Number(initialPharmacyId) : null
  );
  const [loading, setLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [error, setError] = useState("");

  // Inventory inspection modal
  const [inspectDetail, setInspectDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState("");

  // Request unavailable medicine modal
  const [requestTarget, setRequestTarget] = useState({ open: false, medicine: null, pharmacyId: null });

  const { selectMedicineForOrder } = useOrderDraft();
  const navigate = useNavigate();

  // Load towns list once on mount
  useEffect(() => {
    let active = true;
    pharmaciesApi
      .listTowns()
      .then((townList) => {
        if (active) setTowns(townList);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Debounce medicine filter
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedMedicineFilter(medicineFilter.trim());
    }, 280);
    return () => clearTimeout(timer);
  }, [medicineFilter]);

  // Debounced area/locality geocode suggestions
  useEffect(() => {
    const q = areaQuery.trim();
    if (q.length < 2) {
      setAreaSuggestions([]);
      setSearchingArea(false);
      return undefined;
    }
    setSearchingArea(true);
    const timer = setTimeout(async () => {
      try {
        const results = await pharmaciesApi.geocode(q);
        setAreaSuggestions(results || []);
        setShowAreaSuggestions(true);
      } catch {
        setAreaSuggestions([]);
      } finally {
        setSearchingArea(false);
      }
    }, 320);
    return () => clearTimeout(timer);
  }, [areaQuery]);

  const loadDashboardData = useCallback(async () => {
    if (!hasLoadedOnceRef.current) {
      setLoading(true);
    } else {
      setIsSyncing(true);
    }
    setError("");
    try {
      if (userLocation && selectedTown === "all") {
        const liveResult = await pharmaciesApi.liveNearby({
          lat: userLocation.lat,
          lng: userLocation.lng,
          radius_km: DEFAULT_RADIUS_KM,
          medicine_q: debouncedMedicineFilter || undefined,
          has_available_stock: inStockOnly,
          include_live: true,
        });
        setNetworkPharmacies(
          (liveResult.network_pharmacies || []).map((p) => ({ ...p, source: "network" }))
        );
        setLivePharmacies(
          (liveResult.live_pharmacies || []).map((p) => ({
            ...p,
            source: p.source || "openstreetmap",
          }))
        );
        if (liveResult.location_label) {
          setLocationLabel(liveResult.location_label);
        }
        setGooglePlacesEnabled(Boolean(liveResult.google_places_enabled));
        setLiveStatus(liveResult.live_status || "ok");
        setLiveNotice(liveResult.notice || "");
      } else {
        const pharmacyList = await pharmaciesApi.list({
          town: selectedTown === "all" ? undefined : selectedTown,
          medicine_q: debouncedMedicineFilter || undefined,
          has_available_stock: inStockOnly,
          lat: userLocation?.lat,
          lng: userLocation?.lng,
        });
        setNetworkPharmacies(pharmacyList.map((p) => ({ ...p, source: "network" })));
        setLivePharmacies([]);
        if (selectedTown !== "all") {
          setLocationLabel("");
        }
        setLiveStatus("disabled");
        setLiveNotice("");
      }
      hasLoadedOnceRef.current = true;
    } catch (err) {
      setError(err.message || "Unable to load nearby pharmacies.");
    } finally {
      setLoading(false);
      setIsSyncing(false);
    }
  }, [selectedTown, debouncedMedicineFilter, inStockOnly, userLocation]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  // Instant client-side filtering, radius slicing, and sorting (zero lag)
  const displayedPharmacies = useMemo(() => {
    const showLive = !medicineFilter.trim() && !inStockOnly;
    let combined = [];

    if (sourceTab === "network") {
      combined = networkPharmacies;
    } else if (sourceTab === "live") {
      combined = showLive ? livePharmacies : [];
    } else {
      combined = showLive ? [...networkPharmacies, ...livePharmacies] : [...networkPharmacies];
    }

    if (userLocation && selectedTown === "all") {
      combined = combined
        .map((p) => {
          if (typeof p.latitude === "number" && typeof p.longitude === "number") {
            const exactKm = Number(
              distanceBetweenLocations(userLocation, { lat: p.latitude, lng: p.longitude }).toFixed(2)
            );
            return {
              ...p,
              distance_km: exactKm,
              estimated_road_km: Number((exactKm * 1.28).toFixed(2)),
            };
          }
          return p;
        })
        .filter((p) => (p.distance_km ?? 0) <= radiusKm);
    }

    const qTerm = locationQuery.trim().toLowerCase();
    if (qTerm) {
      combined = combined.filter((p) => {
        const haystack = `${p.name || ""} ${p.address_line || ""} ${p.town || ""} ${p.locality || ""}`.toLowerCase();
        return haystack.includes(qTerm);
      });
    }

    if (openNowOnly) {
      combined = combined.filter(
        (p) =>
          p.open_now === true ||
          (p.opening_hours && p.opening_hours.toLowerCase().includes("24"))
      );
    }

    return [...combined].sort((a, b) => {
      if (sortBy === "rating") {
        const ratingDiff = (b.rating || 0) - (a.rating || 0);
        if (ratingDiff !== 0) return ratingDiff;
      } else if (sortBy === "open") {
        const aOpen = a.open_now === true ? 1 : 0;
        const bOpen = b.open_now === true ? 1 : 0;
        if (bOpen !== aOpen) return bOpen - aOpen;
      }
      return (a.distance_km ?? 0) - (b.distance_km ?? 0);
    });
  }, [
    networkPharmacies,
    livePharmacies,
    sourceTab,
    medicineFilter,
    inStockOnly,
    userLocation,
    selectedTown,
    radiusKm,
    locationQuery,
    openNowOnly,
    sortBy,
  ]);

  // Ensure a valid selected pharmacy for the map strip
  useEffect(() => {
    if (
      displayedPharmacies.length > 0 &&
      !displayedPharmacies.some((p) => p.id === selectedPharmacyId)
    ) {
      setSelectedPharmacyId(displayedPharmacies[0].id);
    }
  }, [displayedPharmacies, selectedPharmacyId]);

  const applyPosition = useCallback((coords, force = false) => {
    // Respect manual area calibration unless forced via "Use Live GPS"
    if (!force && locationSourceRef.current === "manual") return;

    const nextLocation = { lat: coords.latitude, lng: coords.longitude };
    const nextAccuracy = Math.round(coords.accuracy || 0);
    const now = Date.now();
    const prevAccuracy = locationAccuracyRef.current;

    // Never degrade an accurate GPS/Wi-Fi fix with a coarse cell/IP reading
    if (
      !force &&
      prevAccuracy !== null &&
      prevAccuracy <= 1000 &&
      nextAccuracy > prevAccuracy * 2.5
    ) {
      return;
    }

    const isMuchMoreAccurate =
      prevAccuracy !== null && nextAccuracy > 0 && nextAccuracy < prevAccuracy * 0.85;

    setLocationError("");
    setLocationSource("gps");
    setLocationAccuracy(nextAccuracy);
    locationAccuracyRef.current = nextAccuracy;
    setLastUpdatedAt(new Date());

    setUserLocation((currentLocation) => {
      if (
        !force &&
        !isMuchMoreAccurate &&
        currentLocation &&
        distanceBetweenLocations(currentLocation, nextLocation) < 0.03 &&
        now - lastLocationUpdateRef.current < 15000
      ) {
        return currentLocation;
      }
      lastLocationUpdateRef.current = now;
      return nextLocation;
    });
  }, []);

  const fallbackToIpLocation = useCallback(async (reasonMessage) => {
    // Never overwrite an already-detected GPS or manually pinned location
    if (userLocationRef.current || locationSourceRef.current === "manual") {
      setLocationError(reasonMessage);
      return false;
    }

    try {
      const resp = await fetch("https://ipwho.is/");
      const data = await resp.json();
      if (
        data &&
        data.success !== false &&
        typeof data.latitude === "number" &&
        typeof data.longitude === "number" &&
        !userLocationRef.current &&
        locationSourceRef.current !== "manual"
      ) {
        setUserLocation({ lat: data.latitude, lng: data.longitude });
        setLocationSource("ip");
        setLocationAccuracy(5000);
        locationAccuracyRef.current = 5000;
        setLastUpdatedAt(new Date());
        setLocationLabel([data.city, data.region].filter(Boolean).join(", "));
        setLocationError(`${reasonMessage} Using approximate IP location — set your exact area below if needed.`);
        return true;
      }
    } catch {
      // Ignore IP lookup errors
    }
    setLocationError(reasonMessage);
    return false;
  }, []);

  useEffect(() => {
    if (!isTrackingLocation) return undefined;
    if (!navigator.geolocation) {
      fallbackToIpLocation("This browser does not support device GPS.");
      setIsTrackingLocation(false);
      return undefined;
    }

    // Quick initial fix so desktop/Windows browsers don't stall waiting for watchPosition
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => applyPosition(coords, false),
      () => {},
      { enableHighAccuracy: false, maximumAge: 30000, timeout: 5000 }
    );

    watchIdRef.current = navigator.geolocation.watchPosition(
      ({ coords }) => applyPosition(coords, false),
      (geolocationError) => {
        const errorMessages = {
          1: "Location permission was denied.",
          2: "Your current GPS location is unavailable.",
          3: "High-accuracy GPS timed out.",
        };
        const msg =
          errorMessages[geolocationError.code] || "Unable to read your current GPS location.";
        if (!userLocationRef.current) {
          fallbackToIpLocation(msg);
        }
        setIsTrackingLocation(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [isTrackingLocation, applyPosition, fallbackToIpLocation]);

  // Periodic background live sync every 45 seconds when live GPS tracking is active
  useEffect(() => {
    if (!isTrackingLocation || locationSource === "manual" || !userLocation || selectedTown !== "all") {
      return undefined;
    }
    const intervalId = setInterval(() => {
      loadDashboardData();
    }, 45000);
    return () => clearInterval(intervalId);
  }, [isTrackingLocation, locationSource, userLocation, selectedTown, loadDashboardData]);

  const pinExactLocation = useCallback((lat, lng, label = "") => {
    const nextLoc = { lat, lng };
    savePinnedLocation({ lat, lng, label });
    setSelectedTown("all");
    setIsTrackingLocation(false);
    setIsPinMode(false);
    setLocationSource("manual");
    locationSourceRef.current = "manual";
    setLocationAccuracy(25);
    locationAccuracyRef.current = 25;
    setLocationError("");
    setLocationLabel(label || "Resolving exact street...");
    setLastUpdatedAt(new Date());
    setUserLocation(nextLoc);
    setShowAreaSuggestions(false);
    setAreaQuery("");
  }, []);

  const handleSelectAreaSuggestion = (place) => {
    const label = place.sublabel ? `${place.label}, ${place.sublabel}` : place.label;
    pinExactLocation(place.latitude, place.longitude, label);
  };

  const handleAreaSearchSubmit = async (e) => {
    e.preventDefault();
    const q = areaQuery.trim();
    if (q.length < 2) return;
    if (areaSuggestions.length > 0) {
      handleSelectAreaSuggestion(areaSuggestions[0]);
      return;
    }
    setSearchingArea(true);
    try {
      const results = await pharmaciesApi.geocode(q);
      if (results && results.length > 0) {
        handleSelectAreaSuggestion(results[0]);
      } else {
        setLocationError(`Could not find "${q}". Try another town, street, or pincode.`);
      }
    } catch {
      setLocationError("Area lookup failed. Please try again.");
    } finally {
      setSearchingArea(false);
    }
  };

  const switchToLiveGps = () => {
    savePinnedLocation(null);
    if (!navigator.geolocation) {
      setLocationError("This browser does not support device location.");
      return;
    }
    setSelectedTown("all");
    setIsPinMode(false);
    setLocationSource("gps");
    locationSourceRef.current = "gps";
    locationAccuracyRef.current = null;
    setLocationError("");
    setIsRefreshingGps(true);
    setIsTrackingLocation(true);

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        applyPosition(coords, true);
        setIsRefreshingGps(false);
      },
      (geolocationError) => {
        setLocationError(
          geolocationError.code === 1
            ? "Location permission was denied. Allow location access or enter your area manually."
            : "Could not lock GPS signal. You can still search your exact area (e.g. Kelambakkam)."
        );
        setIsRefreshingGps(false);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    );
  };

  const openPharmacyInventory = useCallback(
    async (pharmacyId) => {
      if (typeof pharmacyId === "string" && pharmacyId.startsWith("osm-")) return;
      setLoadingDetail(true);
      setDetailError("");
      try {
        const detail = await pharmaciesApi.getById(pharmacyId, {
          lat: userLocation?.lat,
          lng: userLocation?.lng,
        });
        setInspectDetail(detail);
        setSelectedPharmacyId(detail.id);
      } catch (err) {
        setDetailError(err.message || "Unable to load pharmacy inventory.");
      } finally {
        setLoadingDetail(false);
      }
    },
    [userLocation]
  );

  useEffect(() => {
    if (initialPharmacyId) {
      openPharmacyInventory(Number(initialPharmacyId));
    }
  }, [initialPharmacyId, openPharmacyInventory]);

  const handleOrderFromPharmacy = (pharmacyDetail, item) => {
    const res = selectMedicineForOrder(
      {
        pharmacy_id: pharmacyDetail.id,
        pharmacy_name: pharmacyDetail.name,
        town: pharmacyDetail.town,
        address_line: pharmacyDetail.address_line,
        phone: pharmacyDetail.phone,
        delivery_fee: pharmacyDetail.delivery_fee,
        supports_delivery: pharmacyDetail.supports_delivery,
        supports_pickup: pharmacyDetail.supports_pickup,
      },
      {
        medicine_id: item.medicine_id,
        name: item.medicine_name,
        brand: item.brand,
        strength: item.strength,
        form: item.form,
        requires_prescription: item.requires_prescription,
        unit_price: item.unit_price,
        approximate_quantity: item.approximate_quantity,
      },
      1,
      true
    );
    if (!res.conflict) {
      navigate("/checkout");
    }
  };

  const deduplicatedCities = useMemo(() => {
    const townNames = new Set(towns.map((t) => t.town));
    return TAMIL_NADU_CITIES.filter((city) => !townNames.has(city));
  }, [towns]);

  const activeTownMeta = towns.find((t) => t.town === selectedTown);
  const nearestCity = userLocation ? findNearestCity(userLocation, towns) : null;
  const detectedCity = nearestCity && nearestCity.distanceKm <= 50 ? nearestCity.name : null;
  const googleMapsSearchUrl = userLocation
    ? `https://www.google.com/maps/search/pharmacies/@${userLocation.lat},${userLocation.lng},13z`
    : null;

  const referencePoint = userLocation
    ? { label: "Your Location", lat: userLocation.lat, lng: userLocation.lng }
    : activeTownMeta
    ? {
        label: `${activeTownMeta.town} Center`,
        lat: activeTownMeta.reference_lat,
        lng: activeTownMeta.reference_lng,
      }
    : { label: "Chennai Center", lat: 13.0827, lng: 80.2707 };

  const handleSelectPharmacy = useCallback((p) => {
    setSelectedPharmacyId(p.id);
  }, []);

  const handleViewInventory = useCallback(
    (p) => {
      openPharmacyInventory(p.id);
    },
    [openPharmacyInventory]
  );

  const handleRelocateUser = useCallback(
    (coords) => {
      pinExactLocation(coords.lat, coords.lng);
    },
    [pinExactLocation]
  );

  const isCoarseLocation =
    userLocation &&
    (locationSource === "ip" || (locationSource === "gps" && locationAccuracy > 1500));

  const totalNearbyCount = networkPharmacies.length + livePharmacies.length;
  const nearestPharmacy = displayedPharmacies[0] || null;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Dashboard Header */}
      <div className="medvox-navy-banner flex flex-col gap-4 rounded-3xl p-6 text-white shadow-lg shadow-navy-900/15 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                locationSource === "manual" && userLocation
                  ? "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/30"
                  : isCoarseLocation
                  ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/30"
                  : isTrackingLocation && userLocation
                  ? "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/30"
                  : isTrackingLocation
                  ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/30"
                  : "bg-white/10 text-navy-100"
              }`}
            >
              <Radio
                className={`h-3.5 w-3.5 ${
                  isTrackingLocation && userLocation && !isCoarseLocation
                    ? "animate-pulse text-emerald-300"
                    : ""
                }`}
              />
              {locationSource === "manual" && userLocation
                ? `Pinned Exact Location · ${radiusKm} km Radar`
                : isCoarseLocation
                ? `Approximate Wi-Fi/IP (±${Math.round((locationAccuracy || 5000) / 1000)} km)`
                : isTrackingLocation && userLocation
                ? `Live GPS Active · ${radiusKm} km Radar`
                : isTrackingLocation
                ? "Acquiring GPS Signal..."
                : "Location Paused"}
            </span>
            {(locationLabel || detectedCity) && (
              <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-white ring-1 ring-white/15">
                {locationLabel || `Near ${detectedCity}`}
              </span>
            )}
            {isSyncing && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-emerald-200">
                <RefreshCw className="h-3 w-3 animate-spin" />
                Syncing live data...
              </span>
            )}
          </div>
          <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Nearby Pharmacies Radar
          </h1>
          <p className="mt-1 text-sm text-navy-100">
            Real-time detection of pharmacies within a <strong className="text-white">10 km radius</strong> of your
            current location, combining MedVox network stores and live map listings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {googleMapsSearchUrl && (
            <a
              href={googleMapsSearchUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open in Google Maps
            </a>
          )}
          <button
            type="button"
            onClick={switchToLiveGps}
            disabled={isRefreshingGps}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-white/20 disabled:opacity-60"
          >
            <LocateFixed className={`h-3.5 w-3.5 ${isRefreshingGps ? "animate-spin" : ""}`} />
            {locationSource === "manual" ? "Use Live GPS" : "Refresh GPS"}
          </button>
          <button
            type="button"
            onClick={() => setIsPinMode((prev) => !prev)}
            aria-pressed={isPinMode}
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold shadow-sm transition ${
              isPinMode
                ? "bg-amber-400 text-navy-950 hover:bg-amber-300"
                : "bg-emerald-500 text-white hover:bg-emerald-400"
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" />
            {isPinMode ? "Click Map to Pin" : "Pin Exact Spot"}
          </button>
        </div>
      </div>

      {/* Exact Area / Pincode Calibration Bar */}
      <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Active Radar Center
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <MapPin className="h-4 w-4 shrink-0 text-emerald-600" />
              <span className="text-sm font-bold text-slate-900">
                {locationLabel || (userLocation ? formatCoords(userLocation) : "Detecting location...")}
              </span>
              {userLocation && (
                <span className="font-mono text-xs text-slate-500">
                  ({formatCoords(userLocation)})
                </span>
              )}
            </div>
            {isCoarseLocation && (
              <p className="mt-1 text-xs text-amber-800">
                Desktop Wi-Fi/IP location can drift to an ISP hub (e.g. Vepery or Navalur). Type your
                exact town/area below (e.g. <strong>Kelambakkam</strong>) or click{" "}
                <strong>Pin Exact Spot</strong> on the map.
              </p>
            )}
          </div>

          <form
            onSubmit={handleAreaSearchSubmit}
            className="relative w-full lg:w-96"
          >
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={areaQuery}
                  onChange={(e) => setAreaQuery(e.target.value)}
                  onFocus={() => areaSuggestions.length > 0 && setShowAreaSuggestions(true)}
                  placeholder="Set exact area or pincode (e.g. Kelambakkam)..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pl-9 pr-3 text-xs font-medium text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={searchingArea || areaQuery.trim().length < 2}
                className="shrink-0 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
              >
                {searchingArea ? "Finding..." : "Set Area"}
              </button>
            </div>

            {showAreaSuggestions && areaSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                {areaSuggestions.map((place, idx) => (
                  <button
                    key={`${place.latitude}-${place.longitude}-${idx}`}
                    type="button"
                    onClick={() => handleSelectAreaSuggestion(place)}
                    className="flex w-full items-start gap-2 border-b border-slate-100 px-3.5 py-2.5 text-left last:border-b-0 hover:bg-emerald-50"
                  >
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {place.label}
                      </p>
                      {place.sublabel && (
                        <p className="truncate text-[11px] text-slate-500">{place.sublabel}</p>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </form>
        </div>
      </div>

      {/* Location Error / Notice Banners */}
      {locationError && (
        <div
          role="alert"
          className="mt-4 flex flex-col justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{locationError}</span>
          </div>
          <button
            type="button"
            onClick={switchToLiveGps}
            className="shrink-0 rounded-lg bg-rose-700 px-3 py-1.5 font-semibold text-white hover:bg-rose-800"
          >
            Retry GPS
          </button>
        </div>
      )}

      {liveNotice && userLocation && (
        <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          {liveNotice}
        </div>
      )}

      {/* KPI Telemetry Cards */}
      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Detected ({radiusKm} km)</span>
            <Radar className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {loading ? "—" : displayedPharmacies.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {userLocation && selectedTown === "all"
              ? `${networkPharmacies.length} network · ${livePharmacies.length} live map (10 km)`
              : "Showing network directory"}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Nearest Pharmacy</span>
            <Navigation className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 truncate text-lg font-bold text-slate-900">
            {loading ? "—" : nearestPharmacy ? `${nearestPharmacy.distance_km} km` : "None"}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">
            {nearestPharmacy ? nearestPharmacy.name : "No pharmacy in current filter"}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>MEDVOX Network</span>
            <Store className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {loading ? "—" : networkPharmacies.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Online medicine stock &amp; ordering
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Radar Precision</span>
            <MapPin className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 truncate text-lg font-bold text-slate-900">
            {locationSource === "manual"
              ? "Pinned Spot"
              : userLocation
              ? `±${locationAccuracy ?? "—"} m`
              : "Waiting..."}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">
            {lastUpdatedAt ? `Updated ${lastUpdatedAt.toLocaleTimeString()}` : "Enable GPS or set area"}
          </p>
        </div>
      </div>

      {/* Filters & Source Tabs */}
      <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Location Mode / Town
            </label>
            <select
              value={selectedTown}
              onChange={(e) => setSelectedTown(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
            >
              <option value="all">
                {userLocation ? "My Radar Center (10 km Live)" : "All Towns (Demo Network)"}
              </option>
              {towns.map((t) => (
                <option key={t.town} value={t.town}>
                  {t.town} ({t.pharmacy_count} network)
                </option>
              ))}
              {deduplicatedCities.map((city) => (
                <option key={city} value={city}>
                  {city} (No demo network store)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Search Pharmacy / Street
            </label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={locationQuery}
                onChange={(e) => setLocationQuery(e.target.value)}
                placeholder="Filter visible results..."
                className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Filter by Medicine (Network)
            </label>
            <input
              type="text"
              value={medicineFilter}
              onChange={(e) => setMedicineFilter(e.target.value)}
              placeholder="e.g., Insulin, Metformin..."
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex items-end pb-0.5">
            <label className="inline-flex w-full cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(e) => setInStockOnly(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Network in-stock only
            </label>
          </div>
        </div>

        {/* Source Filter Tabs + Radius & Sort Controls */}
        <div className="mt-4 flex flex-col gap-3 border-t border-slate-200/80 pt-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Pharmacy source filter">
            {[
              { id: "all", label: `All Nearby (${totalNearbyCount})` },
              { id: "network", label: `MEDVOX Network (${networkPharmacies.length})` },
              { id: "live", label: `Live Map (${livePharmacies.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={sourceTab === tab.id}
                onClick={() => setSourceTab(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  sourceTab === tab.id
                    ? "bg-slate-900 text-white"
                    : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {userLocation && selectedTown === "all" && (
              <div className="inline-flex items-center gap-1 rounded-lg bg-white p-1 ring-1 ring-slate-200">
                <span className="px-1.5 text-[11px] font-semibold text-slate-500">Radius:</span>
                {RADIUS_OPTIONS.map((km) => (
                  <button
                    key={km}
                    type="button"
                    onClick={() => setRadiusKm(km)}
                    className={`rounded-md px-2 py-1 text-xs font-semibold transition ${
                      radiusKm === km
                        ? "bg-emerald-600 text-white"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {km} km
                  </button>
                ))}
              </div>
            )}

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
              <input
                type="checkbox"
                checked={openNowOnly}
                onChange={(e) => setOpenNowOnly(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Open Now / 24x7
            </label>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort pharmacies"
              className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 focus:outline-none"
            >
              <option value="distance">Sort: Nearest</option>
              <option value="open">Sort: Open Now First</option>
              <option value="rating">Sort: Highest Rated</option>
            </select>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            {googlePlacesEnabled
              ? "Google Places + OpenStreetMap live data synced"
              : liveStatus === "cached"
              ? "Live OpenStreetMap results cached (3m)"
              : liveStatus === "ok"
              ? "Live OpenStreetMap data synced"
              : "Sorted by distance"}
          </span>
          {!googlePlacesEnabled && userLocation && (
            <span>
              Tip: Add <code className="rounded bg-slate-200/70 px-1 py-0.5 text-[10px]">GOOGLE_PLACES_API_KEY</code> in{" "}
              <code className="rounded bg-slate-200/70 px-1 py-0.5 text-[10px]">backend/.env</code> for Google Maps ratings &amp; full business listings.
            </span>
          )}
        </div>
      </div>

      {/* Interactive Map + Pharmacies List */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-6 lg:sticky lg:top-20 lg:self-start">
          <PharmacyMap
            pharmacies={displayedPharmacies}
            selectedPharmacyId={selectedPharmacyId}
            onSelectPharmacy={handleSelectPharmacy}
            onViewInventory={handleViewInventory}
            onRelocateUser={handleRelocateUser}
            isPinMode={isPinMode}
            onTogglePinMode={() => setIsPinMode((prev) => !prev)}
            referencePoint={referencePoint}
            userLocation={selectedTown === "all" ? userLocation : null}
            locationAccuracy={locationAccuracy}
            radiusKm={radiusKm}
          />
        </div>

        <div className="space-y-4 lg:col-span-6">
          {loading ? (
            <CardSkeletonList count={3} />
          ) : error ? (
            <ErrorState message={error} onRetry={loadDashboardData} />
          ) : displayedPharmacies.length === 0 ? (
            <EmptyState
              icon={MapPin}
              title={
                userLocation && selectedTown === "all"
                  ? `No pharmacies found within ${radiusKm} km`
                  : "No matching pharmacies found"
              }
              description={
                userLocation && selectedTown === "all"
                  ? `No MEDVOX network or live map pharmacies matched your current filters within ${radiusKm} km. Try expanding to 10 km or clearing your search filters.`
                  : "Try clearing your town, location, or medicine availability filter."
              }
              action={
                <button
                  type="button"
                  onClick={() => {
                    setSourceTab("all");
                    setSelectedTown("all");
                    setLocationQuery("");
                    setMedicineFilter("");
                    setInStockOnly(false);
                    setOpenNowOnly(false);
                    setRadiusKm(DEFAULT_RADIUS_KM);
                  }}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Reset Filters
                </button>
              }
            />
          ) : (
            displayedPharmacies.map((pharmacy) => (
              <PharmacyCard
                key={pharmacy.id}
                pharmacy={pharmacy}
                isSelected={pharmacy.id === selectedPharmacyId}
                userLocation={userLocation}
                onSelectOnMap={handleSelectPharmacy}
                onViewInventory={
                  pharmacy.source === "openstreetmap" || pharmacy.source === "google_places"
                    ? undefined
                    : handleViewInventory
                }
              />
            ))
          )}
        </div>
      </div>

      {/* Pharmacy Inventory Modal */}
      {(inspectDetail || loadingDetail || detailError) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            {loadingDetail ? (
              <LoadingState message="Loading pharmacy-specific sample inventory..." />
            ) : detailError ? (
              <div className="space-y-4">
                <ErrorState message={detailError} />
                <button
                  type="button"
                  onClick={() => {
                    setDetailError("");
                    setSearchParams({});
                  }}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Close
                </button>
              </div>
            ) : (
              inspectDetail && (
                <div>
                  <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
                    <div>
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                        {inspectDetail.town} • {inspectDetail.locality}
                      </span>
                      <h2 className="mt-1.5 text-xl font-bold text-slate-900">
                        {inspectDetail.name}
                      </h2>
                      <p className="mt-1 text-xs text-slate-600">
                        {inspectDetail.address_line}, {inspectDetail.town}{" "}
                        {inspectDetail.postal_code}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5" /> {inspectDetail.phone}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" /> {inspectDetail.opening_hours}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setInspectDetail(null);
                        setSearchParams({});
                      }}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      aria-label="Close inventory modal"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>

                  <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs text-sky-900">
                    Showing separately tracked sample inventory for{" "}
                    <strong>{inspectDetail.name}</strong>. Approximate counts are demo data only.
                  </div>

                  <div className="mt-4 divide-y divide-slate-100">
                    {inspectDetail.inventory.map((item) => {
                      const available = item.availability_status !== "Unavailable";
                      return (
                        <div
                          key={item.inventory_id}
                          className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-slate-900">
                                {item.medicine_name}
                              </span>
                              <PrescriptionBadge required={item.requires_prescription} />
                              <AvailabilityBadge status={item.availability_status} />
                            </div>
                            <p className="mt-0.5 text-xs text-slate-600">
                              {item.brand} • {item.strength} • {item.form} ({item.pack_size})
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {item.approximate_stock_label}
                            </p>
                            {item.requires_prescription && (
                              <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-sky-700">
                                <ShieldAlert className="h-3 w-3" />
                                Subject to pharmacist verification and applicable regulations.
                              </p>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-3">
                            <span className="text-sm font-bold text-slate-900">
                              {formatCurrency(item.unit_price)}
                            </span>
                            {available ? (
                              <button
                                type="button"
                                onClick={() => handleOrderFromPharmacy(inspectDetail, item)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                              >
                                <ShoppingCart className="h-3.5 w-3.5" />
                                Order
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setRequestTarget({
                                    open: true,
                                    medicine: {
                                      name: item.medicine_name,
                                      brand: item.brand,
                                      strength: item.strength,
                                      form: item.form,
                                    },
                                    pharmacyId: inspectDetail.id,
                                  });
                                }}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-white px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-50"
                              >
                                <PackagePlus className="h-3.5 w-3.5" />
                                Request
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}

      <RequestMedicineModal
        isOpen={requestTarget.open}
        onClose={() => setRequestTarget({ open: false, medicine: null, pharmacyId: null })}
        initialMedicine={requestTarget.medicine}
        initialPharmacyId={requestTarget.pharmacyId}
        pharmacies={networkPharmacies}
      />
    </div>
  );
}
