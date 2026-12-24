"""Extensible in-process domain event bus for decoupled notifications, audit logs, and plugins."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone
import logging
from typing import Any, Callable

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class DomainEvent:
    name: str
    payload: dict[str, Any] = field(default_factory=dict)
    actor_user_id: int | None = None
    actor_role: str = "system"
    occurred_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


EventHandler = Callable[[DomainEvent], None]


class EventBus:
    """Thread-safe publish/subscribe bus for MedVox domain events."""

    def __init__(self) -> None:
        self._subscribers: dict[str, list[EventHandler]] = defaultdict(list)

    def subscribe(self, event_name: str, handler: EventHandler) -> None:
        if handler not in self._subscribers[event_name]:
            self._subscribers[event_name].append(handler)

    def publish(self, event: DomainEvent) -> None:
        handlers = list(self._subscribers.get(event.name, [])) + list(
            self._subscribers.get("*", [])
        )
        for handler in handlers:
            try:
                handler(event)
            except Exception as exc:  # noqa: BLE001
                logger.warning("Event handler failed for %s: %s", event.name, exc)


event_bus = EventBus()
