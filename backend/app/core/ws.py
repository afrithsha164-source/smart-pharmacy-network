"""WebSocket connection manager bridged to MedVox's Domain EventBus."""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from fastapi import WebSocket

from app.core.events import DomainEvent, event_bus

logger = logging.getLogger(__name__)


class LiveConnectionManager:
    """Manages active WebSocket clients and broadcasts domain events safely."""

    def __init__(self) -> None:
        self._connections: set[WebSocket] = set()
        self._loop: asyncio.AbstractEventLoop | None = None

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self._loop = asyncio.get_running_loop()
        self._connections.add(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        self._connections.discard(websocket)

    async def broadcast_json(self, message: dict[str, Any]) -> None:
        if not self._connections:
            return
        text_payload = json.dumps(message, default=str)
        dead: list[WebSocket] = []
        for ws in list(self._connections):
            try:
                await ws.send_text(text_payload)
            except Exception:  # noqa: BLE001
                dead.append(ws)
        for ws in dead:
            self._connections.discard(ws)

    def publish_from_sync(self, event: DomainEvent) -> None:
        """Forward synchronous EventBus events onto the FastAPI asyncio loop."""
        if not self._connections or self._loop is None or self._loop.is_closed():
            return
        payload = {
            "event": event.name,
            "actor_role": event.actor_role,
            "payload": event.payload,
            "occurred_at": event.occurred_at.isoformat(),
        }
        try:
            asyncio.run_coroutine_threadsafe(self.broadcast_json(payload), self._loop)
        except Exception as exc:  # noqa: BLE001
            logger.debug("WebSocket broadcast skipped: %s", exc)


ws_manager = LiveConnectionManager()
event_bus.subscribe("*", ws_manager.publish_from_sync)
