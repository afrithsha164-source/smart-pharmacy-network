import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  MapPin,
  Search,
  Store,
  PackagePlus,
  BarChart3,
  CheckCircle2,
  Truck,
  ArrowRight,
  Clock,
  Phone,
} from "lucide-react";
import { pharmaciesApi, townApi } from "../services/api";
import { TAMIL_NADU_CITIES } from "../constants/tamilNaduCities";
import { AvailabilityBadge, PrescriptionBadge } from "../components/common/StatusBadge";
import { RequestMedicineModal } from "../components/pharmacy/RequestMedicineModal";
import { LoadingState } from "../components/common/LoadingState";
import { ErrorState } from "../components/common/ErrorState";
import { formatCurrency } from "../utils/currency";

export function TownDashboardPage() {
  const [towns, setTowns] = useState([]);
  const [selectedTown, setSelectedTown] = useState("all");
  const [pharmacyQuery, setPharmacyQuery] = useState("");
  const [medicineQuery, setMedicineQuery] = useState("");

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [requestTarget, setRequestTarget] = useState({ open: false, medicine: null, pharmacyId: null });

  const loadTownOverview = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [townList, overview] = await Promise.all([
        pharmaciesApi.listTowns(),
        townApi.overview({
          town: selectedTown === "all" ? undefined : selectedTown,
          q: pharmacyQuery.trim() || undefined,
          medicine_q: medicineQuery.trim() || undefined,
        }),
      ]);
      setTowns(townList);
      setData(overview);
    } catch (err) {
      setError(err.message || "Unable to load town dashboard.");
    } finally {
      setLoading(false);
    }
  }, [selectedTown, pharmacyQuery, medicineQuery]);

  useEffect(() => {
    loadTownOverview();
  }, [loadTownOverview]);

  const stats = data?.stats || {};
  const pharmacies = data?.pharmacies || [];
  const medicineResults = data?.medicine_results || [];
  const frequentRequests = data?.frequently_requested_medicines || [];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="medvox-navy-banner flex flex-col justify-between gap-4 rounded-3xl p-6 text-white shadow-sm sm:flex-row sm:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-emerald-300 ring-1 ring-white/15">
            <MapPin className="h-3.5 w-3.5" />
            MedVox Town Network Hub
          </span>
          <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Town Pharmacy Network Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-200">
            View registered pharmacies, search town-wide medicine availability, and monitor local
            demand analytics.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setRequestTarget({ open: true, medicine: null, pharmacyId: null })}
          className="inline-flex w-fit items-center gap-2 rounded-xl bg-[#10B981] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-600"
        >
          <PackagePlus className="h-4 w-4" />
          Request Unavailable Medicine
        </button>
      </div>

      {/* Filters */}
      <div className="mt-6 grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-3">
        <div>
          <label className="block text-xs font-semibold text-[#14243B]">Select Town</label>
          <select
            value={selectedTown}
            onChange={(e) => setSelectedTown(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#10B981] focus:outline-none"
          >
            <option value="all">All Network Towns</option>
            {towns.map((t) => (
              <option key={t.town} value={t.town}>
                {t.town} ({t.pharmacy_count} stores)
              </option>
            ))}
            {TAMIL_NADU_CITIES.filter((c) => !towns.some((t) => t.town === c)).map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#14243B]">
            Search Registered Pharmacies
          </label>
          <div className="relative mt-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={pharmacyQuery}
              onChange={(e) => setPharmacyQuery(e.target.value)}
              placeholder="Pharmacy name or locality..."
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-[#10B981] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#14243B]">
            Search Medicine Across Town
          </label>
          <div className="relative mt-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={medicineQuery}
              onChange={(e) => setMedicineQuery(e.target.value)}
              placeholder="e.g., Insulin, Paracetamol..."
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-[#10B981] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="mt-6">
          <LoadingState message="Loading town network statistics..." />
        </div>
      ) : error ? (
        <div className="mt-6">
          <ErrorState message={error} onRetry={loadTownOverview} />
        </div>
      ) : (
        <>
          {/* Network KPI Cards */}
          <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
            {[
              ["Registered Pharmacies", stats.registered_pharmacies ?? 0],
              ["Verified Licenses", stats.verified_pharmacies ?? 0],
              ["Delivery Enabled", stats.delivery_enabled_pharmacies ?? 0],
              ["Available Stock SKUs", stats.total_available_listings ?? 0],
              ["Medicine Requests", stats.total_requests ?? 0],
            ].map(([label, val]) => (
              <div key={label} className="medvox-card p-4">
                <span className="text-xs font-semibold text-slate-500">{label}</span>
                <p className="font-display mt-1 text-2xl font-extrabold text-[#0B2D5B]">{val}</p>
              </div>
            ))}
          </div>

          {/* Town-wide Medicine Search Results */}
          {medicineQuery.trim() && (
            <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <h2 className="text-base font-bold text-[#0B2D5B]">
                  Medicine Availability Across Town for &ldquo;{medicineQuery.trim()}&rdquo;
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    setRequestTarget({
                      open: true,
                      medicine: { name: medicineQuery.trim() },
                      pharmacyId: null,
                    })
                  }
                  className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  + Request This Medicine
                </button>
              </div>

              {medicineResults.length === 0 ? (
                <p className="mt-4 text-sm text-slate-600">
                  No matching medicine found in this town. Submit a request to notify local
                  pharmacy owners.
                </p>
              ) : (
                <div className="mt-4 space-y-4">
                  {medicineResults.map((med) => (
                    <div key={med.id} className="rounded-xl border border-slate-200 bg-[#F4F7FA] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#0B2D5B]">{med.name}</span>
                          <span className="text-xs text-slate-500">
                            {med.brand} · {med.strength} · {med.form}
                          </span>
                          <PrescriptionBadge required={med.requires_prescription} />
                        </div>
                        <AvailabilityBadge status={med.overall_availability} />
                      </div>
                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {med.pharmacies.map((offer) => (
                          <div
                            key={offer.inventory_id}
                            className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                          >
                            <div>
                              <p className="font-bold text-[#14243B]">{offer.pharmacy_name}</p>
                              <p className="text-[11px] text-slate-500">
                                {offer.town} · {offer.availability_status}
                              </p>
                            </div>
                            <span className="font-bold text-[#10B981]">
                              {formatCurrency(offer.unit_price)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Main Grid: Registered Pharmacies + Demand Analytics */}
          <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Pharmacies Directory */}
            <section className="space-y-4 lg:col-span-7">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-base font-bold text-[#0B2D5B]">
                  <Store className="h-4 w-4 text-[#10B981]" />
                  Registered Pharmacies ({pharmacies.length})
                </h2>
                <Link
                  to="/nearby-pharmacies"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#10B981] hover:underline"
                >
                  Open Live Radar Map <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              {pharmacies.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                  No registered pharmacies matched your town filter.
                </div>
              ) : (
                pharmacies.map((p) => (
                  <article key={p.id} className="medvox-card p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-[#0B2D5B]">{p.name}</h3>
                          {p.is_verified && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3 w-3" /> Verified
                            </span>
                          )}
                        </div>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                          <MapPin className="h-3.5 w-3.5 text-[#10B981]" />
                          {p.address_line}, {p.town} {p.postal_code}
                        </p>
                      </div>
                      <span className="rounded-full bg-[#EEF3F9] px-2.5 py-1 text-xs font-semibold text-[#0B2D5B]">
                        {p.available_medicine_count} medicines stocked
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Phone className="h-3.5 w-3.5" /> {p.phone}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" /> {p.opening_hours}
                      </span>
                      {p.supports_delivery && (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <Truck className="h-3.5 w-3.5" /> Delivery
                        </span>
                      )}
                    </div>
                  </article>
                ))
              )}
            </section>

            {/* Town Demand Analytics */}
            <aside className="space-y-4 lg:col-span-5">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="flex items-center gap-2 text-base font-bold text-[#0B2D5B]">
                  <BarChart3 className="h-4 w-4 text-[#10B981]" />
                  Frequently Requested Medicines
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Aggregated unmet medicine demand across the selected town. Relevant pharmacy
                  owners are notified automatically.
                </p>

                <div className="mt-4 space-y-2.5">
                  {frequentRequests.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No unavailable medicine requests recorded for this town yet.
                    </p>
                  ) : (
                    frequentRequests.map((item) => (
                      <div
                        key={item.medicine_name}
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-[#F4F7FA] px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-bold text-[#14243B]">{item.medicine_name}</p>
                          <p className="text-[11px] text-slate-500">
                            {item.request_count} request(s) · {item.total_quantity} units ·{" "}
                            <span className="font-semibold text-[#0B2D5B]">
                              {item.latest_status}
                            </span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setRequestTarget({
                              open: true,
                              medicine: { name: item.medicine_name },
                              pharmacyId: null,
                            })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-[#0B2D5B] hover:border-[#10B981]"
                        >
                          Request
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </aside>
          </div>
        </>
      )}

      <RequestMedicineModal
        isOpen={requestTarget.open}
        onClose={() => {
          setRequestTarget({ open: false, medicine: null, pharmacyId: null });
          loadTownOverview();
        }}
        initialMedicine={requestTarget.medicine}
        initialPharmacyId={requestTarget.pharmacyId}
        pharmacies={pharmacies}
      />
    </div>
  );
}
