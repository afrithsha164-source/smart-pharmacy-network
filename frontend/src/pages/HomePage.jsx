import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Search,
  MapPin,
  Truck,
  ClipboardList,
  ShieldCheck,
  ArrowRight,
  Clock,
  Phone,
  Store,
  Radar,
  ThermometerSnowflake,
  TrendingUp,
  Building2,
  CheckCircle2,
  BellRing,
  Sparkles,
} from "lucide-react";
import { pharmaciesApi } from "../services/api";
import { CardSkeletonList } from "../components/common/LoadingState";
import { ErrorState } from "../components/common/ErrorState";
import { EmptyState } from "../components/common/EmptyState";

const QUICK_SEARCH_TERMS = ["Paracetamol", "Amoxicillin", "Metformin", "Cetirizine", "Insulin"];

const PLATFORM_HIGHLIGHTS = [
  {
    icon: Radar,
    title: "10 km Live Radar",
    desc: "Pin your street or use GPS to find pharmacies within 2, 5, or 10 km.",
    to: "/nearby-pharmacies",
    accent: "text-emerald-700 bg-emerald-50 ring-emerald-200/70",
  },
  {
    icon: Search,
    title: "Verified Stock Lookup",
    desc: "Compare exact brands, strengths, and Rx flags with zero substitutions.",
    to: "/find-medicines",
    accent: "text-sky-700 bg-sky-50 ring-sky-200/70",
  },
  {
    icon: ThermometerSnowflake,
    title: "IoT Cold-Chain Monitor",
    desc: "Track 2°C–8°C fridge telemetry with instant excursion alerts for owners.",
    to: "/owner",
    accent: "text-indigo-700 bg-indigo-50 ring-indigo-200/70",
  },
  {
    icon: TrendingUp,
    title: "AI Demand Forecasting",
    desc: "14-day restock recommendations built from orders & unmet requests.",
    to: "/owner",
    accent: "text-amber-700 bg-amber-50 ring-amber-200/70",
  },
];

const HOW_IT_WORKS_STEPS = [
  {
    step: "01",
    icon: Search,
    title: "Search Exact Medicine",
    description:
      "Search by name, generic, or brand to inspect strength, dosage form, and nearby stock.",
  },
  {
    step: "02",
    icon: MapPin,
    title: "Compare on Live Radar",
    description:
      "Check distance, opening hours, pricing, and delivery fees across verified local stores.",
  },
  {
    step: "03",
    icon: Truck,
    title: "Upload Rx & Order",
    description:
      "Attach prescriptions for Rx items, pick COD/UPI/Card, or submit an unavailable request.",
  },
  {
    step: "04",
    icon: ClipboardList,
    title: "Live 6-Stage Tracking",
    description:
      "Follow pharmacist verification, rider dispatch, ETA updates, and instant notifications.",
  },
];

