"""Branch-to-branch stock transfer (Mutasi Cabang) & Surat Jalan (Mode Unit only)."""
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field

from lib import supa
from lib.auth import allowed_cabang, assert_cabang, current_member
from lib.stok_alert import evaluate_and_notify

router = APIRouter()
PAGE_SIZE = 1000
ID_CHUNK = 80


def _assert_admin(m: dict) -> None:
    if m.get("role") not in ("Owner", "Admin"):
        raise HTTPException(status_code=403, detail="Menu Mutasi Cabang khusus Owner / Admin")


def _chunks(items: list[str], size: int = ID_CHUNK):
    for i in range(0, len(items), size):
        yield items[i:i + size]


async def _select_all(table: str, params: dict) -> list[dict]:
    out: list[dict] = []
    offset = 0
    while True:
        batch = await supa.select(table, {**params, "limit": str(PAGE_SIZE), "offset": str(offset)})
        out.extend(batch)
        if len(batch) < PAGE_SIZE:
            break
        offset += PAGE_SIZE
    return out


class RequestItemIn(BaseModel):
    tipe_id: str
    qty: int = Field(default=1, ge=1, le=200)
    no_stok_ref: str | None = None
    catatan: str | None = None


class MutasiRequestIn(BaseModel):
    cabang_asal_id: str
    cabang_tujuan_id: str
    items: list[RequestItemIn]
    catatan: str | None = None


class PenggantiItemIn(BaseModel):
    unit_id: str
    diganti_dari_no_stok: str | None = None
    alasan_ganti: str


class TolakReqItemIn(BaseModel):
    idx: int = Field(ge=0)
    alasan: str


class MutasiKirimIn(BaseModel):
    cabang_asal_id: str
    cabang_tujuan_id: str
    unit_ids: list[str]
    request_id: str | None = None
    nama_supir: str | None = None
    catatan: str | None = None
    pengganti: list[PenggantiItemIn] = Field(default_factory=list)
    tolak_req: list[TolakReqItemIn] = Field(default_factory=list)


class KeputusanItemIn(BaseModel):
    item_id: str
    aksi: str
    alasan: str | None = None


class MutasiTerimaIn(BaseModel):
    keputusan: list[KeputusanItemIn]
    catatan: str | None = None


class MutasiAlasanIn(BaseModel):
    alasan: str


@router.get("/mutasi/stok-tersedia")
async def stok_tersedia(cabang_id: str, q: str = "", lokasi_id: str = "", m: dict = Depends(current_member)):
    """Read-only Mode Unit stock across Toko + all Gudang of any branch (no HPP / kode modal)."""
    _assert_admin(m)
    params: dict = {
        "select": (
            "id,no_stok,tipe_id,kategori_kode,merk_nama,seri_barang,keterangan_spek,warna,"
            "supplier_id,supplier_kode,cabang_id,lokasi_id,status_stok,status_cetak,is_display,tgl_masuk,"
            "lokasi:master_lokasi!inner(id,nama_lokasi,jenis),"
            "supplier:master_supplier(id,kode_supplier,nama_supplier)"
        ),
        "cabang_id": f"eq.{cabang_id}",
        "status_stok": 'in.(Ready,"Di Gudang / Belum Siap Jual")',
        "kunci_dokumen": "is.null",
        "order": "tgl_masuk.asc",
    }
    if lokasi_id:
        params["lokasi_id"] = f"eq.{lokasi_id}"
    rows = await _select_all("stok_unit", params)
    term = q.strip().lower()
    if term:
        def _match(u: dict) -> bool:
            sp = u.get("supplier") or {}
            lok = u.get("lokasi") or {}
            hay = " ".join([
                str(u.get("no_stok") or ""),
                str(u.get("merk_nama") or ""),
                str(u.get("seri_barang") or ""),
                str(u.get("keterangan_spek") or ""),
                str(u.get("warna") or ""),
                str(u.get("supplier_kode") or ""),
                str(sp.get("nama_supplier") or ""),
                str(lok.get("nama_lokasi") or ""),
                str(u.get("status_cetak") or ""),
            ]).lower()
            return term in hay
        rows = [u for u in rows if _match(u)]

    lok_map: dict[str, dict] = {}
    for u in rows:
        lok = u.get("lokasi")
        if lok and lok.get("id"):
            lok_map[lok["id"]] = lok
    lokasi_list = sorted(lok_map.values(), key=lambda x: (0 if x.get("jenis") == "Toko" else 1, x.get("nama_lokasi") or ""))
    return {"units": rows, "lokasi": lokasi_list}


