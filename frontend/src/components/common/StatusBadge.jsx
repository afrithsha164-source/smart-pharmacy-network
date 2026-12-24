import { CheckCircle2, AlertTriangle, XCircle, FileCheck2 } from "lucide-react";

export function AvailabilityBadge({ status }) {
  if (status === "Available") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Available
      </span>
    );
  }
  if (status === "Low Stock") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
        <AlertTriangle className="h-3.5 w-3.5" />
        Low Stock
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
      <XCircle className="h-3.5 w-3.5" />
      Medicine Not Available
    </span>
  );
}

export function PrescriptionBadge({ required }) {
  if (!required) {
    return (
      <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-600">
        OTC
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700">
      <FileCheck2 className="h-3.5 w-3.5" />
      Rx Verification Required
    </span>
  );
}

export function OrderStatusBadge({ status }) {
  const styles = {
    "Order Placed": "border-sky-200 bg-sky-50 text-sky-700",
    "Pharmacy Verification": "border-amber-200 bg-amber-50 text-amber-800",
    Accepted: "border-blue-200 bg-blue-50 text-blue-700",
    Preparing: "border-indigo-200 bg-indigo-50 text-indigo-700",
    "Out for Delivery": "border-emerald-200 bg-emerald-50 text-emerald-700",
    Delivered: "border-emerald-300 bg-emerald-100 text-emerald-800",
  };
  const cls = styles[status] || "border-slate-200 bg-slate-50 text-slate-700";

  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cls}`}>
      {status}
    </span>
  );
}