export function HomePage() {
  const [searchTerm, setSearchTerm] = useState("");
  const [featuredPharmacies, setFeaturedPharmacies] = useState([]);
  const [loadingPharmacies, setLoadingPharmacies] = useState(true);
  const [pharmacyError, setPharmacyError] = useState("");
  const navigate = useNavigate();

  const loadFeatured = async () => {
    setLoadingPharmacies(true);
    setPharmacyError("");
    try {
      const data = await pharmaciesApi.list({ featured_only: true });
      setFeaturedPharmacies(data);
    } catch (err) {
      setPharmacyError(err.message || "Unable to load featured pharmacies.");
    } finally {
      setLoadingPharmacies(false);
    }
  };

  useEffect(() => {
    loadFeatured();
  }, []);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const cleaned = searchTerm.trim();
    navigate(cleaned ? `/find-medicines?q=${encodeURIComponent(cleaned)}` : "/find-medicines");
  };

  return (
    <div className="bg-[#F4F7FA] text-[#14243B]">
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 pb-16 pt-12 text-center sm:px-6 sm:pb-20 sm:pt-16 lg:px-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-4 py-1.5 text-xs font-semibold text-[#0B2D5B]">
            <Sparkles className="h-3.5 w-3.5 text-[#10B981]" />
            MedVox • Your Local Pharmacy, Always Near You.
          </div>

          <h1 className="mx-auto mt-6 max-w-4xl text-4xl font-extrabold leading-[1.08] tracking-tight text-[#0B2D5B] sm:text-6xl">
            Medicines &amp; Local Pharmacies,{" "}
            <span className="text-[#10B981]">
              Always Near You.
            </span>
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
            Discover nearby pharmacies within 10 km, compare medicine availability across town,
            upload prescriptions safely, and track orders end-to-end.
          </p>

          {/* Main Search Bar */}
          <form
            onSubmit={handleSearchSubmit}
            className="mx-auto mt-8 flex max-w-2xl flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-md transition focus-within:border-[#10B981] focus-within:ring-4 focus-within:ring-emerald-100 sm:flex-row sm:items-center"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search medicine name, brand, or generic..."
                aria-label="Search medicines by name"
                className="w-full rounded-xl bg-transparent py-3 pl-12 pr-3 text-sm text-[#14243B] placeholder:text-slate-400 focus:outline-none sm:text-base"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#10B981] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-600"
            >
              Find Medicines
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {/* Quick Searches */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500">
            <span className="font-medium">Popular:</span>
            {QUICK_SEARCH_TERMS.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => navigate(`/find-medicines?q=${encodeURIComponent(term)}`)}
                className="rounded-full border border-slate-200 bg-white/90 px-3 py-1 font-medium text-slate-700 shadow-sm transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
              >
                {term}
              </button>
            ))}
          </div>

          {/* Primary Quick Action Cards */}
          <div className="mt-12 grid grid-cols-1 gap-4 text-left sm:grid-cols-2 lg:grid-cols-4">
            {PLATFORM_HIGHLIGHTS.map(({ icon: Icon, title, desc, to, accent }) => (
              <Link key={title} to={to} className="medvox-card group flex flex-col p-5">
                <div className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ring-1 ${accent}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <h2 className="mt-4 flex items-center justify-between text-sm font-bold text-slate-900">
                  {title}
                  <ArrowRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-emerald-600" />
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{desc}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Featured Pharmacies */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-sky-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Verified Local Network
            </span>
            <h2 className="mt-2.5 text-2xl font-extrabold text-slate-900 sm:text-3xl">
              Featured Town Pharmacies
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Inspect separately managed stock, opening hours, and delivery options.
            </p>
          </div>
          <Link
            to="/nearby-pharmacies"
            className="inline-flex w-fit items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 shadow-sm transition hover:border-emerald-300 hover:text-emerald-700"
          >
            Open 10 km Live Radar
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-8">
          {loadingPharmacies ? (
            <CardSkeletonList count={3} />
          ) : pharmacyError ? (
            <ErrorState message={pharmacyError} onRetry={loadFeatured} />
          ) : featuredPharmacies.length === 0 ? (
            <EmptyState
              icon={Store}
              title="No featured pharmacies found"
              description="Explore the nearby pharmacies page to view all pharmacies in your town."
            />
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {featuredPharmacies.map((pharmacy) => (
                <article key={pharmacy.id} className="medvox-card flex flex-col justify-between p-5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                          {pharmacy.town} • {pharmacy.locality}
                        </span>
                        <h3 className="mt-2 text-lg font-bold text-slate-900">{pharmacy.name}</h3>
                      </div>
                      <span className="shrink-0 rounded-lg bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-700">
                        {pharmacy.distance_km} km
                      </span>
                    </div>

                    <div className="mt-4 space-y-2 text-xs text-slate-600">
                      <p className="flex items-center gap-2">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        <span>{pharmacy.address_line}</span>
                      </p>
                      <p className="flex items-center gap-2">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span>{pharmacy.opening_hours}</span>
                      </p>
                      <p className="flex items-center gap-2">
                        <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span>{pharmacy.phone}</span>
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3.5">
                    <span className="text-xs font-medium text-slate-500">
                      {pharmacy.available_medicine_count} medicines stocked
                    </span>
                    <Link
                      to={`/nearby-pharmacies?pharmacyId=${pharmacy.id}`}
                      className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:text-emerald-800"
                    >
                      Inspect Stock
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* How It Works */}
      <section className="border-y border-slate-200/70 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="text-center">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">
              End-to-End Healthcare Workflow
            </span>
            <h2 className="mt-1.5 text-2xl font-extrabold text-slate-900 sm:text-3xl">
              How MedVox Works
            </h2>
            <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">
              Built for everyday residents with transparent availability, pharmacist verification, and
              automated refill reminders.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {HOW_IT_WORKS_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="relative rounded-2xl border border-slate-200/90 bg-slate-50/60 p-6 transition hover:border-emerald-200 hover:bg-white hover:shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-emerald-600 shadow-sm ring-1 ring-slate-200/80">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="text-2xl font-extrabold text-navy-600">{item.step}</span>
                  </div>
                  <h3 className="mt-4 text-base font-bold text-slate-900">{item.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Role Portals CTA Band */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="medvox-navy-banner overflow-hidden rounded-3xl p-8 text-white shadow-xl shadow-navy-900/15 sm:p-10">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-emerald-300 ring-1 ring-white/15">
                <ShieldCheck className="h-3.5 w-3.5" />
                One Platform, Three Dedicated Portals
              </span>
              <h2 className="mt-4 text-2xl font-extrabold tracking-tight sm:text-3xl">
                Built for Customers, Pharmacy Owners &amp; Network Admins
              </h2>
              <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-slate-300">
                Manage refill reminders and 1-click reorders as a customer, fulfill Rx orders with
                IoT cold-chain monitoring &amp; AI forecasting as an owner, or verify drug licenses
                as an administrator.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row lg:col-span-5 lg:justify-end">
              <Link
                to="/dashboard"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-xs font-bold text-slate-900 transition hover:bg-emerald-50"
              >
                <BellRing className="h-4 w-4 text-emerald-600" />
                Customer Dashboard
              </Link>
              <Link
                to="/owner"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-xs font-bold text-white transition hover:bg-emerald-500"
              >
                <Building2 className="h-4 w-4" />
                Owner Portal
              </Link>
              <Link
                to="/admin"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 px-4 py-3 text-xs font-bold text-white ring-1 ring-white/20 transition hover:bg-white/20"
              >
                <ShieldCheck className="h-4 w-4" />
                Admin
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
