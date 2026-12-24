import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Truck,
  MapPin,
  Navigation,
  CheckCircle2,
  Radio,
  AlertTriangle,
  ArrowLeft,
  Phone,
} from "lucide-react";
import { ownerApi, portalAuthApi } from "../services/api";
import { OrderStatusBadge } from "../components/common/StatusBadge";

const PORTAL_TOKEN_KEY = "medvox_portal_token";

export function RiderPortalPage() {
  const [token] = useState(() => localStorage.getItem(PORTAL_TOKEN_KEY) || "");
  const [user, setUser] = useState(null);
  const [orders, setOrders] = useState([]);
  const [streamingOrderId, setStreamingOrderId] = useState(null);
  const [riderCoords, setRiderCoords] = useState(null);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const watchIdRef = useRef(null);

  const loadDispatches = useCallback(async () => {
    if (!token) return;
    try {
      const profile = await portalAuthApi.me(token);
      setUser(profile);
      const list = await ownerApi.listOrders(token);
      setOrders(
        list.filter(
          (o) =>
            o.fulfillment_type === "home_delivery" &&
            ["Accepted", "Preparing", "Out for Delivery"].includes(o.status)
        )
      );
    } catch (err) {
      setErrorMsg(err.message || "Sign in via Owner Portal first to access Rider Dispatches.");
    }
  }, [token]);

  useEffect(() => {
    loadDispatches();
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, [loadDispatches]);

  const stopStreaming = () => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setStreamingOrderId(null);
  };

  const startStreamingGps = (orderId) => {
    stopStreaming();
    if (!navigator.geolocation) {
      setErrorMsg("Device GPS is not supported in this browser.");
      return;
    }
    setErrorMsg("");
    setStreamingOrderId(orderId);
    setStatusMsg("Streaming live rider GPS to customer order tracker...");

    watchIdRef.current = navigator.geolocation.watchPosition(
      async ({ coords }) => {
        setRiderCoords({ lat: coords.latitude, lng: coords.longitude });
        try {
          await ownerApi.updateRiderLocation(token, orderId, {
            latitude: coords.latitude,
            longitude: coords.longitude,
          });
          setStatusMsg(
            `Live GPS synced (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)})`
          );
        } catch {
          // Ignore transient network errors during watch
        }
      },
      (err) => {
        setErrorMsg(err.message || "Unable to read GPS location.");
        stopStreaming();
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  };

  const markDelivered = async (orderId) => {
    stopStreaming();
    try {
      await ownerApi.updateOrderStatus(token, orderId, {
        status: "Delivered",
        note: "Order delivered to customer by rider.",
      });
      setStatusMsg("Order marked as Delivered!");
      await loadDispatches();
    } catch (err) {
      setErrorMsg(err.message || "Could not mark order delivered.");
    }
  };

  if (!token || !user) {
    return (
      <div className="mx-auto max-w-md px-4 py-12 text-center">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <Truck className="mx-auto h-10 w-10 text-[#10B981]" />
          <h1 className="mt-3 text-xl font-bold text-[#0B2D5B]">Delivery Rider Portal</h1>
          <p className="mt-1 text-xs text-slate-600">
            Sign in through the Pharmacy Owner Portal to access active home-delivery dispatches and
            stream live GPS.
          </p>
          <Link
            to="/owner"
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#0B2D5B] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#17427A]"
          >
            Go to Owner Portal Login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <Link
        to="/owner"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0B2D5B]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Owner Portal
      </Link>

      <div className="medvox-navy-banner mt-4 rounded-3xl p-6 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-emerald-300">
              <Truck className="h-3.5 w-3.5" />
              MedVox Rider Dispatch
            </span>
            <h1 className="mt-2 text-2xl font-extrabold">Active Home Deliveries</h1>
          </div>
          {riderCoords && (
            <span className="rounded-xl bg-emerald-500/20 px-3 py-1.5 font-mono text-xs text-emerald-200">
              {riderCoords.lat.toFixed(4)}, {riderCoords.lng.toFixed(4)}
            </span>
          )}
        </div>
      </div>

      {statusMsg && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900">
          <AlertTriangle className="h-4 w-4 text-rose-600" />
          {errorMsg}
        </div>
      )}

      <div className="mt-6 space-y-4">
        {orders.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            No active home-delivery dispatches right now.
          </div>
        ) : (
          orders.map((order) => {
            const isStreaming = streamingOrderId === order.id;
            return (
              <div key={order.id} className="medvox-card p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-base font-bold text-[#0B2D5B]">
                      {order.order_number}
                    </span>
                    <OrderStatusBadge status={order.status} />
                  </div>
                  {order.estimated_delivery_minutes && (
                    <span className="text-xs font-semibold text-emerald-700">
                      ETA ~{order.estimated_delivery_minutes} min
                    </span>
                  )}
                </div>

                <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-700">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                  <span>{order.delivery_address_snapshot || order.pharmacy_address}</span>
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                  <Phone className="h-3.5 w-3.5" /> Pharmacy: {order.pharmacy_phone}
                </p>

                <div className="mt-4 flex flex-wrap gap-2">
                  {isStreaming ? (
                    <button
                      type="button"
                      onClick={stopStreaming}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700"
                    >
                      <Radio className="h-3.5 w-3.5 animate-pulse" />
                      Stop GPS Stream
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startStreamingGps(order.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2D5B] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#17427A]"
                    >
                      <Navigation className="h-3.5 w-3.5" />
                      Stream Live GPS
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => markDelivered(order.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#10B981] px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-600"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Mark Delivered
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
