import re
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException

from pydantic import BaseModel, Field
from lib import supa
from lib.stok_alert import calc_level, compute_stock_snapshot, delete_stok_min, evaluate_and_notify, list_stok_menipis, upsert_stok_min
from lib.auth import allowed_cabang, assert_cabang, current_member, has_perm, pin_ok, require_perm, strip_hpp, audit
from models.schemas import AmbilBuatIn, AmbilTerimaIn, BukaSegelIn, LabelIn, PindahGudangIn, StokMasukIn

from datetime import datetime, timedelta, timezone

router = APIRouter()

UNIT_SELECT = "*,lokasi:master_lokasi!inner(nama_lokasi,jenis),supplier:master_supplier(nama_supplier,perjanjian_retur)"
QTY_SELECT = ("*,lokasi:master_lokasi!inner(nama_lokasi,jenis),"
              "tipe:master_tipe(seri_barang,keterangan_spek,hpp_pl_terbaru,harga_jual_acuan,merk:master_merk(nama_merk),kategori:master_kategori(kode))")


def _is_kasir(m: dict) -> bool:
    return m["role"] == "Kasir / Sales"


def _apply_q(p: dict, q: str) -> None:
    raw = q.replace(",", " ").replace("(", " ").replace(")", " ").replace("*", "").strip()
    if not raw:
        return
    clauses = []
    for tok in raw.split():
        clean = re.sub(r"[\s\-]+", "", tok)
        parts = [
            f"no_stok.ilike.*{tok}*",
            f"seri_barang.ilike.*{tok}*",
            f"merk_nama.ilike.*{tok}*",
            f"no_seri_garansi.ilike.*{tok}*",
        ]
        if clean:
            parts.append(f"seri_norm.ilike.*{clean}*")
            if clean != tok:
                parts.append(f"no_stok.ilike.*{clean}*")
        clauses.append(f"or({','.join(parts)})")
    if len(clauses) == 1:
        p["or"] = clauses[0][2:]
    else:
        p["and"] = f"({','.join(clauses)})"


def _chunks(seq: list[str], size: int = 50):
    for i in range(0, len(seq), size):
        yield seq[i : i + size]


async def _attach_penjualan(rows: list[dict]) -> None:
    unit_ids = list({r["id"] for r in rows if r.get("id")})
    if not unit_ids:
        return
    items: list[dict] = []
    for chunk in _chunks(unit_ids):
        items.extend(await supa.select(
            "penjualan_item",
            {"select": "stok_unit_id,penjualan_id,harga_deal", "stok_unit_id": supa.in_list(chunk)},
        ))
    penj_ids = list({
        pid for pid in (
            [i.get("penjualan_id") for i in items]
            + [r.get("penjualan_id") for r in rows]
        ) if pid
    })
    penj_map: dict[str, dict] = {}
    for chunk in _chunks(penj_ids):
        for pj in await supa.select(
            "penjualan",
            {"select": "id,no_nota,tanggal,waktu,status,pelanggan_id", "id": supa.in_list(chunk)},
        ):
            if pj.get("status") == "Lunas":
                penj_map[pj["id"]] = pj
    pel_ids = list({pj["pelanggan_id"] for pj in penj_map.values() if pj.get("pelanggan_id")})
    bakul_map: dict[str, tuple[str, str]] = {}
    for chunk in _chunks(pel_ids):
        for pl in await supa.select(
            "master_pelanggan",
            {"select": "id,nama,jenis", "id": supa.in_list(chunk)},
        ):
            nama = (pl.get("nama") or "").strip()
            jenis = (pl.get("jenis") or "").strip()
            if nama:
                bakul_map[pl["id"]] = (nama, jenis)
    by_unit: dict[str, list[dict]] = {}
    for it in items:
        uid = it.get("stok_unit_id")
        pid = it.get("penjualan_id")
        if uid and pid in penj_map:
            by_unit.setdefault(uid, []).append(it)
    for r in rows:
        cands = by_unit.get(r.get("id", ""), [])
        if not cands:
            continue
        pref_pid = r.get("penjualan_id")
        chosen = next((c for c in cands if c.get("penjualan_id") == pref_pid), None)
        if not chosen:
            chosen = max(cands, key=lambda c: penj_map[c["penjualan_id"]].get("waktu") or "")
        pj = penj_map[chosen["penjualan_id"]]
        pel_id = pj.get("pelanggan_id")
        r["harga_laku"] = chosen.get("harga_deal")
        r["no_nota"] = pj.get("no_nota")
        r["tgl_jual"] = pj.get("tanggal") or pj.get("waktu")
        r["penjualan_id"] = pj.get("id")
        pel = bakul_map.get(pel_id) if pel_id else None
        r["bakul_nama"] = pel[0] if pel else None
        r["pembeli_jenis"] = pel[1] if pel else None


