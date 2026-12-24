import { MapPin, Phone, Clock, ShieldAlert, ShoppingCart, PackagePlus } from "lucide-react";
import { AvailabilityBadge, PrescriptionBadge } from "../common/StatusBadge";
import { formatCurrency } from "../../utils/currency";

export function MedicineSearchCard({ medicine, onSelectOffer, onRequestMedicine }) {
  const isUnavailableEverywhere = medicine.overall_availability === "Unavailable" || medicine.pharmacies.length === 0;

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-200">
      {/* Medicine Header */}
      <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold text-slate-900">{medicine.name}</h3>
            <PrescriptionBadge required={medicine.requires_prescription} />
            <AvailabilityBadge status={medicine.overall_availability} />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
            <span>
              <strong className="font-medium text-slate-800">Brand:</strong> {medicine.brand}
            </span>
            <span className="text-slate-300">|</span>
            <span>
              <strong className="font-medium text-slate-800">Strength:</strong> {medicine.strength}
            </span>
            <span className="text-slate-300">|</span>
            <span>
              <strong className="font-medium text-slate-800">Form:</strong> {medicine.form}
            </span>
            <span className="text-slate-300">|</span>
            <span>{medicine.pack_size}</span>
          </div>
          <p className="mt-2 text-sm text-slate-600">{medicine.description}</p>
        </div>

        <span className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
          {medicine.category}
        </span>
      </div>

      {/* Regulatory notice for prescription-required medicines */}
      {medicine.requires_prescription && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
          <span>
            {medicine.prescription_notice ||
              "Prescription-required medicine: subject to pharmacist verification and applicable regulations."}
          </span>
        </div>
      )}

      {/* Pharmacy Availability List or Unavailable Action */}
      {isUnavailableEverywhere ? (
        <div className="mt-4 flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/70 p-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-semibold text-rose-900">Medicine Not Available</p>
            <p className="mt-0.5 text-xs text-rose-700">
              This medicine is currently out of stock across nearby sample pharmacies. Submit a
              medicine request so local pharmacies can review restocking.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onRequestMedicine(medicine)}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-sky-700"
          >
            <PackagePlus className="h-4 w-4" />
            Request Medicine
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Nearby Pharmacies Carrying This Medicine ({medicine.pharmacies.length})</span>
            <span className="font-normal normal-case text-slate-400">
              Sample stock &amp; distance from town center
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {medicine.pharmacies.map((offer) => {
              const canOrder = offer.availability_status !== "Unavailable";
              return (
                <div
                  key={offer.inventory_id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{offer.pharmacy_name}</span>
                      <AvailabilityBadge status={offer.availability_status} />
                    </div>
                    <p className="flex items-center gap-1.5 text-xs text-slate-600">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span className="truncate">
                        {offer.address_line}, {offer.town} •{" "}
                        <strong className="text-slate-800">{offer.distance_km} km</strong>
                      </span>
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span>{offer.approximate_stock_label}</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" /> {offer.opening_hours}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Phone className="h-3 w-3" /> {offer.phone}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 pt-2.5 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                    <div className="text-left sm:text-right">
                      <span className="block text-base font-bold text-slate-900">
                        {formatCurrency(offer.unit_price)}
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        Delivery {formatCurrency(offer.delivery_fee)}
                      </span>
                    </div>

                    {canOrder ? (
                      <button
                        type="button"
                        onClick={() => onSelectOffer(medicine, offer)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700"
                      >
                        <ShoppingCart className="h-3.5 w-3.5" />
                        Order Now
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onRequestMedicine(medicine, offer.pharmacy_id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-white px-3 py-2 text-xs font-semibold text-sky-700 transition hover:bg-sky-50"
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
      )}
    </article>
  );
}
