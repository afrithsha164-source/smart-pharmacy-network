"""Health check and architecture readiness endpoints."""

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db

router = APIRouter(prefix="/api", tags=["Health"])


@router.get("/health")
def health_check(db: Session = Depends(get_db)) -> dict:
    """Verify API and database connectivity and expose non-sensitive phase metadata."""
    settings = get_settings()
    db.execute(text("SELECT 1"))
    dialect = db.bind.dialect.name if db.bind else "unknown"
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "database_dialect": dialect,
        "phase": "phase_1_customer_website",
        "is_demo_data": True,
        "future_architecture_ready": {
            "pharmacy_owner_dashboard": "Role-based user model and pharmacy.owner_user_id prepared",
            "ai_demand_prediction": "Order history, unavailable medicine requests, and demand_forecast_records schema prepared (no active predictions)",
            "iot_temperature_monitoring": "Cold-chain flags and iot_temperature_logs schema prepared (no active sensor stream)",
        },
    }


@router.get("/system/capabilities")
def system_capabilities() -> dict:
    """Discover enabled MedVox extension modules and integration capabilities."""
    settings = get_settings()
    return {
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "modules": {
            "customer_portal": True,
            "pharmacy_owner_portal": True,
            "town_hub": True,
            "admin_governance": True,
            "ai_demand_forecasting": True,
            "iot_cold_chain": True,
            "audit_trail": True,
            "event_bus": True,
            "websocket_live": True,
            "bulk_csv_import": True,
            "rider_dispatch_portal": True,
        },
        "integrations": {
            "google_places_live": bool(settings.GOOGLE_PLACES_API_KEY.strip()),
            "smtp_email": bool(settings.SMTP_HOST.strip() and settings.SMTP_USERNAME.strip()),
            "hardware_iot_ingest": bool(settings.IOT_INGEST_API_KEY.strip()),
            "rate_limiting": settings.RATE_LIMIT_ENABLED,
        },
    }
