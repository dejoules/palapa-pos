import os
from datetime import datetime, timezone
import secrets as pysecrets

import requests
from fastapi import APIRouter, Depends, HTTPException, Response
from starlette.concurrency import run_in_threadpool

from lib import supa
from lib.auth import (PERMS, ROLE_DEFAULTS, allowed_cabang, audit, current_member, get_member, has_perm, pin_ok,
                      require_owner)
from models.schemas import CetakIn, KodeModalIn, PinUbahIn, SetupIn, UserUpdateIn

router = APIRouter()


async def _owner_exists() -> bool:
    return (await supa.select_one("app_users", {"role": "eq.Owner", "aktif": "eq.true", "select": "id"})) is not None


@router.get("/me")
async def me(m: dict = Depends(get_member)):
    aktif = bool(m.get("aktif")) and m.get("role") != "Menunggu"
    cab_ids = await allowed_cabang(m) if aktif else []
    cabang = await supa.select("master_cabang", {"id": supa.in_list(cab_ids), "order": "kode_cabang"}) if cab_ids else []
    return {
        "user": {k: m.get(k) for k in ["id", "email", "nama", "role", "cabang_asal_id", "can_view_hpp", "aktif"]},
        "aktif": aktif,
        "setup_needed": not await _owner_exists(),
        "cabang": cabang,
        "perms": {p: has_perm(m, p) for p in PERMS} if aktif else {},
    }


@router.post("/setup")
async def setup(body: SetupIn, m: dict = Depends(get_member)):
    """First-run Owner creation guarded by the one-time SETUP_TOKEN."""
    if await _owner_exists():
        raise HTTPException(status_code=409, detail="Setup sudah selesai: Owner sudah ada")
    used = await supa.select_one("app_settings", {"key": "eq.setup_token_used"})
    expected = os.environ.get("SETUP_TOKEN", "")
    if used or not expected or not pysecrets.compare_digest(body.token.strip(), expected):
        raise HTTPException(status_code=403, detail="Token setup tidak valid atau sudah dipakai")
    allowed = {e.strip().lower() for e in os.environ.get("ADMIN_EMAIL", "").split(",") if e.strip()}
    if allowed and (m.get("email") or "").lower() not in allowed:
        raise HTTPException(status_code=403, detail="Email ini tidak terdaftar sebagai calon Owner")
    cab = await supa.select("master_cabang", {"select": "id", "order": "created_at,kode_cabang.desc"})
    await supa.update("app_users", {"id": f"eq.{m['id']}"}, {
        "role": "Owner", "aktif": True, "nama": body.nama, "can_view_hpp": True,
        "akses_cabang": [c["id"] for c in cab], "cabang_asal_id": cab[0]["id"] if cab else None})
    await supa.rpc("rpc_set_owner_pin", {"p_actor": m["id"], "p_pin": body.pin})
    await supa.insert("app_settings", {"key": "setup_token_used", "value": {"by": m["id"]}})
    await audit(m, "SETUP_OWNER", "app_users", m["id"])
    return {"ok": True}


# ---------------- Users ----------------
@router.get("/users")
async def list_users(o: dict = Depends(require_owner)):
    rows = await supa.select("app_users", {"order": "created_at"})
    return {"users": rows, "roles": ["Owner", "Admin", "Kasir / Sales", "Menunggu"], "perms": PERMS,
            "role_defaults": ROLE_DEFAULTS}


def _revoke_clerk_sessions(clerk_user_id: str):
    h = {"Authorization": f"Bearer {os.environ['CLERK_SECRET_KEY']}", "User-Agent": "emergent-app"}
    r = requests.get("https://api.clerk.com/v1/sessions", params={"user_id": clerk_user_id, "status": "active"}, headers=h, timeout=10)
    if r.ok:
        for s in r.json():
            requests.post(f"https://api.clerk.com/v1/sessions/{s['id']}/revoke", headers=h, timeout=10)


