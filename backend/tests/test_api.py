"""Automated API test suite for the MEDVOX customer backend."""

from pathlib import Path
import sys

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.database import Base, get_db  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models import Customer, Pharmacy, User  # noqa: E402
from app.seed import migrate_legacy_demo_locations, seed_demo_data  # noqa: E402


@pytest.fixture()
def client(tmp_path):
    db_file = tmp_path / "test_pharmacy.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    with TestingSessionLocal() as db:
        seed_demo_data(db)

    app = create_app()

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_health_and_demo_seed_counts(client: TestClient):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.json()["is_demo_data"] is True

    pharmacies = client.get("/api/pharmacies")
    assert pharmacies.status_code == 200
    assert len(pharmacies.json()) == 5

    medicines = client.get("/api/medicines")
    assert medicines.status_code == 200
    assert medicines.json()["total_matches"] == 20


def test_customer_registration_login_profile_and_role_isolation(client: TestClient):
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Neha Kapoor",
            "email": "neha.test@example.com",
            "phone": "+1-555-0199",
            "password": "SafePassword9",
            "preferred_town": "Chennai",
        },
    )
    assert reg.status_code == 201
    data = reg.json()
    assert data["user"]["role"] == "customer"
    assert data["user"]["full_name"] == "Neha Kapoor"
    token = data["access_token"]
    headers = _auth_headers(token)

    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["email"] == "neha.test@example.com"

    updated = client.put(
        "/api/auth/me",
        headers=headers,
        json={
            "full_name": "Neha K. Sharma",
            "phone": "+1-555-0188",
            "preferred_town": "Coimbatore",
        },
    )
    assert updated.status_code == 200
    assert updated.json()["full_name"] == "Neha K. Sharma"
    assert updated.json()["preferred_town"] == "Coimbatore"

    # Dormant Phase-2 owner account cannot log into customer website
    owner_login = client.post(
        "/api/auth/login",
        json={"email": "owner.demo@example.com", "password": "DemoUser123!"},
    )
    assert owner_login.status_code == 403


def test_medicine_search_no_substitutions_and_unavailable_medicine(client: TestClient):
    res = client.get("/api/medicines", params={"q": "Paracetamol"})
    assert res.status_code == 200
    body = res.json()
    assert body["total_matches"] == 1
    assert body["results"][0]["name"] == "Paracetamol (Acetaminophen)"
    assert len(body["results"][0]["pharmacies"]) == 5

    # Out-of-stock medicine does NOT recommend substitutions
    unavailable = client.get("/api/medicines", params={"q": "Oseltamivir"})
    assert unavailable.status_code == 200
    u_body = unavailable.json()
    assert u_body["total_matches"] == 1
    assert u_body["results"][0]["overall_availability"] == "Unavailable"
    assert u_body["has_available_stock"] is False

    # Unknown medicine returns 0 matches cleanly
    unknown = client.get("/api/medicines", params={"q": "NonExistentCure999"})
    assert unknown.status_code == 200
    assert unknown.json()["total_matches"] == 0


def test_pharmacy_filtering_and_separate_inventory(client: TestClient):
    coimbatore = client.get("/api/pharmacies", params={"town": "Coimbatore"})
    assert coimbatore.status_code == 200
    assert len(coimbatore.json()) == 1
    assert all(p["town"] == "Coimbatore" for p in coimbatore.json())

    # Insulin is only stocked at pharmacy 1 and 3, not pharmacy 2
    by_med = client.get("/api/pharmacies", params={"medicine_q": "Insulin"})
    assert by_med.status_code == 200
    names = {p["name"] for p in by_med.json()}
    assert names == {"Chennai Care Pharmacy", "Riverbend Health Apothecary"}

    detail = client.get(f"/api/pharmacies/{coimbatore.json()[0]['id']}")
    assert detail.status_code == 200
    assert len(detail.json()["inventory"]) > 0


