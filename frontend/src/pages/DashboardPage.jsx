import { useCallback, useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import {
  User,
  Package,
  Clock,
  FilePlus2,
  MapPin,
  History,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  BellRing,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useOrderDraft } from "../context/OrderDraftContext";
import { addressesApi, ordersApi, remindersApi, requestsApi } from "../services/api";
import { OrderStatusBadge } from "../components/common/StatusBadge";
import { REQUEST_STATUS_STYLES } from "../constants/orderStatuses";
import { LoadingState } from "../components/common/LoadingState";
import { EmptyState } from "../components/common/EmptyState";
import { ErrorState } from "../components/common/ErrorState";
import { RequestMedicineModal } from "../components/pharmacy/RequestMedicineModal";
import { formatCurrency } from "../utils/currency";
import { DEFAULT_CITY, TAMIL_NADU_CITIES } from "../constants/tamilNaduCities";

export function DashboardPage() {
  const { user, token, updateProfile } = useAuth();
  const { clearDraft, selectMedicineForOrder } = useOrderDraft();
  const navigate = useNavigate();

  const [orders, setOrders] = useState([]);
  const [requests, setRequests] = useState([]);
  const [addresses, setAddresses] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [reminderName, setReminderName] = useState("");
  const [reminderInterval, setReminderInterval] = useState(30);
  const [reminderSchedule, setReminderSchedule] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Profile form state
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [preferredTown, setPreferredTown] = useState(user?.preferred_town || DEFAULT_CITY);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState("");
  const [profileError, setProfileError] = useState("");

  // Address form state
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [addrForm, setAddrForm] = useState({
    label: "Home",
    recipient_name: user?.full_name || "",
    phone: user?.phone || "",
    street_address: "",
    town: DEFAULT_CITY,
    landmark: "",
    postal_code: "",
    is_default: false,
  });
  const [addrError, setAddrError] = useState("");
  const [savingAddr, setSavingAddr] = useState(false);

  // Request modal
  const [requestModalOpen, setRequestModalOpen] = useState(false);

  const loadDashboardData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError("");
    try {
      const [orderList, reqList, addrList, remList] = await Promise.all([
        ordersApi.listMine(token, "all"),
        requestsApi.listMine(token),
        addressesApi.list(token),
        remindersApi.list(token).catch(() => []),
      ]);
      setOrders(orderList);
      setRequests(reqList);
      setAddresses(addrList);
      setReminders(remList);
    } catch (err) {
      setError(err.message || "Unable to load dashboard data.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (user) {
      setFullName(user.full_name || "");
      setPhone(user.phone || "");
      setPreferredTown(user.preferred_town || DEFAULT_CITY);
      setAddrForm((prev) => ({
        ...prev,
        recipient_name: prev.recipient_name || user.full_name || "",
        phone: prev.phone || user.phone || "",
      }));
    }
  }, [user]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileError("");
    setProfileMessage("");
    setSavingProfile(true);
    try {
      await updateProfile({
        full_name: fullName.trim(),
        phone: phone.trim(),
        preferred_town: preferredTown,
      });
      setProfileMessage("Profile updated successfully.");
    } catch (err) {
      setProfileError(err.message || "Could not update profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCreateAddress = async (e) => {
    e.preventDefault();
    setAddrError("");
    setSavingAddr(true);
    try {
      const created = await addressesApi.create(token, {
        ...addrForm,
        landmark: addrForm.landmark.trim() || null,
      });
      setAddresses((prev) => (created.is_default ? [created, ...prev.map((a) => ({ ...a, is_default: false }))] : [created, ...prev]));
      setShowAddressForm(false);
      setAddrForm({
        label: "Home",
        recipient_name: user?.full_name || "",
        phone: user?.phone || "",
        street_address: "",
        town: preferredTown || DEFAULT_CITY,
        landmark: "",
        postal_code: "",
        is_default: false,
      });
    } catch (err) {
      setAddrError(err.message || "Could not save delivery address.");
    } finally {
      setSavingAddr(false);
    }
  };

  const handleDeleteAddress = async (id) => {
    try {
      await addressesApi.remove(token, id);
      loadDashboardData();
    } catch (err) {
      setAddrError(err.message || "Could not delete address.");
    }
  };

  const handleAddReminder = async (e) => {
    e.preventDefault();
    if (!reminderName.trim()) return;
    try {
      const created = await remindersApi.create(token, {
        medicine_name: reminderName.trim(),
        dosage_schedule: reminderSchedule.trim() || null,
        interval_days: Number(reminderInterval) || 30,
      });
      setReminders((prev) => [created, ...prev]);
      setReminderName("");
      setReminderSchedule("");
      setReminderInterval(30);
    } catch (err) {
      setError(err.message || "Could not save refill reminder.");
    }
  };

  const handleDeleteReminder = async (id) => {
    try {
      await remindersApi.remove(token, id);
      setReminders((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setError(err.message || "Could not delete reminder.");
    }
  };

  const handleQuickReorder = async (orderId) => {
    try {
      const payload = await ordersApi.getReorderDraft(token, orderId);
      if (payload.items && payload.items.length > 0) {
        clearDraft();
        payload.items.forEach((item) => {
          selectMedicineForOrder(payload.pharmacy, item, item.quantity, true);
        });
        navigate("/checkout");
      } else {
        setError("None of the medicines from that order are currently in stock.");
      }
    } catch (err) {
      setError(err.message || "Could not prepare reorder.");
    }
  };

  const activeOrders = orders.filter((o) => o.status !== "Delivered");
  const recentOrders = orders.slice(0, 3);
  const completedOrders = orders.filter((o) => o.status === "Delivered");

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <LoadingState message="Loading your customer dashboard..." />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Welcome Banner */}
      <div className="medvox-navy-banner flex flex-col justify-between gap-4 rounded-3xl p-6 text-white shadow-lg shadow-navy-900/15 sm:flex-row sm:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-emerald-300 ring-1 ring-white/15">
            <User className="h-3.5 w-3.5" />
            MedVox Customer Account
          </span>
          <h1 className="mt-2.5 text-2xl font-extrabold text-white sm:text-3xl">
            Welcome, {user?.full_name}
          </h1>
          <p className="mt-1 text-sm text-navy-100">
            Manage your profile, active orders, refill reminders, medicine requests, and saved
            delivery addresses.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link
            to="/find-medicines"
            className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-400"
          >
            Find Medicines
          </Link>
          <button
            type="button"
            onClick={() => setRequestModalOpen(true)}
            className="rounded-xl border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
          >
            + Request Unavailable Medicine
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-6">
          <ErrorState message={error} onRetry={loadDashboardData} />
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-medium text-slate-500">Active Orders</span>
          <p className="mt-1 text-2xl font-bold text-sky-700">{activeOrders.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-medium text-slate-500">Total Order History</span>
          <p className="mt-1 text-2xl font-bold text-slate-900">{orders.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-medium text-slate-500">Medicine Requests</span>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{requests.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-medium text-slate-500">Saved Addresses</span>
          <p className="mt-1 text-2xl font-bold text-slate-900">{addresses.length}</p>
        </div>
      </div>

      {/* Main Dashboard Grid */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left 7 cols: Active Orders, Recent Orders, Order History, Medicine Requests */}
        <div className="space-y-6 lg:col-span-7">
          {/* Active Orders */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Clock className="h-4 w-4 text-sky-600" />
                Active Orders ({activeOrders.length})
              </h2>
              <Link to="/my-orders" className="text-xs font-semibold text-sky-700 hover:underline">
                View All
              </Link>
            </div>
            <div className="mt-4 space-y-3">
              {activeOrders.length === 0 ? (
                <EmptyState
                  icon={Package}
                  title="No active orders"
                  description="Active Home Delivery or Self Pickup orders will show live stage progress here."
                />
              ) : (
                activeOrders.map((order) => (
                  <Link
                    key={order.id}
                    to={`/orders/${order.id}`}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 transition hover:border-sky-300 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {order.order_number}
                        </span>
                        <OrderStatusBadge status={order.status} />
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        {order.pharmacy_name} • {order.items.length} item(s) • {formatCurrency(order.total_amount)}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700">
                      Track 6 Steps
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </Link>
                ))
              )}
            </div>
          </section>

          {/* Recent Orders */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Package className="h-4 w-4 text-emerald-600" />
              Recent Orders
            </h2>
            <div className="mt-4 space-y-2.5">
              {recentOrders.length === 0 ? (
                <p className="text-xs text-slate-500">You have not placed any orders yet.</p>
              ) : (
                recentOrders.map((order) => (
                  <div
                    key={order.id}
                    className="flex items-center justify-between rounded-xl border border-slate-100 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <Link
                        to={`/orders/${order.id}`}
                        className="font-bold text-slate-900 hover:text-emerald-700"
                      >
                        {order.order_number}
                      </Link>
                      <span className="ml-2 text-slate-500">{order.pharmacy_name}</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <OrderStatusBadge status={order.status} />
                      <span className="font-bold text-slate-800">
                        {formatCurrency(order.total_amount)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Medicine Requests */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <FilePlus2 className="h-4 w-4 text-sky-600" />
                Medicine Requests ({requests.length})
              </h2>
              <button
                type="button"
                onClick={() => setRequestModalOpen(true)}
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                + New Request
              </button>
            </div>
            <div className="mt-4 space-y-2.5">
              {requests.length === 0 ? (
                <EmptyState
                  icon={FilePlus2}
                  title="No unavailable medicine requests"
                  description="If a medicine is out of stock locally, submit a request and track updates here."
                />
              ) : (
                requests.map((req) => (
                  <div
                    key={req.id}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {req.medicine_name}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            REQUEST_STATUS_STYLES[req.status] ||
                            "border-slate-200 bg-slate-100 text-slate-700"
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        {req.request_code} • Qty: {req.quantity_requested}
                        {req.strength ? ` • ${req.strength}` : ""}
                        {req.preferred_pharmacy_name ? ` • ${req.preferred_pharmacy_name}` : ""}
                      </p>
                    </div>
                    <span className="text-[11px] text-slate-400">
                      {new Date(req.created_at).toLocaleDateString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Completed / Full Order History */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <History className="h-4 w-4 text-slate-600" />
                Order History ({orders.length})
              </h2>
              <span className="text-xs text-slate-500">{completedOrders.length} delivered</span>
            </div>
            <div className="mt-4 overflow-x-auto">
              {orders.length === 0 ? (
                <p className="text-xs text-slate-500">No historical orders yet.</p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="pb-2 font-semibold">Order #</th>
                      <th className="pb-2 font-semibold">Pharmacy</th>
                      <th className="pb-2 font-semibold">Status</th>
                      <th className="pb-2 text-right font-semibold">Total</th>
                      <th className="pb-2 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {orders.map((order) => (
                      <tr key={order.id}>
                        <td className="py-2.5 font-semibold text-sky-700">
                          <Link to={`/orders/${order.id}`} className="hover:underline">
                            {order.order_number}
                          </Link>
                        </td>
                        <td className="py-2.5 text-slate-700">{order.pharmacy_name}</td>
                        <td className="py-2.5">
                          <OrderStatusBadge status={order.status} />
                        </td>
                        <td className="py-2.5 text-right font-bold text-slate-900">
                          {formatCurrency(order.total_amount)}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleQuickReorder(order.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Reorder
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>

        {/* Right 5 cols: Customer Profile + Saved Delivery Addresses */}
        <div className="space-y-6 lg:col-span-5">
          {/* Customer Profile */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <User className="h-4 w-4 text-emerald-600" />
              Customer Profile
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Signed in as <strong>{user?.email}</strong> ({user?.role})
            </p>

            {profileMessage && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4" />
                {profileMessage}
              </div>
            )}
            {profileError && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
                <AlertCircle className="h-4 w-4" />
                {profileError}
              </div>
            )}

            <form onSubmit={handleSaveProfile} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Phone Number</label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Preferred Town</label>
                <select
                  value={preferredTown}
                  onChange={(e) => setPreferredTown(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                >
                  {TAMIL_NADU_CITIES.map((city) => (
                    <option key={city} value={city}>{city}</option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={savingProfile}
                className="w-full rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {savingProfile ? "Saving..." : "Update Profile"}
              </button>
            </form>
          </section>

          {/* Saved Delivery Addresses */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <MapPin className="h-4 w-4 text-sky-600" />
                Saved Delivery Addresses
              </h2>
              <button
                type="button"
                onClick={() => setShowAddressForm((s) => !s)}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Address
              </button>
            </div>

            {addrError && (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
                {addrError}
              </div>
            )}

            {showAddressForm && (
              <form
                onSubmit={handleCreateAddress}
                className="mt-4 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
              >
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Label (Home, Work)"
                    value={addrForm.label}
                    onChange={(e) => setAddrForm({ ...addrForm, label: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Recipient Name"
                    value={addrForm.recipient_name}
                    onChange={(e) =>
                      setAddrForm({ ...addrForm, recipient_name: e.target.value })
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="tel"
                    required
                    placeholder="Phone"
                    value={addrForm.phone}
                    onChange={(e) => setAddrForm({ ...addrForm, phone: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Town"
                    value={addrForm.town}
                    onChange={(e) => setAddrForm({ ...addrForm, town: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <input
                  type="text"
                  required
                  placeholder="Street Address"
                  value={addrForm.street_address}
                  onChange={(e) => setAddrForm({ ...addrForm, street_address: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Landmark (optional)"
                    value={addrForm.landmark}
                    onChange={(e) => setAddrForm({ ...addrForm, landmark: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Postal Code"
                    value={addrForm.postal_code}
                    onChange={(e) => setAddrForm({ ...addrForm, postal_code: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={addrForm.is_default}
                    onChange={(e) => setAddrForm({ ...addrForm, is_default: e.target.checked })}
                  />
                  Set as default delivery address
                </label>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAddressForm(false)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingAddr}
                    className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    {savingAddr ? "Saving..." : "Save Address"}
                  </button>
                </div>
              </form>
            )}

            <div className="mt-4 space-y-2.5">
              {addresses.length === 0 ? (
                <p className="text-xs text-slate-500">No saved delivery addresses yet.</p>
              ) : (
                addresses.map((addr) => (
                  <div
                    key={addr.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{addr.label}</span>
                        {addr.is_default && (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            Default
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-slate-700">
                        {addr.recipient_name} • {addr.phone}
                      </p>
                      <p className="mt-0.5 text-slate-500">
                        {addr.street_address}, {addr.town} {addr.postal_code}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteAddress(addr.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label={`Delete ${addr.label}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Refill Reminders */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <BellRing className="h-4 w-4 text-emerald-600" />
              Medicine Refill Reminders ({reminders.length})
            </h2>
            <form onSubmit={handleAddReminder} className="mt-3 space-y-2">
              <input
                type="text"
                required
                value={reminderName}
                onChange={(e) => setReminderName(e.target.value)}
                placeholder="Medicine name (e.g., Metformin 500 mg)"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={reminderSchedule}
                  onChange={(e) => setReminderSchedule(e.target.value)}
                  placeholder="Schedule note (e.g., 1 tab after dinner)"
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                />
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={reminderInterval}
                  onChange={(e) => setReminderInterval(e.target.value)}
                  className="w-20 rounded-xl border border-slate-300 px-2.5 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                  title="Days between refills"
                />
                <button
                  type="submit"
                  className="shrink-0 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Add
                </button>
              </div>
            </form>
            <div className="mt-3 space-y-2">
              {reminders.length === 0 ? (
                <p className="text-xs text-slate-500">No refill reminders configured yet.</p>
              ) : (
                reminders.map((rem) => (
                  <div
                    key={rem.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-900">{rem.medicine_name}</p>
                      <p className="mt-0.5 text-slate-600">
                        Every {rem.interval_days} days
                        {rem.dosage_schedule ? ` · ${rem.dosage_schedule}` : ""}
                      </p>
                      <p className="mt-0.5 text-[11px] text-emerald-700">
                        Next refill: {new Date(rem.next_refill_at).toLocaleDateString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteReminder(rem.id)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label={`Delete reminder ${rem.medicine_name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>

      <RequestMedicineModal
        isOpen={requestModalOpen}
        onClose={() => {
          setRequestModalOpen(false);
          loadDashboardData();
        }}
      />
    </div>
  );
}
