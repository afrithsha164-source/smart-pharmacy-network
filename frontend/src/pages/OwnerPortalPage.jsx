import { useCallback, useEffect, useState } from "react";
import {
  Building2,
  ClipboardList,
  Package,
  FilePlus2,
  ThermometerSnowflake,
  TrendingUp,
  LogOut,
  Plus,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Sparkles,
  RefreshCw,
  BarChart3,
  Settings,
  Trash2,
  Download,
} from "lucide-react";
import { ownerApi, portalAuthApi } from "../services/api";
import { formatCurrency } from "../utils/currency";
import { OrderStatusBadge } from "../components/common/StatusBadge";

const PORTAL_TOKEN_KEY = "medvox_portal_token";

const ORDER_STAGES = [
  "Order Placed",
  "Pharmacy Verification",
  "Accepted",
  "Preparing",
  "Out for Delivery",
  "Delivered",
  "Rejected",
];

const REQUEST_STATUSES = [
  "Submitted",
  "Reviewing",
  "Sourcing",
  "Available",
  "Fulfilled",
  "Cancelled",
];

export function OwnerPortalPage() {
  const [token, setToken] = useState(() => localStorage.getItem(PORTAL_TOKEN_KEY) || "");
  const [user, setUser] = useState(null);
  const [authMode, setAuthMode] = useState("login"); // login | register
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  const [activeTab, setActiveTab] = useState("orders");
  const [pharmacies, setPharmacies] = useState([]);
  const [selectedPharmacyId, setSelectedPharmacyId] = useState(null);
  const [orders, setOrders] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [requests, setRequests] = useState([]);
  const [iotReadings, setIotReadings] = useState([]);
  const [forecasts, setForecasts] = useState([]);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [busy, setBusy] = useState(false);

  // Order rider/ETA/rejection state
  const [riderForm, setRiderForm] = useState({});

  // New pharmacy branch form
  const [showBranchForm, setShowBranchForm] = useState(false);
  const [branchForm, setBranchForm] = useState({
    name: "",
    license_number: "",
    town: "Chennai",
    locality: "Kelambakkam",
    address_line: "",
    postal_code: "603103",
    phone: "+91-90000-0201",
    email: "",
    opening_hours: "Daily 8:00 AM - 10:00 PM",
    latitude: "12.7871",
    longitude: "80.2200",
    delivery_fee: "30",
    is_24_hours: false,
  });

  // Inventory add form
  const [invForm, setInvForm] = useState({
    medicine_name: "",
    brand: "",
    strength: "",
    form: "Tablet",
    approximate_quantity: 25,
    unit_price: "45.00",
    reorder_threshold: 10,
    storage_zone: "Main Shelf",
    batch_number: "",
    expiry_date: "",
    requires_prescription: false,
    requires_cold_chain: false,
  });

  const [analyticsPeriod, setAnalyticsPeriod] = useState("weekly");
  const [analytics, setAnalytics] = useState(null);
  const [profileForm, setProfileForm] = useState({
    name: "",
    phone: "",
    opening_hours: "",
    delivery_fee: "25.00",
    supports_delivery: true,
    supports_pickup: true,
    is_24_hours: false,
  });

  // IoT sensor reading form
  const [iotForm, setIotForm] = useState({
    sensor_id: "FRIDGE-A1",
    storage_zone: "Insulin Cold Fridge (2-8C)",
    temperature_c: "4.6",
    humidity_pct: "48",
  });

  const loadPortalSession = useCallback(async (activeToken) => {
    if (!activeToken) {
      setUser(null);
      return;
    }
    try {
      const profile = await portalAuthApi.me(activeToken);
      setUser(profile);
    } catch {
      localStorage.removeItem(PORTAL_TOKEN_KEY);
      setToken("");
      setUser(null);
    }
  }, []);

  useEffect(() => {
    loadPortalSession(token);
  }, [token, loadPortalSession]);

  const loadOwnerData = useCallback(
    async (activeToken = token, branchId = selectedPharmacyId) => {
      if (!activeToken) return;
      setErrorMessage("");
      try {
        const branchList = await ownerApi.listPharmacies(activeToken);
        setPharmacies(branchList);
        const resolvedId =
          branchId && branchList.some((p) => p.id === branchId)
            ? branchId
            : branchList[0]?.id || null;
        setSelectedPharmacyId(resolvedId);

        const [orderList, reqList] = await Promise.all([
          ownerApi.listOrders(activeToken, resolvedId || undefined),
          ownerApi.listRequests(activeToken),
        ]);
        setOrders(orderList);
        setRequests(reqList);

        if (resolvedId) {
          const activeBranch = branchList.find((p) => p.id === resolvedId);
          if (activeBranch) {
            setProfileForm({
              name: activeBranch.name || "",
              phone: activeBranch.phone || "",
              opening_hours: activeBranch.opening_hours || "",
              delivery_fee: String(activeBranch.delivery_fee ?? "25.00"),
              supports_delivery: Boolean(activeBranch.supports_delivery),
              supports_pickup: Boolean(activeBranch.supports_pickup),
              is_24_hours: Boolean(activeBranch.is_24_hours),
            });
          }
          const [invList, readings, reportData] = await Promise.all([
            ownerApi.getInventory(activeToken, resolvedId),
            ownerApi.listIoTReadings(activeToken, resolvedId),
            ownerApi.getAnalytics(activeToken, resolvedId, analyticsPeriod).catch(() => null),
          ]);
          setInventory(invList);
          setIotReadings(readings);
          setAnalytics(reportData);
        } else {
          setInventory([]);
          setIotReadings([]);
          setAnalytics(null);
        }
      } catch (err) {
        setErrorMessage(err.message || "Unable to load owner portal data.");
      }
    },
    [token, selectedPharmacyId, analyticsPeriod]
  );

  useEffect(() => {
    if (user && token) {
      loadOwnerData(token, selectedPharmacyId);
    }
  }, [user, token, selectedPharmacyId, loadOwnerData]);

  const handlePortalAuth = async (e) => {
    e.preventDefault();
    setAuthError("");
    setAuthLoading(true);
    try {
      const res =
        authMode === "login"
          ? await portalAuthApi.login({ email: email.trim(), password })
          : await portalAuthApi.registerOwner({ email: email.trim(), password });
      localStorage.setItem(PORTAL_TOKEN_KEY, res.access_token);
      setToken(res.access_token);
      setUser(res.user);
    } catch (err) {
      setAuthError(err.message || "Authentication failed.");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(PORTAL_TOKEN_KEY);
    setToken("");
    setUser(null);
    setPharmacies([]);
    setOrders([]);
    setInventory([]);
  };

  const handleCreateBranch = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const created = await ownerApi.createPharmacy(token, {
        ...branchForm,
        latitude: Number(branchForm.latitude),
        longitude: Number(branchForm.longitude),
        delivery_fee: Number(branchForm.delivery_fee) || 0,
      });
      setShowBranchForm(false);
      setSelectedPharmacyId(created.id);
      setStatusMessage(`Onboarded "${created.name}" (pending admin license verification).`);
      await loadOwnerData(token, created.id);
    } catch (err) {
      setErrorMessage(err.message || "Could not onboard pharmacy.");
    } finally {
      setBusy(false);
    }
  };

  const handleAdvanceOrder = async (orderId, nextStatus) => {
    setBusy(true);
    setErrorMessage("");
    setStatusMessage("");
    const meta = riderForm[orderId] || {};
    try {
      await ownerApi.updateOrderStatus(token, orderId, {
        status: nextStatus,
        delivery_partner_name: meta.riderName || undefined,
        delivery_partner_phone: meta.riderPhone || undefined,
        estimated_delivery_minutes: meta.eta ? Number(meta.eta) : undefined,
        rejection_reason: nextStatus === "Rejected" ? meta.reason || "Unable to verify prescription." : undefined,
      });
      setStatusMessage(`Order updated to ${nextStatus}. Customer notified.`);
      await loadOwnerData(token, selectedPharmacyId);
    } catch (err) {
      setErrorMessage(err.message || "Could not update order status.");
    } finally {
      setBusy(false);
    }
  };

  const handleAddInventory = async (e) => {
    e.preventDefault();
    if (!selectedPharmacyId) return;
    setBusy(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      await ownerApi.upsertInventory(token, selectedPharmacyId, {
        ...invForm,
        approximate_quantity: Number(invForm.approximate_quantity),
        unit_price: Number(invForm.unit_price),
        reorder_threshold: Number(invForm.reorder_threshold),
      });
      setStatusMessage(`Saved inventory item "${invForm.medicine_name}".`);
      setInvForm((prev) => ({ ...prev, medicine_name: "", brand: "", strength: "" }));
      await loadOwnerData(token, selectedPharmacyId);
    } catch (err) {
      setErrorMessage(err.message || "Could not save inventory item.");
    } finally {
      setBusy(false);
    }
  };

  const handleExportInventory = async () => {
    if (!selectedPharmacyId) return;
    setBusy(true);
    setErrorMessage("");
    try {
      const blob = await ownerApi.exportInventory(token, selectedPharmacyId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "medvox-inventory.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setStatusMessage("Inventory CSV exported.");
    } catch (err) {
      setErrorMessage(err.message || "Could not export inventory.");
    } finally {
      setBusy(false);
    }
  };

  const handleQuickStockAdjust = async (item, delta) => {
    if (!selectedPharmacyId) return;
    const nextQty = Math.max(0, item.approximate_quantity + delta);
    try {
      await ownerApi.upsertInventory(token, selectedPharmacyId, {
        medicine_id: item.medicine_id,
        approximate_quantity: nextQty,
        unit_price: Number(item.unit_price),
        reorder_threshold: item.reorder_threshold,
        storage_zone: item.storage_zone || "Main Shelf",
      });
      await loadOwnerData(token, selectedPharmacyId);
    } catch (err) {
      setErrorMessage(err.message || "Could not adjust stock.");
    }
  };

  const handleUpdateRequest = async (reqId, nextStatus) => {
    try {
      await ownerApi.updateRequest(token, reqId, { status: nextStatus });
      setStatusMessage(`Medicine request updated to ${nextStatus}.`);
      await loadOwnerData(token, selectedPharmacyId);
    } catch (err) {
      setErrorMessage(err.message || "Could not update medicine request.");
    }
  };

  const handleIngestIoT = async (e) => {
    e.preventDefault();
    if (!selectedPharmacyId) return;
    setBusy(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const created = await ownerApi.ingestIoTReading(token, {
        pharmacy_id: selectedPharmacyId,
        sensor_id: iotForm.sensor_id,
        storage_zone: iotForm.storage_zone,
        temperature_c: Number(iotForm.temperature_c),
        humidity_pct: iotForm.humidity_pct ? Number(iotForm.humidity_pct) : null,
      });
      setStatusMessage(
        created.is_within_range
          ? `Sensor reading logged (${created.temperature_c}°C — Normal).`
          : `ALERT: Cold-chain excursion logged (${created.temperature_c}°C)!`
      );
      await loadOwnerData(token, selectedPharmacyId);
    } catch (err) {
      setErrorMessage(err.message || "Could not record IoT reading.");
    } finally {
      setBusy(false);
    }
  };

  const handleRunForecast = async () => {
    if (!selectedPharmacyId) return;
    setBusy(true);
    setErrorMessage("");
    try {
      const res = await ownerApi.runForecast(token, selectedPharmacyId, 30, 14);
      setForecasts(res);
      setStatusMessage("Generated 14-day AI demand forecast from orders & unmet requests.");
    } catch (err) {
      setErrorMessage(err.message || "Could not run demand forecast.");
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">Pharmacy Owner Portal</h1>
              <p className="text-xs text-slate-500">
                Manage orders, Rx verification, inventory, IoT cold-chain &amp; AI forecasts.
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
            <div className="flex items-center gap-1.5 font-semibold">
              <Sparkles className="h-3.5 w-3.5 text-emerald-700" />
              Demo Pharmacy Owner Account
            </div>
            <p className="mt-1">
              <code>owner.demo@example.com</code> | <code>DemoUser123!</code>
            </p>
            <button
              type="button"
              onClick={() => {
                setAuthMode("login");
                setEmail("owner.demo@example.com");
                setPassword("DemoUser123!");
              }}
              className="mt-2 rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
            >
              Fill Demo Owner Credentials
            </button>
          </div>

          {authError && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              {authError}
            </div>
          )}

          <form onSubmit={handlePortalAuth} className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={authLoading}
              className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {authLoading
                ? "Please wait..."
                : authMode === "login"
                ? "Sign In to Owner Portal"
                : "Register Owner Account"}
            </button>
          </form>

          <button
            type="button"
            onClick={() => setAuthMode((m) => (m === "login" ? "register" : "login"))}
            className="mt-4 w-full text-center text-xs font-semibold text-sky-700 hover:underline"
          >
            {authMode === "login"
              ? "New pharmacy? Create an Owner Account"
              : "Already have an account? Sign In"}
          </button>
        </div>
      </div>
    );
  }

  const lowStockCount = inventory.filter((i) => i.is_low_stock_alert).length;
  const coldAlerts = iotReadings.filter((r) => !r.is_within_range).length;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="medvox-navy-banner mb-6 flex flex-col gap-4 rounded-3xl p-6 text-white shadow-lg shadow-navy-900/15 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-emerald-300 ring-1 ring-white/15">
            <Building2 className="h-3.5 w-3.5" />
            MedVox Partner Operations
          </span>
          <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Pharmacy Owner Dashboard
          </h1>
          <p className="mt-1 text-xs text-navy-100">
            Signed in as <strong className="text-white">{user.email}</strong> ({user.role})
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pharmacies.length > 0 && (
            <select
              value={selectedPharmacyId || ""}
              onChange={(e) => setSelectedPharmacyId(Number(e.target.value))}
              className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white backdrop-blur focus:outline-none"
            >
              {pharmacies.map((p) => (
                <option key={p.id} value={p.id} className="text-navy-900">
                  {p.name} ({p.town}) {p.is_verified ? "✓" : "· Pending"}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setShowBranchForm((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            Onboard Branch
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1 rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900">
          <AlertTriangle className="h-4 w-4 text-rose-600" />
          {errorMessage}
        </div>
      )}

      {/* Onboard New Branch Form */}
      {showBranchForm && (
        <form
          onSubmit={handleCreateBranch}
          className="mt-5 grid grid-cols-1 gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 sm:grid-cols-2 lg:grid-cols-4"
        >
          <h2 className="sm:col-span-2 lg:col-span-4 text-sm font-bold text-slate-900">
            Register New Pharmacy Branch
          </h2>
          {[
            ["name", "Pharmacy Name"],
            ["license_number", "Drug License #"],
            ["town", "City / Town"],
            ["locality", "Locality (e.g. Kelambakkam)"],
            ["address_line", "Street Address"],
            ["postal_code", "Postal Code"],
            ["phone", "Phone"],
            ["email", "Contact Email"],
            ["opening_hours", "Opening Hours"],
            ["latitude", "Latitude"],
            ["longitude", "Longitude"],
            ["delivery_fee", "Delivery Fee"],
          ].map(([key, label]) => (
            <div key={key}>
              <label className="block text-[11px] font-semibold text-slate-700">{label}</label>
              <input
                type={key === "email" ? "email" : "text"}
                required
                value={branchForm[key]}
                onChange={(e) => setBranchForm((p) => ({ ...p, [key]: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
          ))}
          <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-between pt-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={branchForm.is_24_hours}
                onChange={(e) => setBranchForm((p) => ({ ...p, is_24_hours: e.target.checked }))}
              />
              Open 24x7 (Emergency Pharmacy)
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowBranchForm(false)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Save Branch
              </button>
            </div>
          </div>
        </form>
      )}

      {/* KPI Strip */}
      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="text-xs text-slate-500">Incoming Orders</span>
          <p className="mt-1 text-2xl font-bold text-slate-900">{orders.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="text-xs text-slate-500">Low-Stock Alerts</span>
          <p className="mt-1 text-2xl font-bold text-amber-700">{lowStockCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="text-xs text-slate-500">Medicine Requests</span>
          <p className="mt-1 text-2xl font-bold text-sky-700">{requests.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="text-xs text-slate-500">Cold-Chain Alerts</span>
          <p className={`mt-1 text-2xl font-bold ${coldAlerts > 0 ? "text-rose-600" : "text-emerald-700"}`}>
            {coldAlerts}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: "orders", label: "Orders & Rx Verification", icon: ClipboardList },
          { id: "inventory", label: "Inventory & Expiry", icon: Package },
          { id: "requests", label: "Medicine Requests", icon: FilePlus2 },
          { id: "analytics", label: "Sales & Reports", icon: BarChart3 },
          { id: "iot", label: "IoT Cold-Chain", icon: ThermometerSnowflake },
          { id: "forecast", label: "AI Demand Forecast", icon: TrendingUp },
          { id: "profile", label: "Pharmacy Profile", icon: Settings },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition ${
              activeTab === id
                ? "bg-navy-900 text-white shadow-sm"
                : "bg-white text-navy-700 ring-1 ring-navy-100 hover:bg-emerald-50 hover:text-emerald-800"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="mt-6">
        {activeTab === "orders" && (
          <div className="space-y-4">
            {orders.length === 0 ? (
              <p className="text-sm text-slate-500">No incoming orders for this branch yet.</p>
            ) : (
              orders.map((order) => {
                const meta = riderForm[order.id] || {};
                return (
                  <div key={order.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-bold text-slate-900">{order.order_number}</span>
                          <OrderStatusBadge status={order.status} />
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                            {(order.payment_method || "cod").toUpperCase()} · {order.payment_status}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          {order.pharmacy_name} • {order.fulfillment_type} • Total{" "}
                          <strong>{formatCurrency(order.total_amount)}</strong>
                        </p>
                      </div>
                      <select
                        value={order.status}
                        onChange={(e) => handleAdvanceOrder(order.id, e.target.value)}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
                      >
                        {ORDER_STAGES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>

                    {order.requires_pharmacist_verification && (
                      <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
                        <strong>Rx Verification Required</strong>
                        {order.prescription_reference ? ` · Ref: ${order.prescription_reference}` : ""}
                        {order.prescription_file_name && (
                          <span className="ml-2 inline-flex items-center gap-1 font-semibold">
                            <FileText className="h-3.5 w-3.5" /> {order.prescription_file_name}
                          </span>
                        )}
                        {order.prescription_document_data?.startsWith("data:image/") && (
                          <img
                            src={order.prescription_document_data}
                            alt="Customer prescription"
                            className="mt-2 max-h-36 rounded-lg border border-sky-200"
                          />
                        )}
                      </div>
                    )}

                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-5">
                      <input
                        type="text"
                        placeholder="Delivery Rider Name"
                        value={meta.riderName ?? order.delivery_partner_name ?? ""}
                        onChange={(e) =>
                          setRiderForm((p) => ({
                            ...p,
                            [order.id]: { ...p[order.id], riderName: e.target.value },
                          }))
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Rider Phone"
                        value={meta.riderPhone ?? order.delivery_partner_phone ?? ""}
                        onChange={(e) =>
                          setRiderForm((p) => ({
                            ...p,
                            [order.id]: { ...p[order.id], riderPhone: e.target.value },
                          }))
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="number"
                        placeholder="ETA (min)"
                        value={meta.eta ?? order.estimated_delivery_minutes ?? ""}
                        onChange={(e) =>
                          setRiderForm((p) => ({
                            ...p,
                            [order.id]: { ...p[order.id], eta: e.target.value },
                          }))
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="number"
                        step="0.0001"
                        placeholder="Rider Lat (e.g. 12.7871)"
                        value={meta.lat ?? order.delivery_partner_lat ?? ""}
                        onChange={(e) =>
                          setRiderForm((p) => ({
                            ...p,
                            [order.id]: { ...p[order.id], lat: e.target.value },
                          }))
                        }
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          step="0.0001"
                          placeholder="Rider Lng (80.2200)"
                          value={meta.lng ?? order.delivery_partner_lng ?? ""}
                          onChange={(e) =>
                            setRiderForm((p) => ({
                              ...p,
                              [order.id]: { ...p[order.id], lng: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const latVal = Number(meta.lat ?? order.delivery_partner_lat);
                            const lngVal = Number(meta.lng ?? order.delivery_partner_lng);
                            if (Number.isFinite(latVal) && Number.isFinite(lngVal) && latVal !== 0 && lngVal !== 0) {
                              await ownerApi.updateRiderLocation(token, order.id, {
                                latitude: latVal,
                                longitude: lngVal,
                                estimated_delivery_minutes: meta.eta ? Number(meta.eta) : undefined,
                              });
                              setStatusMessage(`Updated live rider GPS for ${order.order_number}.`);
                              loadOwnerData(token, selectedPharmacyId);
                            } else {
                              await handleAdvanceOrder(order.id, order.status);
                            }
                          }}
                          className="shrink-0 rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy-800"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === "inventory" && (
          <div className="space-y-6">
            <form
              onSubmit={handleAddInventory}
              className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              <h2 className="sm:col-span-2 lg:col-span-4 text-sm font-bold text-slate-900">
                Add New Medicine to Branch Inventory
              </h2>
              <input
                type="text"
                required
                placeholder="Medicine name"
                value={invForm.medicine_name}
                onChange={(e) => setInvForm((p) => ({ ...p, medicine_name: e.target.value }))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="Brand"
                value={invForm.brand}
                onChange={(e) => setInvForm((p) => ({ ...p, brand: e.target.value }))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="Strength (e.g. 500 mg)"
                value={invForm.strength}
                onChange={(e) => setInvForm((p) => ({ ...p, strength: e.target.value }))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <input
                type="number"
                min={0}
                placeholder="Quantity"
                value={invForm.approximate_quantity}
                onChange={(e) => setInvForm((p) => ({ ...p, approximate_quantity: e.target.value }))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <input
                type="number"
                step="0.01"
                min={0}
                placeholder="Unit price"
                value={invForm.unit_price}
                onChange={(e) => setInvForm((p) => ({ ...p, unit_price: e.target.value }))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="Storage zone"
                value={invForm.storage_zone}
                onChange={(e) => setInvForm((p) => ({ ...p, storage_zone: e.target.value }))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="Batch # (e.g. B-2026-09)"
                value={invForm.batch_number}
                onChange={(e) => setInvForm((p) => ({ ...p, batch_number: e.target.value }))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <input
                type="date"
                title="Expiry date"
                value={invForm.expiry_date}
                onChange={(e) => setInvForm((p) => ({ ...p, expiry_date: e.target.value }))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={invForm.requires_prescription}
                  onChange={(e) => setInvForm((p) => ({ ...p, requires_prescription: e.target.checked }))}
                />
                Rx Required
              </label>
              <button
                type="submit"
                disabled={busy || !selectedPharmacyId}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                + Add Medicine
              </button>
            </form>

            <div className="mb-3 flex justify-end">
              <button
                type="button"
                onClick={handleExportInventory}
                disabled={busy || !selectedPharmacyId}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Medicine</th>
                    <th className="px-4 py-3">Batch / Expiry</th>
                    <th className="px-4 py-3">Zone</th>
                    <th className="px-4 py-3">Stock</th>
                    <th className="px-4 py-3">Price</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inventory.map((item) => (
                    <tr key={item.inventory_id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{item.medicine_name}</p>
                        <p className="text-[11px] text-slate-500">
                          {item.brand} · {item.strength}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                        <div>{item.batch_number || "—"}</div>
                        <div className="text-slate-500">{item.expiry_date || "No expiry set"}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{item.storage_zone || "Main Shelf"}</td>
                      <td className="px-4 py-3 font-bold text-slate-900">
                        {item.approximate_quantity}{" "}
                        {item.is_low_stock_alert && (
                          <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                            Low
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">{formatCurrency(item.unit_price)}</td>
                      <td className="px-4 py-3">{item.availability_status}</td>
                      <td className="px-4 py-3 text-right space-x-1">
                        <button
                          type="button"
                          onClick={() => handleQuickStockAdjust(item, -5)}
                          className="rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-100"
                        >
                          -5
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickStockAdjust(item, 10)}
                          className="rounded bg-emerald-600 px-2 py-0.5 text-white hover:bg-emerald-700"
                        >
                          +10
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await ownerApi.deleteInventory(token, selectedPharmacyId, item.inventory_id);
                            setStatusMessage(`Removed "${item.medicine_name}" from branch inventory.`);
                            loadOwnerData(token, selectedPharmacyId);
                          }}
                          className="inline-flex items-center rounded border border-rose-200 p-1 text-rose-600 hover:bg-rose-50"
                          title="Remove product"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === "requests" && (
          <div className="space-y-3">
            {requests.length === 0 ? (
              <p className="text-sm text-slate-500">No unavailable medicine requests assigned yet.</p>
            ) : (
              requests.map((req) => (
                <div
                  key={req.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {req.medicine_name}{" "}
                      <span className="text-xs font-normal text-slate-500">
                        ({req.request_code} · Qty {req.quantity_requested})
                      </span>
                    </p>
                    <p className="text-xs text-slate-600">
                      Town: {req.town || "—"} {req.notes ? `· ${req.notes}` : ""}
                    </p>
                  </div>
                  <select
                    value={req.status}
                    onChange={(e) => handleUpdateRequest(req.id, e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
                  >
                    {REQUEST_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === "iot" && (
          <div className="space-y-5">
            <form
              onSubmit={handleIngestIoT}
              className="grid grid-cols-1 gap-3 rounded-2xl border border-sky-200 bg-sky-50/50 p-4 sm:grid-cols-2 lg:grid-cols-5"
            >
              <input
                type="text"
                required
                value={iotForm.sensor_id}
                onChange={(e) => setIotForm((p) => ({ ...p, sensor_id: e.target.value }))}
                placeholder="Sensor ID"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                required
                value={iotForm.storage_zone}
                onChange={(e) => setIotForm((p) => ({ ...p, storage_zone: e.target.value }))}
                placeholder="Storage Zone"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <input
                type="number"
                step="0.1"
                required
                value={iotForm.temperature_c}
                onChange={(e) => setIotForm((p) => ({ ...p, temperature_c: e.target.value }))}
                placeholder="Temp (°C)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <input
                type="number"
                step="0.1"
                value={iotForm.humidity_pct}
                onChange={(e) => setIotForm((p) => ({ ...p, humidity_pct: e.target.value }))}
                placeholder="Humidity (%)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={busy || !selectedPharmacyId}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Log Sensor Reading
              </button>
            </form>

            {iotReadings.length > 0 && (() => {
              const ordered = [...iotReadings].slice(0, 20).reverse();
              const temps = ordered.map((r) => r.temperature_c);
              const minT = Math.min(0, ...temps) - 1;
              const maxT = Math.max(12, ...temps) + 1;
              const span = Math.max(1, maxT - minT);
              const w = 640;
              const h = 150;
              const toY = (t) => h - 18 - ((t - minT) / span) * (h - 36);
              const toX = (idx) =>
                ordered.length === 1 ? w / 2 : 24 + (idx / (ordered.length - 1)) * (w - 48);
              const points = ordered.map((r, i) => `${toX(i)},${toY(r.temperature_c)}`).join(" ");
              const safeTop = toY(8);
              const safeBottom = toY(2);

              return (
                <div className="rounded-2xl border border-navy-100 bg-white p-4 shadow-sm">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-navy-900">
                      Cold-Chain Temperature Trend (Last {ordered.length} Readings)
                    </h3>
                    <span className="text-[11px] font-medium text-emerald-700">
                      Safe Band: 2°C – 8°C · Hardware API: <code>POST /api/iot/ingest</code>
                    </span>
                  </div>
                  <svg viewBox={`0 0 ${w} ${h}`} className="h-40 w-full">
                    <rect
                      x={20}
                      y={Math.min(safeTop, safeBottom)}
                      width={w - 40}
                      height={Math.abs(safeBottom - safeTop)}
                      fill="rgba(16, 185, 129, 0.12)"
                      rx={4}
                    />
                    <polyline
                      fill="none"
                      stroke="#0B2D5B"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                      points={points}
                    />
                    {ordered.map((r, i) => (
                      <circle
                        key={r.id}
                        cx={toX(i)}
                        cy={toY(r.temperature_c)}
                        r={4.5}
                        fill={r.is_within_range ? "#059669" : "#e11d48"}
                        stroke="#ffffff"
                        strokeWidth="1.5"
                      >
                        <title>{`${r.sensor_id}: ${r.temperature_c}°C`}</title>
                      </circle>
                    ))}
                  </svg>
                </div>
              );
            })()}

            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Sensor</th>
                    <th className="px-4 py-3">Zone</th>
                    <th className="px-4 py-3">Temp</th>
                    <th className="px-4 py-3">Humidity</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {iotReadings.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                        No IoT temperature readings logged yet. Use the form above to record telemetry.
                      </td>
                    </tr>
                  ) : (
                    iotReadings.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2.5 font-semibold">{r.sensor_id}</td>
                        <td className="px-4 py-2.5">{r.storage_zone}</td>
                        <td className="px-4 py-2.5 font-bold">{r.temperature_c} °C</td>
                        <td className="px-4 py-2.5">{r.humidity_pct ?? "—"}%</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              r.is_within_range
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-rose-100 text-rose-800"
                            }`}
                          >
                            {r.is_within_range ? "In Range" : "Excursion Alert"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-500">
                          {new Date(r.recorded_at).toLocaleString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === "forecast" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  AI Demand Forecasting Engine (14-Day Horizon)
                </h2>
                <p className="text-xs text-slate-500">
                  Aggregates real order velocity (recent 7-day weighted) and unmet medicine requests.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRunForecast}
                disabled={busy || !selectedPharmacyId}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
                Run Forecast Now
              </button>
            </div>

            {forecasts.length > 0 && (
              <>
                <div className="rounded-2xl border border-navy-100 bg-white p-4 shadow-sm">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-navy-900">
                      Top Restock Priorities (Stock vs 14-Day Predicted Demand)
                    </h3>
                    <div className="flex items-center gap-3 text-[11px] font-semibold">
                      <span className="inline-flex items-center gap-1 text-navy-700">
                        <span className="h-2.5 w-2.5 rounded bg-navy-600" /> Current Stock
                      </span>
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <span className="h-2.5 w-2.5 rounded bg-emerald-500" /> 14d Predicted
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    {forecasts.slice(0, 6).map((f) => {
                      const maxVal = Math.max(1, f.current_stock, f.predicted_demand_units, 20);
                      const stockPct = Math.min(100, Math.round((f.current_stock / maxVal) * 100));
                      const predPct = Math.min(100, Math.round((f.predicted_demand_units / maxVal) * 100));
                      return (
                        <div key={`bar-${f.medicine_id}`} className="text-xs">
                          <div className="mb-1 flex justify-between font-medium text-slate-700">
                            <span className="truncate">{f.medicine_name}</span>
                            <span className="font-mono text-[11px]">
                              Stock {f.current_stock} · Pred {f.predicted_demand_units}
                            </span>
                          </div>
                          <div className="space-y-1">
                            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                              <div className="h-full rounded-full bg-navy-600" style={{ width: `${stockPct}%` }} />
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${predPct}%` }} />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Medicine</th>
                      <th className="px-4 py-3">Current Stock</th>
                      <th className="px-4 py-3">30d Orders</th>
                      <th className="px-4 py-3">Unmet Reqs</th>
                      <th className="px-4 py-3">Predicted 14d</th>
                      <th className="px-4 py-3">Recommended Restock</th>
                      <th className="px-4 py-3">Urgency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {forecasts.map((f) => (
                      <tr key={f.medicine_id}>
                        <td className="px-4 py-2.5 font-semibold text-slate-900">
                          {f.medicine_name}{" "}
                          <span className="text-[11px] font-normal text-slate-500">{f.strength}</span>
                        </td>
                        <td className="px-4 py-2.5">{f.current_stock}</td>
                        <td className="px-4 py-2.5">{f.historical_units_ordered}</td>
                        <td className="px-4 py-2.5">{f.unmet_request_count}</td>
                        <td className="px-4 py-2.5 font-bold">{f.predicted_demand_units}</td>
                        <td className="px-4 py-2.5 font-bold text-emerald-700">
                          +{f.recommended_restock_units}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              f.urgency === "High"
                                ? "bg-rose-100 text-rose-800"
                                : f.urgency === "Medium"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {f.urgency}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </div>
        )}

        {activeTab === "analytics" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div>
                <h2 className="text-sm font-bold text-[#0B2D5B]">
                  Sales &amp; Inventory Reports
                </h2>
                <p className="text-xs text-slate-500">
                  Daily, weekly, and monthly revenue, order volume, and inventory health.
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-slate-200 bg-[#F4F7FA] p-1">
                {["daily", "weekly", "monthly"].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={async () => {
                      setAnalyticsPeriod(p);
                      if (selectedPharmacyId) {
                        const report = await ownerApi.getAnalytics(token, selectedPharmacyId, p);
                        setAnalytics(report);
                      }
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition ${
                      analyticsPeriod === p
                        ? "bg-[#0B2D5B] text-white shadow-sm"
                        : "text-slate-600 hover:text-[#0B2D5B]"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {analytics && (
              <>
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
                  {[
                    ["Revenue", formatCurrency(analytics.total_revenue)],
                    ["Total Orders", analytics.total_orders],
                    ["Delivered", analytics.delivered_orders],
                    ["Units Sold", analytics.total_units_sold],
                    ["Low Stock", analytics.low_stock_items],
                    ["Expiring (60d)", analytics.expiring_soon_items],
                  ].map(([label, val]) => (
                    <div key={label} className="medvox-card p-4">
                      <span className="text-xs text-slate-500">{label}</span>
                      <p className="font-display mt-1 text-xl font-extrabold text-[#0B2D5B]">
                        {val}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Top Selling Medicine</th>
                        <th className="px-4 py-3">Units Sold</th>
                        <th className="px-4 py-3 text-right">Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {analytics.top_medicines.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                            No orders recorded in this {analyticsPeriod} window yet.
                          </td>
                        </tr>
                      ) : (
                        analytics.top_medicines.map((m) => (
                          <tr key={m.medicine_name}>
                            <td className="px-4 py-2.5 font-semibold text-[#14243B]">
                              {m.medicine_name}
                            </td>
                            <td className="px-4 py-2.5">{m.units_sold}</td>
                            <td className="px-4 py-2.5 text-right font-bold text-[#10B981]">
                              {formatCurrency(m.revenue)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === "profile" && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!selectedPharmacyId) return;
              setBusy(true);
              setErrorMessage("");
              setStatusMessage("");
              try {
                await ownerApi.updatePharmacy(token, selectedPharmacyId, {
                  ...profileForm,
                  delivery_fee: Number(profileForm.delivery_fee) || 0,
                });
                setStatusMessage("Pharmacy branch profile updated.");
                await loadOwnerData(token, selectedPharmacyId);
              } catch (err) {
                setErrorMessage(err.message || "Could not update pharmacy profile.");
              } finally {
                setBusy(false);
              }
            }}
            className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-2"
          >
            <h2 className="sm:col-span-2 text-base font-bold text-[#0B2D5B]">
              Pharmacy Profile Management
            </h2>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Pharmacy Name</label>
              <input
                type="text"
                required
                value={profileForm.name}
                onChange={(e) => setProfileForm((p) => ({ ...p, name: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Phone</label>
              <input
                type="text"
                required
                value={profileForm.phone}
                onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Opening Hours</label>
              <input
                type="text"
                required
                value={profileForm.opening_hours}
                onChange={(e) => setProfileForm((p) => ({ ...p, opening_hours: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Delivery Fee</label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={profileForm.delivery_fee}
                onChange={(e) => setProfileForm((p) => ({ ...p, delivery_fee: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2 flex flex-wrap gap-5 pt-1 text-xs font-semibold text-slate-700">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={profileForm.supports_delivery}
                  onChange={(e) =>
                    setProfileForm((p) => ({ ...p, supports_delivery: e.target.checked }))
                  }
                />
                Home Delivery Enabled
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={profileForm.supports_pickup}
                  onChange={(e) =>
                    setProfileForm((p) => ({ ...p, supports_pickup: e.target.checked }))
                  }
                />
                Self Pickup Enabled
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={profileForm.is_24_hours}
                  onChange={(e) =>
                    setProfileForm((p) => ({ ...p, is_24_hours: e.target.checked }))
                  }
                />
                Open 24x7
              </label>
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={busy || !selectedPharmacyId}
                className="rounded-xl bg-[#10B981] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-600 disabled:opacity-60"
              >
                Save Pharmacy Profile
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