@router.get("/mutasi")
async def list_mutasi(cabang_id: str, arah: str = "semua", status: str = "", m: dict = Depends(current_member)):
    _assert_admin(m)
    await assert_cabang(m, cabang_id)
    all_params: dict = {
        "select": "*,items:mutasi_item(id,status_item,status_cetak_asal,diganti_dari_no_stok)",
        "or": f"(cabang_asal_id.eq.{cabang_id},cabang_tujuan_id.eq.{cabang_id})",
        "order": "created_at.desc",
        "limit": "300",
    }
    rows = await supa.select("mutasi_cabang", all_params)
    cab_rows = await supa.select("master_cabang", {"select": "id,kode_cabang,nama_cabang"})
    cab_map = {c["id"]: c for c in cab_rows}

    summary = {
        "diminta_keluar": 0,
        "diminta_masuk": 0,
        "perjalanan_masuk": 0,
        "perjalanan_keluar": 0,
    }
    enriched = []
    for r in rows:
        is_asal = r["cabang_asal_id"] == cabang_id
        is_tujuan = r["cabang_tujuan_id"] == cabang_id
        if r["status"] == "DIMINTA":
            if is_asal:
                summary["diminta_keluar"] += 1
            if is_tujuan:
                summary["diminta_masuk"] += 1
        elif r["status"] == "DALAM PERJALANAN":
            if is_tujuan:
                summary["perjalanan_masuk"] += 1
            if is_asal:
                summary["perjalanan_keluar"] += 1

        if arah == "masuk" and not is_tujuan:
            continue
        if arah == "keluar" and not is_asal:
            continue
        if status and r["status"] != status:
            continue

        items = r.pop("items", None) or []
        req_items = r.get("request_items") or []
        asal = cab_map.get(r["cabang_asal_id"]) or {}
        tujuan = cab_map.get(r["cabang_tujuan_id"]) or {}
        r["cabang_asal_kode"] = asal.get("kode_cabang")
        r["cabang_asal_nama"] = asal.get("nama_cabang")
        r["cabang_tujuan_kode"] = tujuan.get("kode_cabang")
        r["cabang_tujuan_nama"] = tujuan.get("nama_cabang")
        r["total_unit"] = len(items)
        r["diterima_count"] = sum(1 for i in items if i.get("status_item") == "Diterima")
        r["batal_count"] = sum(1 for i in items if i.get("status_item") == "Dibatalkan")
        r["diganti_count"] = sum(1 for i in items if i.get("diganti_dari_no_stok"))
        r["belum_cetak_count"] = sum(1 for i in items if i.get("status_cetak_asal") == "Belum Dicetak")
        r["request_qty_total"] = sum(int(x.get("qty") or 1) for x in req_items)
        r["req_ditolak_count"] = sum(1 for x in req_items if int(x.get("qty_ditolak") or 0) > 0)
        enriched.append(r)

    return {"rows": enriched, "summary": summary}


@router.post("/mutasi/request")
async def buat_request(body: MutasiRequestIn, m: dict = Depends(current_member)):
    _assert_admin(m)
    await assert_cabang(m, body.cabang_tujuan_id)
    if not body.items:
        raise HTTPException(status_code=400, detail="Pilih minimal 1 barang yang diminta")
    return await supa.rpc("rpc_mutasi_minta", {
        "p_actor": m["id"],
        "p_cabang_asal": body.cabang_asal_id,
        "p_cabang_tujuan": body.cabang_tujuan_id,
        "p_items": [x.model_dump() for x in body.items],
        "p_catatan": body.catatan,
    })


@router.post("/mutasi/kirim")
async def kirim_mutasi(body: MutasiKirimIn, m: dict = Depends(current_member)):
    _assert_admin(m)
    if not body.request_id:
        await assert_cabang(m, body.cabang_asal_id)
    if not body.unit_ids:
        raise HTTPException(status_code=400, detail="Pilih minimal 1 unit untuk dikirim")
    return await supa.rpc("rpc_mutasi_kirim", {
        "p_actor": m["id"],
        "p_cabang_asal": body.cabang_asal_id,
        "p_cabang_tujuan": body.cabang_tujuan_id,
        "p_unit_ids": body.unit_ids,
        "p_request_id": body.request_id,
        "p_supir": body.nama_supir,
        "p_catatan": body.catatan,
        "p_pengganti": [p.model_dump() for p in body.pengganti],
        "p_tolak_req": [t.model_dump() for t in body.tolak_req],
    })


