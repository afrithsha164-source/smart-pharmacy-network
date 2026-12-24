import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  FileText,
  MapPin,
  Phone,
  RefreshCw,
  ShieldAlert,
  Store,
  Truck,
  UserCheck,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useOrderDraft } from "../context/OrderDraftContext";
import { createLiveWebSocketUrl, ordersApi } from "../services/api";
import { OrderTrackerStepper } from "../components/pharmacy/OrderTrackerStepper";
import { OrderStatusBadge, PrescriptionBadge } from "../components/common/StatusBadge";
import { LoadingState } from "../components/common/LoadingState";
import { ErrorState } from "../components/common/ErrorState";
import { formatCurrency } from "../utils/currency";

export function OrderDetailPage() {
  const { orderId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { token } = useAuth();
  const { clearDraft, selectMedicineForOrder } = useOrderDraft();

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reordering, setReordering] = useState(false);

  const handleReorder = async () => {
    if (!token || !order) return;
    setReordering(true);
    try {
      const payload = await ordersApi.getReorderDraft(token, order.id);
      if (payload.items && payload.items.length > 0) {
        clearDraft();
        payload.items.forEach((item) => {
          selectMedicineForOrder(payload.pharmacy, item, item.quantity, true);
        });
        navigate("/checkout");
      } else {
        setError("None of the items from this order are currently in stock.");
      }
    } catch (err) {
      setError(err.message || "Unable to create reorder draft.");
    } finally {
      setReordering(false);
    }
  };

  const loadOrder = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError("");
    try {
      const detail = await ordersApi.getById(token, orderId);
      setOrder(detail);
    } catch (err) {
      setError(err.message || "Unable to load order details.");
    } finally {
      setLoading(false);
    }
  }, [token, orderId]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  useEffect(() => {
    if (!order || order.status === "Delivered" || order.status === "Rejected") return undefined;
    const id = setInterval(loadOrder, 25000);
    let ws = null;
    try {
      const wsUrl = createLiveWebSocketUrl();
      if (wsUrl) {
        ws = new WebSocket(wsUrl);
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            if (msg?.event === "order.status_changed") {
              loadOrder();
            }
          } catch {
            loadOrder();
          }
        };
      }
    } catch {
      // Fallback to polling
    }
    return () => {
      clearInterval(id);
      if (ws) ws.close();
    };
  }, [order, loadOrder]);

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <LoadingState message="Loading order tracking details..." />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <ErrorState message={error || "Order not found."} onRetry={loadOrder} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <Link
        to="/my-orders"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-emerald-700"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to My Orders
      </Link>

      {location.state?.justPlaced && (
        <div className="mt-4 flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          <span>
            <strong>Order Placed Successfully!</strong> Your order{" "}
            <strong>{order.order_number}</strong> has been transmitted to{" "}
            <strong>{order.pharmacy_name}</strong>.
          </span>
        </div>
      )}

      {/* Header */}
      <div className="mt-5 flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900">{order.order_number}</h1>
            <OrderStatusBadge status={order.status} />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Placed on {new Date(order.created_at).toLocaleString()}
          </p>
        </div>

        <div className="flex flex-col items-start gap-2 sm:items-end">
          <div className="text-left sm:text-right">
            <span className="block text-xs text-slate-500">Order Total</span>
            <span className="text-2xl font-bold text-emerald-700">
              {formatCurrency(order.total_amount)}
            </span>
          </div>
          <button
            type="button"
            onClick={handleReorder}
            disabled={reordering}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${reordering ? "animate-spin" : ""}`} />
            {reordering ? "Preparing..." : "Reorder Items"}
          </button>
        </div>
      </div>

      {/* 6-Step Tracking Timeline */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">Order Tracking Status (6 Stages)</h2>
        <p className="mt-1 text-xs text-slate-500">
          Real-time pharmacy status updates will advance via the Pharmacy Owner Portal in Phase 2.
        </p>

        <div className="mt-5">
          <OrderTrackerStepper
            currentStatus={order.status}
            statusHistory={order.status_history}
            fulfillmentType={order.fulfillment_type}
          />
        </div>
      </section>

      {/* Regulatory notice if Rx required */}
      {order.requires_pharmacist_verification && (
        <div className="mt-6 flex items-start gap-2.5 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-xs text-sky-900">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-sky-600" />
          <div>
            <p className="font-bold">Pharmacist Verification Notice</p>
            <p className="mt-0.5 leading-relaxed">
              {order.prescription_notice}
              {order.prescription_reference
                ? ` Reference provided: ${order.prescription_reference}.`
                : ""}
            </p>
            {order.prescription_file_name && (
              <p className="mt-1.5 inline-flex items-center gap-1.5 font-semibold text-sky-800">
                <FileText className="h-3.5 w-3.5" />
                Uploaded Prescription: {order.prescription_file_name}
              </p>
            )}
            {order.prescription_document_data &&
              order.prescription_document_data.startsWith("data:image/") && (
                <img
                  src={order.prescription_document_data}
                  alt="Uploaded prescription"
                  className="mt-2 max-h-48 rounded-lg border border-sky-200"
                />
              )}
          </div>
        </div>
      )}

      {order.status === "Rejected" && order.rejection_reason && (
        <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
          <strong>Order Rejected:</strong> {order.rejection_reason}
          {order.payment_status === "refunded" && (
            <span className="ml-2 font-semibold">(Payment marked as refunded.)</span>
          )}
        </div>
      )}

      {/* Details Grid */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Items */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-7">
          <h2 className="text-base font-bold text-slate-900">Medicines Ordered</h2>
          <div className="mt-4 divide-y divide-slate-100">
            {order.items.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-4 py-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">
                      {item.medicine_name_snapshot}
                    </span>
                    <PrescriptionBadge required={item.requires_prescription} />
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {item.brand_snapshot} • {item.strength_snapshot} • {item.form_snapshot}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Qty {item.quantity} × {formatCurrency(item.unit_price)}
                  </p>
                </div>
                <span className="font-bold text-slate-900">
                  {formatCurrency(item.line_total)}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-1.5 border-t border-slate-200 pt-4 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span>{formatCurrency(order.subtotal_amount)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Delivery Fee</span>
              <span>{formatCurrency(order.delivery_fee)}</span>
            </div>
            <div className="flex justify-between pt-1 text-base font-bold text-slate-900">
              <span>Total</span>
              <span className="text-emerald-700">{formatCurrency(order.total_amount)}</span>
            </div>
          </div>
        </section>

        {/* Pharmacy & Fulfillment Details */}
        <aside className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900">Selected Pharmacy</h2>
            <p className="mt-2 text-sm font-semibold text-emerald-700">{order.pharmacy_name}</p>
            <p className="mt-1 flex items-start gap-1.5 text-xs text-slate-600">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              {order.pharmacy_address}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
              <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              {order.pharmacy_phone}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900">Fulfillment Details</h2>
            <div className="mt-2 flex items-center gap-2 text-xs font-semibold text-slate-800">
              {order.fulfillment_type === "home_delivery" ? (
                <>
                  <Truck className="h-4 w-4 text-emerald-600" />
                  Home Delivery
                </>
              ) : (
                <>
                  <Store className="h-4 w-4 text-sky-600" />
                  Self Pickup at Pharmacy
                </>
              )}
            </div>
            {order.delivery_address_snapshot ? (
              <p className="mt-2 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                {order.delivery_address_snapshot}
              </p>
            ) : (
              <p className="mt-2 text-xs text-slate-600">
                Collect directly from {order.pharmacy_name} once verified and prepared.
              </p>
            )}
            {order.customer_notes && (
              <p className="mt-2 text-xs text-slate-500">
                <strong>Notes:</strong> {order.customer_notes}
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <CreditCard className="h-4 w-4 text-emerald-600" />
              Payment &amp; Dispatch
            </h2>
            <div className="mt-2 space-y-1.5 text-xs text-slate-600">
              <p>
                <strong>Method:</strong>{" "}
                {(order.payment_method || "cod").toUpperCase()} ·{" "}
                <span className="capitalize font-semibold text-slate-800">
                  {order.payment_status || "pending"}
                </span>
              </p>
              {order.payment_reference && (
                <p>
                  <strong>Ref:</strong> <code>{order.payment_reference}</code>
                </p>
              )}
              {order.delivery_partner_name && (
                <div className="mt-2 rounded-lg bg-emerald-50 p-2.5 text-emerald-900">
                  <p className="flex items-center gap-1.5">
                    <UserCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>
                      Rider: <strong>{order.delivery_partner_name}</strong>
                      {order.delivery_partner_phone ? ` (${order.delivery_partner_phone})` : ""}
                      {order.estimated_delivery_minutes
                        ? ` · ETA ~${order.estimated_delivery_minutes} min`
                        : ""}
                    </span>
                  </p>
                  {typeof order.delivery_partner_lat === "number" &&
                    typeof order.delivery_partner_lng === "number" && (
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${order.delivery_partner_lat},${order.delivery_partner_lng}`}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-navy-700 underline hover:text-emerald-700"
                      >
                        <MapPin className="h-3 w-3 text-emerald-600" />
                        Live Rider GPS ({order.delivery_partner_lat.toFixed(4)},{" "}
                        {order.delivery_partner_lng.toFixed(4)})
                      </a>
                    )}
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
