import {
  MapPin,
  Phone,
  Clock,
  Truck,
  Store,
  ChevronRight,
  Navigation,
  Globe,
  CheckCircle2,
  Star,
  ExternalLink,
} from "lucide-react";
import { formatCurrency } from "../../utils/currency";

function estimateTravelLabel(distanceKm) {
  if (distanceKm === null || distanceKm === undefined) return null;
  const driveMin = Math.max(1, Math.round((distanceKm / 28) * 60));
  if (distanceKm <= 1.5) {
    const walkMin = Math.max(1, Math.round((distanceKm / 4.8) * 60));
    return `${walkMin} min walk · ${driveMin} min drive`;
  }
  return `~${driveMin} min drive`;
}

export function PharmacyCard({
  pharmacy,
  isSelected,
  userLocation = null,
  onSelectOnMap,
  onViewInventory,
}) {
  const isNetwork = pharmacy.source === "network" || !pharmacy.source;
  const isGoogle = pharmacy.source === "google_places";
  const directionsUrl = userLocation
    ? `https://www.google.com/maps/dir/?api=1&origin=${userLocation.lat},${userLocation.lng}&destination=${pharmacy.latitude},${pharmacy.longitude}`
    : `https://www.google.com/maps/search/?api=1&query=${pharmacy.latitude},${pharmacy.longitude}`;

  return (
    <article
      className={`rounded-2xl border bg-white p-5 shadow-sm transition ${
        isSelected
          ? "border-emerald-500 ring-2 ring-emerald-100"
          : "border-slate-200 hover:border-sky-300"
      }`}
    >
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-slate-900">{pharmacy.name}</h3>
            {isGoogle ? (
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                Google Maps Live
              </span>
            ) : !isNetwork ? (
              <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700">
                Live Nearby (OSM)
              </span>
            ) : (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                MEDVOX Network
              </span>
            )}
            {pharmacy.open_now === true && (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                Open Now
              </span>
            )}
            {pharmacy.open_now === false && (
              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                Closed
              </span>
            )}
            {pharmacy.rating && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                {pharmacy.rating}
                {pharmacy.user_rating_count ? ` (${pharmacy.user_rating_count})` : ""}
              </span>
            )}
            {isNetwork && pharmacy.is_featured && (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                Featured
              </span>
            )}
            {!isNetwork && !isGoogle && pharmacy.dispensing && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                <CheckCircle2 className="h-3 w-3" />
                Dispensing
              </span>
            )}
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600">
            <MapPin
              className={`h-4 w-4 shrink-0 ${
                isGoogle ? "text-indigo-600" : !isNetwork ? "text-sky-600" : "text-emerald-600"
              }`}
            />
            <span>
              {pharmacy.address_line}
              {isNetwork && pharmacy.town
                ? `, ${pharmacy.town} ${pharmacy.postal_code || ""}`
                : ""}
            </span>
          </p>
        </div>

        <div className="flex shrink-0 flex-col items-start sm:items-end">
          <span className="inline-flex w-fit items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-800">
            {pharmacy.distance_km} km away
          </span>
          <span className="mt-1 text-[11px] font-medium text-slate-500">
            {estimateTravelLabel(pharmacy.distance_km)}
          </span>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600">
        {pharmacy.phone && (
          <a
            href={`tel:${pharmacy.phone}`}
            className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-emerald-700"
          >
            <Phone className="h-3.5 w-3.5 text-slate-400" />
            {pharmacy.phone}
          </a>
        )}
        {pharmacy.opening_hours && (
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            {pharmacy.opening_hours}
          </span>
        )}
        {!isNetwork && pharmacy.website && (
          <a
            href={pharmacy.website}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-sky-700 hover:underline"
          >
            <Globe className="h-3.5 w-3.5" />
            Website
          </a>
        )}
        {isNetwork && pharmacy.supports_delivery && (
          <span className="inline-flex items-center gap-1 text-emerald-700">
            <Truck className="h-3.5 w-3.5" />
            Delivery ({formatCurrency(pharmacy.delivery_fee)})
          </span>
        )}
        {isNetwork && pharmacy.supports_pickup && (
          <span className="inline-flex items-center gap-1 text-sky-700">
            <Store className="h-3.5 w-3.5" />
            Self Pickup
          </span>
        )}
      </div>

      {/* Preview of available medicines for MEDVOX Network pharmacies */}
      {isNetwork && (
        <div className="mt-4 rounded-xl bg-slate-50 p-3">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
            <span>Sample Available Medicines ({pharmacy.available_medicine_count})</span>
            <span className="font-normal text-slate-400">Sample Data</span>
          </div>
          {pharmacy.featured_medicines && pharmacy.featured_medicines.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {pharmacy.featured_medicines.map((medLabel) => (
                <span
                  key={medLabel}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700"
                >
                  {medLabel}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-slate-500">No sample medicines currently stocked.</p>
          )}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        {onSelectOnMap && (
          <button
            type="button"
            onClick={() => onSelectOnMap(pharmacy)}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Locate on Radar
          </button>
        )}
        <a
          href={directionsUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          <Navigation className="h-3.5 w-3.5 text-sky-600" />
          Directions
        </a>
        {pharmacy.google_maps_uri && (
          <a
            href={pharmacy.google_maps_uri}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <ExternalLink className="h-3.5 w-3.5 text-indigo-600" />
            Google Maps
          </a>
        )}
        {isNetwork && onViewInventory && (
          <button
            type="button"
            onClick={() => onViewInventory(pharmacy)}
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
          >
            View Medicines
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </article>
  );
}
