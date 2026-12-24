import { Check, Clock } from "lucide-react";
import { ORDER_STATUS_STEPS, getOrderStepIndex } from "../../constants/orderStatuses";

export function OrderTrackerStepper({ currentStatus, statusHistory = [], fulfillmentType = "home_delivery" }) {
  const currentIdx = getOrderStepIndex(currentStatus);

  const historyByStatus = new Map();
  statusHistory.forEach((entry) => {
    historyByStatus.set(entry.status, entry);
  });

  return (
    <div className="space-y-6">
      {/* 6-Stage Horizontal/Vertical Stepper */}
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6" aria-label="Order tracking progress">
        {ORDER_STATUS_STEPS.map((step, idx) => {
          const isCompleted = idx < currentIdx || (idx === ORDER_STATUS_STEPS.length - 1 && currentIdx === idx);
          const isCurrent = idx === currentIdx && !(idx === ORDER_STATUS_STEPS.length - 1);
          const historyItem = historyByStatus.get(step.key);

          const stepTitle =
            fulfillmentType === "self_pickup" && step.key === "Out for Delivery"
              ? "Out for Delivery / Ready for Pickup"
              : step.label;

          return (
            <li
              key={step.key}
              className={`relative flex flex-col rounded-xl border p-3.5 transition ${
                isCompleted
                  ? "border-emerald-200 bg-emerald-50/70"
                  : isCurrent
                  ? "border-sky-300 bg-sky-50/80 ring-2 ring-sky-100"
                  : "border-slate-200 bg-slate-50/50"
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    isCompleted
                      ? "bg-emerald-600 text-white"
                      : isCurrent
                      ? "bg-sky-600 text-white"
                      : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {isCompleted ? <Check className="h-3.5 w-3.5" /> : idx + 1}
                </span>
                <span
                  className={`text-xs font-bold ${
                    isCompleted
                      ? "text-emerald-900"
                      : isCurrent
                      ? "text-sky-900"
                      : "text-slate-500"
                  }`}
                >
                  {stepTitle}
                </span>
              </div>

              <p className="mt-2 text-[11px] leading-relaxed text-slate-600">
                {historyItem?.note || step.description}
              </p>

              {historyItem?.created_at && (
                <span className="mt-auto pt-2 inline-flex items-center gap-1 text-[10px] font-medium text-slate-500">
                  <Clock className="h-3 w-3" />
                  {new Date(historyItem.created_at).toLocaleString()}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
