"""
Teleconsult Routes — WebRTC Signaling + Queue Management.

Queue state backed by Redis when REDIS_URL is set.
Falls back to in-memory automatically if Redis is unavailable.
All REST endpoints require authentication.
"""
import logging
import json
import uuid
from datetime import datetime
from typing import Optional
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Depends, HTTPException
from pydantic import BaseModel

from backend.core.security import get_current_user
from backend.core.config import get_settings

logger = logging.getLogger("medbridge.teleconsult")
router = APIRouter()

# ── Redis-backed queue with in-memory fallback ────────────────────────────────

class QueueStore:
    """
    Wraps Redis when available; falls back to in-memory dicts transparently.
    No code changes needed in route handlers — just call store.* methods.
    """
    def __init__(self):
        self._redis = None
        self._mem_patients: list = []
        self._mem_calls: dict = {}
        self._connected = False

    def _try_connect(self):
        if self._connected:
            return
        settings = get_settings()
        if not settings.REDIS_URL:
            return
        try:
            import redis as redis_lib
            self._redis = redis_lib.from_url(settings.REDIS_URL, decode_responses=True, socket_connect_timeout=2)
            self._redis.ping()
            self._connected = True
            logger.info("Redis connected: %s", settings.REDIS_URL)
        except Exception as e:
            logger.warning("Redis unavailable (%s) — using in-memory queue", e)
            self._redis = None

    # ── Patients ──────────────────────────────────────────────────────────────

    def add_patient(self, ticket: dict) -> None:
        self._try_connect()
        if self._redis:
            try:
                self._redis.rpush("mb:queue", json.dumps(ticket))
                return
            except Exception as e:
                logger.warning("Redis write failed, falling back: %s", e)
        self._mem_patients.append(ticket)

    def get_patients(self) -> list:
        self._try_connect()
        if self._redis:
            try:
                raw = self._redis.lrange("mb:queue", 0, -1)
                return [json.loads(r) for r in raw]
            except Exception as e:
                logger.warning("Redis read failed, falling back: %s", e)
        return self._mem_patients

    def remove_patient(self, ticket_id: str) -> None:
        self._try_connect()
        patients = self.get_patients()
        updated = [p for p in patients if p["id"] != ticket_id]
        if self._redis:
            try:
                self._redis.delete("mb:queue")
                for p in updated:
                    self._redis.rpush("mb:queue", json.dumps(p))
                return
            except Exception as e:
                logger.warning("Redis remove failed, falling back: %s", e)
        self._mem_patients = updated

    # ── Active calls ──────────────────────────────────────────────────────────

    def set_call(self, call_id: str, call: dict) -> None:
        self._try_connect()
        if self._redis:
            try:
                self._redis.hset("mb:calls", call_id, json.dumps(call))
                return
            except Exception as e:
                logger.warning("Redis call set failed, falling back: %s", e)
        self._mem_calls[call_id] = call

    def get_calls(self) -> dict:
        self._try_connect()
        if self._redis:
            try:
                raw = self._redis.hgetall("mb:calls")
                return {k: json.loads(v) for k, v in raw.items()}
            except Exception as e:
                logger.warning("Redis call get failed, falling back: %s", e)
        return self._mem_calls

    def get_call(self, call_id: str) -> Optional[dict]:
        return self.get_calls().get(call_id)


store = QueueStore()

# WebSocket peers — always in-memory (process-local, not cross-instance)
ws_rooms: dict = {}


class ConsultRequest(BaseModel):
    patient_name: str
    reason: str = "General consultation"


class DoctorStatus(BaseModel):
    doctor_id: str
    name: str
    specialty: str = "General Physician"


@router.get("/queue")
def get_queue(current_user: dict = Depends(get_current_user)):
    patients = store.get_patients()
    active = [p for p in patients if p.get("active", True)]
    calls = store.get_calls()
    return {
        "queue": [
            {"id": p["id"], "name": p["name"], "reason": p["reason"],
             "waiting_since": p["timestamp"], "position": i + 1}
            for i, p in enumerate(active)
        ],
        "queue_length": len(active),
        "active_calls": len(calls),
        "backend": "redis" if store._connected else "in-memory",
    }


