"""Phase 2 Architecture Contracts (Dormant Extension Interfaces).

These typed contracts define how the future Pharmacy Owner Dashboard, AI Demand
Prediction pipeline, and IoT Cold-Chain Temperature Monitoring service will plug into
the shared PostgreSQL database without exposing fake AI or fake IoT data in Phase 1.
"""

from datetime import datetime
from typing import Protocol


class PharmacyOwnerScopeProtocol(Protocol):
    """Contract for Phase 2 pharmacy-specific owner inventory & order management."""

    def verify_pharmacy_ownership(self, owner_user_id: int, pharmacy_id: int) -> bool:
        """Ensure a signed-in pharmacy_owner only reads/mutates their own pharmacy."""
        ...


class DemandPredictionPipelineProtocol(Protocol):
    """Contract for Phase 2 AI demand forecasting using real historical orders & requests."""

    def collect_demand_signals(
        self,
        pharmacy_id: int | None,
        window_start: datetime,
        window_end: datetime,
    ) -> list[dict]:
        """Aggregate completed order_items and unmet medicine_requests for model input."""
        ...


class IoTTemperatureIngestionProtocol(Protocol):
    """Contract for Phase 2 cold-chain IoT telemetry ingestion into iot_temperature_logs."""

    def ingest_sensor_reading(
        self,
        pharmacy_id: int,
        sensor_id: str,
        storage_zone: str,
        temperature_c: float,
        humidity_pct: float | None,
    ) -> dict:
        """Persist a verified sensor reading and validate against cold-chain thresholds."""
        ...
