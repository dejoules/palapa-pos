from fastapi import APIRouter, Depends, HTTPException

from lib import supa
from lib.auth import assert_cabang, audit, current_member, require_perm
from lib.dates import today_iso
from models.schemas import KasIn, LiburIn, TutupBukuIn

router = APIRouter()
TZ = "Asia/Jakarta"


@router.get("/kas")
async def list_kas(cabang_id: str, tanggal: str = "", m: dict = Depends(require_perm("kas"))):
    await assert_cabang(m, cabang_id)
    return await supa.select("kas_harian", {"cabang_id": f"eq.{cabang_id}", "tanggal": f"eq.{tanggal or today_iso(TZ)}", "order": "created_at"})


@router.post("/kas")
async def tambah_kas(body: KasIn, m: dict = Depends(require_perm("kas"))):
    await assert_cabang(m, body.cabang_id)
    tgl = today_iso(TZ)
    r = await supa.rpc("rpc_ringkasan_tutup_buku", {"p_cabang": body.cabang_id, "p_tanggal": tgl})
    if r["toko_libur"]:
        raise HTTPException(status_code=400, detail="TOKO LIBUR: kas terkunci hari ini")
    if r["sudah_ditutup"]:
        raise HTTPException(status_code=400, detail="Buku hari ini sudah ditutup")
    row = (await supa.insert("kas_harian", {**body.model_dump(), "tanggal": tgl, "user_id": m["id"], "user_nama": m.get("nama")}))[0]
    await audit(m, f"KAS_{body.jenis}", "kas_harian", row["id"], {"nominal": body.nominal, "keterangan": body.keterangan})
    return row


@router.get("/tutup-buku/ringkasan")
async def ringkasan(cabang_id: str, tanggal: str = "", m: dict = Depends(require_perm("tutup_buku"))):
    await assert_cabang(m, cabang_id)
    return await supa.rpc("rpc_ringkasan_tutup_buku", {"p_cabang": cabang_id, "p_tanggal": tanggal or today_iso(TZ)})


@router.post("/tutup-buku")
async def simpan_tutup_buku(body: TutupBukuIn, m: dict = Depends(require_perm("tutup_buku"))):
    await assert_cabang(m, body.cabang_id)
    return await supa.rpc("rpc_simpan_tutup_buku", {"p_actor": m["id"], "p_data": body.model_dump()})


@router.get("/tutup-buku/riwayat")
async def riwayat_tb(cabang_id: str, m: dict = Depends(require_perm("tutup_buku"))):
    await assert_cabang(m, cabang_id)
    return await supa.select("tutup_buku", {"cabang_id": f"eq.{cabang_id}", "order": "tanggal.desc", "limit": "60"})


@router.get("/libur")
async def list_libur(m: dict = Depends(current_member)):
    return await supa.select("toko_libur", {"order": "tgl_mulai.desc", "limit": "100"})


@router.post("/libur")
async def tambah_libur(body: LiburIn, m: dict = Depends(require_perm("master_data"))):
    if body.cabang_id:
        await assert_cabang(m, body.cabang_id)
    elif m["role"] != "Owner":
        raise HTTPException(status_code=403, detail="Libur semua cabang khusus Owner")
    row = (await supa.insert("toko_libur", body.model_dump()))[0]
    await audit(m, "TAMBAH_TOKO_LIBUR", "toko_libur", row["id"], body.model_dump())
    return row
