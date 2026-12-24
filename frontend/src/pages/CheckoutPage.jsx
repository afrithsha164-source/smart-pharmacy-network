import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Truck,
  Store,
  MapPin,
  Trash2,
  ShieldAlert,
  CheckCircle2,
  ShoppingBag,
  AlertCircle,
  ArrowLeft,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useOrderDraft } from "../context/OrderDraftContext";
import { addressesApi, ordersApi } from "../services/api";
import { LoadingState } from "../components/common/LoadingState";
import { EmptyState } from "../components/common/EmptyState";
import { PrescriptionBadge } from "../components/common/StatusBadge";
import { formatCurrency } from "../utils/currency";
import { DEFAULT_CITY } from "../constants/tamilNaduCities";

export function CheckoutPage() {
  const { isAuthenticated, token, user } = useAuth();
  const {
    draft,
    subtotal,
    requiresPrescription,
    updateItemQuantity,
    removeItem,
    clearDraft,
  } = useOrderDraft();
  const navigate = useNavigate();

  const [fulfillmentType, setFulfillmentType] = useState("home_delivery");
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [loadingAddresses, setLoadingAddresses] = useState(false);
  const [addressMode, setAddressMode] = useState("saved"); // "saved" | "new"
  const [selectedAddressId, setSelectedAddressId] = useState("");

  // New inline delivery address
  const [newLabel, setNewLabel] = useState("Home");
  const [recipientName, setRecipientName] = useState("");
  const [phone, setPhone] = useState("");
  const [streetAddress, setStreetAddress] = useState("");
  const [town, setTown] = useState(DEFAULT_CITY);
  const [landmark, setLandmark] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [saveNewAddress, setSaveNewAddress] = useState(true);

  const [prescriptionAck, setPrescriptionAck] = useState(false);
  const [prescriptionRef, setPrescriptionRef] = useState("");
  const [prescriptionFileName, setPrescriptionFileName] = useState("");
  const [prescriptionDocData, setPrescriptionDocData] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cod");
  const [customerNotes, setCustomerNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handlePrescriptionFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) {
      setPrescriptionFileName("");
      setPrescriptionDocData("");
      return;
    }
    if (file.size > 1024 * 1024) {
      setError("Prescription file must be smaller than 1 MB.");
      e.target.value = "";
      return;
    }
    setError("");
    const reader = new FileReader();
    reader.onload = () => {
      setPrescriptionFileName(file.name);
      setPrescriptionDocData(typeof reader.result === "string" ? reader.result : "");
    };
    reader.readAsDataURL(file);
  };

  const loadAddresses = useCallback(async () => {
    if (!token) return;
    setLoadingAddresses(true);
    try {
      const list = await addressesApi.list(token);
      setSavedAddresses(list);
      if (list.length > 0) {
        const defaultAddr = list.find((a) => a.is_default) || list[0];
        setSelectedAddressId(String(defaultAddr.id));
        setAddressMode("saved");
      } else {
        setAddressMode("new");
      }
    } catch {
      setAddressMode("new");
    } finally {
      setLoadingAddresses(false);
    }
  }, [token]);

  useEffect(() => {
    if (isAuthenticated) {
      loadAddresses();
      setRecipientName((prev) => prev || user?.full_name || "");
      setPhone((prev) => prev || user?.phone || "");
      setTown(user?.preferred_town || DEFAULT_CITY);
    }
  }, [isAuthenticated, user, loadAddresses]);

  if (!draft.pharmacy || draft.items.length === 0) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <EmptyState
          icon={ShoppingBag}
          title="No medicines selected for order"
          description="Search for an available medicine or inspect a nearby pharmacy to start your Home Delivery or Self Pickup order."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link
                to="/find-medicines"
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Find Medicines
              </Link>
              <Link
                to="/nearby-pharmacies"
                className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Browse Pharmacies
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  const deliveryFee =
    fulfillmentType === "home_delivery" ? Number(draft.pharmacy.delivery_fee || 0) : 0;
  const totalAmount = subtotal + deliveryFee;

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    setError("");

    if (!isAuthenticated) {
      navigate("/login", { state: { from: "/checkout" } });
      return;
    }

    if (requiresPrescription && !prescriptionAck) {
      setError(
        "Please acknowledge that prescription-required medicines are subject to pharmacist verification and applicable regulations."
      );
      return;
    }

    const payload = {
      pharmacy_id: draft.pharmacy.pharmacy_id,
      fulfillment_type: fulfillmentType,
      prescription_acknowledged: requiresPrescription ? prescriptionAck : false,
      prescription_reference: prescriptionRef.trim() || null,
      prescription_file_name: prescriptionFileName || null,
      prescription_document_data: prescriptionDocData || null,
      payment_method: paymentMethod,
      customer_notes: customerNotes.trim() || null,
      items: draft.items.map((item) => ({
        medicine_id: item.medicine_id,
        quantity: item.quantity,
      })),
    };

    if (fulfillmentType === "home_delivery") {
      if (addressMode === "saved" && selectedAddressId) {
        payload.delivery_address_id = Number(selectedAddressId);
      } else {
        if (!recipientName.trim() || !phone.trim() || !streetAddress.trim() || !postalCode.trim()) {
          setError("Please complete all required delivery address fields.");
          return;
        }
        payload.new_delivery_address = {
          label: newLabel.trim() || "Home",
          recipient_name: recipientName.trim(),
          phone: phone.trim(),
          street_address: streetAddress.trim(),
          town: town.trim(),
          landmark: landmark.trim() || null,
          postal_code: postalCode.trim(),
          is_default: savedAddresses.length === 0,
          save_address: saveNewAddress,
        };
      }
    }

    setSubmitting(true);
    try {
      const createdOrder = await ordersApi.create(token, payload);
      clearDraft();
      navigate(`/orders/${createdOrder.id}`, {
        state: { justPlaced: true },
        replace: true,
      });
    } catch (err) {
      setError(err.message || "Could not place your order. Please review your details.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <Link
        to="/find-medicines"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-emerald-700"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Medicine Search
      </Link>

      <h1 className="mt-3 text-2xl font-bold text-slate-900 sm:text-3xl">
        Review &amp; Place Order
      </h1>
      <p className="mt-1 text-sm text-slate-600">
        Order fulfilled by <strong>{draft.pharmacy.pharmacy_name}</strong> ({draft.pharmacy.address_line}
        , {draft.pharmacy.town}).
      </p>

      {!isAuthenticated && (
        <div className="mt-5 flex flex-col justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 sm:flex-row sm:items-center">
          <div className="text-sm text-sky-900">
            <strong>Sign in required to place order:</strong> Your selected items are saved while
            you sign in or register.
          </div>
          <Link
            to="/login"
            state={{ from: "/checkout" }}
            className="shrink-0 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
          >
            Sign In / Demo Login
          </Link>
        </div>
      )}

      {error && (
        <div className="mt-5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handlePlaceOrder} className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Items, Fulfillment, Address, Prescription Verification */}
        <div className="space-y-6 lg:col-span-7">
          {/* Selected Medicines */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-bold text-slate-900">1. Selected Medicines</h2>
            <div className="mt-4 divide-y divide-slate-100">
              {draft.items.map((item) => (
                <div
                  key={item.medicine_id}
                  className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{item.name}</span>
                      <PrescriptionBadge required={item.requires_prescription} />
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {item.brand} • {item.strength} • {item.form}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {formatCurrency(item.unit_price)} each (max sample qty: {item.max_quantity})
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="flex items-center rounded-xl border border-slate-300 bg-white">
                      <button
                        type="button"
                        onClick={() => updateItemQuantity(item.medicine_id, item.quantity - 1)}
                        className="px-2.5 py-1 text-sm font-bold text-slate-600 hover:bg-slate-100"
                        aria-label="Decrease quantity"
                      >
                        -
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={item.max_quantity}
                        value={item.quantity}
                        onChange={(e) => updateItemQuantity(item.medicine_id, e.target.value)}
                        className="w-12 border-x border-slate-200 py-1 text-center text-sm font-semibold text-slate-900 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => updateItemQuantity(item.medicine_id, item.quantity + 1)}
                        className="px-2.5 py-1 text-sm font-bold text-slate-600 hover:bg-slate-100"
                        aria-label="Increase quantity"
                      >
                        +
                      </button>
                    </div>

                    <span className="w-16 text-right text-sm font-bold text-slate-900">
                      {formatCurrency(item.unit_price * item.quantity)}
                    </span>

                    <button
                      type="button"
                      onClick={() => removeItem(item.medicine_id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label={`Remove ${item.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Fulfillment Method */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-bold text-slate-900">2. Choose Fulfillment Option</h2>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setFulfillmentType("home_delivery")}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                  fulfillmentType === "home_delivery"
                    ? "border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-100"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <Truck
                  className={`mt-0.5 h-5 w-5 ${
                    fulfillmentType === "home_delivery" ? "text-emerald-600" : "text-slate-400"
                  }`}
                />
                <div>
                  <span className="block text-sm font-bold text-slate-900">Home Delivery</span>
                  <span className="mt-0.5 block text-xs text-slate-600">
                    Delivered to your town address (+
                    {formatCurrency(draft.pharmacy.delivery_fee || 0)})
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setFulfillmentType("self_pickup")}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                  fulfillmentType === "self_pickup"
                    ? "border-sky-500 bg-sky-50/70 ring-2 ring-sky-100"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <Store
                  className={`mt-0.5 h-5 w-5 ${
                    fulfillmentType === "self_pickup" ? "text-sky-600" : "text-slate-400"
                  }`}
                />
                <div>
                  <span className="block text-sm font-bold text-slate-900">Self Pickup</span>
                  <span className="mt-0.5 block text-xs text-slate-600">
                    Collect at {draft.pharmacy.pharmacy_name} ({formatCurrency(0)} fee)
                  </span>
                </div>
              </button>
            </div>
          </section>

          {/* Delivery Address (Home Delivery) */}
          {fulfillmentType === "home_delivery" && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">3. Delivery Address</h2>
                {savedAddresses.length > 0 && (
                  <div className="flex gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setAddressMode("saved")}
                      className={`rounded-lg px-3 py-1.5 font-semibold ${
                        addressMode === "saved"
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      Saved Addresses ({savedAddresses.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddressMode("new")}
                      className={`rounded-lg px-3 py-1.5 font-semibold ${
                        addressMode === "new"
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      + New Address
                    </button>
                  </div>
                )}
              </div>

              {loadingAddresses ? (
                <div className="mt-4">
                  <LoadingState message="Loading saved delivery addresses..." />
                </div>
              ) : addressMode === "saved" && savedAddresses.length > 0 ? (
                <div className="mt-4 space-y-2.5">
                  {savedAddresses.map((addr) => (
                    <label
                      key={addr.id}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                        selectedAddressId === String(addr.id)
                          ? "border-emerald-500 bg-emerald-50/50"
                          : "border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="savedAddress"
                        value={addr.id}
                        checked={selectedAddressId === String(addr.id)}
                        onChange={(e) => setSelectedAddressId(e.target.value)}
                        className="mt-1 text-emerald-600 focus:ring-emerald-500"
                      />
                      <div className="text-sm">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900">{addr.label}</span>
                          {addr.is_default && (
                            <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                              Default
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-700">
                          {addr.recipient_name} • {addr.phone}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {addr.street_address}, {addr.town} {addr.postal_code}
                          {addr.landmark ? ` (${addr.landmark})` : ""}
                        </p>
                      </div>
                    </label>
                  ))}
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Address Label
                    </label>
                    <input
                      type="text"
                      value={newLabel}
                      onChange={(e) => setNewLabel(e.target.value)}
                      placeholder="Home / Work"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Recipient Name *
                    </label>
                    <input
                      type="text"
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Phone *</label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Town *</label>
                    <input
                      type="text"
                      value={town}
                      onChange={(e) => setTown(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Street Address *
                    </label>
                    <input
                      type="text"
                      value={streetAddress}
                      onChange={(e) => setStreetAddress(e.target.value)}
                      placeholder="House / Street / Apartment"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Landmark</label>
                    <input
                      type="text"
                      value={landmark}
                      onChange={(e) => setLandmark(e.target.value)}
                      placeholder="Optional"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Postal Code *
                    </label>
                    <input
                      type="text"
                      value={postalCode}
                      onChange={(e) => setPostalCode(e.target.value)}
                      placeholder="02140"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={saveNewAddress}
                      onChange={(e) => setSaveNewAddress(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                    />
                    Save this address to my customer profile
                  </label>
                </div>
              )}
            </section>
          )}

          {/* Prescription Verification & Notes */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-bold text-slate-900">
              {fulfillmentType === "home_delivery" ? "4." : "3."} Pharmacist Verification &amp;
              Order Notes
            </h2>

            {requiresPrescription && (
              <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-xs text-sky-900">
                <div className="flex items-center gap-2 font-bold text-sky-900">
                  <ShieldAlert className="h-4 w-4 text-sky-600" />
                  Prescription Verification Required
                </div>
                <p className="mt-1.5 leading-relaxed">
                  One or more medicines in this order require a prescription. Dispensing is strictly
                  subject to licensed pharmacist verification and applicable regulations. Do not
                  enter real patient personal health information in this demo.
                </p>

                <div className="mt-3">
                  <label className="block font-semibold text-sky-900">
                    Sample Prescription Reference (optional placeholder)
                  </label>
                  <input
                    type="text"
                    value={prescriptionRef}
                    onChange={(e) => setPrescriptionRef(e.target.value)}
                    placeholder="e.g., DEMO-RX-2026"
                    className="mt-1 w-full rounded-lg border border-sky-200 bg-white px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div className="mt-3">
                  <label className="block font-semibold text-sky-900">
                    Upload Prescription (Image or PDF, max 1 MB)
                  </label>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={handlePrescriptionFileChange}
                    className="mt-1 block w-full rounded-lg border border-sky-200 bg-white px-3 py-1.5 text-xs text-slate-700"
                  />
                  {prescriptionFileName && (
                    <p className="mt-1 text-[11px] font-semibold text-emerald-700">
                      Attached: {prescriptionFileName}
                    </p>
                  )}
                </div>

                <label className="mt-3 flex cursor-pointer items-start gap-2 font-semibold text-sky-950">
                  <input
                    type="checkbox"
                    checked={prescriptionAck}
                    onChange={(e) => setPrescriptionAck(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-sky-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>
                    I acknowledge that prescription-required medicines are subject to pharmacist
                    verification and applicable regulations before acceptance and dispensing.
                  </span>
                </label>
              </div>
            )}

            <div className="mt-4">
              <label className="block text-xs font-semibold text-slate-700">
                Payment Method
              </label>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {[
                  { id: "cod", label: "Cash on Delivery" },
                  { id: "upi", label: "UPI (Prepaid)" },
                  { id: "card", label: "Card (Prepaid)" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPaymentMethod(opt.id)}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      paymentMethod === opt.id
                        ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {paymentMethod !== "cod" && (
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Simulated prepaid demo payment; marked as refunded automatically if a pharmacist rejects the Rx order.
                </p>
              )}
            </div>

            <div className="mt-4">
              <label className="block text-xs font-semibold text-slate-700">
                Delivery / Pickup Notes (optional)
              </label>
              <textarea
                rows={2}
                value={customerNotes}
                onChange={(e) => setCustomerNotes(e.target.value)}
                placeholder="e.g., Ring doorbell on arrival"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </section>
        </div>

        {/* Right Column: Review Order Summary */}
        <aside className="lg:col-span-5">
          <div className="sticky top-20 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900">Order Review</h2>

            <div className="mt-4 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-700">
              <div className="flex items-center gap-1.5 font-bold text-slate-900">
                <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                {draft.pharmacy.pharmacy_name}
              </div>
              <p className="mt-1">
                {draft.pharmacy.address_line}, {draft.pharmacy.town}
              </p>
              <p className="mt-0.5 text-slate-500">{draft.pharmacy.phone}</p>
            </div>

            <div className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Fulfillment</span>
                <span className="font-semibold text-slate-900">
                  {fulfillmentType === "home_delivery" ? "Home Delivery" : "Self Pickup"}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Items Subtotal</span>
                <span className="font-semibold text-slate-900">{formatCurrency(subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Delivery Fee</span>
                <span className="font-semibold text-slate-900">{formatCurrency(deliveryFee)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-bold text-slate-900">
                <span>Total (Sample Demo)</span>
                <span className="text-emerald-700">{formatCurrency(totalAmount)}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting
                ? "Placing Order..."
                : isAuthenticated
                ? "Place Order"
                : "Sign In to Place Order"}
            </button>
          </div>
        </aside>
      </form>
    </div>
  );
}
