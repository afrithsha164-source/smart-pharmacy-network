import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { X, CheckCircle2, AlertCircle, PackagePlus } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { requestsApi } from "../../services/api";
import { DEFAULT_CITY, TAMIL_NADU_CITIES } from "../../constants/tamilNaduCities";

export function RequestMedicineModal({
  isOpen,
  onClose,
  initialMedicine = null,
  initialQuery = "",
  initialPharmacyId = null,
  pharmacies = [],
}) {
  const { isAuthenticated, token, user } = useAuth();
  const location = useLocation();
  const returnTo = location.pathname + location.search;

  const [medicineName, setMedicineName] = useState("");
  const [brand, setBrand] = useState("");
  const [strength, setStrength] = useState("");
  const [form, setForm] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [preferredPharmacyId, setPreferredPharmacyId] = useState("");
  const [town, setTown] = useState(DEFAULT_CITY);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [submittedRequest, setSubmittedRequest] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setError("");
    setSubmittedRequest(null);
    setMedicineName(initialMedicine?.name || initialQuery || "");
    setBrand(initialMedicine?.brand || "");
    setStrength(initialMedicine?.strength || "");
    setForm(initialMedicine?.form || "");
    setQuantity(1);
    setPreferredPharmacyId(initialPharmacyId ? String(initialPharmacyId) : "");
    setTown(user?.preferred_town || DEFAULT_CITY);
    setNotes("");
  }, [isOpen, initialMedicine, initialQuery, initialPharmacyId, user]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    const trimmedName = medicineName.trim();
    if (trimmedName.length < 2) {
      setError("Please enter a valid medicine name (at least 2 characters).");
      return;
    }
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 1000) {
      setError("Required quantity must be between 1 and 1000.");
      return;
    }

    setSubmitting(true);
    try {
      const created = await requestsApi.create(token, {
        medicine_name: trimmedName,
        brand: brand.trim() || null,
        strength: strength.trim() || null,
        form: form.trim() || null,
        quantity_requested: qty,
        preferred_pharmacy_id: preferredPharmacyId ? Number(preferredPharmacyId) : null,
        town: town.trim() || null,
        notes: notes.trim() || null,
      });
      setSubmittedRequest(created);
    } catch (err) {
      setError(err.message || "Could not submit your medicine request.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="request-medicine-title"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <PackagePlus className="h-5 w-5" />
            </div>
            <div>
              <h2 id="request-medicine-title" className="text-lg font-bold text-slate-900">
                Request Unavailable Medicine
              </h2>
              <p className="text-xs text-slate-500">
                Submit a request to notify nearby pharmacies in our network.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!isAuthenticated ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
              Please sign in or create a customer account to submit your request and track its
              status in your dashboard.
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                to="/login"
                state={{ from: returnTo }}
                onClick={onClose}
                className="flex-1 rounded-xl bg-emerald-600 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Sign In to Continue
              </Link>
              <Link
                to="/register"
                state={{ from: returnTo }}
                onClick={onClose}
                className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-center text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Create Account
              </Link>
            </div>
          </div>
        ) : submittedRequest ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
              <div className="flex items-center gap-2 text-emerald-800">
                <CheckCircle2 className="h-5 w-5" />
                <h3 className="text-base font-bold">Medicine Request Submitted</h3>
              </div>
              <p className="mt-2 text-sm text-emerald-900">
                Your request for <strong>{submittedRequest.medicine_name}</strong> (Qty:{" "}
                {submittedRequest.quantity_requested}) has been recorded.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-white/80 p-3 text-xs">
                <div>
                  <span className="text-slate-500">Request Code</span>
                  <p className="font-bold text-slate-900">{submittedRequest.request_code}</p>
                </div>
                <div>
                  <span className="text-slate-500">Current Status</span>
                  <p className="font-bold text-sky-700">{submittedRequest.status}</p>
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <Link
                to="/dashboard"
                onClick={onClose}
                className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-100"
              >
                View in Dashboard
              </Link>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Medicine Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={medicineName}
                onChange={(e) => setMedicineName(e.target.value)}
                placeholder="e.g., Oseltamivir"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Brand (optional)</label>
                <input
                  type="text"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="e.g., Tamiflu"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Strength</label>
                <input
                  type="text"
                  value={strength}
                  onChange={(e) => setStrength(e.target.value)}
                  placeholder="e.g., 75 mg"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Form</label>
                <input
                  type="text"
                  value={form}
                  onChange={(e) => setForm(e.target.value)}
                  placeholder="Tablet / Syrup"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Required Quantity <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Town / Locality</label>
                <select
                  value={town}
                  onChange={(e) => setTown(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                >
                  {TAMIL_NADU_CITIES.map((city) => (
                    <option key={city} value={city}>{city}</option>
                  ))}
                </select>
              </div>
            </div>

            {pharmacies.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Preferred Pharmacy (optional)
                </label>
                <select
                  value={preferredPharmacyId}
                  onChange={(e) => setPreferredPharmacyId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                >
                  <option value="">Any nearby town pharmacy</option>
                  {pharmacies.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.town})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Notes (do not include real patient medical information)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional packaging or delivery preference..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
              >
                {submitting ? "Submitting..." : "Submit Medicine Request"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
