import re
"""Generic master-data CRUD (soft delete via `aktif`, never hard delete)."""
from fastapi import APIRouter, Depends, HTTPException, Request

from lib import supa
from lib.auth import audit, current_member, has_perm, pin_ok, require_owner, strip_hpp
from models.schemas import MigrasiModeIn

router = APIRouter()

TIPE_SELECT = "*,kategori:master_kategori(kode,nama,is_nota_besar),merk:master_merk(nama_merk,kode_merk)"
ENTITIES: dict[str, dict] = {
    "cabang": {"table": "master_cabang", "order": "kode_cabang", "owner": True,
               "fields": ["kode_cabang", "nama_cabang", "alamat_cabang", "wa_cabang", "email_cabang", "aktif"], "upper": ["kode_cabang"]},
    "kategori": {"table": "master_kategori", "order": "kode", "fields": ["kode", "nama", "is_nota_besar", "aktif"], "upper": ["kode"]},
    "merk": {"table": "master_merk", "order": "nama_merk", "fields": ["nama_merk", "kode_merk", "aktif"], "upper": ["kode_merk"]},
    "supplier": {"table": "master_supplier", "order": "kode_supplier",
                 "fields": ["kode_supplier", "nama_supplier", "kontak", "perjanjian_retur", "aktif"], "upper": ["kode_supplier"]},
    "lokasi": {"table": "master_lokasi", "order": "jenis.desc,nama_lokasi", "fields": ["nama_lokasi", "jenis", "cabang_id", "aktif"]},
    "metode_bayar": {"table": "master_metode_bayar", "order": "urutan,nama", "fields": ["nama", "nama_nota", "jenis", "urutan", "aktif"]},
    "jasa": {"table": "master_jasa", "order": "nama_jasa", "fields": ["nama_jasa", "harga_default", "aktif"]},
    "karyawan": {"table": "master_karyawan", "order": "kode_karyawan", "fields": ["kode_karyawan", "nama", "cabang_id", "aktif"]},
    "pelanggan": {"table": "master_pelanggan", "order": "nama", "perm": "pos", "fields": ["nama", "no_hp", "alamat", "jenis", "aktif"]},
    "tipe": {"table": "master_tipe", "order": "seri_barang", "select": TIPE_SELECT,
             "fields": ["kategori_id", "merk_id", "seri_barang", "keterangan_spek", "mode_pelacakan", "satuan", "hpp_pl_terbaru",
                        "harga_jual_acuan", "diskon_maks_nominal", "diskon_maks_persen", "cetak_label_harga", "aktif"],
             "upper": ["seri_barang"]},
}


def _cfg(entity: str) -> dict:
    if entity not in ENTITIES:
        raise HTTPException(status_code=404, detail="Master tidak dikenal")
    return ENTITIES[entity]


