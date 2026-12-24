# MEDVOX (Phase 1: Customer Website)

A responsive, full-stack Customer Website for a local-town pharmacy network built with **React + Tailwind CSS** on the frontend and **Python FastAPI + SQLAlchemy (PostgreSQL-ready)** on the backend.

> **Scope Note (Phase 1):** Only the Customer Website is built in this phase. The database, role-based authentication (`users.role`), pharmacy ownership linkages (`pharmacies.owner_user_id`), and dormant future extension schemas (`iot_temperature_logs`, `demand_forecast_records`) are prepared for Phase 2 (Pharmacy Owner Dashboard, AI Demand Prediction, and IoT Cold-Chain Temperature Monitoring) without fake AI features.

## Features Implemented

- **Home Page**: Project branding, navigation (`Home`, `Find Medicines`, `Nearby Pharmacies`, `My Orders`, `Login`), hero search (`"Search medicines by name..."`), Featured Pharmacies, and How It Works guide.
- **Customer Authentication & Profile**: Secure bcrypt password hashing, JWT role-based authentication (`customer` role enforced on registration), login/logout, and customer profile editing.
- **Medicine Search**: Search by medicine name/brand/category showing brand, strength, dosage form, prescription verification badge, available pharmacies, distance, approximate sample stock, and availability status — with **zero** medicine substitution recommendations.
- **Medicine Requests**: Clear `"Medicine Not Available"` indicator with a `"Request Medicine"` workflow persisted to the database and trackable from the Customer Dashboard.
- **Nearby Pharmacies & Map**: Filter pharmacies by town, address/name, and available medicines, with an interactive local-town map (using placeholder demo coordinates) and per-pharmacy inventory inspection.
- **Home Delivery & Self Pickup Ordering**: Select medicines from a single pharmacy, choose quantity, select saved or enter new delivery addresses, acknowledge pharmacist verification for prescription medicines, review order totals, and place orders.
- **6-Stage Order Tracking**: `Order Placed` → `Pharmacy Verification` → `Accepted` → `Preparing` → `Out for Delivery` → `Delivered`.
- **Customer Dashboard**: Customer profile management, active orders, recent orders, medicine requests, saved delivery addresses (CRUD), and full order history.

## Demo Data Disclaimer

The pre-seeded dataset includes **5 sample pharmacies** across Chennai, Coimbatore, Madurai, Tiruchirappalli, and Salem; **20 sample medicines**; **2 synthetic customer accounts** (`asha.demo@example.com` and `ravi.demo@example.com`, password `DemoUser123!`); sample inventory, orders, and requests. Pharmacy locations use approximate city-center coordinates and are not verified Google Maps listings. Availability counts are illustrative, never real-time stock, and no real patient data is used.

## Local Setup

### 1. Backend (FastAPI + PostgreSQL or Local SQLite)

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
# Edit .env to set DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5432/smart_pharmacy
# when PostgreSQL is running (or leave sqlite:///./smart_pharmacy_local.db for quick local start).
uvicorn app.main:app --reload --port 8001
```

Run backend tests:
```powershell
cd backend
.\.venv\Scripts\pytest.exe -v
```

### 2. PostgreSQL via Docker Compose (Optional)

```powershell
docker compose up --build
```
The PostgreSQL DDL is also documented in [backend/sql/schema.sql](backend/sql/schema.sql).

### 3. Frontend (React + Vite + Tailwind CSS)

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api/*` requests to `http://127.0.0.1:8001`.
