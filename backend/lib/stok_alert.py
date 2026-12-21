"""Per-branch low-stock calculation, anti-spam alert state, and background SMTP mailer."""
import html
import logging
import os
import re
import smtplib
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage

from starlette.concurrency import run_in_threadpool

from lib import supa

try:
    from zoneinfo import ZoneInfo
    WIB = ZoneInfo("Asia/Jakarta")
except Exception:
    WIB = timezone(timedelta(hours=7))

log = logging.getLogger("stok_alert")
PAGE_SIZE = 1000
ID_CHUNK = 80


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


def fmt_qty(val: float | int | None) -> str:
    if val is None:
        return "-"
    f = float(val)
    if f.is_integer():
        return str(int(f))
    return f"{f:.2f}".rstrip("0").rstrip(".")


def smtp_config() -> dict:
    host = (os.environ.get("SMTP_HOST") or "smtp.gmail.com").strip() or "smtp.gmail.com"
    try:
        port = int((os.environ.get("SMTP_PORT") or "587").strip() or "587")
    except ValueError:
        port = 587
    user = (os.environ.get("SMTP_USER") or "").strip()
    password = (os.environ.get("SMTP_PASSWORD") or "").replace(" ", "").strip()
    sender = (os.environ.get("SMTP_FROM") or user).strip()
    return {
        "host": host,
        "port": port,
        "user": user,
        "password": password,
        "sender": sender,
        "configured": bool(host and user and password),
    }


def smtp_status() -> dict:
    cfg = smtp_config()
    return {
        "configured": cfg["configured"],
        "host": cfg["host"],
        "port": cfg["port"],
        "user": cfg["user"],
        "sender": cfg["sender"],
    }


def parse_emails(raw: str | None) -> list[str]:
    if not raw:
        return []
    seen = set()
    out: list[str] = []
    for part in re.split(r"[,;\s]+", raw.strip()):
        e = part.strip()
        if not e:
            continue
        if re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", e):
            low = e.lower()
            if low not in seen:
                seen.add(low)
                out.append(e)
    return out


def invalid_emails(raw: str | None) -> list[str]:
    if not raw:
        return []
    bad: list[str] = []
    for part in re.split(r"[,;\s]+", raw.strip()):
        e = part.strip()
        if e and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", e):
            bad.append(e)
    return bad


def send_email_sync(recipients: list[str], subject: str, body_text: str, body_html: str | None = None) -> tuple[bool, str]:
    cfg = smtp_config()
    if not cfg["configured"]:
        return False, "SMTP belum dikonfigurasi di backend/.env (isi SMTP_USER dan SMTP_PASSWORD)."
    if not recipients:
        return False, "Email penerima belum diisi."
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"Palapa POS <{cfg['sender']}>" if "<" not in cfg["sender"] else cfg["sender"]
    msg["To"] = ", ".join(recipients)
    msg.set_content(body_text)
    if body_html:
        msg.add_alternative(body_html, subtype="html")
    try:
        if cfg["port"] == 465:
            with smtplib.SMTP_SSL(cfg["host"], cfg["port"], timeout=15) as server:
                server.login(cfg["user"], cfg["password"])
                server.send_message(msg)
        else:
            with smtplib.SMTP(cfg["host"], cfg["port"], timeout=15) as server:
                server.ehlo()
                server.starttls()
                server.ehlo()
                server.login(cfg["user"], cfg["password"])
                server.send_message(msg)
        return True, "OK"
    except Exception as exc:
        log.warning("Gagal kirim email SMTP: %s", exc)
        return False, str(exc)


def calc_level(total: float, batas: float) -> int:
    if total <= 0:
        return 2
    if total <= batas:
        return 1
    return 0


def level_label(level: int) -> str:
    return "HABIS" if level == 2 else "MENIPIS" if level == 1 else "AMAN"


