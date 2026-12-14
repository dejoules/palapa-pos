"""App membership on top of Clerk identity: role, branch access, granular permissions,
can_view_hpp. Every request re-reads app_users so a deactivated account is cut off at once."""
import os

import requests
from fastapi import Depends, HTTPException
from starlette.concurrency import run_in_threadpool

from clerk_auth import require_user
from lib import supa

ROLES = ["Owner", "Admin", "Kasir / Sales"]
PERMS = ["pos", "stok_masuk", "cetak_label", "ambil_barang", "master_data", "tutup_buku", "kas"]
ROLE_DEFAULTS = {
    "Owner": {p: True for p in PERMS},
    "Admin": {p: True for p in PERMS},
    "Kasir / Sales": {"pos": True, "tutup_buku": True, "kas": True},
}
HPP_KEYS = {"hpp_beli", "hpp_pl_terbaru", "hpp_snapshot"}


def _clerk_profile(user_id: str) -> dict:
    r = requests.get(f"https://api.clerk.com/v1/users/{user_id}", timeout=10,
                     headers={"Authorization": f"Bearer {os.environ['CLERK_SECRET_KEY']}", "User-Agent": "emergent-app"})
    r.raise_for_status()
    d = r.json()
    email = next((e["email_address"] for e in d.get("email_addresses", []) if e["id"] == d.get("primary_email_address_id")), None)
    nama = " ".join(x for x in [d.get("first_name"), d.get("last_name")] if x) or (email or "").split("@")[0]
    return {"email": email, "nama": nama}


async def get_member(user: dict = Depends(require_user)) -> dict:
    uid = user["user_id"]
    m = await supa.select_one("app_users", {"clerk_user_id": f"eq.{uid}"})
    if m is None:
        prof = await run_in_threadpool(_clerk_profile, uid)
        try:
            m = (await supa.insert("app_users", {"clerk_user_id": uid, **prof}))[0]
        except HTTPException:
            m = await supa.select_one("app_users", {"clerk_user_id": f"eq.{uid}"})
    return m


async def current_member(m: dict = Depends(get_member)) -> dict:
    if not m.get("aktif") or m.get("role") not in ROLES:
        raise HTTPException(status_code=403, detail="Akun belum diaktifkan / dinonaktifkan oleh Owner")
    return m


def has_perm(m: dict, perm: str) -> bool:
    if m["role"] == "Owner":
        return True
    izin = m.get("izin") or {}
    return bool(izin.get(perm, ROLE_DEFAULTS.get(m["role"], {}).get(perm, False)))


def require_perm(perm: str):
    async def check(m: dict = Depends(current_member)) -> dict:
        if not has_perm(m, perm):
            raise HTTPException(status_code=403, detail="Tidak punya izin untuk tindakan ini")
        return m
    return check


async def require_owner(m: dict = Depends(current_member)) -> dict:
    if m["role"] != "Owner":
        raise HTTPException(status_code=403, detail="Khusus Owner")
    return m


async def allowed_cabang(m: dict) -> list[str]:
    if m["role"] == "Owner":
        rows = await supa.select("master_cabang", {"select": "id", "aktif": "eq.true"})
        return [r["id"] for r in rows]
    if m["role"] == "Kasir / Sales":
        return [m["cabang_asal_id"]] if m.get("cabang_asal_id") else []
    ids = list(m.get("akses_cabang") or [])
    if m.get("cabang_asal_id") and m["cabang_asal_id"] not in ids:
        ids.append(m["cabang_asal_id"])
    return ids


async def assert_cabang(m: dict, cabang_id: str | None) -> str:
    if not cabang_id or cabang_id not in await allowed_cabang(m):
        raise HTTPException(status_code=403, detail="Tidak punya akses ke cabang ini")
    return cabang_id


def strip_hpp(m: dict, data):
    """Remove rupiah HPP fields for accounts without can_view_hpp (kode modal letters stay)."""
    if m["role"] == "Owner" or m.get("can_view_hpp"):
        return data
    if isinstance(data, list):
        return [strip_hpp(m, x) for x in data]
    if isinstance(data, dict):
        return {k: strip_hpp(m, v) for k, v in data.items() if k not in HPP_KEYS}
    return data


async def pin_ok(pin: str | None) -> bool:
    if not pin:
        return False
    res = await supa.rpc("rpc_verify_owner_pin", {"p_pin": pin})
    if not res.get("ok"):
        raise HTTPException(status_code=409, detail={"butuh_pin": True, "pesan": res.get("pesan", "PIN salah")})
    return True


async def audit(m: dict, aksi: str, entitas: str, entitas_id: str | None = None, detail: dict | None = None):
    await supa.insert("audit_log", {"user_id": m["id"], "user_nama": m.get("nama"), "aksi": aksi,
                                    "entitas": entitas, "entitas_id": entitas_id, "detail": detail})
