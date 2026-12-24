import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { LogIn, AlertCircle, Sparkles } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { authApi } from "../services/api";

export function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetMessage, setResetMessage] = useState("");

  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectPath = location.state?.from || "/dashboard";

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    setError("");
    setResetMessage("");
    if (!email.trim()) {
      setError("Enter your email address first.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await authApi.forgotPassword(email.trim());
      setResetMessage(result.message);
      setResetMode(false);
    } catch (err) {
      setError(err.message || "Unable to request a password reset.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!email.trim() || !password) {
      setError("Please enter both your email address and password.");
      return;
    }

    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate(redirectPath, { replace: true });
    } catch (err) {
      setError(err.message || "Sign in failed. Please verify your credentials.");
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemoAccount = (demoEmail) => {
    setEmail(demoEmail);
    setPassword("DemoUser123!");
    setError("");
  };

  return (
    <div className="mx-auto flex max-w-md flex-col px-4 py-12 sm:px-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <LogIn className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Customer Login</h1>
            <p className="text-xs text-slate-500">Access orders, requests, and saved addresses.</p>
          </div>
        </div>

        {/* Sample Demo Customer Box */}
        <div className="mt-5 rounded-xl border border-sky-200 bg-sky-50/80 p-3.5 text-xs text-sky-900">
          <div className="flex items-center gap-1.5 font-semibold">
            <Sparkles className="h-3.5 w-3.5 text-sky-600" />
            Sample Demo Customer Account (Synthetic Data)
          </div>
          <p className="mt-1 text-sky-800">
            Email: <code>asha.demo@example.com</code> | Password: <code>DemoUser123!</code>
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fillDemoAccount("asha.demo@example.com")}
              className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-700"
            >
              Use Demo Account (Asha)
            </button>
            <button
              type="button"
              onClick={() => fillDemoAccount("ravi.demo@example.com")}
              className="rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100"
            >
              Use Demo Account (Ravi)
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {resetMessage && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
            {resetMessage}
          </div>
        )}

        <form onSubmit={resetMode ? handleForgotPassword : handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700">
              Email Address
            </label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          {!resetMode && <div>
            <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </div>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {submitting
              ? (resetMode ? "Sending..." : "Signing in...")
              : (resetMode ? "Send Reset Link" : "Sign In")}
          </button>
        </form>
        {!resetMode ? (
          <button
            type="button"
            onClick={() => { setResetMode(true); setError(""); setResetMessage(""); }}
            className="mt-3 w-full text-center text-xs font-semibold text-sky-700 hover:underline"
          >
            Forgot password?
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setResetMode(false)}
            className="mt-3 w-full text-center text-xs font-semibold text-slate-600 hover:underline"
          >
            Back to sign in
          </button>
        )}

        <p className="mt-5 text-center text-xs text-slate-600">
          New to MEDVOX?{" "}
          <Link to="/register" className="font-semibold text-sky-700 hover:underline">
            Create a customer account
          </Link>
        </p>
      </div>
    </div>
  );
}
