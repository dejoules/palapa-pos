from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException

from lib import supa
from lib.stok_alert import evaluate_and_notify
from lib.auth import allowed_cabang, assert_cabang, audit, current_member, pin_ok, require_perm, strip_hpp
from lib.dates import today_iso
from models.schemas import KartuGaransiIn, NsIn, PenjualanIn

router = APIRouter()


@router.get("/pos/cari")
async def pos_cari(cabang_id: str, q: str = "", gudang: bool = False, m: dict = Depends(require_perm("pos"))):
    """Pencarian kasir: barcode persis atau kata kunci. Default hanya Ready di Toko cabang sendiri."""
    await assert_cabang(m, cabang_id)
    q = q.strip()
    if not q:
        return {"units": [], "qty": [], "tipe": [], "jasa": []}
    safe = q.replace(",", " ").replace("(", " ").replace(")", " ")
    jenis = "Gudang" if gudang else "Toko"
    status = "in.(Ready,\"Di Gudang / Belum Siap Jual\")" if gudang else "eq.Ready"
    unit_p = {"select": "*,lokasi:master_lokasi!inner(nama_lokasi,jenis),supplier:master_supplier(nama_supplier,perjanjian_retur)",
              "cabang_id": f"eq.{cabang_id}", "status_stok": status, "kunci_dokumen": "is.null", "lokasi.jenis": f"eq.{jenis}",
              "order": "tgl_masuk.asc", "limit": "30"}
    exact = await supa.select("stok_unit", {**unit_p, "no_stok": f"eq.{q.upper()}"})
    units = exact or await supa.select("stok_unit", {**unit_p, "or": f"(no_stok.ilike.*{safe}*,seri_barang.ilike.*{safe}*,merk_nama.ilike.*{safe}*)"})
    tipe_rows = await supa.select("master_tipe", {
        "select": "*,kategori:master_kategori(kode,nama,is_nota_besar),merk:master_merk(nama_merk,kode_merk)",
        "aktif": "eq.true", "or": f"(seri_barang.ilike.*{safe}*,keterangan_spek.ilike.*{safe}*)", "limit": "30"})
    merk_hits = await supa.select("master_merk", {"select": "id", "nama_merk": f"ilike.*{safe}*"})
    if merk_hits:
        tipe_rows += await supa.select("master_tipe", {
            "select": "*,kategori:master_kategori(kode,nama,is_nota_besar),merk:master_merk(nama_merk,kode_merk)",
            "aktif": "eq.true", "merk_id": supa.in_list([x["id"] for x in merk_hits]), "limit": "30"})
    seen, tipe = set(), []
    for t in tipe_rows:
        if t["id"] not in seen:
            seen.add(t["id"]); tipe.append(t)
    qty = []
    qty_tipe = [t["id"] for t in tipe if t["mode_pelacakan"] == "Qty"]
    if qty_tipe:
        qty = await supa.select("stok_qty", {"select": "*,lokasi:master_lokasi!inner(nama_lokasi,jenis)", "cabang_id": f"eq.{cabang_id}",
                                             "tipe_id": supa.in_list(qty_tipe), "lokasi.jenis": f"eq.{jenis}"})
        tmap = {t["id"]: t for t in tipe}
        for r in qty:
            r["qty_bisa"] = r["qty_tersedia"] - r["qty_dialokasikan"]
            r["tipe"] = tmap.get(r["tipe_id"])
        qty = [r for r in qty if r["qty_bisa"] > 0]
    # kategori per unit (untuk deteksi Nota Besar)
    kat = {k["kode"]: k for k in await supa.select("master_kategori", {"select": "kode,is_nota_besar"})}
    for u in units:
        u["is_nota_besar"] = kat.get(u["kategori_kode"], {}).get("is_nota_besar", False)
    if units:
        acuan = {t["id"]: t["harga_jual_acuan"] for t in await supa.select(
            "master_tipe", {"select": "id,harga_jual_acuan", "id": supa.in_list(list({u["tipe_id"] for u in units}))})}
        for u in units:
            u["harga_acuan"] = u["harga_jual"] or acuan.get(u["tipe_id"])
    jasa = await supa.select("master_jasa", {"aktif": "eq.true", "nama_jasa": f"ilike.*{safe}*", "limit": "10"})
    return strip_hpp(m, {"units": units, "qty": qty, "tipe": [t for t in tipe if t["mode_pelacakan"] == "Tidak Dilacak"], "jasa": jasa})


