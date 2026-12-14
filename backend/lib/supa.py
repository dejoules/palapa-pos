"""Thin async client for Supabase PostgREST using the server-only SUPABASE_SECRET_KEY.
The secret key never leaves the backend; every endpoint enforces app permissions itself."""
import os
from typing import Any

import httpx
from fastapi import HTTPException

_client: httpx.AsyncClient | None = None


def _headers() -> dict:
    key = os.environ["SUPABASE_SECRET_KEY"]
    h = {"apikey": key, "Content-Type": "application/json"}
    if key.startswith("eyJ"):  # legacy service_role JWT
        h["Authorization"] = f"Bearer {key}"
    return h


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        base = os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1"
        _client = httpx.AsyncClient(base_url=base, timeout=30)
    return _client


def _raise(r: httpx.Response):
    try:
        body = r.json()
        msg = body.get("message") or str(body)
    except Exception:
        msg = r.text
    if "BUTUH_PIN_OWNER" in msg:
        raise HTTPException(status_code=409, detail={"butuh_pin": True, "pesan": msg.split("BUTUH_PIN_OWNER:")[-1].strip()})
    if "AKSES_DITOLAK" in msg:
        raise HTTPException(status_code=403, detail=msg.split("AKSES_DITOLAK:")[-1].strip())
    if r.status_code == 409 or "duplicate key" in msg:
        raise HTTPException(status_code=409, detail=f"Data sudah ada / bentrok: {msg}")
    raise HTTPException(status_code=400, detail=msg)


async def select(table: str, params: dict | None = None) -> list[dict]:
    r = await client().get(f"/{table}", params=params or {}, headers=_headers())
    if r.status_code >= 300:
        _raise(r)
    return r.json()


async def select_one(table: str, params: dict) -> dict | None:
    rows = await select(table, {**params, "limit": "1"})
    return rows[0] if rows else None


async def insert(table: str, data: dict | list) -> list[dict]:
    r = await client().post(f"/{table}", json=data, headers={**_headers(), "Prefer": "return=representation"})
    if r.status_code >= 300:
        _raise(r)
    return r.json()


async def update(table: str, params: dict, data: dict) -> list[dict]:
    r = await client().patch(f"/{table}", params=params, json=data, headers={**_headers(), "Prefer": "return=representation"})
    if r.status_code >= 300:
        _raise(r)
    return r.json()


async def rpc(fn: str, args: dict) -> Any:
    r = await client().post(f"/rpc/{fn}", json=args, headers=_headers())
    if r.status_code >= 300:
        _raise(r)
    return r.json()


def in_list(ids: list[str]) -> str:
    return "in.(" + ",".join(ids) + ")"