@router.get("/stok/unit")
async def list_unit(cabang_id: str, status: str = "aktif", jenis_lokasi: str = "", lokasi_id: str = "", q: str = "",
                    tipe_id: str = "", m: dict = Depends(current_member)):
    await assert_cabang(m, cabang_id)
    p = {"select": UNIT_SELECT, "cabang_id": f"eq.{cabang_id}", "order": "tgl_masuk.asc", "limit": "1000"}
    if _is_kasir(m):  # Kasir/Sales: hanya Ready di Toko cabangnya
        status, jenis_lokasi = "Ready", "Toko"
        p["kunci_dokumen"] = "is.null"
    if status == "aktif":
        p["status_stok"] = "not.in.(Terjual,\"Retur - Potong Nota\")"
    elif status:
        p["status_stok"] = f"eq.{status}"
    if jenis_lokasi:
        p["lokasi.jenis"] = f"eq.{jenis_lokasi}"
    if lokasi_id:
        p["lokasi_id"] = f"eq.{lokasi_id}"
    if tipe_id:
        p["tipe_id"] = f"eq.{tipe_id}"
    if q:
        _apply_q(p, q)
    rows = await supa.select("stok_unit", p)
    if not _is_kasir(m) and status == "Terjual" and rows:
        await _attach_penjualan(rows)
    return strip_hpp(m, rows)


@router.get("/stok/qty")
async def list_qty(cabang_id: str, jenis_lokasi: str = "", m: dict = Depends(current_member)):
    await assert_cabang(m, cabang_id)
    p = {"select": QTY_SELECT, "cabang_id": f"eq.{cabang_id}", "order": "updated_at.desc"}
    if _is_kasir(m):
        jenis_lokasi = "Toko"
    if jenis_lokasi:
        p["lokasi.jenis"] = f"eq.{jenis_lokasi}"
    rows = await supa.select("stok_qty", p)
    for r in rows:
        r["qty_bisa"] = r["qty_tersedia"] - r["qty_dialokasikan"]
    return strip_hpp(m, rows)


@router.get("/stok/cabang-lain")
async def cabang_lain(q: str = "", m: dict = Depends(current_member)):
    """Mode lihat saja: jumlah stok Ready di Toko per cabang lain (tanpa HPP/kode modal)."""
    mine = set(await allowed_cabang(m))
    cabang = {c["id"]: c for c in await supa.select("master_cabang", {"aktif": "eq.true"})}
    others = [cid for cid in cabang if cid not in mine] if _is_kasir(m) else list(cabang)
    if not others:
        return []
    p = {"select": "no_stok,merk_nama,seri_barang,keterangan_spek,warna,cabang_id,status_stok,lokasi:master_lokasi!inner(nama_lokasi,jenis)",
         "cabang_id": supa.in_list(others), "status_stok": "in.(Ready,\"Di Gudang / Belum Siap Jual\")", "kunci_dokumen": "is.null",
         "limit": "2000"}
    if q:
        _apply_q(p, q)
    units = await supa.select("stok_unit", p)
    agg: dict = {}
    for u in units:
        key = (u["cabang_id"], u["merk_nama"], u["seri_barang"])
        a = agg.setdefault(key, {"cabang": cabang[u["cabang_id"]]["nama_cabang"], "merk": u["merk_nama"], "seri": u["seri_barang"],
                                 "spek": u["keterangan_spek"], "toko": 0, "gudang": 0})
        a["toko" if u["lokasi"]["jenis"] == "Toko" else "gudang"] += 1
    return sorted(agg.values(), key=lambda x: (x["cabang"], x["seri"]))


@router.post("/stok/masuk")
async def stok_masuk(body: StokMasukIn, bg: BackgroundTasks, m: dict = Depends(require_perm("stok_masuk"))):
    await assert_cabang(m, body.cabang_id)
    res = await supa.rpc("rpc_stok_masuk", {"p_actor": m["id"], "p_data": body.model_dump()})
    bg.add_task(evaluate_and_notify, body.cabang_id, [body.tipe_id], notify=False)
    return res


@router.post("/stok/buka-segel")
async def buka_segel(body: BukaSegelIn, m: dict = Depends(require_perm("stok_masuk"))):
    return await supa.rpc("rpc_buka_segel", {"p_actor": m["id"], "p_data": body.model_dump()})