@router.post("/pos/penjualan")
async def simpan_penjualan(body: PenjualanIn, bg: BackgroundTasks, m: dict = Depends(require_perm("pos"))):
    await assert_cabang(m, body.cabang_id)
    if body.format_nota == "Nota Besar" and not (body.nama_pembeli and body.hp_pembeli and body.alamat_pembeli):
        raise HTTPException(status_code=400, detail="Nota Besar wajib Nama Pembeli, No. HP, dan Alamat")
    ok = await pin_ok(body.owner_pin)
    data = body.model_dump(exclude={"owner_pin"})  # PIN tidak pernah diteruskan / dicatat
    res = await supa.rpc("rpc_simpan_penjualan", {"p_actor": m["id"], "p_data": data, "p_pin_ok": ok})
    no_nota = res.get("no_nota") if isinstance(res, dict) else None
    bg.add_task(evaluate_and_notify, body.cabang_id, [it.model_dump() for it in body.items], is_cart_items=True, no_nota=no_nota, notify=True)
    return res


@router.get("/penjualan")
async def list_penjualan(cabang_id: str, tanggal: str = "", q: str = "", kartu_belum: bool = False,
                         m: dict = Depends(current_member)):
    await assert_cabang(m, cabang_id)
    p = {"select": "*,items:penjualan_item(id,jenis_item,nama_item,no_stok,no_seri_garansi,qty,subtotal,stok_unit_id),bayar:penjualan_bayar(metode_nama,nominal)",
         "cabang_id": f"eq.{cabang_id}", "order": "waktu.desc", "limit": "200"}
    if tanggal:
        p["tanggal"] = f"eq.{tanggal}"
    if q:
        safe = q.replace(",", " ").replace("(", " ").replace(")", " ")
        p["or"] = f"(no_nota.ilike.*{safe}*,nama_pembeli.ilike.*{safe}*,hp_pembeli.ilike.*{safe}*)"
    rows = await supa.select("penjualan", p)
    unit_ids = [i["stok_unit_id"] for r in rows for i in r["items"] if i["stok_unit_id"]]
    status_map = {}
    if unit_ids:
        for u in await supa.select("stok_unit", {"select": "id,status_kartu_garansi", "id": supa.in_list(unit_ids)}):
            status_map[u["id"]] = u["status_kartu_garansi"]
    for r in rows:
        for i in r["items"]:
            i["status_kartu_garansi"] = status_map.get(i["stok_unit_id"])
        r["kartu_belum"] = any(i["status_kartu_garansi"] == "Belum Dipotong" for i in r["items"])
    if kartu_belum:
        rows = [r for r in rows if r["kartu_belum"] and r["status"] == "Lunas"]
    return rows


@router.get("/penjualan/{pid}")
async def detail_penjualan(pid: str, m: dict = Depends(current_member)):
    p = await supa.select_one("penjualan", {"id": f"eq.{pid}", "select": "*,cabang:master_cabang(*),items:penjualan_item(*),bayar:penjualan_bayar(*)"})
    if not p or p["cabang_id"] not in await allowed_cabang(m):
        raise HTTPException(status_code=404, detail="Nota tidak ditemukan")
    p["items"].sort(key=lambda i: i["urut"])
    sup = {s["kode_supplier"]: s for s in await supa.select("master_supplier", {"select": "kode_supplier,nama_supplier,perjanjian_retur"})}
    unit_ids = [i["stok_unit_id"] for i in p["items"] if i["stok_unit_id"]]
    units = {u["id"]: u for u in await supa.select("stok_unit", {"select": "id,ns_terkunci,status_kartu_garansi", "id": supa.in_list(unit_ids)})} if unit_ids else {}
    for i in p["items"]:
        s = sup.get(i.get("supplier_kode") or "")
        i["supplier_nama"] = s["nama_supplier"] if s else None
        i["perjanjian_retur_supplier"] = s["perjanjian_retur"] if s else None
        u = units.get(i.get("stok_unit_id") or "")
        i["ns_terkunci"] = bool(u and u["ns_terkunci"])
        i["status_kartu_garansi"] = u["status_kartu_garansi"] if u else None
    metode_ids = list({b["metode_id"] for b in p.get("bayar") or [] if b.get("metode_id")})
    mb_map = {}
    if metode_ids:
        for mb in await supa.select("master_metode_bayar", {"select": "id,nama_nota", "id": supa.in_list(metode_ids)}):
            mb_map[mb["id"]] = (mb.get("nama_nota") or "").strip() or None
    for b in p.get("bayar") or []:
        b["nama_nota"] = mb_map.get(b.get("metode_id") or "")
    p["pengaturan"] = await supa.select_one("pengaturan_cetak", {"id": "eq.1"})
    return strip_hpp(m, p)


