import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Package, ArrowRight, Truck, Store, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { ordersApi } from "../services/api";
import { OrderStatusBadge } from "../components/common/StatusBadge";
import { CardSkeletonList } from "../components/common/LoadingState";
import { EmptyState } from "../components/common/EmptyState";
import { ErrorState } from "../components/common/ErrorState";
import { formatCurrency } from "../utils/currency";

export function MyOrdersPage() {
  const { token } = useAuth();
  const [scope, setScope] = useState("all");
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchOrders = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError("");
    try {
      const list = await ordersApi.listMine(token, scope);
      setOrders(list);
    } catch (err) {
      setError(err.message || "Unable to fetch your orders.");
    } finally {
      setLoading(false);
    }
  }, [token, scope]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">My Orders &amp; Tracking</h1>
          <p className="mt-1 text-sm text-slate-600">
            Track active orders across all 6 pharmacy fulfillment stages and view order history.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
          {[
            { id: "all", label: "All Orders" },
            { id: "active", label: "Active" },
            { id: "delivered", label: "Delivered" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setScope(tab.id)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                scope === tab.id
                  ? "bg-white text-emerald-700 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-6">
        {loading ? (
          <CardSkeletonList count={3} />
        ) : error ? (
          <ErrorState message={error} onRetry={fetchOrders} />
        ) : orders.length === 0 ? (
          <EmptyState
            icon={Package}
            title="No orders found"
            description="Orders you place for Home Delivery or Self Pickup will appear here with 6-step tracking."
            action={
              <Link
                to="/find-medicines"
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Search Medicines
              </Link>
            }
          />
        ) : (
          <div className="space-y-4">
            {orders.map((order) => (
              <article
                key={order.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-sky-300"
              >
                <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-base font-bold text-slate-900">
                        {order.order_number}
                      </span>
                      <OrderStatusBadge status={order.status} />
                      {order.requires_pharmacist_verification && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Pharmacist Verification
                        </span>
                      )}
                      {order.is_demo_data && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                          Sample Order
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Placed {new Date(order.created_at).toLocaleString()} • Pharmacy:{" "}
                      <strong className="text-slate-700">{order.pharmacy_name}</strong>
                    </p>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="text-left sm:text-right">
                      <span className="block text-base font-bold text-slate-900">
                        {formatCurrency(order.total_amount)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                        {order.fulfillment_type === "home_delivery" ? (
                          <>
                            <Truck className="h-3 w-3 text-emerald-600" /> Home Delivery
                          </>
                        ) : (
                          <>
                            <Store className="h-3 w-3 text-sky-600" /> Self Pickup
                          </>
                        )}
                      </span>
                    </div>

                    <Link
                      to={`/orders/${order.id}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-700"
                    >
                      Track Order
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {order.items.map((item) => (
                    <span
                      key={item.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700"
                    >
                      {item.medicine_name_snapshot} ({item.strength_snapshot}) × {item.quantity}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
