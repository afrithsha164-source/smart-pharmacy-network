export const ORDER_STATUS_STEPS = [
  {
    key: "Order Placed",
    label: "Order Placed",
    description: "Your order has been received by the selected pharmacy.",
  },
  {
    key: "Pharmacy Verification",
    label: "Pharmacy Verification",
    description: "Pharmacist reviews items and verifies prescription requirements if applicable.",
  },
  {
    key: "Accepted",
    label: "Accepted",
    description: "Pharmacy confirmed stock availability and accepted the order.",
  },
  {
    key: "Preparing",
    label: "Preparing",
    description: "Medicines are being packed carefully for dispatch or pickup.",
  },
  {
    key: "Out for Delivery",
    label: "Out for Delivery",
    description: "Order is on the way (or staged at the pharmacy pickup counter).",
  },
  {
    key: "Delivered",
    label: "Delivered",
    description: "Order has been delivered or collected.",
  },
];

export function getOrderStepIndex(status) {
  const index = ORDER_STATUS_STEPS.findIndex((s) => s.key === status);
  return index === -1 ? 0 : index;
}

export const REQUEST_STATUS_STYLES = {
  Submitted: "bg-sky-50 text-sky-700 border-sky-200",
  Reviewing: "bg-blue-50 text-blue-700 border-blue-200",
  Sourcing: "bg-amber-50 text-amber-800 border-amber-200",
  Available: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Fulfilled: "bg-emerald-100 text-emerald-800 border-emerald-300",
  Cancelled: "bg-slate-100 text-slate-600 border-slate-200",
};
