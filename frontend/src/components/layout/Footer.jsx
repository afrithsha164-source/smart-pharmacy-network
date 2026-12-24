import { Link } from "react-router-dom";
import { ShieldCheck, Building2, MapPin, ArrowUpRight } from "lucide-react";

export function Footer() {
  return (
    <footer className="border-t border-slate-200/80 bg-white">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-4">
          <div className="md:col-span-1">
            <Link to="/" className="inline-flex items-center gap-2.5">
              <img
                src="/medvox-logo.svg"
                alt="MedVox logo"
                className="h-10 w-10 rounded-xl object-contain shadow-sm ring-1 ring-slate-200/70"
              />
              <div>
                <span className="block text-base font-extrabold leading-tight">
                  <span className="text-slate-900">Med</span>
                  <span className="text-emerald-600">Vox</span>
                </span>
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Smart Pharmacy Network
                </span>
              </div>
            </Link>
            <p className="mt-3.5 text-xs leading-relaxed text-slate-600">
              Real-time nearby pharmacy discovery, verified inventory lookup, cold-chain IoT
              monitoring, and AI-powered restock forecasting for local communities.
            </p>
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              Customers
            </h3>
            <ul className="mt-3.5 space-y-2.5 text-xs">
              <li>
                <Link to="/find-medicines" className="text-slate-600 transition hover:text-emerald-700">
                  Find Medicines
                </Link>
              </li>
              <li>
                <Link to="/nearby-pharmacies" className="inline-flex items-center gap-1 text-slate-600 transition hover:text-emerald-700">
                  <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                  10 km Live Pharmacy Radar
                </Link>
              </li>
              <li>
                <Link to="/my-orders" className="text-slate-600 transition hover:text-emerald-700">
                  Track My Orders
                </Link>
              </li>
              <li>
                <Link to="/dashboard" className="text-slate-600 transition hover:text-emerald-700">
                  Dashboard &amp; Refill Reminders
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              Operations &amp; Portals
            </h3>
            <ul className="mt-3.5 space-y-2.5 text-xs">
              <li>
                <Link to="/town" className="inline-flex items-center gap-1 font-medium text-slate-700 transition hover:text-emerald-700">
                  <MapPin className="h-3.5 w-3.5 text-[#10B981]" />
                  Town Dashboard
                  <ArrowUpRight className="h-3 w-3 opacity-60" />
                </Link>
              </li>
              <li>
                <Link to="/owner" className="inline-flex items-center gap-1 font-medium text-slate-700 transition hover:text-emerald-700">
                  <Building2 className="h-3.5 w-3.5 text-sky-600" />
                  Pharmacy Owner Portal
                  <ArrowUpRight className="h-3 w-3 opacity-60" />
                </Link>
              </li>
              <li>
                <Link to="/admin" className="inline-flex items-center gap-1 font-medium text-slate-700 transition hover:text-emerald-700">
                  <ShieldCheck className="h-3.5 w-3.5 text-slate-700" />
                  Admin License Verification
                  <ArrowUpRight className="h-3 w-3 opacity-60" />
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              Safety &amp; Compliance
            </h3>
            <div className="mt-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4 text-xs leading-relaxed text-slate-600">
              <div className="flex items-center gap-1.5 font-bold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                Pharmacist Oversight
              </div>
              <p className="mt-1.5">
                Prescription medicines require licensed pharmacist verification before dispatch.
                MEDVOX never recommends medicine substitutions.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-2 border-t border-slate-200/80 pt-6 text-[11px] text-slate-500 sm:flex-row">
          <p>
            &copy; {new Date().getFullYear()} MedVox Smart Pharmacy Network. Sample demo pricing
            shown in INR (₹83 per USD conversion).
          </p>
          <p className="font-medium text-slate-600">
            Customer • Pharmacy Owner • Admin • IoT Cold-Chain • AI Forecasting
          </p>
        </div>
      </div>
    </footer>
  );
}