@router.post("/stok/pindah-gudang")
async def pindah_gudang(body: PindahGudangIn, m: dict = Depends(current_member)):
    if m.get("role") not in ("Owner", "Admin") or not any(has_perm(m, perm) for perm in ("stok_masuk", "ambil_barang", "cetak_label")):
        raise HTTPException(status_code=403, detail="Tidak punya izin untuk memindahkan stok")
    if not body.unit_ids:
        raise HTTPException(status_code=400, detail="Pilih minimal 1 unit")
    units = await supa.select(
        "stok_unit",
        {"select": "id,no_stok,cabang_id,lokasi_id,status_stok,kunci_dokumen", "id": supa.in_list(body.unit_ids)},
    )
    if not units:
        raise HTTPException(status_code=400, detail="Unit tidak ditemukan")
    lok_ids = list({u["lokasi_id"] for u in units if u.get("lokasi_id")})
    loks = await supa.select("master_lokasi", {"select": "id,jenis", "id": supa.in_list(lok_ids)}) if lok_ids else []
    lok_map = {x["id"]: x["jenis"] for x in loks}
    toko_units = []
    for u in units:
        await assert_cabang(m, u["cabang_id"])
        if u.get("kunci_dokumen") or u.get("status_stok") in ("Terjual", "Retur - Potong Nota"):
            raise HTTPException(
                status_code=400,
                detail=f"Unit {u['no_stok']} tidak bisa dipindah (status {u['status_stok']}, kunci {u.get('kunci_dokumen') or '-'})",
            )
        if lok_map.get(u.get("lokasi_id")) == "Toko":
            if u.get("status_stok") != "Ready":
                raise HTTPException(
                    status_code=400,
                    detail=f"Unit {u['no_stok']} di Toko hanya bisa dipindah jika status Ready (status saat ini: {u['status_stok']})",
                )
            toko_units.append(u)
    alasan = (body.alasan or "").strip()
    if toko_units:
        ok = await pin_ok(body.owner_pin)
        if not ok:
            raise HTTPException(
                status_code=409,
                detail={"butuh_pin": True, "pesan": "Pindah unit dari Toko ke Gudang butuh PIN Owner dan alasan."},
            )
        if not alasan:
            raise HTTPException(status_code=400, detail="Alasan pindah dari Toko ke Gudang wajib diisi.")
    else:
        ok = False
    res = await supa.rpc(
        "rpc_pindah_gudang",
        {
            "p_actor": m["id"],
            "p_ids": body.unit_ids,
            "p_lokasi": body.lokasi_tujuan_id,
            "p_pin_ok": ok,
            "p_alasan": alasan or None,
        },
    )
    if toko_units:
        await audit(m, "PINDAH_TOKO_KE_GUDANG", "stok_unit", None, {
            "unit_ids": body.unit_ids,
            "no_stok": [u["no_stok"] for u in toko_units],
            "lokasi_tujuan_id": body.lokasi_tujuan_id,
            "alasan": alasan,
        })
    return res


@router.post("/stok/label")
async def cetak_label(body: LabelIn, m: dict = Depends(require_perm("cetak_label"))):
    ok = await pin_ok(body.owner_pin)
    await supa.rpc("rpc_cetak_label", {"p_actor": m["id"], "p_ids": body.ids, "p_pin_ok": ok, "p_alasan": body.alasan})
    rows = await supa.select("stok_unit", {"select": "id,no_stok,merk_nama,seri_barang,warna,supplier_kode,kode_modal_unit,kode_modal_pl_cetak,harga_jual,keterangan_spek",
                                           "id": supa.in_list(body.ids), "order": "no_stok"})
    return rows