def test_pharmacies_can_be_filtered_within_five_km_of_device_location(client: TestClient):
    nearby = client.get(
        "/api/pharmacies",
        params={"lat": 13.0827, "lng": 80.2707, "max_distance_km": 5},
    )
    assert nearby.status_code == 200
    assert "Chennai Care Pharmacy" in {pharmacy["name"] for pharmacy in nearby.json()}
    assert all(pharmacy["distance_km"] <= 5 for pharmacy in nearby.json())

    distant = client.get(
        "/api/pharmacies",
        params={"lat": 13.5, "lng": 80.2707, "max_distance_km": 5},
    )
    assert distant.status_code == 200
    assert distant.json() == []


def test_legacy_demo_locations_migrate_to_tamil_nadu_cities(tmp_path):
    engine = create_engine(
        f"sqlite:///{tmp_path / 'legacy_demo.db'}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    with TestingSessionLocal() as db:
        seed_demo_data(db)
        pharmacy = db.query(Pharmacy).filter_by(name="Chennai Care Pharmacy").one()
        pharmacy.name = "Maplewood Care Pharmacy"
        pharmacy.town = "Maplewood"
        pharmacy.latitude = 42.3608
        pharmacy.longitude = -71.0582
        db.commit()

        migrate_legacy_demo_locations(db)

        assert pharmacy.name == "Chennai Care Pharmacy"
        assert pharmacy.town == "Chennai"
        assert pharmacy.latitude == 13.0827
        asha = db.query(Customer).join(User).filter_by(email="asha.demo@example.com").one()
        assert asha.preferred_town == "Chennai"
        assert all(address.town == "Chennai" for address in asha.delivery_addresses)

    engine.dispose()


def test_delivery_address_crud_lifecycle(client: TestClient):
    login = client.post(
        "/api/auth/login",
        json={"email": "ravi.demo@example.com", "password": "DemoUser123!"},
    )
    assert login.status_code == 200
    headers = _auth_headers(login.json()["access_token"])

    created = client.post(
        "/api/addresses",
        headers=headers,
        json={
            "label": "Office",
            "recipient_name": "Ravi Nair",
            "phone": "+1-555-0142",
            "street_address": "12 Tech Plaza",
            "town": "Tiruchirappalli",
            "landmark": "Near Harbor Gate",
            "postal_code": "02145",
            "is_default": True,
        },
    )
    assert created.status_code == 201
    addr_id = created.json()["id"]

    updated = client.put(
        f"/api/addresses/{addr_id}",
        headers=headers,
        json={
            "label": "Office HQ",
            "recipient_name": "Ravi Nair",
            "phone": "+1-555-0142",
            "street_address": "14 Tech Plaza",
            "town": "Tiruchirappalli",
            "landmark": None,
            "postal_code": "02145",
            "is_default": True,
        },
    )
    assert updated.status_code == 200
    assert updated.json()["label"] == "Office HQ"

    deleted = client.delete(f"/api/addresses/{addr_id}", headers=headers)
    assert deleted.status_code == 204


def test_medicine_request_and_order_flow_with_rx_validation(client: TestClient):
    login = client.post(
        "/api/auth/login",
        json={"email": "asha.demo@example.com", "password": "DemoUser123!"},
    )
    assert login.status_code == 200
    headers = _auth_headers(login.json()["access_token"])

    # Submit unavailable medicine request
    req_resp = client.post(
        "/api/medicine-requests",
        headers=headers,
        json={
            "medicine_name": "Oseltamivir",
            "strength": "75 mg",
            "form": "Capsule",
            "quantity_requested": 10,
            "preferred_pharmacy_id": 1,
            "town": "Chennai",
            "notes": "Urgent town check",
        },
    )
    assert req_resp.status_code == 201
    assert req_resp.json()["status"] == "Submitted"

    # Home delivery missing address -> 422
    no_addr = client.post(
        "/api/orders",
        headers=headers,
        json={
            "pharmacy_id": 1,
            "fulfillment_type": "home_delivery",
            "items": [{"medicine_id": 1, "quantity": 1}],
        },
    )
    assert no_addr.status_code == 422

    # Attempt Rx order without acknowledging pharmacist verification -> 422
    rx_fail = client.post(
        "/api/orders",
        headers=headers,
        json={
            "pharmacy_id": 1,
            "fulfillment_type": "self_pickup",
            "prescription_acknowledged": False,
            "items": [{"medicine_id": 3, "quantity": 1}],
        },
    )
    assert rx_fail.status_code == 422

    # Self-pickup OTC order -> 0 delivery fee
    pickup_ok = client.post(
        "/api/orders",
        headers=headers,
        json={
            "pharmacy_id": 1,
            "fulfillment_type": "self_pickup",
            "items": [{"medicine_id": 1, "quantity": 2}],
        },
    )
    assert pickup_ok.status_code == 201
    assert float(pickup_ok.json()["delivery_fee"]) == 0.0

    # Valid home delivery Rx order with saved address
    addresses_before = client.get("/api/addresses", headers=headers).json()
    order_ok = client.post(
        "/api/orders",
        headers=headers,
        json={
            "pharmacy_id": 1,
            "fulfillment_type": "home_delivery",
            "delivery_address_id": addresses_before[0]["id"],
            "prescription_acknowledged": True,
            "prescription_reference": "SAMPLE-RX-99",
            "items": [{"medicine_id": 3, "quantity": 2}],
        },
    )
    assert order_ok.status_code == 201
    order_data = order_ok.json()
    assert order_data["status"] == "Order Placed"
    assert order_data["requires_pharmacist_verification"] is True
    assert order_data["pharmacy_id"] == 1
    assert len(order_data["status_history"]) == 1

    # Verify inventory decremented specifically at pharmacy 1
    med_check = client.get("/api/medicines/3").json()
    ph1_offer = next(p for p in med_check["pharmacies"] if p["pharmacy_id"] == 1)
    assert ph1_offer["approximate_quantity"] == 22  # 24 - 2


def test_live_nearby_pharmacies_10km_radius(client, monkeypatch):
    fake_live = [
        {
            "id": "osm-node-101",
            "osm_id": "node/101",
            "name": "Apollo Live Pharmacy",
            "address_line": "12 Anna Salai, Chennai",
            "town": "Chennai",
            "phone": "+91 44 1234 5678",
            "opening_hours": "24/7",
            "website": None,
            "dispensing": True,
            "wheelchair_accessible": True,
            "latitude": 13.0835,
            "longitude": 80.2712,
            "distance_km": 0.11,
            "source": "openstreetmap",
        }
    ]

    monkeypatch.setattr(
        "app.routers.pharmacies.fetch_live_nearby_pharmacies",
        lambda lat, lng, radius_km=10.0: (fake_live, "ok", None),
    )
    monkeypatch.setattr(
        "app.routers.pharmacies.reverse_geocode_location",
        lambda lat, lng: "Anna Salai, Chennai, Tamil Nadu",
    )

    resp = client.get(
        "/api/pharmacies/live-nearby",
        params={"lat": 13.0827, "lng": 80.2707, "radius_km": 10},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["radius_km"] == 10.0
    assert data["live_status"] == "ok"
    assert data["location_label"] == "Anna Salai, Chennai, Tamil Nadu"
    assert len(data["live_pharmacies"]) == 1
    assert data["live_pharmacies"][0]["name"] == "Apollo Live Pharmacy"
    assert all(p["distance_km"] <= 10.0 for p in data["network_pharmacies"])

    filtered = client.get(
        "/api/pharmacies/live-nearby",
        params={"lat": 13.0827, "lng": 80.2707, "radius_km": 10, "q": "NonExistentName"},
    )
    assert filtered.status_code == 200
    assert filtered.json()["live_pharmacies"] == []


def test_geocode_area_endpoint(client, monkeypatch):
    monkeypatch.setattr(
        "app.routers.pharmacies.forward_geocode_places",
        lambda q, limit=5: [
            {
                "label": "Kelambakkam",
                "sublabel": "Chengalpattu, Tamil Nadu, 603103",
                "latitude": 12.7871,
                "longitude": 80.2200,
            }
        ],
    )
    resp = client.get("/api/pharmacies/geocode", params={"q": "Kelambakkam"})
    assert resp.status_code == 200
    places = resp.json()
    assert len(places) == 1
    assert places[0]["label"] == "Kelambakkam"
    assert places[0]["latitude"] == 12.7871


def test_owner_portal_iot_forecast_and_admin_flow(client: TestClient):
    # Owner logs in
    owner_login = client.post(
        "/api/portal/login",
        json={"email": "owner.demo@example.com", "password": "DemoUser123!"},
    )
    assert owner_login.status_code == 200
    owner_headers = _auth_headers(owner_login.json()["access_token"])

    # Owner sees their seeded pharmacy
    branches = client.get("/api/owner/pharmacies", headers=owner_headers).json()
    assert len(branches) >= 1
    pharmacy_id = branches[0]["id"]

    # Owner adds a new medicine to inventory
    inv_resp = client.post(
        f"/api/owner/pharmacies/{pharmacy_id}/inventory",
        headers=owner_headers,
        json={
            "medicine_name": "Vitamin D3 Cholecalciferol",
            "brand": "Calcirol",
            "strength": "60000 IU",
            "form": "Capsule",
            "approximate_quantity": 4,
            "unit_price": 120.0,
            "reorder_threshold": 10,
            "storage_zone": "Main Shelf",
        },
    )
    assert inv_resp.status_code == 201
    assert inv_resp.json()["is_low_stock_alert"] is True

    # Owner logs an out-of-range IoT cold-chain reading -> alert triggered
    iot_resp = client.post(
        "/api/owner/iot/readings",
        headers=owner_headers,
        json={
            "pharmacy_id": pharmacy_id,
            "sensor_id": "FRIDGE-A1",
            "storage_zone": "Insulin Cold Fridge (2-8C)",
            "temperature_c": 11.5,
            "humidity_pct": 52.0,
        },
    )
    assert iot_resp.status_code == 201
    assert iot_resp.json()["is_within_range"] is False

    owner_notifs = client.get("/api/notifications", headers=owner_headers).json()
    assert owner_notifs["unread_count"] >= 1

    # Owner runs AI demand forecast
    fc_resp = client.post(
        "/api/owner/forecast/run",
        headers=owner_headers,
        params={"pharmacy_id": pharmacy_id, "lookback_days": 30, "horizon_days": 14},
    )
    assert fc_resp.status_code == 200
    assert len(fc_resp.json()) > 0
    assert fc_resp.json()[0]["model_version"] == "medvox-demand-v1.0"

    # Admin logs in & verifies overview + pharmacy verification
    admin_login = client.post(
        "/api/portal/login",
        json={"email": "admin.demo@example.com", "password": "DemoUser123!"},
    )
    assert admin_login.status_code == 200
    admin_headers = _auth_headers(admin_login.json()["access_token"])

    ov = client.get("/api/admin/overview", headers=admin_headers)
    assert ov.status_code == 200
    assert ov.json()["cold_chain_alerts"] >= 1

    verify_resp = client.patch(
        f"/api/admin/pharmacies/{pharmacy_id}/verify",
        headers=admin_headers,
        json={"is_verified": True, "is_active": True, "is_featured": True},
    )
    assert verify_resp.status_code == 200
    assert verify_resp.json()["is_verified"] is True


def test_refill_reminders_and_reorder_draft(client: TestClient):
    cust_login = client.post(
        "/api/auth/login",
        json={"email": "asha.demo@example.com", "password": "DemoUser123!"},
    )
    assert cust_login.status_code == 200
    headers = _auth_headers(cust_login.json()["access_token"])

    # Refill reminder CRUD
    created = client.post(
        "/api/reminders",
        headers=headers,
        json={"medicine_name": "Metformin 500 mg", "dosage_schedule": "1 tab after dinner", "interval_days": 30},
    )
    assert created.status_code == 201
    rem_id = created.json()["id"]

    listing = client.get("/api/reminders", headers=headers).json()
    assert any(r["id"] == rem_id for r in listing)

    deleted = client.delete(f"/api/reminders/{rem_id}", headers=headers)
    assert deleted.status_code == 204

    # 1-click reorder draft from existing order
    orders = client.get("/api/orders", headers=headers).json()
    assert len(orders) >= 1
    reorder = client.get(f"/api/orders/{orders[0]['id']}/reorder-draft", headers=headers)
    assert reorder.status_code == 200
    assert "pharmacy" in reorder.json()


def test_hardware_iot_ingest_and_rider_location_tracking(client: TestClient):
    # Invalid key rejected
    bad_iot = client.post(
        "/api/iot/ingest",
        headers={"X-IoT-Api-Key": "wrong-key"},
        json={
            "pharmacy_id": 1,
            "sensor_id": "ESP32-FRIDGE-01",
            "storage_zone": "Cold Fridge (2-8C)",
            "temperature_c": 5.2,
        },
    )
    assert bad_iot.status_code == 401

    # Valid hardware IoT key accepted
    good_iot = client.post(
        "/api/iot/ingest",
        headers={"X-IoT-Api-Key": "medvox-dev-iot-key-2026"},
        json={
            "pharmacy_id": 1,
            "sensor_id": "ESP32-FRIDGE-01",
            "storage_zone": "Cold Fridge (2-8C)",
            "temperature_c": 5.2,
            "humidity_pct": 45.0,
        },
    )
    assert good_iot.status_code == 201
    assert good_iot.json()["is_within_range"] is True

    # Owner updates live rider GPS coordinates on an order
    owner_login = client.post(
        "/api/portal/login",
        json={"email": "owner.demo@example.com", "password": "DemoUser123!"},
    )
    owner_headers = _auth_headers(owner_login.json()["access_token"])
    owner_orders = client.get("/api/owner/orders", headers=owner_headers).json()
    assert len(owner_orders) >= 1
    target_order_id = owner_orders[0]["id"]

    loc_resp = client.patch(
        f"/api/owner/orders/{target_order_id}/location",
        headers=owner_headers,
        json={"latitude": 12.7895, "longitude": 80.2211, "estimated_delivery_minutes": 14},
    )
    assert loc_resp.status_code == 200
    assert loc_resp.json()["delivery_partner_lat"] == 12.7895
    assert loc_resp.json()["estimated_delivery_minutes"] == 14


def test_owner_profile_batch_expiry_delete_analytics_and_town_hub(client: TestClient):
    owner_login = client.post(
        "/api/portal/login",
        json={"email": "owner.demo@example.com", "password": "DemoUser123!"},
    )
    owner_headers = _auth_headers(owner_login.json()["access_token"])
    branches = client.get("/api/owner/pharmacies", headers=owner_headers).json()
    pharmacy_id = branches[0]["id"]

    # Update pharmacy profile
    prof = client.patch(
        f"/api/owner/pharmacies/{pharmacy_id}",
        headers=owner_headers,
        json={"opening_hours": "Daily 7:00 AM - 11:00 PM", "is_24_hours": False},
    )
    assert prof.status_code == 200
    assert prof.json()["opening_hours"] == "Daily 7:00 AM - 11:00 PM"

    # Add product with batch & expiry, then delete it
    added = client.post(
        f"/api/owner/pharmacies/{pharmacy_id}/inventory",
        headers=owner_headers,
        json={
            "medicine_name": "Zincovit Multivitamin",
            "brand": "Apex",
            "strength": "15 Tabs",
            "approximate_quantity": 20,
            "unit_price": 105.0,
            "batch_number": "BATCH-2026-Z9",
            "expiry_date": "2027-06-30",
        },
    )
    assert added.status_code == 201
    assert added.json()["batch_number"] == "BATCH-2026-Z9"
    assert added.json()["expiry_date"] == "2027-06-30"
    inv_id = added.json()["inventory_id"]

    deleted = client.delete(
        f"/api/owner/pharmacies/{pharmacy_id}/inventory/{inv_id}",
        headers=owner_headers,
    )
    assert deleted.status_code == 204

    # Sales & inventory analytics (daily / weekly / monthly)
    for period in ("daily", "weekly", "monthly"):
        rep = client.get(
            "/api/owner/analytics",
            headers=owner_headers,
            params={"pharmacy_id": pharmacy_id, "period": period},
        )
        assert rep.status_code == 200
        assert rep.json()["period"] == period

    # Town Dashboard overview
    town_resp = client.get(
        "/api/town/overview",
        params={"town": "Chennai", "medicine_q": "Paracetamol"},
    )
    assert town_resp.status_code == 200
    tdata = town_resp.json()
    assert tdata["stats"]["registered_pharmacies"] >= 1
    assert len(tdata["medicine_results"]) >= 1
    assert "frequently_requested_medicines" in tdata


def test_password_reset_request_and_confirmation(client: TestClient):
    owner_login = client.post(
        "/api/portal/login",
        json={"email": "owner.demo@example.com", "password": "DemoUser123!"},
    )
    assert owner_login.status_code == 200

    forgot = client.post(
        "/api/auth/forgot-password",
        json={"email": "owner.demo@example.com"},
    )
    assert forgot.status_code == 200
    assert "reset link" in forgot.json()["message"].lower()

    missing = client.post(
        "/api/auth/forgot-password",
        json={"email": "missing.test@example.com"},
    )
    assert missing.status_code == 200

    from app.security import create_password_reset_token

    token = create_password_reset_token(owner_login.json()["user"]["id"], "owner.demo@example.com")
    reset = client.post(
        "/api/auth/reset-password",
        json={"token": token, "password": "NewPassword123"},
    )
    assert reset.status_code == 200

    relogin = client.post(
        "/api/portal/login",
        json={"email": "owner.demo@example.com", "password": "NewPassword123"},
    )
    assert relogin.status_code == 200


def test_owner_inventory_csv_export(client: TestClient):
    login = client.post(
        "/api/portal/login",
        json={"email": "owner.demo@example.com", "password": "DemoUser123!"},
    )
    headers = _auth_headers(login.json()["access_token"])
    branch = client.get("/api/owner/pharmacies", headers=headers).json()[0]

    exported = client.get(
        f"/api/owner/pharmacies/{branch['id']}/inventory/export",
        headers=headers,
    )
    assert exported.status_code == 200
    assert "text/csv" in exported.headers["content-type"]
    assert "medicine_name" in exported.text
    assert "reorder_threshold" in exported.text


def test_system_capabilities_event_bus_and_audit_logs(client: TestClient):
    caps = client.get("/api/system/capabilities")
    assert caps.status_code == 200
    assert caps.json()["modules"]["audit_trail"] is True
    assert caps.json()["modules"]["event_bus"] is True

    from app.core.events import event_bus

    captured = []
    event_bus.subscribe("pharmacy.verified", lambda ev: captured.append(ev.name))

    admin_login = client.post(
        "/api/portal/login",
        json={"email": "admin.demo@example.com", "password": "DemoUser123!"},
    )
    admin_headers = _auth_headers(admin_login.json()["access_token"])

    verify_resp = client.patch(
        "/api/admin/pharmacies/1/verify",
        headers=admin_headers,
        json={"is_verified": True, "is_active": True},
    )
    assert verify_resp.status_code == 200
    assert "pharmacy.verified" in captured

    logs_resp = client.get("/api/admin/audit-logs", headers=admin_headers)
    assert logs_resp.status_code == 200
    logs = logs_resp.json()
    assert len(logs) >= 1
    assert any(log["action"] == "pharmacy.verified" for log in logs)






