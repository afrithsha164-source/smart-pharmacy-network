"""FastAPI application entrypoint for MEDVOX (Phase 1 Customer Website)."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from sqlalchemy import inspect, text
from app.database import Base, SessionLocal, engine
from app.routers import (
    addresses,
    admin,
    auth,
    health,
    medicines,
    notifications,
    orders,
    owner,
    pharmacies,
    requests,
    town,
)
from app.seed import seed_demo_data


def _ensure_new_columns() -> None:
    """Apply lightweight additive column migrations for existing local SQLite databases."""
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    alter_statements: list[str] = []

    if "pharmacies" in existing_tables:
        cols = {c["name"] for c in inspector.get_columns("pharmacies")}
        if "is_verified" not in cols:
            alter_statements.append("ALTER TABLE pharmacies ADD COLUMN is_verified BOOLEAN NOT NULL DEFAULT 1")
        if "is_24_hours" not in cols:
            alter_statements.append("ALTER TABLE pharmacies ADD COLUMN is_24_hours BOOLEAN NOT NULL DEFAULT 0")

    if "pharmacy_inventory" in existing_tables:
        cols = {c["name"] for c in inspector.get_columns("pharmacy_inventory")}
        if "batch_number" not in cols:
            alter_statements.append("ALTER TABLE pharmacy_inventory ADD COLUMN batch_number VARCHAR(64)")
        if "expiry_date" not in cols:
            alter_statements.append("ALTER TABLE pharmacy_inventory ADD COLUMN expiry_date VARCHAR(32)")

    if "orders" in existing_tables:
        cols = {c["name"] for c in inspector.get_columns("orders")}
        additions = {
            "prescription_file_name": "VARCHAR(255)",
            "prescription_document_data": "TEXT",
            "payment_method": "VARCHAR(24) NOT NULL DEFAULT 'cod'",
            "payment_status": "VARCHAR(24) NOT NULL DEFAULT 'pending'",
            "payment_reference": "VARCHAR(120)",
            "delivery_partner_name": "VARCHAR(120)",
            "delivery_partner_phone": "VARCHAR(30)",
            "delivery_partner_lat": "FLOAT",
            "delivery_partner_lng": "FLOAT",
            "estimated_delivery_minutes": "INTEGER",
            "rejection_reason": "VARCHAR(255)",
        }
        for col_name, col_type in additions.items():
            if col_name not in cols:
                alter_statements.append(f"ALTER TABLE orders ADD COLUMN {col_name} {col_type}")

    if alter_statements:
        with engine.begin() as conn:
            for stmt in alter_statements:
                conn.execute(text(stmt))


def initialize_database() -> None:
    """Create schema tables if missing, apply additive columns, and optionally seed demo data."""
    Base.metadata.create_all(bind=engine)
    _ensure_new_columns()
    settings = get_settings()
    if settings.DEMO_SEED:
        with SessionLocal() as db:
            seed_demo_data(db)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    initialize_database()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.APP_NAME,
        version=settings.APP_VERSION,
        description=(
            "Customer Website REST API for local-town medicine discovery, nearby pharmacies, "
            "unavailable medicine requests, and home delivery / self-pickup orders."
        ),
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(medicines.router)
    app.include_router(pharmacies.router)
    app.include_router(addresses.router)
    app.include_router(requests.router)
    app.include_router(orders.router)
    app.include_router(notifications.router)
    app.include_router(owner.router)
    app.include_router(admin.router)
    app.include_router(town.router)

    return app


app = create_app()