async def delete_stok_min(cabang_id: str, tipe_id: str) -> None:
    r = await supa.client().delete(
        "/stok_minimum_cabang",
        params={"cabang_id": f"eq.{cabang_id}", "tipe_id": f"eq.{tipe_id}"},
        headers=supa._headers(),
    )
    if r.status_code >= 300:
        supa._raise(r)


async def upsert_stok_min(cabang_id: str, tipe_id: str, batas: float, level: int, actor_id: str | None) -> dict:
    now_iso = datetime.now(timezone.utc).isoformat()
    existing = await supa.select_one(
        "stok_minimum_cabang",
        {"cabang_id": f"eq.{cabang_id}", "tipe_id": f"eq.{tipe_id}"},
    )
    payload = {
        "batas_minimum": batas,
        "last_alert_level": level,
        "updated_by": actor_id,
        "updated_at": now_iso,
    }
    if existing:
        rows = await supa.update("stok_minimum_cabang", {"id": f"eq.{existing['id']}"}, payload)
        return rows[0] if rows else {**existing, **payload}
    rows = await supa.insert("stok_minimum_cabang", {"cabang_id": cabang_id, "tipe_id": tipe_id, **payload})
    return rows[0]


async def compute_stock_snapshot(tipe_ids: list[str] | None = None) -> dict:
    """Return active branches, tracked master_tipe rows, and stock tallies per (tipe_id, cabang_id)."""
    cabang_list = await supa.select(
        "master_cabang",
        {"select": "id,kode_cabang,nama_cabang", "aktif": "eq.true", "order": "kode_cabang"},
    )
    tipe_select = (
        "id,seri_barang,keterangan_spek,mode_pelacakan,satuan,"
        "merk:master_merk(nama_merk),kategori:master_kategori(kode,nama)"
    )
    if tipe_ids is not None:
        uniq = list({t for t in tipe_ids if t})
        tipes: list[dict] = []
        for ch in _chunks(uniq):
            rows = await supa.select(
                "master_tipe",
                {
                    "select": tipe_select,
                    "id": supa.in_list(ch),
                    "aktif": "eq.true",
                    "mode_pelacakan": "neq.Tidak Dilacak",
                },
            )
            tipes.extend(rows)
    else:
        tipes = await _select_all(
            "master_tipe",
            {
                "select": tipe_select,
                "aktif": "eq.true",
                "mode_pelacakan": "neq.Tidak Dilacak",
                "order": "seri_barang",
            },
        )

    unit_ids = [t["id"] for t in tipes if t.get("mode_pelacakan") == "Unit"]
    qty_ids = [t["id"] for t in tipes if t.get("mode_pelacakan") == "Qty"]

    # tallies[(tipe_id, cabang_id)] = dict(total, toko, gudang, booked, dialokasikan)
    tallies: dict[tuple[str, str], dict[str, float]] = {}

    def bucket(tid: str, cid: str) -> dict[str, float]:
        k = (tid, cid)
        b = tallies.get(k)
        if b is None:
            b = {"total": 0.0, "toko": 0.0, "gudang": 0.0, "booked": 0.0, "dialokasikan": 0.0}
            tallies[k] = b
        return b

    if unit_ids:
        status_filter = 'in.(Ready,"Di Gudang / Belum Siap Jual","Booked / DP")'
        if tipe_ids is not None:
            for ch in _chunks(unit_ids):
                rows = await _select_all(
                    "stok_unit",
                    {
                        "select": "tipe_id,cabang_id,status_stok,lokasi:master_lokasi(jenis)",
                        "tipe_id": supa.in_list(ch),
                        "status_stok": status_filter,
                    },
                )
                for r in rows:
                    b = bucket(r["tipe_id"], r["cabang_id"])
                    if r.get("status_stok") == "Booked / DP":
                        b["booked"] += 1.0
                    else:
                        b["total"] += 1.0
                        lj = (r.get("lokasi") or {}).get("jenis")
                        if lj == "Toko":
                            b["toko"] += 1.0
                        elif lj == "Gudang":
                            b["gudang"] += 1.0
        else:
            rows = await _select_all(
                "stok_unit",
                {
                    "select": "tipe_id,cabang_id,status_stok,lokasi:master_lokasi(jenis)",
                    "status_stok": status_filter,
                },
            )
            unit_set = set(unit_ids)
            for r in rows:
                if r.get("tipe_id") not in unit_set:
                    continue
                b = bucket(r["tipe_id"], r["cabang_id"])
                if r.get("status_stok") == "Booked / DP":
                    b["booked"] += 1.0
                else:
                    b["total"] += 1.0
                    lj = (r.get("lokasi") or {}).get("jenis")
                    if lj == "Toko":
                        b["toko"] += 1.0
                    elif lj == "Gudang":
                        b["gudang"] += 1.0

    if qty_ids:
        if tipe_ids is not None:
            for ch in _chunks(qty_ids):
                rows = await _select_all(
                    "stok_qty",
                    {
                        "select": "tipe_id,cabang_id,qty_tersedia,qty_dialokasikan,lokasi:master_lokasi(jenis)",
                        "tipe_id": supa.in_list(ch),
                    },
                )
                for r in rows:
                    b = bucket(r["tipe_id"], r["cabang_id"])
                    q_ter = float(r.get("qty_tersedia") or 0)
                    b["total"] += q_ter
                    b["dialokasikan"] += float(r.get("qty_dialokasikan") or 0)
                    lj = (r.get("lokasi") or {}).get("jenis")
                    if lj == "Toko":
                        b["toko"] += q_ter
                    elif lj == "Gudang":
                        b["gudang"] += q_ter
        else:
            rows = await _select_all(
                "stok_qty",
                {
                    "select": "tipe_id,cabang_id,qty_tersedia,qty_dialokasikan,lokasi:master_lokasi(jenis)",
                },
            )
            qty_set = set(qty_ids)
            for r in rows:
                if r.get("tipe_id") not in qty_set:
                    continue
                b = bucket(r["tipe_id"], r["cabang_id"])
                q_ter = float(r.get("qty_tersedia") or 0)
                b["total"] += q_ter
                b["dialokasikan"] += float(r.get("qty_dialokasikan") or 0)
                lj = (r.get("lokasi") or {}).get("jenis")
                if lj == "Toko":
                    b["toko"] += q_ter
                elif lj == "Gudang":
                    b["gudang"] += q_ter

    return {"cabang": cabang_list, "tipes": tipes, "tallies": tallies}


