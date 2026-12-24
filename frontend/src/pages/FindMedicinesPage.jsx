import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Search,
  PackagePlus,
  ShoppingBag,
  AlertTriangle,
  Info,
  XCircle,
} from "lucide-react";
import { medicinesApi, pharmaciesApi } from "../services/api";
import { useOrderDraft } from "../context/OrderDraftContext";
import { MedicineSearchCard } from "../components/pharmacy/MedicineSearchCard";
import { RequestMedicineModal } from "../components/pharmacy/RequestMedicineModal";
import { CardSkeletonList } from "../components/common/LoadingState";
import { ErrorState } from "../components/common/ErrorState";
import { TAMIL_NADU_CITIES } from "../constants/tamilNaduCities";

const MEDICINE_FORMS = [
  "all",
  "Tablet",
  "Capsule",
  "Syrup",
  "Inhaler",
  "Injection Pen",
  "Nasal Spray",
  "Ointment",
  "Eye Drops",
  "Powder Sachet",
  "Solution",
];

export function FindMedicinesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get("q") || "";

  const [queryInput, setQueryInput] = useState(initialQuery);
  const [town, setTown] = useState("all");
  const [availability, setAvailability] = useState("all");
  const [prescription, setPrescription] = useState("all");
  const [formFilter, setFormFilter] = useState("all");
  const [nearbyOnly, setNearbyOnly] = useState(false);
  const [open24Only, setOpen24Only] = useState(false);
  const [userCoords, setUserCoords] = useState(() => {
    try {
      const raw = window.localStorage.getItem("medvox_pinned_location");
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed.lat === "number" && typeof parsed.lng === "number"
        ? { lat: parsed.lat, lng: parsed.lng, label: parsed.label || "Pinned Location" }
        : null;
    } catch {
      return null;
    }
  });

  const [data, setData] = useState(null);
  const [pharmacies, setPharmacies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Request modal & draft conflict modal states
  const [requestTarget, setRequestTarget] = useState({ open: false, medicine: null, pharmacyId: null });
  const [conflictPrompt, setConflictPrompt] = useState(null);
  const [addedFeedback, setAddedFeedback] = useState("");

  const { selectMedicineForOrder, itemCount } = useOrderDraft();
  const navigate = useNavigate();

  const fetchResults = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const q = searchParams.get("q") || "";
      const [medRes, pharmacyRes] = await Promise.all([
        medicinesApi.search({
          q,
          town: town === "all" ? undefined : town,
          availability,
          prescription,
          form: formFilter === "all" ? undefined : formFilter,
          open_24_7: open24Only || undefined,
          max_distance_km: nearbyOnly && userCoords ? 10 : undefined,
          lat: userCoords?.lat,
          lng: userCoords?.lng,
        }),
        pharmaciesApi.list(),
      ]);
      setData(medRes);
      setPharmacies(pharmacyRes);
    } catch (err) {
      setError(err.message || "Unable to search medicines right now.");
    } finally {
      setLoading(false);
    }
  }, [searchParams, town, availability, prescription, formFilter, open24Only, nearbyOnly, userCoords]);

  const handleToggleNearby = () => {
    if (!nearbyOnly && !userCoords && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          setUserCoords({ lat: coords.latitude, lng: coords.longitude, label: "Live GPS" });
          setNearbyOnly(true);
        },
        () => {
          setNearbyOnly(false);
        },
        { enableHighAccuracy: false, timeout: 6000 }
      );
      return;
    }
    setNearbyOnly((prev) => !prev);
  };

  useEffect(() => {
    setQueryInput(searchParams.get("q") || "");
    fetchResults();
  }, [searchParams, fetchResults]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const cleaned = queryInput.trim();
    if (cleaned) {
      setSearchParams({ q: cleaned });
    } else {
      setSearchParams({});
    }
  };

  const handleSelectOffer = (medicine, offer, replaceDifferentPharmacy = false) => {
    const result = selectMedicineForOrder(
      offer,
      {
        medicine_id: medicine.id,
        name: medicine.name,
        brand: medicine.brand,
        strength: medicine.strength,
        form: medicine.form,
        requires_prescription: medicine.requires_prescription,
        unit_price: offer.unit_price,
        approximate_quantity: offer.approximate_quantity,
      },
      1,
      replaceDifferentPharmacy
    );

    if (result.conflict) {
      setConflictPrompt({
        medicine,
        offer,
        currentPharmacyName: result.currentPharmacyName,
        newPharmacyName: result.newPharmacyName,
      });
      return;
    }

    setConflictPrompt(null);
    setAddedFeedback(`${medicine.name} (${offer.pharmacy_name}) added to your order.`);
  };

  const activeQuery = searchParams.get("q") || "";

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header + Search */}
      <div className="medvox-navy-banner flex flex-col justify-between gap-4 rounded-3xl p-6 text-white shadow-lg shadow-navy-900/15 md:flex-row md:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-emerald-300 ring-1 ring-white/15">
            <Search className="h-3.5 w-3.5" />
            Verified Pharmacy Stock Lookup
          </span>
          <h1 className="mt-2.5 text-2xl font-extrabold text-white sm:text-3xl">Find Medicines</h1>
          <p className="mt-1 text-sm text-navy-100">
            Search medicines by name or brand across nearby pharmacies. Zero medicine substitutions.
          </p>
        </div>

        {itemCount > 0 && (
          <Link
            to="/checkout"
            className="inline-flex w-fit items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-400"
          >
            <ShoppingBag className="h-4 w-4" />
            Proceed to Order ({itemCount})
          </Link>
        )}
      </div>

      {/* Search & Filter Controls */}
      <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
        <form onSubmit={handleSearchSubmit} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Search medicines by name..."
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
          >
            Search
          </button>
        </form>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <select
            value={town}
            onChange={(e) => setTown(e.target.value)}
            aria-label="Filter by town"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-emerald-500 focus:outline-none"
          >
            <option value="all">All Tamil Nadu Cities</option>
            {TAMIL_NADU_CITIES.map((city) => (
              <option key={city} value={city}>{city}</option>
            ))}
          </select>

          <select
            value={availability}
            onChange={(e) => setAvailability(e.target.value)}
            aria-label="Filter by availability"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-emerald-500 focus:outline-none"
          >
            <option value="all">Show All (Including Unavailable)</option>
            <option value="available_only">In-Stock Only</option>
          </select>

          <select
            value={prescription}
            onChange={(e) => setPrescription(e.target.value)}
            aria-label="Filter by prescription requirement"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-emerald-500 focus:outline-none"
          >
            <option value="all">OTC &amp; Prescription Medicines</option>
            <option value="otc">Over-the-Counter (OTC) Only</option>
            <option value="rx">Prescription Required Only</option>
          </select>

          <select
            value={formFilter}
            onChange={(e) => setFormFilter(e.target.value)}
            aria-label="Filter by dosage form"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-emerald-500 focus:outline-none"
          >
            {MEDICINE_FORMS.map((f) => (
              <option key={f} value={f}>
                {f === "all" ? "All Dosage Forms" : f}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleNearby}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              nearbyOnly
                ? "border-emerald-600 bg-emerald-600 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            {nearbyOnly
              ? `Within 10 km (${userCoords?.label || "GPS"})`
              : "Within 10 km of My Location"}
          </button>
          <button
            type="button"
            onClick={() => setOpen24Only((prev) => !prev)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              open24Only
                ? "border-rose-600 bg-rose-600 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            24x7 Emergency Pharmacies Only
          </button>
        </div>
      </div>

      {/* Added to Order Draft Banner */}
      {addedFeedback && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span>{addedFeedback}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate("/checkout")}
              className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Review &amp; Place Order
            </button>
            <button
              type="button"
              onClick={() => setAddedFeedback("")}
              className="text-xs font-medium text-emerald-700 hover:underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Different-Pharmacy Confirmation */}
      {conflictPrompt && (
        <div className="mt-4 flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold">
                Your active order draft is currently with {conflictPrompt.currentPharmacyName}.
              </p>
              <p className="mt-0.5 text-xs">
                Orders are linked to one selected pharmacy at a time. Switch your order draft to{" "}
                <strong>{conflictPrompt.newPharmacyName}</strong> instead?
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() =>
                handleSelectOffer(conflictPrompt.medicine, conflictPrompt.offer, true)
              }
              className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              Switch Pharmacy
            </button>
            <button
              type="button"
              onClick={() => setConflictPrompt(null)}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
            >
              Keep Current
            </button>
          </div>
        </div>
      )}

      {/* Results Body */}
      <div className="mt-6">
        {loading ? (
          <CardSkeletonList count={3} />
        ) : error ? (
          <ErrorState message={error} onRetry={fetchResults} />
        ) : data && data.results.length === 0 ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-600">
              <XCircle className="h-6 w-6" />
            </div>
            <h2 className="mt-3 text-lg font-bold text-rose-900">Medicine Not Available</h2>
            <p className="mx-auto mt-1.5 max-w-lg text-sm text-rose-800">
              {activeQuery
                ? `No sample match was found for "${activeQuery}" with your current filters. We do not recommend substitute medicines.`
                : "No medicines matched your selected filters."}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() =>
                  setRequestTarget({ open: true, medicine: null, pharmacyId: null })
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-sky-700"
              >
                <PackagePlus className="h-4 w-4" />
                Request Medicine
              </button>
              {activeQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setQueryInput("");
                    setSearchParams({});
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Clear Search
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                Showing <strong>{data?.total_matches}</strong> sample medicine{" "}
                {data?.total_matches === 1 ? "result" : "results"}
                {activeQuery ? ` for "${activeQuery}"` : ""}
              </span>
              <span className="inline-flex items-center gap-1 text-sky-700">
                <Info className="h-3.5 w-3.5" />
                {data?.stock_disclaimer}
              </span>
            </div>

            {data?.results.map((medicine) => (
              <MedicineSearchCard
                key={medicine.id}
                medicine={medicine}
                onSelectOffer={(med, offer) => handleSelectOffer(med, offer, false)}
                onRequestMedicine={(med, pharmacyId = null) =>
                  setRequestTarget({ open: true, medicine: med, pharmacyId })
                }
              />
            ))}
          </div>
        )}
      </div>

      {/* Request Medicine Modal */}
      <RequestMedicineModal
        isOpen={requestTarget.open}
        onClose={() => setRequestTarget({ open: false, medicine: null, pharmacyId: null })}
        initialMedicine={requestTarget.medicine}
        initialQuery={activeQuery}
        initialPharmacyId={requestTarget.pharmacyId}
        pharmacies={pharmacies}
      />
    </div>
  );
}