async def _enrich_ledger(rows: list[dict]) -> list[dict]:
    if not rows:
        return rows
    lok_ids = list({r["lokasi_id"] for r in rows if r.get("lokasi_id")})
    user_ids = list({r["user_id"] for r in rows if r.get("user_id")})
    tipe_ids = list({r["tipe_id"] for r in rows if r.get("tipe_id")})
    lok_map: dict[str, dict] = {}
    if lok_ids:
        for x in await supa.select("master_lokasi", {"select": "id,nama_lokasi,jenis", "id": supa.in_list(lok_ids)}):
            lok_map[x["id"]] = x
    user_map: dict[str, str] = {}
    if user_ids:
        for x in await supa.select("app_users", {"select": "id,nama", "id": supa.in_list(user_ids)}):
            user_map[x["id"]] = x.get("nama") or ""
    tipe_map: dict[str, str] = {}
    if tipe_ids:
        tipes = await supa.select("master_tipe", {"select": "id,merk_id,seri_barang", "id": supa.in_list(tipe_ids)})
        merk_ids = list({t["merk_id"] for t in tipes if t.get("merk_id")})
        merk_map: dict[str, str] = {}
        if merk_ids:
            for mk in await supa.select("master_merk", {"select": "id,nama_merk", "id": supa.in_list(merk_ids)}):
                merk_map[mk["id"]] = mk.get("nama_merk") or ""
        for t in tipes:
            nm = f"{merk_map.get(t.get('merk_id') or '', '')} {t.get('seri_barang') or ''}".strip()
            tipe_map[t["id"]] = nm
    out = []
    for r in rows:
        lk = lok_map.get(r.get("lokasi_id") or "", {})
        out.append({
            **r,
            "lokasi_nama": lk.get("nama_lokasi"),
            "lokasi_jenis": lk.get("jenis"),
            "user_nama": user_map.get(r.get("user_id") or "") or None,
            "tipe_nama": tipe_map.get(r.get("tipe_id") or "") or None,
        })
    return out


@router.get("/stok/ledger")
async def ledger(
    cabang_id: str,
    q: str = "",
    jenis: str = "",
    dari: str = "",
    sampai: str = "",
    limit: int = 200,
    offset: int = 0,
    m: dict = Depends(require_perm("stok_masuk")),
):
    await assert_cabang(m, cabang_id)
    safe_limit = max(1, min(int(limit or 200), 500))
    safe_offset = max(0, int(offset or 0))
    params: dict[str, str] = {
        "cabang_id": f"eq.{cabang_id}",
        "order": "waktu.desc,id.desc",
        "limit": str(safe_limit),
        "offset": str(safe_offset),
    }
    j = (jenis or "").strip().upper()
    if j:
        if j == "PINDAH_GUDANG":
            params["jenis"] = "eq.PINDAH_GUDANG"
        else:
            safe_j = re.sub(r"[^A-Z0-9_]", "", j)
            if safe_j:
                params["jenis"] = f"like.{safe_j}*"
    and_parts: list[str] = []
    d_from = (dari or "").strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", d_from):
        dt_from = datetime.fromisoformat(f"{d_from}T00:00:00+07:00").astimezone(timezone.utc)
        and_parts.append(f"waktu.gte.{dt_from.strftime('%Y-%m-%dT%H:%M:%SZ')}")
    d_to = (sampai or "").strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", d_to):
        dt_to = (datetime.fromisoformat(f"{d_to}T00:00:00+07:00") + timedelta(days=1)).astimezone(timezone.utc)
        and_parts.append(f"waktu.lt.{dt_to.strftime('%Y-%m-%dT%H:%M:%SZ')}")
    q_clean = re.sub(r"[^a-zA-Z0-9._\-/ ]", " ", (q or "").strip())
    tokens = [t for t in q_clean.split() if t][:5]
    for tok in tokens:
        and_parts.append(f"or(no_stok.ilike.*{tok}*,ref_dokumen.ilike.*{tok}*,keterangan.ilike.*{tok}*)")
    if len(and_parts) == 1:
        part = and_parts[0]
        if part.startswith("or("):
            params["or"] = part[2:]
        elif part.startswith("waktu."):
            _, op_val = part.split(".", 1)
            params["waktu"] = op_val
    elif len(and_parts) > 1:
        params["and"] = "(" + ",".join(and_parts) + ")"
    rows = await supa.select("inventory_ledger", params)
    return await _enrich_ledger(rows)


@router.get("/stok/unit/{unit_id}/riwayat")
async def riwayat_unit(unit_id: str, m: dict = Depends(current_member)):
    if m.get("role") not in ("Owner", "Admin") or not (has_perm(m, "stok_masuk") or has_perm(m, "ambil_barang")):
        raise HTTPException(status_code=403, detail="Tidak punya izin melihat riwayat unit")
    u = await supa.select_one("stok_unit", {"select": "id,cabang_id,no_stok", "id": f"eq.{unit_id}"})
    if not u:
        raise HTTPException(status_code=404, detail="Unit tidak ditemukan")
    await assert_cabang(m, u["cabang_id"])
    rows = await supa.select(
        "inventory_ledger",
        {"stok_unit_id": f"eq.{unit_id}", "order": "waktu.desc,id.desc", "limit": "500"},
    )
    return await _enrich_ledger(rows)


# ---------------- Daftar Ambil Barang ----------------
@router.get("/ambil")
async def list_ambil(cabang_id: str, m: dict = Depends(require_perm("ambil_barang"))):
    await assert_cabang(m, cabang_id)
    return await supa.select("ambil_barang", {
        "select": "*,items:ambil_barang_item(*,gudang:master_lokasi(nama_lokasi))",
        "cabang_id": f"eq.{cabang_id}", "order": "created_at.desc", "limit": "100"})