def _tipe_nama(t: dict) -> str:
    merk = ((t.get("merk") or {}).get("nama_merk") or "").strip()
    seri = (t.get("seri_barang") or "").strip()
    return f"{merk} {seri}".strip() or seri or "-"


async def list_stok_menipis(cabang_id: str, semua: bool = False) -> dict:
    snap = await compute_stock_snapshot(tipe_ids=None)
    cabang_list = snap["cabang"]
    other_cabs = [c for c in cabang_list if c["id"] != cabang_id]
    rules = await _select_all("stok_minimum_cabang", {"cabang_id": f"eq.{cabang_id}"})
    rule_map = {r["tipe_id"]: r for r in rules}
    tallies = snap["tallies"]

    items = []
    habis = 0
    menipis = 0
    terpantau = 0
    for t in snap["tipes"]:
        tid = t["id"]
        b = tallies.get((tid, cabang_id)) or {"total": 0.0, "toko": 0.0, "gudang": 0.0, "booked": 0.0, "dialokasikan": 0.0}
        rule = rule_map.get(tid)
        batas = float(rule["batas_minimum"]) if rule and rule.get("batas_minimum") is not None else None
        if batas is None:
            status = "BELUM_DIATUR"
        else:
            terpantau += 1
            lvl = calc_level(b["total"], batas)
            if lvl == 2:
                status = "HABIS"
                habis += 1
            elif lvl == 1:
                status = "MENIPIS"
                menipis += 1
            else:
                status = "AMAN"
        if not semua and status not in ("HABIS", "MENIPIS"):
            continue
        cabang_lain = []
        for oc in other_cabs:
            ob = tallies.get((tid, oc["id"])) or {"total": 0.0, "toko": 0.0, "gudang": 0.0, "booked": 0.0}
            cabang_lain.append({
                "cabang_id": oc["id"],
                "kode_cabang": oc["kode_cabang"],
                "nama_cabang": oc["nama_cabang"],
                "qty_total": ob["total"],
                "qty_toko": ob["toko"],
                "qty_gudang": ob["gudang"],
                "qty_booked": ob["booked"],
            })
        items.append({
            "tipe_id": tid,
            "nama": _tipe_nama(t),
            "spek": t.get("keterangan_spek"),
            "kategori_kode": (t.get("kategori") or {}).get("kode"),
            "mode_pelacakan": t.get("mode_pelacakan"),
            "satuan": t.get("satuan") or "Unit",
            "qty_total": b["total"],
            "qty_toko": b["toko"],
            "qty_gudang": b["gudang"],
            "qty_booked": b["booked"],
            "qty_dialokasikan": b["dialokasikan"],
            "batas_minimum": batas,
            "last_alert_level": int(rule.get("last_alert_level") or 0) if rule else 0,
            "last_alert_at": rule.get("last_alert_at") if rule else None,
            "status": status,
            "cabang_lain": cabang_lain,
        })

    rank = {"HABIS": 0, "MENIPIS": 1, "AMAN": 2, "BELUM_DIATUR": 3}
    items.sort(key=lambda x: (
        rank.get(x["status"], 9),
        (x["qty_total"] - x["batas_minimum"]) if x["batas_minimum"] is not None else x["qty_total"],
        x["nama"].lower(),
    ))
    return {
        "items": items,
        "summary": {
            "habis": habis,
            "menipis": menipis,
            "terpantau": terpantau,
            "total_tipe": len(snap["tipes"]),
        },
    }


