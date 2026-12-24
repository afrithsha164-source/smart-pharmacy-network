import { useCallback, useEffect, useState } from "react";
import { ShieldCheck, Sparkles, LogOut, CheckCircle2, AlertTriangle } from "lucide-react";
import { adminApi, portalAuthApi } from "../services/api";

const ADMIN_TOKEN_KEY = "medvox_admin_token";

export function AdminPortalPage() {
  const [token, setToken] = useState(() => localStorage.getItem(ADMIN_TOKEN_KEY) || "");
  const [user, setUser] = useState(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const [overview, setOverview] = useState(null);
  const [pharmacies, setPharmacies] = useState([]);
  const [users, setUsers] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);

  const loadSession = useCallback(async (activeToken) => {
    if (!activeToken) {
      setUser(null);
      return;
    }
    try {
      const profile = await portalAuthApi.me(activeToken);
      if (profile.role !== "admin") throw new Error("Admin access required.");
      setUser(profile);
    } catch {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      setToken("");
      setUser(null);
    }
  }, []);

  useEffect(() => {
    loadSession(token);
  }, [token, loadSession]);

  const loadAdminData = useCallback(async () => {
    if (!token || !user) return;
    setError("");
    try {
      const [ov, ph, us, logs] = await Promise.all([
        adminApi.overview(token),
        adminApi.listPharmacies(token),
        adminApi.listUsers(token),
        adminApi.listAuditLogs(token, 40).catch(() => []),
      ]);
      setOverview(ov);
      setPharmacies(ph);
      setUsers(us);
      setAuditLogs(logs);
    } catch (err) {
      setError(err.message || "Unable to load admin data.");
    }
  }, [token, user]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await portalAuthApi.login({ email: email.trim(), password });
      if (res.user.role !== "admin") {
        throw new Error("Please sign in with an administrator account.");
      }
      localStorage.setItem(ADMIN_TOKEN_KEY, res.access_token);
      setToken(res.access_token);
      setUser(res.user);
    } catch (err) {
      setError(err.message || "Admin login failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyToggle = async (pharmacy, nextVerified) => {
    setMessage("");
    setError("");
    try {
      await adminApi.verifyPharmacy(token, pharmacy.id, {
        is_verified: nextVerified,
        is_active: true,
        is_featured: pharmacy.is_featured,
      });
      setMessage(`${pharmacy.name} marked as ${nextVerified ? "Verified" : "Unverified"}.`);
      loadAdminData();
    } catch (err) {
      setError(err.message || "Failed to update verification status.");
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    setToken("");
    setUser(null);
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">Admin Verification Panel</h1>
              <p className="text-xs text-slate-500">Approve pharmacy drug licenses &amp; monitor network.</p>
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-900">
            <div className="flex items-center gap-1.5 font-semibold">
              <Sparkles className="h-3.5 w-3.5 text-sky-700" />
              Demo Admin Account
            </div>
            <p className="mt-1">
              <code>admin.demo@example.com</code> | <code>DemoUser123!</code>
            </p>
            <button
              type="button"
              onClick={() => {
                setEmail("admin.demo@example.com");
                setPassword("DemoUser123!");
              }}
              className="mt-2 rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
            >
              Fill Demo Admin Credentials
            </button>
          </div>

          {error && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Admin Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {loading ? "Signing in..." : "Sign In as Admin"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="medvox-navy-banner flex flex-col justify-between gap-4 rounded-3xl p-6 text-white shadow-lg shadow-navy-900/15 sm:flex-row sm:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-emerald-300 ring-1 ring-white/15">
            <ShieldCheck className="h-3.5 w-3.5" />
            MedVox Town &amp; Network Governance
          </span>
          <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Town Dashboard &amp; License Verification
          </h1>
          <p className="mt-1 text-xs text-navy-100">Signed in as {user.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex w-fit items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>

      {message && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          {message}
        </div>
      )}
      {error && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900">
          <AlertTriangle className="h-4 w-4 text-rose-600" />
          {error}
        </div>
      )}

      {overview && (
        <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
          {[
            ["Total Users", overview.total_users],
            ["Pharmacies", overview.total_pharmacies],
            ["Pending Verify", overview.pending_verification_pharmacies],
            ["Active Orders", overview.active_orders],
            ["Cold-Chain Alerts", overview.cold_chain_alerts],
          ].map(([label, val]) => (
            <div key={label} className="medvox-card p-4">
              <span className="text-xs font-semibold text-navy-500">{label}</span>
              <p className="font-display mt-1 text-2xl font-extrabold text-navy-900">{val}</p>
            </div>
          ))}
        </div>
      )}

      <section className="mt-8">
        <h2 className="text-base font-bold text-slate-900">Pharmacy License Verification</h2>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3">Pharmacy</th>
                <th className="px-4 py-3">License #</th>
                <th className="px-4 py-3">Town</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pharmacies.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-semibold text-slate-900">{p.name}</td>
                  <td className="px-4 py-3 font-mono text-slate-600">{p.license_number}</td>
                  <td className="px-4 py-3">{p.town}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        p.is_verified
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {p.is_verified ? "Verified" : "Pending"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleVerifyToggle(p, !p.is_verified)}
                      className={`rounded-lg px-3 py-1 text-xs font-semibold text-white ${
                        p.is_verified
                          ? "bg-rose-600 hover:bg-rose-700"
                          : "bg-emerald-600 hover:bg-emerald-700"
                      }`}
                    >
                      {p.is_verified ? "Revoke" : "Approve License"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-base font-bold text-slate-900">Registered Accounts ({users.length})</h2>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Branches</th>
                <th className="px-4 py-3">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{u.email}</td>
                  <td className="px-4 py-2.5 capitalize">{u.role.replace("_", " ")}</td>
                  <td className="px-4 py-2.5">{u.owned_pharmacy_count}</td>
                  <td className="px-4 py-2.5 text-slate-500">
                    {new Date(u.created_at).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-base font-bold text-slate-900">
          System Audit Trail ({auditLogs.length})
        </h2>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-4 py-3">Actor Role</th>
                <th className="px-4 py-3">Summary</th>
                <th className="px-4 py-3">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-5 text-center text-slate-500">
                    No audit events recorded yet.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 font-mono font-semibold text-[#0B2D5B]">
                      {log.action}
                    </td>
                    <td className="px-4 py-2.5">
                      {log.entity_type} {log.entity_id ? `#${log.entity_id}` : ""}
                    </td>
                    <td className="px-4 py-2.5 capitalize">{log.actor_role.replace("_", " ")}</td>
                    <td className="px-4 py-2.5 text-slate-700">{log.summary}</td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