@router.get("/ambil/kandidat")
async def kandidat_ambil(cabang_id: str, tipe_id: str, jumlah: int = 1, m: dict = Depends(require_perm("ambil_barang"))):
    """Saran otomatis: unit gudang belum dialokasikan urut FIFO; unit Booked ditampilkan terpisah (tidak otomatis dicentang)."""
    await assert_cabang(m, cabang_id)
    base = {"select": UNIT_SELECT, "cabang_id": f"eq.{cabang_id}", "tipe_id": f"eq.{tipe_id}", "lokasi.jenis": "eq.Gudang",
            "kunci_dokumen": "is.null", "order": "tgl_masuk.asc"}
    fifo = await supa.select("stok_unit", {**base, "status_stok": "in.(\"Di Gudang / Belum Siap Jual\",Ready)", "limit": "200"})
    booked = await supa.select("stok_unit", {**base, "status_stok": "eq.Booked / DP", "limit": "50"})
    qty = await supa.select("stok_qty", {"select": QTY_SELECT, "cabang_id": f"eq.{cabang_id}", "tipe_id": f"eq.{tipe_id}", "lokasi.jenis": "eq.Gudang"})
    for r in qty:
        r["qty_bisa"] = r["qty_tersedia"] - r["qty_dialokasikan"]
    for i, u in enumerate(fifo):
        u["saran"] = i < jumlah
    return strip_hpp(m, {"fifo": fifo, "booked": booked, "qty": qty})


@router.post("/ambil")
async def buat_ambil(body: AmbilBuatIn, m: dict = Depends(require_perm("ambil_barang"))):
    await assert_cabang(m, body.cabang_id)
    return await supa.rpc("rpc_ambil_buat", {"p_actor": m["id"], "p_data": body.model_dump()})


@router.post("/ambil/{ambil_id}/terima")
async def terima_ambil(ambil_id: str, body: AmbilTerimaIn, m: dict = Depends(require_perm("ambil_barang"))):
    if not body.terima_ids and not body.batal_ids:
        raise HTTPException(status_code=400, detail="Centang minimal 1 item")
    return await supa.rpc("rpc_ambil_terima", {"p_actor": m["id"], "p_data": {"ambil_id": ambil_id, **body.model_dump()}})

class StokMinIn(BaseModel):
    cabang_id: str
    tipe_id: str
    batas_minimum: float | None = Field(default=None, ge=0, le=999999)


@router.get("/stok/menipis")
async def stok_menipis(cabang_id: str, semua: bool = False, m: dict = Depends(current_member)):
    if _is_kasir(m):
        raise HTTPException(status_code=403, detail="Tidak punya izin melihat daftar stok menipis")
    await assert_cabang(m, cabang_id)
    return await list_stok_menipis(cabang_id, semua=semua)


@router.put("/stok/minimum")
async def set_stok_minimum(body: StokMinIn, m: dict = Depends(current_member)):
    if _is_kasir(m) or not (m.get("role") == "Owner" or has_perm(m, "stok_masuk") or has_perm(m, "master_data")):
        raise HTTPException(status_code=403, detail="Tidak punya izin mengatur batas stok minimum")
    await assert_cabang(m, body.cabang_id)
    if body.batas_minimum is None:
        await delete_stok_min(body.cabang_id, body.tipe_id)
        await audit(m, "HAPUS_STOK_MIN", "stok_minimum_cabang", body.tipe_id, {"cabang_id": body.cabang_id})
        return {"ok": True, "batas_minimum": None}
    snap = await compute_stock_snapshot(tipe_ids=[body.tipe_id])
    if not snap["tipes"]:
        raise HTTPException(status_code=404, detail="Tipe barang tidak ditemukan atau mode Tidak Dilacak")
    b = snap["tallies"].get((body.tipe_id, body.cabang_id)) or {"total": 0.0}
    lvl = calc_level(float(b["total"]), float(body.batas_minimum))
    await upsert_stok_min(body.cabang_id, body.tipe_id, float(body.batas_minimum), lvl, m["id"])
    await audit(m, "ATUR_STOK_MIN", "stok_minimum_cabang", body.tipe_id, {"cabang_id": body.cabang_id, "batas_minimum": float(body.batas_minimum), "stok_saat_ini": float(b["total"]), "level": lvl})
    return {"ok": True, "batas_minimum": float(body.batas_minimum), "last_alert_level": lvl}