async def _resolve_tipe_ids_from_cart(items: list[dict]) -> list[str]:
    tids: set[str] = set()
    unit_ids: list[str] = []
    qty_ids: list[str] = []
    for it in items:
        if it.get("jenis_item") not in ("Unit", "Qty"):
            continue
        if it.get("tipe_id"):
            tids.add(it["tipe_id"])
        elif it.get("stok_unit_id"):
            unit_ids.append(it["stok_unit_id"])
        elif it.get("stok_qty_id"):
            qty_ids.append(it["stok_qty_id"])
    for ch in _chunks(list(set(unit_ids))):
        for r in await supa.select("stok_unit", {"select": "tipe_id", "id": supa.in_list(ch)}):
            if r.get("tipe_id"):
                tids.add(r["tipe_id"])
    for ch in _chunks(list(set(qty_ids))):
        for r in await supa.select("stok_qty", {"select": "tipe_id", "id": supa.in_list(ch)}):
            if r.get("tipe_id"):
                tids.add(r["tipe_id"])
    return list(tids)


async def evaluate_and_notify(
    cabang_id: str,
    items_or_tipe_ids: list,
    *,
    is_cart_items: bool = False,
    no_nota: str | None = None,
    notify: bool = True,
) -> None:
    """Background task: recalculate stock levels for affected items, update anti-spam state, and email owner."""
    try:
        if not cabang_id or not items_or_tipe_ids:
            return
        if is_cart_items:
            tipe_ids = await _resolve_tipe_ids_from_cart(items_or_tipe_ids)
        else:
            tipe_ids = list({str(x) for x in items_or_tipe_ids if x})
        if not tipe_ids:
            return

        rules: list[dict] = []
        for ch in _chunks(tipe_ids):
            rows = await supa.select(
                "stok_minimum_cabang",
                {"cabang_id": f"eq.{cabang_id}", "tipe_id": supa.in_list(ch)},
            )
            rules.extend(rows)
        if not rules:
            return

        monitored_ids = [r["tipe_id"] for r in rules]
        snap = await compute_stock_snapshot(tipe_ids=monitored_ids)
        cab_map = {c["id"]: c for c in snap["cabang"]}
        tipe_map = {t["id"]: t for t in snap["tipes"]}
        tallies = snap["tallies"]
        other_cabs = [c for c in snap["cabang"] if c["id"] != cabang_id]
        now_iso = datetime.now(timezone.utc).isoformat()

        alerts: list[dict] = []
        for rule in rules:
            tid = rule["tipe_id"]
            t = tipe_map.get(tid)
            if not t:
                continue
            b = tallies.get((tid, cabang_id)) or {"total": 0.0, "toko": 0.0, "gudang": 0.0, "booked": 0.0}
            batas = float(rule["batas_minimum"])
            old_lvl = int(rule.get("last_alert_level") or 0)
            new_lvl = calc_level(b["total"], batas)
            if new_lvl == old_lvl:
                continue
            upd: dict = {"last_alert_level": new_lvl, "updated_at": now_iso}
            if new_lvl > old_lvl:
                upd["last_alert_at"] = now_iso
            await supa.update("stok_minimum_cabang", {"id": f"eq.{rule['id']}"}, upd)
            if notify and new_lvl > old_lvl:
                lain_parts = []
                for oc in other_cabs:
                    ob = tallies.get((tid, oc["id"])) or {"total": 0.0, "toko": 0.0, "gudang": 0.0}
                    lain_parts.append(f"{oc['kode_cabang']}: {fmt_qty(ob['total'])} (T {fmt_qty(ob['toko'])} / G {fmt_qty(ob['gudang'])})")
                alerts.append({
                    "nama": _tipe_nama(t),
                    "spek": t.get("keterangan_spek") or "",
                    "satuan": t.get("satuan") or "Unit",
                    "level": new_lvl,
                    "status": level_label(new_lvl),
                    "total": b["total"],
                    "toko": b["toko"],
                    "gudang": b["gudang"],
                    "booked": b["booked"],
                    "batas": batas,
                    "cabang_lain": " ? ".join(lain_parts) if lain_parts else "-",
                })

        if not alerts:
            return

        cfg = await supa.select_one("pengaturan_notifikasi", {"id": "eq.1"})
        if not cfg or not cfg.get("notif_stok_aktif"):
            return
        recipients = parse_emails(cfg.get("email_penerima"))
        if not recipients or not smtp_status()["configured"]:
            log.info("Alert stok dilewati: penerima kosong atau SMTP belum diatur.")
            return

        cab = cab_map.get(cabang_id) or {"kode_cabang": "", "nama_cabang": cabang_id}
        cab_label = f"{cab['kode_cabang']} ? {cab['nama_cabang']}".strip(" ?")
        has_habis = any(a["level"] == 2 for a in alerts)
        tag = "STOK HABIS" if has_habis else "STOK MENIPIS"
        waktu_wib = datetime.now(WIB).strftime("%d %b %Y, %H:%M WIB")
        if len(alerts) == 1:
            subject = f"[{tag}] {cab['kode_cabang'] or cab['nama_cabang']} - {alerts[0]['nama']} (sisa {fmt_qty(alerts[0]['total'])})"
        else:
            subject = f"[{tag}] {cab['kode_cabang'] or cab['nama_cabang']} - {len(alerts)} barang perlu kulakan"

        lines = [
            f"Peringatan {tag} ? {cab_label}",
            f"Waktu: {waktu_wib}",
        ]
        if no_nota:
            lines.append(f"Nota pemicu: {no_nota}")
        lines.append("")
        for a in alerts:
            extra = f" | Booked/DP: {fmt_qty(a['booked'])}" if a["booked"] > 0 else ""
            lines.append(
                f"- [{a['status']}] {a['nama']}" + (f" ({a['spek']})" if a["spek"] else "") +
                f"\n  Sisa: {fmt_qty(a['total'])} {a['satuan']} (Toko {fmt_qty(a['toko'])}, Gudang {fmt_qty(a['gudang'])}{extra}) | Batas Min: {fmt_qty(a['batas'])}"
                f"\n  Stok cabang lain: {a['cabang_lain']}"
            )
        lines.append("")
        lines.append("Catatan: Total menghitung seluruh stok milik cabang (Toko + Gudang), tidak termasuk Booked / DP, Terjual, & Retur.")
        body_text = "\n".join(lines)

        rows_html = []
        for a in alerts:
            badge_bg = "#fee2e2" if a["level"] == 2 else "#fef3c7"
            badge_fg = "#991b1b" if a["level"] == 2 else "#92400e"
            booked_txt = f" ? Booked {fmt_qty(a['booked'])}" if a["booked"] > 0 else ""
            rows_html.append(
                "<tr>"
                f'<td style="padding:8px;border:1px solid #e5e7eb;"><span style="background:{badge_bg};color:{badge_fg};padding:2px 6px;border-radius:4px;font-weight:600;font-size:11px;">{a["status"]}</span></td>'
                f'<td style="padding:8px;border:1px solid #e5e7eb;"><b>{html.escape(a["nama"])}</b>'
                + (f'<br><span style="color:#6b7280;font-size:12px;">{html.escape(a["spek"])}</span>' if a["spek"] else "")
                + "</td>"
                f'<td style="padding:8px;border:1px solid #e5e7eb;text-align:right;"><b>{fmt_qty(a["total"])}</b> {html.escape(a["satuan"])}<br>'
                f'<span style="color:#6b7280;font-size:11px;">Toko {fmt_qty(a["toko"])} ? Gudang {fmt_qty(a["gudang"])}{booked_txt}</span></td>'
                f'<td style="padding:8px;border:1px solid #e5e7eb;text-align:right;">{fmt_qty(a["batas"])}</td>'
                f'<td style="padding:8px;border:1px solid #e5e7eb;font-size:12px;">{html.escape(a["cabang_lain"])}</td>'
                "</tr>"
            )
        nota_html = f" ? Nota pemicu: <b>{html.escape(no_nota)}</b>" if no_nota else ""
        body_html = (
            '<div style="font-family:Arial,sans-serif;font-size:13px;color:#111827;">'
            f'<h3 style="margin:0 0 6px;">Peringatan {tag} ? {html.escape(cab_label)}</h3>'
            f'<p style="margin:0 0 12px;color:#4b5563;font-size:12px;">{html.escape(waktu_wib)}{nota_html}</p>'
            '<table style="border-collapse:collapse;width:100%;max-width:720px;font-size:13px;">'
            '<thead><tr style="background:#f3f4f6;text-align:left;">'
            '<th style="padding:8px;border:1px solid #e5e7eb;">Status</th>'
            '<th style="padding:8px;border:1px solid #e5e7eb;">Barang</th>'
            '<th style="padding:8px;border:1px solid #e5e7eb;text-align:right;">Sisa Stok</th>'
            '<th style="padding:8px;border:1px solid #e5e7eb;text-align:right;">Batas</th>'
            '<th style="padding:8px;border:1px solid #e5e7eb;">Cabang Lain</th>'
            '</tr></thead><tbody>'
            + "".join(rows_html)
            + "</tbody></table>"
            '<p style="margin:12px 0 0;color:#6b7280;font-size:11px;">'
            "Total menghitung seluruh stok milik cabang (Toko + Gudang), tidak termasuk Booked / DP, Terjual, & Retur."
            "</p></div>"
        )

        ok, msg = await run_in_threadpool(send_email_sync, recipients, subject, body_text, body_html)
        if not ok:
            log.warning("Email stok menipis gagal terkirim: %s", msg)
    except Exception:
        log.exception("Error tidak terduga pada evaluate_and_notify")