def kode_modal(huruf: str, nilai) -> str | None:
    if nilai is None or nilai == "":
        return None
    from decimal import Decimal
    d_val = Decimal(str(nilai))
    if d_val <= 0:
        return huruf[9]
    ribuan = int((d_val + Decimal(499)) // Decimal(1000))
    if ribuan <= 0:
        ribuan = 1
    digits = str(ribuan)
    while len(digits) > 3 and digits.endswith("0"):
        digits = digits[:-1]
    return "".join(huruf[9] if d == "0" else huruf[int(d) - 1] for d in digits)


async def huruf_modal() -> str:
    row = await supa.select_one("pengaturan_kode_modal", {"id": "eq.1"})
    return (row or {}).get("huruf", "ABCDEFGHIJ")


def _clean(cfg: dict, body: dict) -> dict:
    data = {k: body[k] for k in cfg["fields"] if k in body}
    for k in cfg.get("upper", []):
        if isinstance(data.get(k), str):
            data[k] = data[k].strip().upper()
            if k == "seri_barang":
                data[k] = re.sub(r"\s+", " ", data[k])
    for k, v in list(data.items()):
        if v == "":
            data[k] = None
    return data


def _can_write(m: dict, cfg: dict) -> bool:
    if cfg.get("owner"):
        return m["role"] == "Owner"
    return has_perm(m, cfg.get("perm", "master_data"))


@router.get("/master/{entity}")
async def list_master(entity: str, semua: bool = False, m: dict = Depends(current_member)):
    cfg = _cfg(entity)
    params = {"select": cfg.get("select", "*"), "order": cfg["order"], "limit": "2000"}
    if not semua:
        params["aktif"] = "eq.true"
    rows = await supa.select(cfg["table"], params)
    if entity == "tipe":
        h = await huruf_modal()
        for r in rows:
            r["kode_modal_pl"] = kode_modal(h, r.get("hpp_pl_terbaru"))
    return strip_hpp(m, rows)


@router.post("/master/metode_bayar/reorder")
async def reorder_metode_bayar(request: Request, m: dict = Depends(current_member)):
    cfg = _cfg("metode_bayar")
    if not _can_write(m, cfg):
        raise HTTPException(status_code=403, detail="Tidak punya izin mengubah master ini")
    body = await request.json()
    ids = body.get("ids")
    if not isinstance(ids, list) or not ids or not all(isinstance(i, str) and i for i in ids):
        raise HTTPException(status_code=400, detail="Daftar urutan tidak valid")
    seen = set()
    ordered: list[str] = []
    for rid in ids:
        if rid not in seen:
            seen.add(rid)
            ordered.append(rid)
    existing = await supa.select(cfg["table"], {"select": "id,urutan", "order": "urutan,nama", "limit": "2000"})
    cur_map = {r["id"]: r.get("urutan") for r in existing}
    final_ids = [rid for rid in ordered if rid in cur_map]
    for r in existing:
        if r["id"] not in seen:
            final_ids.append(r["id"])
    changed = 0
    for idx, rid in enumerate(final_ids, start=1):
        if cur_map.get(rid) != idx:
            await supa.update(cfg["table"], {"id": f"eq.{rid}"}, {"urutan": idx})
            changed += 1
    await audit(m, "URUT_METODE_BAYAR", cfg["table"], None, {"ids": final_ids, "changed": changed})
    return {"ok": True, "count": len(final_ids), "changed": changed}


@router.post("/master/{entity}")
async def create_master(entity: str, request: Request, m: dict = Depends(current_member)):
    cfg = _cfg(entity)
    if not _can_write(m, cfg):
        raise HTTPException(status_code=403, detail="Tidak punya izin mengubah master ini")
    data = _clean(cfg, await request.json())
    if entity == "metode_bayar" and data.get("urutan") is None:
        existing = await supa.select(cfg["table"], {"select": "urutan", "limit": "2000"})
        max_u = max((int(r["urutan"]) for r in existing if r.get("urutan") is not None), default=0)
        data["urutan"] = max_u + 1
    if entity == "tipe" and "hpp_pl_terbaru" in data and not (m["role"] == "Owner" or m.get("can_view_hpp")):
        data.pop("hpp_pl_terbaru")
    row = (await supa.insert(cfg["table"], data))[0]
    if entity == "cabang":  # new branch gets its own "Toko" location automatically
        await supa.insert("master_lokasi", {"nama_lokasi": "Toko", "jenis": "Toko", "cabang_id": row["id"]})
    await audit(m, "TAMBAH_MASTER", cfg["table"], row["id"], data)
    return strip_hpp(m, row)


@router.patch("/master/{entity}/{row_id}")
async def update_master(entity: str, row_id: str, request: Request, m: dict = Depends(current_member)):
    cfg = _cfg(entity)
    if not _can_write(m, cfg):
        raise HTTPException(status_code=403, detail="Tidak punya izin mengubah master ini")
    data = _clean(cfg, await request.json())
    if entity == "tipe":
        if "hpp_pl_terbaru" in data and not (m["role"] == "Owner" or m.get("can_view_hpp")):
            data.pop("hpp_pl_terbaru")
        old = await supa.select_one("master_tipe", {"id": f"eq.{row_id}"})
        if old and old.get("punya_transaksi"):
            if "mode_pelacakan" in data and data["mode_pelacakan"] != old["mode_pelacakan"]:
                raise HTTPException(status_code=409, detail="Mode pelacakan terkunci (sudah ada transaksi). Owner: gunakan Migrasi Mode.")
            if (("kategori_id" in data and data["kategori_id"] != old["kategori_id"])
                    or ("merk_id" in data and data["merk_id"] != old["merk_id"])
                    or ("seri_barang" in data and data["seri_barang"] != old["seri_barang"])):
                raise HTTPException(status_code=409, detail="Kategori, merk, dan seri barang terkunci karena tipe sudah memiliki transaksi.")
    rows = await supa.update(cfg["table"], {"id": f"eq.{row_id}"}, data)
    if not rows:
        raise HTTPException(status_code=404, detail="Data tidak ditemukan")
    await audit(m, "UBAH_MASTER", cfg["table"], row_id, data)
    return strip_hpp(m, rows[0])


@router.post("/master/tipe/{row_id}/migrasi-mode")
async def migrasi_mode(row_id: str, body: MigrasiModeIn, o: dict = Depends(require_owner)):
    await pin_ok(body.owner_pin)
    return await supa.rpc("rpc_migrasi_mode", {"p_actor": o["id"], "p_tipe": row_id, "p_mode": body.mode})