@router.post("/request")
def request_consult(req: ConsultRequest, current_user: dict = Depends(get_current_user)):
    if not req.patient_name.strip():
        raise HTTPException(status_code=422, detail="patient_name is required.")
    ticket = {
        "id": str(uuid.uuid4())[:8],
        "name": req.patient_name.strip()[:100],
        "reason": req.reason.strip()[:500],
        "timestamp": datetime.utcnow().isoformat(),
        "active": True,
        "user_id": current_user.get("sub"),
    }
    store.add_patient(ticket)
    patients = store.get_patients()
    position = len([p for p in patients if p.get("active", True)])
    return {
        "ticket_id": ticket["id"],
        "position": position,
        "estimated_wait": f"~{position * 5} min",
        "message": f"You're #{position} in queue. A doctor will connect shortly.",
    }


@router.post("/accept/{ticket_id}")
def accept_consult(ticket_id: str, doctor: DoctorStatus, current_user: dict = Depends(get_current_user)):
    patients = store.get_patients()
    patient = next((p for p in patients if p["id"] == ticket_id), None)
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found in queue.")

    call_id = str(uuid.uuid4())[:8]
    store.set_call(call_id, {
        "patient_id": patient["id"],
        "patient_name": patient["name"],
        "doctor_id": doctor.doctor_id,
        "doctor_name": doctor.name,
        "reason": patient["reason"],
        "started_at": datetime.utcnow().isoformat(),
        "status": "connecting",
    })
    patient["active"] = False
    store.remove_patient(ticket_id)
    store.add_patient(patient)
    return {"call_id": call_id, "status": "connecting"}


@router.get("/calls")
def get_active_calls(current_user: dict = Depends(get_current_user)):
    return {"calls": list(store.get_calls().values())}


@router.websocket("/ws/{room_id}")
async def websocket_signaling(ws: WebSocket, room_id: str):
    """WebRTC signaling relay — forwards SDP offers, answers, ICE candidates between peers."""
    await ws.accept()
    logger.info("WS connected: room=%s", room_id)

    if room_id not in ws_rooms:
        ws_rooms[room_id] = []
    ws_rooms[room_id].append(ws)

    try:
        while True:
            data = await ws.receive_text()
            for peer in ws_rooms.get(room_id, []):
                if peer != ws:
                    try:
                        await peer.send_text(data)
                    except Exception:
                        pass
    except WebSocketDisconnect:
        if room_id in ws_rooms and ws in ws_rooms[room_id]:
            ws_rooms[room_id].remove(ws)
        logger.info("WS disconnected: room=%s", room_id)
    except Exception as e:
        logger.error("WS error in room %s: %s", room_id, e)
        if room_id in ws_rooms and ws in ws_rooms[room_id]:
            ws_rooms[room_id].remove(ws)


# ── Doctor availability ───────────────────────────────────────────────────────
# Tracks which doctors are currently online.
# In-memory dict: { user_id: { name, specialty, went_online_at } }
# For multi-instance deployments, move this to Redis (same pattern as QueueStore).

_online_doctors: dict = {}


class DoctorGoOnline(BaseModel):
    name: str
    specialty: str = "General Physician"
    experience: int = 0
    fee: int = 0


@router.post("/doctors/online")
def doctor_go_online(body: DoctorGoOnline, current_user: dict = Depends(get_current_user)):
    """Doctor calls this to mark themselves as available."""
    user_id = current_user.get("sub")
    _online_doctors[user_id] = {
        "id": user_id,
        "name": body.name,
        "specialty": body.specialty,
        "experience": body.experience,
        "fee": body.fee,
        "is_online": True,
        "went_online_at": datetime.utcnow().isoformat(),
    }
    logger.info("Doctor online: %s (%s)", body.name, user_id)
    return {"status": "online", "doctor_id": user_id}


@router.post("/doctors/offline")
def doctor_go_offline(current_user: dict = Depends(get_current_user)):
    """Doctor calls this to mark themselves as unavailable."""
    user_id = current_user.get("sub")
    removed = _online_doctors.pop(user_id, None)
    logger.info("Doctor offline: %s", user_id)
    return {"status": "offline", "was_online": removed is not None}


@router.get("/doctors")
def list_online_doctors(current_user: dict = Depends(get_current_user)):
    """Returns only doctors who are currently online. Call this to populate the 'Available now' list."""
    return {"doctors": list(_online_doctors.values()), "count": len(_online_doctors)}