import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { OrderDraftProvider } from "./context/OrderDraftContext";
import { DemoBanner } from "./components/layout/DemoBanner";
import { Navbar } from "./components/layout/Navbar";
import { Footer } from "./components/layout/Footer";
import { ProtectedRoute } from "./components/common/ProtectedRoute";
import { LoadingState } from "./components/common/LoadingState";
import { HomePage } from "./pages/HomePage";

const FindMedicinesPage = lazy(() =>
  import("./pages/FindMedicinesPage").then((m) => ({ default: m.FindMedicinesPage }))
);
const NearbyPharmaciesPage = lazy(() =>
  import("./pages/NearbyPharmaciesPage").then((m) => ({ default: m.NearbyPharmaciesPage }))
);
const CheckoutPage = lazy(() =>
  import("./pages/CheckoutPage").then((m) => ({ default: m.CheckoutPage }))
);
const MyOrdersPage = lazy(() =>
  import("./pages/MyOrdersPage").then((m) => ({ default: m.MyOrdersPage }))
);
const OrderDetailPage = lazy(() =>
  import("./pages/OrderDetailPage").then((m) => ({ default: m.OrderDetailPage }))
);
const DashboardPage = lazy(() =>
  import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage }))
);
const LoginPage = lazy(() =>
  import("./pages/LoginPage").then((m) => ({ default: m.LoginPage }))
);
const RegisterPage = lazy(() =>
  import("./pages/RegisterPage").then((m) => ({ default: m.RegisterPage }))
);
const OwnerPortalPage = lazy(() =>
  import("./pages/OwnerPortalPage").then((m) => ({ default: m.OwnerPortalPage }))
);
const AdminPortalPage = lazy(() =>
  import("./pages/AdminPortalPage").then((m) => ({ default: m.AdminPortalPage }))
);
const TownDashboardPage = lazy(() =>
  import("./pages/TownDashboardPage").then((m) => ({ default: m.TownDashboardPage }))
);
const RiderPortalPage = lazy(() =>
  import("./pages/RiderPortalPage").then((m) => ({ default: m.RiderPortalPage }))
);

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <OrderDraftProvider>
          <div className="flex min-h-screen flex-col bg-[#F4F7FA] text-[#14243B]">
            <DemoBanner />
            <Navbar />
            <main className="flex-1">
              <Suspense
                fallback={
                  <div className="mx-auto max-w-5xl px-4 py-12">
                    <LoadingState message="Loading MedVox module..." />
                  </div>
                }
              >
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/find-medicines" element={<FindMedicinesPage />} />
                  <Route path="/nearby-pharmacies" element={<NearbyPharmaciesPage />} />
                  <Route path="/checkout" element={<CheckoutPage />} />
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />
                  <Route path="/town" element={<TownDashboardPage />} />
                  <Route path="/owner" element={<OwnerPortalPage />} />
                  <Route path="/rider" element={<RiderPortalPage />} />
                  <Route path="/admin" element={<AdminPortalPage />} />
                  <Route
                    path="/my-orders"
                    element={
                      <ProtectedRoute>
                        <MyOrdersPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/orders/:orderId"
                    element={
                      <ProtectedRoute>
                        <OrderDetailPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/dashboard"
                    element={
                      <ProtectedRoute>
                        <DashboardPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="*" element={<HomePage />} />
                </Routes>
              </Suspense>
            </main>
            <Footer />
          </div>
        </OrderDraftProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