@router.get("/mutasi/{mutasi_id}")
async def detail_mutasi(mutasi_id: str, m: dict = Depends(current_member)):
    _assert_admin(m)
    mut = await supa.select_one("mutasi_cabang", {"id": f"eq.{mutasi_id}"})
    if not mut:
        raise HTTPException(status_code=404, detail="Dokumen mutasi tidak ditemukan")
    mine = set(await allowed_cabang(m))
    if m.get("role") != "Owner" and mut["cabang_asal_id"] not in mine and mut["cabang_tujuan_id"] not in mine:
        raise HTTPException(status_code=403, detail="Tidak punya akses ke dokumen mutasi ini")

    items = await supa.select(
        "mutasi_item",
        {"mutasi_id": f"eq.{mutasi_id}", "order": "lokasi_asal_jenis.desc,lokasi_asal_nama.asc,no_stok.asc", "limit": "500"},
    )
    unit_ids = list({i["stok_unit_id"] for i in items if i.get("stok_unit_id")})
    cetak_map: dict[str, str] = {}
    for ch in _chunks(unit_ids):
        for u in await supa.select("stok_unit", {"select": "id,status_cetak", "id": supa.in_list(ch)}):
            cetak_map[u["id"]] = u.get("status_cetak") or ""
    for i in items:
        i["status_cetak_sekarang"] = cetak_map.get(i["stok_unit_id"]) or i.get("status_cetak_asal")

    cabs = await supa.select(
        "master_cabang",
        {"select": "id,kode_cabang,nama_cabang,alamat_cabang,wa_cabang", "id": supa.in_list([mut["cabang_asal_id"], mut["cabang_tujuan_id"]])},
    )
    cab_map = {c["id"]: c for c in cabs}
    mut["cabang_asal"] = cab_map.get(mut["cabang_asal_id"])
    mut["cabang_tujuan"] = cab_map.get(mut["cabang_tujuan_id"])
    mut["items"] = items
    return mut


@router.post("/mutasi/{mutasi_id}/terima")
async def terima_mutasi(mutasi_id: str, body: MutasiTerimaIn, bg: BackgroundTasks, m: dict = Depends(current_member)):
    _assert_admin(m)
    res = await supa.rpc("rpc_mutasi_terima", {
        "p_actor": m["id"],
        "p_mutasi_id": mutasi_id,
        "p_keputusan": [k.model_dump() for k in body.keputusan],
        "p_catatan": body.catatan,
    })
    if isinstance(res, dict) and res.get("tipe_ids"):
        no_doc = res.get("no_dokumen")
        if res.get("cabang_asal_id"):
            bg.add_task(evaluate_and_notify, res["cabang_asal_id"], res["tipe_ids"], no_nota=no_doc, notify=True)
        if res.get("cabang_tujuan_id"):
            bg.add_task(evaluate_and_notify, res["cabang_tujuan_id"], res["tipe_ids"], no_nota=no_doc, notify=False)
    return res


@router.post("/mutasi/{mutasi_id}/tolak")
async def tolak_mutasi(mutasi_id: str, body: MutasiAlasanIn, m: dict = Depends(current_member)):
    _assert_admin(m)
    if not (body.alasan or "").strip():
        raise HTTPException(status_code=400, detail="Alasan penolakan wajib diisi")
    return await supa.rpc("rpc_mutasi_tolak", {
        "p_actor": m["id"],
        "p_mutasi_id": mutasi_id,
        "p_alasan": body.alasan.strip(),
    })


@router.post("/mutasi/{mutasi_id}/batal")
async def batal_mutasi(mutasi_id: str, body: MutasiAlasanIn, m: dict = Depends(current_member)):
    _assert_admin(m)
    if not (body.alasan or "").strip():
        raise HTTPException(status_code=400, detail="Alasan pembatalan wajib diisi")
    return await supa.rpc("rpc_mutasi_batal", {
        "p_actor": m["id"],
        "p_mutasi_id": mutasi_id,
        "p_alasan": body.alasan.strip(),
    })
