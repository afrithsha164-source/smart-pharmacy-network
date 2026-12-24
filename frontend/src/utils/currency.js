const USD_TO_INR_DEMO_RATE = 83;

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatCurrency(usdAmount) {
  const amount = Number(usdAmount);
  return inrFormatter.format((Number.isFinite(amount) ? amount : 0) * USD_TO_INR_DEMO_RATE);
}