@router.patch("/users/{user_id}")
async def update_user(user_id: str, body: UserUpdateIn, o: dict = Depends(require_owner)):
    target = await supa.select_one("app_users", {"id": f"eq.{user_id}"})
    if not target:
        raise HTTPException(status_code=404, detail="User tidak ditemukan")
    data = body.model_dump(exclude_none=True)
    demote = (data.get("role") not in (None, "Owner")) or data.get("aktif") is False
    if target["role"] == "Owner" and demote:
        owners = await supa.select("app_users", {"role": "eq.Owner", "aktif": "eq.true", "select": "id"})
        if len(owners) <= 1:
            raise HTTPException(status_code=409, detail="Minimal harus ada 1 Owner aktif")
    if data.get("aktif") is False:
        data["dinonaktifkan_at"] = datetime.now(timezone.utc).isoformat()
    rows = await supa.update("app_users", {"id": f"eq.{user_id}"}, data)
    if body.aktif is False and target.get("clerk_user_id"):
        await run_in_threadpool(_revoke_clerk_sessions, target["clerk_user_id"])
    await audit(o, "UBAH_AKUN", "app_users", user_id, data)
    return rows[0]


# ---------------- Pengaturan ----------------
@router.get("/pengaturan/kode-modal")
async def get_kode_modal(m: dict = Depends(current_member)):
    return await supa.select_one("pengaturan_kode_modal", {"id": "eq.1"})


@router.put("/pengaturan/kode-modal")
async def put_kode_modal(body: KodeModalIn, o: dict = Depends(require_owner)):
    if len(set(body.huruf)) != 10:
        raise HTTPException(status_code=400, detail="10 huruf harus berbeda semua")
    await supa.update("pengaturan_kode_modal", {"id": "eq.1"}, {"huruf": body.huruf, "updated_at": datetime.now(timezone.utc).isoformat()})
    await audit(o, "UBAH_KODE_MODAL", "pengaturan_kode_modal", "1", {"huruf": body.huruf})
    return {"ok": True}


@router.get("/pengaturan/cetak")
async def get_cetak(m: dict = Depends(current_member)):
    return await supa.select_one("pengaturan_cetak", {"id": "eq.1"})


@router.put("/pengaturan/cetak")
async def put_cetak(body: CetakIn, o: dict = Depends(require_owner)):
    data = body.model_dump(exclude_none=True)
    if data.get("logo_data_url") and len(data["logo_data_url"]) > 700_000:
        raise HTTPException(status_code=400, detail="Logo terlalu besar (maks ±500KB)")
    await supa.update("pengaturan_cetak", {"id": "eq.1"}, data)
    await audit(o, "UBAH_TEMPLATE_CETAK", "pengaturan_cetak", "1", {k: v for k, v in data.items() if k != "logo_data_url"})
    return {"ok": True}


@router.post("/pengaturan/pin")
async def ubah_pin(body: PinUbahIn, o: dict = Depends(require_owner)):
    if not await pin_ok(body.pin_lama):
        raise HTTPException(status_code=400, detail="PIN lama wajib diisi")
    await supa.rpc("rpc_set_owner_pin", {"p_actor": o["id"], "p_pin": body.pin_baru})
    return {"ok": True}


@router.get("/audit")
async def audit_list(o: dict = Depends(require_owner)):
    return await supa.select("audit_log", {"order": "waktu.desc", "limit": "200"})


@router.get("/unduh/source")
async def unduh_source(o: dict = Depends(require_owner)):
    """Owner-only: fresh palapa-pos.zip of all source code (no .env / secret files)."""
    data = await run_in_threadpool(build_zip)
    await audit(o, "UNDUH_SOURCE_CODE", "source", None, {"bytes": len(data)})
    return Response(content=data, media_type="application/zip",
                    headers={"Content-Disposition": 'attachment; filename="palapa-pos.zip"'})
