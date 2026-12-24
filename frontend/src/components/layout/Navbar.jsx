import { useCallback, useEffect, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import {
  Menu,
  X,
  ShoppingBag,
  User,
  LogOut,
  LogIn,
  Bell,
  Building2,
  MapPin,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useOrderDraft } from "../../context/OrderDraftContext";
import { createLiveWebSocketUrl, notificationsApi } from "../../services/api";

const NAV_LINKS = [
  { to: "/", label: "Home" },
  { to: "/find-medicines", label: "Find Medicines" },
  { to: "/nearby-pharmacies", label: "Nearby Pharmacies" },
  { to: "/my-orders", label: "My Orders" },
];

export function Navbar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const { user, token, isAuthenticated, logout } = useAuth();
  const { itemCount } = useOrderDraft();
  const navigate = useNavigate();

  const loadNotifications = useCallback(async () => {
    if (!isAuthenticated || !token) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    try {
      const data = await notificationsApi.list(token, { limit: 15 });
      setNotifications(data.items || []);
      setUnreadCount(data.unread_count || 0);
    } catch {
      // Ignore silent polling failures
    }
  }, [isAuthenticated, token]);

  useEffect(() => {
    loadNotifications();
    if (!isAuthenticated || !token) return undefined;
    const id = setInterval(loadNotifications, 30000);
    let ws = null;
    try {
      const wsUrl = createLiveWebSocketUrl();
      if (wsUrl) {
        ws = new WebSocket(wsUrl);
        ws.onmessage = () => loadNotifications();
      }
    } catch {
      // Fall back to polling cleanly
    }
    return () => {
      clearInterval(id);
      if (ws) ws.close();
    };
  }, [isAuthenticated, token, loadNotifications]);

  const handleMarkRead = async (notif) => {
    if (!token) return;
    if (!notif.is_read) {
      try {
        await notificationsApi.markRead(token, notif.id);
        setNotifications((prev) =>
          prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
        );
        setUnreadCount((c) => Math.max(0, c - 1));
      } catch {
        // ignore
      }
    }
    setNotifOpen(false);
    if (notif.link_path) {
      navigate(notif.link_path);
    }
  };

  const handleMarkAllRead = async () => {
    if (!token) return;
    try {
      await notificationsApi.markAllRead(token);
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    await logout();
    setMobileOpen(false);
    navigate("/");
  };

  const linkClass = ({ isActive }) =>
    `rounded-full px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
      isActive
        ? "bg-[#10B981] text-white shadow-sm"
        : "text-slate-600 hover:bg-white hover:text-[#0B2D5B]"
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 text-[#14243B] backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Logo & Project Name */}
        <Link
          to="/"
          className="flex items-center gap-2.5 focus:outline-none"
          onClick={() => setMobileOpen(false)}
          aria-label="MedVox home"
        >
          <img
            src="/medvox-logo.svg"
            alt="MedVox logo"
            className="h-10 w-10 shrink-0 rounded-xl bg-white object-contain p-0.5 shadow-sm ring-1 ring-slate-200"
          />
          <div className="leading-tight">
            <span className="font-display block text-base font-extrabold tracking-tight">
              <span className="text-[#0B2D5B]">Med</span>
              <span className="text-[#10B981]">Vox</span>
            </span>
            <span className="block text-[10px] font-medium text-slate-500">
              Your Local Pharmacy, Always Near You.
            </span>
          </div>
        </Link>

        {/* Desktop Nav */}
        <nav
          className="hidden items-center gap-1 rounded-full border border-slate-200 bg-[#F4F7FA] p-1 lg:flex"
          aria-label="Main navigation"
        >
          {NAV_LINKS.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === "/"} className={linkClass}>
              {item.label}
            </NavLink>
          ))}
          <span className="mx-1 h-4 w-px bg-slate-300" aria-hidden="true" />
          <NavLink to="/town" className={linkClass}>
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5" />
              Town Hub
            </span>
          </NavLink>
          <NavLink to="/owner" className={linkClass}>
            <span className="inline-flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5" />
              Owner
            </span>
          </NavLink>
          <NavLink to="/admin" className={linkClass}>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5" />
              Admin
            </span>
          </NavLink>
        </nav>

        {/* Right Actions */}
        <div className="hidden items-center gap-2 md:flex">
          {itemCount > 0 && (
            <Link
              to="/checkout"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
            >
              <ShoppingBag className="h-4 w-4" />
              Order Draft ({itemCount})
            </Link>
          )}

          {isAuthenticated && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((prev) => !prev);
                  if (!notifOpen) loadNotifications();
                }}
                className="relative rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                    <span className="text-xs font-bold text-slate-900">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-[11px] font-semibold text-emerald-700 hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="px-4 py-6 text-center text-xs text-slate-500">
                        No notifications yet.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => handleMarkRead(n)}
                          className={`w-full px-4 py-3 text-left text-xs transition hover:bg-slate-50 ${
                            n.is_read ? "bg-white" : "bg-sky-50/60"
                          }`}
                        >
                          <p className="font-semibold text-slate-900">{n.title}</p>
                          <p className="mt-0.5 text-slate-600">{n.message}</p>
                          <p className="mt-1 text-[10px] text-slate-400">
                            {new Date(n.created_at).toLocaleString()}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {isAuthenticated ? (
            <>
              <Link
                to="/dashboard"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-sky-300 hover:text-sky-700"
              >
                <User className="h-4 w-4 text-sky-600" />
                <span>{user?.full_name?.split(" ")[0] || "Dashboard"}</span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <LogOut className="h-4 w-4" />
                Logout
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold text-sky-700 transition hover:bg-sky-50"
              >
                <LogIn className="h-4 w-4" />
                Login
              </Link>
              <Link
                to="/register"
                className="rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
              >
                Register
              </Link>
            </>
          )}
        </div>

        {/* Mobile menu toggle */}
        <button
          type="button"
          className="inline-flex items-center justify-center rounded-lg p-2 text-slate-600 hover:bg-slate-100 md:hidden"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label="Toggle navigation menu"
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      {/* Mobile Dropdown */}
      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1">
            {NAV_LINKS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                className={linkClass}
                onClick={() => setMobileOpen(false)}
              >
                {item.label}
              </NavLink>
            ))}
            <NavLink to="/town" className={linkClass} onClick={() => setMobileOpen(false)}>
              Town Hub
            </NavLink>
            <NavLink to="/owner" className={linkClass} onClick={() => setMobileOpen(false)}>
              Owner Portal
            </NavLink>
            <NavLink to="/admin" className={linkClass} onClick={() => setMobileOpen(false)}>
              Admin Panel
            </NavLink>
            {itemCount > 0 && (
              <Link
                to="/checkout"
                onClick={() => setMobileOpen(false)}
                className="mt-1 inline-flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700"
              >
                <ShoppingBag className="h-4 w-4" />
                Order Draft ({itemCount})
              </Link>
            )}
            <div className="mt-2 border-t border-slate-100 pt-2">
              {isAuthenticated ? (
                <div className="flex flex-col gap-1">
                  <Link
                    to="/dashboard"
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <User className="h-4 w-4 text-sky-600" />
                    Customer Dashboard ({user?.full_name})
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-rose-700 hover:bg-rose-50"
                  >
                    <LogOut className="h-4 w-4" />
                    Logout
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <Link
                    to="/login"
                    onClick={() => setMobileOpen(false)}
                    className="flex-1 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-center text-sm font-semibold text-sky-700"
                  >
                    Login
                  </Link>
                  <Link
                    to="/register"
                    onClick={() => setMobileOpen(false)}
                    className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-center text-sm font-semibold text-white"
                  >
                    Register
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