@router.post("/penjualan/{pid}/cetak")
async def catat_cetak(pid: str, m: dict = Depends(current_member)):
    p = await supa.select_one("penjualan", {"id": f"eq.{pid}", "select": "id,no_nota,cabang_id,cetak_count"})
    if not p or p["cabang_id"] not in await allowed_cabang(m):
        raise HTTPException(status_code=404, detail="Nota tidak ditemukan")
    await supa.update("penjualan", {"id": f"eq.{pid}"}, {"cetak_count": p["cetak_count"] + 1})
    if p["cetak_count"] > 0:
        await audit(m, "CETAK_ULANG_NOTA", "penjualan", p["no_nota"], {"ke": p["cetak_count"] + 1})
    return {"copy": p["cetak_count"] > 0}


@router.post("/penjualan/item/{item_id}/ns")
async def input_ns(item_id: str, body: NsIn, m: dict = Depends(current_member)):
    ok = await pin_ok(body.owner_pin)
    return await supa.rpc("rpc_input_ns", {"p_actor": m["id"], "p_item_id": item_id, "p_ns": body.no_seri_garansi, "p_pin_ok": ok})


@router.patch("/penjualan/item/{item_id}/kartu-garansi")
async def kartu_garansi(item_id: str, body: KartuGaransiIn, m: dict = Depends(current_member)):
    it = await supa.select_one("penjualan_item", {"id": f"eq.{item_id}", "select": "stok_unit_id,penjualan:penjualan(cabang_id)"})
    if not it or not it["stok_unit_id"]:
        raise HTTPException(status_code=404, detail="Item unit tidak ditemukan")
    await assert_cabang(m, it["penjualan"]["cabang_id"])
    await supa.update("stok_unit", {"id": f"eq.{it['stok_unit_id']}"}, {"status_kartu_garansi": body.status})
    return {"ok": True}


# ---------------- Pelanggan & Bakul ----------------
@router.get("/pelanggan/{pel_id}/harga-terakhir")
async def harga_terakhir(pel_id: str, tipe_id: str, m: dict = Depends(current_member)):
    rows = await supa.select("penjualan_item", {
        "select": "harga_deal,penjualan:penjualan!inner(tanggal,waktu,pelanggan_id,status)",
        "tipe_id": f"eq.{tipe_id}", "penjualan.pelanggan_id": f"eq.{pel_id}", "penjualan.status": "eq.Lunas", "limit": "100"})
    if not rows:
        return None
    last = max(rows, key=lambda r: r["penjualan"]["waktu"])
    return {"harga": last["harga_deal"], "tanggal": last["penjualan"]["tanggal"]}


@router.get("/pelanggan/{pel_id}/riwayat")
async def riwayat_pelanggan(pel_id: str, m: dict = Depends(current_member)):
    cab = await allowed_cabang(m)
    if not cab:
        return []
    return await supa.select("penjualan", {
        "select": "id,no_nota,tanggal,total,format_nota,status,cabang_id,items:penjualan_item(nama_item,qty,harga_deal)",
        "pelanggan_id": f"eq.{pel_id}", "cabang_id": supa.in_list(cab), "order": "waktu.desc", "limit": "200"})


@router.get("/today")
async def today(m: dict = Depends(current_member)):
    return {"tanggal": today_iso("Asia/Jakarta")}
