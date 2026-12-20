import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Barcode, Check, ChevronDown, ChevronRight, Minus, Plus, Printer, Search, Trash2, Warehouse, X } from "lucide-react";
import { apiGet, apiPost, errMsg, qs } from "@/lib/api";
import { useCabang } from "@/lib/session";
import { useMaster, openPrint } from "@/lib/hooks";
import { usePinRetry } from "@/components/PinDialog";
import { PageHeader, Pill } from "@/components/common";
import { angka, newUuid, parseAngka, rupiah, tglWIB } from "@/lib/format";
import type { CariResp, Jasa, Karyawan, MetodeBayar, Pelanggan, PenjualanResp, StokQty, StokUnit, Tipe } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

type Jenis = "Unit" | "Qty" | "Tidak Dilacak" | "Jasa";
type UnitHit = StokUnit & { harga_acuan?: number | null };
interface Line {
  key: string; jenis: Jenis; nama: string; nama_tipe?: string; spek: string | null; no_stok?: string; satuan: string;
  stok_unit_id?: string; stok_qty_id?: string; tipe_id?: string; jasa_id?: string;
  qty: number; maxQty?: number; harga_acuan: number | null; harga_deal: number; dari_gudang: boolean;
  ns: string; nota_besar: boolean; kode_modal?: string | null; warna?: string | null; status_cetak?: string | null;
}
interface Pay { key: string; metode_id: string; nominal: number }
interface UnitResGroup {
  key: string;
  nama: string;
  spek: string | null;
  units: UnitHit[];
}
type CartEntry =
  | { kind: "single"; line: Line }
  | { kind: "unit-group"; key: string; nama: string; spek: string | null; tipe_id?: string; harga_acuan: number | null; lines: Line[] };
interface SavedNotice {
  no_nota: string;
  nota_id: string;
  format: string;
  gudang_ids: string[];
  label_requested: boolean;
  printed_label_auto: boolean;
}

const RETUR_OPTS = ["Tidak Bisa Retur", "Garansi Tukar 1 Hari (By Perjanjian)", "Custom"];
const NONE = "__none__";

function shortNoStok(noStok: string): string {
  const parts = noStok.split("-");
  return parts.length >= 2 ? parts.slice(-2).join("-") : noStok;
}

function unitGroupKey(u: { tipe_id?: string; merk_nama?: string | null; seri_barang?: string }): string {
  return u.tipe_id || `${u.merk_nama ?? ""} ${u.seri_barang ?? ""}`.trim();
}

function unitLineKey(l: Line): string {
  return l.tipe_id || l.nama_tipe || l.nama;
}

function modalSummary(items: Line[]): string {
  const counts = new Map<string, number>();
  for (const it of items) {
    const k = it.kode_modal || "-";
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([k, n]) => (counts.size > 1 || n > 1 ? `${k} (${n})` : k))
    .join(", ");
}

function lineFromUnit(u: UnitHit, gudang: boolean): Line {
  const namaTipe = `${u.merk_nama ?? ""} ${u.seri_barang}`.trim();
  return {
    key: u.id, jenis: "Unit", nama: `${namaTipe}${u.warna ? " " + u.warna : ""}`.trim(), nama_tipe: namaTipe,
    spek: u.keterangan_spek, no_stok: u.no_stok, satuan: "Unit", stok_unit_id: u.id, tipe_id: u.tipe_id,
    qty: 1, maxQty: 1, harga_acuan: u.harga_acuan ?? null, harga_deal: u.harga_acuan ?? 0, dari_gudang: gudang,
    ns: u.no_seri_garansi ?? "", nota_besar: !!u.is_nota_besar, kode_modal: u.kode_modal_unit,
    warna: u.warna ?? null, status_cetak: u.status_cetak,
  };
}

function LastPrice({ pelangganId, nama, tipeId }: { pelangganId: string; nama: string; tipeId?: string }) {
  const { data } = useQuery({
    queryKey: ["harga-terakhir", pelangganId, tipeId],
    queryFn: () => apiGet<{ harga: number; tanggal: string } | null>(`/pelanggan/${pelangganId}/harga-terakhir${qs({ tipe_id: tipeId })}`),
    enabled: !!tipeId && !!pelangganId,
  });
  if (!data) return null;
  return <span className="mt-1 inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-800" data-testid="last-price-badge">Harga terakhir ke {nama}: {rupiah(data.harga)} ({tglWIB(data.tanggal)})</span>;
}

export default function Pos() {
  const { cabangId, cabang } = useCabang();
  const qc = useQueryClient();
  const withPin = usePinRetry();
  const scanRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [gudang, setGudang] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [txUuid, setTxUuid] = useState(newUuid);
  const [pelangganId, setPelangganId] = useState("");
  const [pembeli, setPembeli] = useState({ nama: "", hp: "", alamat: "" });
  const [sales, setSales] = useState<[string, string]>(["", ""]);
  const [kirim, setKirim] = useState<"ANTAR" | "BS">("BS");
  const [catatan, setCatatan] = useState("");
  const [retur, setRetur] = useState(RETUR_OPTS[0]);
  const [returCustom, setReturCustom] = useState("");
  const [formatManual, setFormatManual] = useState<"" | "Nota Besar" | "Nota Kecil" | "Tanpa Cetak">("");
  const [cetakLabel, setCetakLabel] = useState(false);
  const [savedNotice, setSavedNotice] = useState<SavedNotice | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [fifoQty, setFifoQty] = useState<Record<string, string>>({});
  const [pays, setPays] = useState<Pay[]>([]);
  const [tunai, setTunai] = useState("");
  const [pulse, setPulse] = useState(0);

  const metode = useMaster<MetodeBayar>("metode_bayar").data ?? [];
  const karyawan = useMaster<Karyawan>("karyawan").data ?? [];
  const pelanggan = useMaster<Pelanggan>("pelanggan").data ?? [];
  const jasaAll = useMaster<Jasa>("jasa").data ?? [];

  const cari = useQuery({
    queryKey: ["pos-cari", cabangId, term, gudang],
    queryFn: () => apiGet<CariResp & { units: UnitHit[] }>(`/pos/cari${qs({ cabang_id: cabangId, q: term, gudang })}`),
    enabled: !!term && !!cabangId,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") { e.preventDefault(); scanRef.current?.focus(); }
      if (e.key === "F8") { e.preventDefault(); document.getElementById("pos-save-btn")?.click(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!pulse) return;
    const t = setTimeout(() => setPulse(0), 350);
    return () => clearTimeout(t);
  }, [pulse]);

  useEffect(() => { if (metode.length && !pays.length) setPays([{ key: newUuid(), metode_id: metode[0].id, nominal: 0 }]); }, [metode, pays.length]);

  const total = lines.reduce((s, l) => s + Math.round(l.harga_deal * l.qty), 0);
  const autoFormat = lines.some((l) => l.nota_besar) ? "Nota Besar" : "Nota Kecil";
  const format = formatManual || autoFormat;
  const bayar = pays.reduce((s, p) => s + (p.nominal || 0), 0);
  const tunaiPart = pays.filter((p) => metode.find((m) => m.id === p.metode_id)?.jenis === "Tunai").reduce((s, p) => s + p.nominal, 0);
  const kembalian = tunai ? parseAngka(tunai) - tunaiPart : null;
  const pel = pelanggan.find((p) => p.id === pelangganId);
  const selectedIds = useMemo(() => new Set(lines.filter((l) => l.stok_unit_id).map((l) => l.stok_unit_id!)), [lines]);
  const gudangUnits = useMemo(() => lines.filter((l) => l.jenis === "Unit" && l.dari_gudang && l.stok_unit_id), [lines]);
  const belumCetakCount = useMemo(() => gudangUnits.filter((l) => l.status_cetak === "Belum Dicetak").length, [gudangUnits]);

  // auto-fill single payment row with the total
  useEffect(() => {
    setPays((ps) => (ps.length === 1 ? [{ ...ps[0], nominal: total }] : ps));
  }, [total]);

  const addLine = (l: Line) => {
    if (l.jenis === "Unit" && lines.some((x) => x.key === l.key)) {
      toast.info("Unit sudah ada di keranjang");
      return;
    }
    setLines((ls) => {
      const ex = ls.find((x) => x.key === l.key && x.jenis !== "Jasa");
      if (ex && l.jenis !== "Unit") return ls.map((x) => (x.key === l.key ? { ...x, qty: Math.min(x.qty + 1, x.maxQty ?? Infinity) } : x));
      if (l.jenis === "Unit") {
        const sameType = ls.find((x) => x.jenis === "Unit" && unitLineKey(x) === unitLineKey(l));
        if (sameType) return [...ls, { ...l, harga_deal: sameType.harga_deal }];
      }
      return [...ls, l];
    });
    setPulse((p) => p + 1);
  };

  const toggleUnit = (u: UnitHit) => {
    if (selectedIds.has(u.id)) {
      setLines((ls) => ls.filter((x) => x.key !== u.id));
    } else {
      addLine(lineFromUnit(u, gudang));
    }
  };

  const onScan = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = q.trim();
    if (!v) return;
    const vUp = v.toUpperCase();
    // Jika barcode cocok dengan unit di grid saat ini, langsung tambah tanpa mengganti tampilan grid
    const localHit = !cari.isFetching ? cari.data?.units.find((u) => u.no_stok.toUpperCase() === vUp) : undefined;
    if (localHit) {
      addLine(lineFromUnit(localHit, gudang));
      setQ("");
      scanRef.current?.focus();
      return;
    }
    try {
      const r = await qc.fetchQuery({
        queryKey: ["pos-cari", cabangId, v, gudang],
        queryFn: () => apiGet<CariResp & { units: UnitHit[] }>(`/pos/cari${qs({ cabang_id: cabangId, q: v, gudang })}`),
      });
      const hit = r.units.find((u) => u.no_stok.toUpperCase() === vUp);
      if (hit) {
        addLine(lineFromUnit(hit, gudang));
        setQ("");
      }
      setTerm(v);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      scanRef.current?.focus();
    }
  };

  const addFifo = (g: UnitResGroup) => {
    const raw = (fifoQty[g.key] ?? "").trim();
    const n = parseInt(raw, 10);
    const available = g.units
      .filter((u) => !selectedIds.has(u.id))
      .sort((a, b) => {
        const ta = new Date(a.tgl_masuk).getTime();
        const tb = new Date(b.tgl_masuk).getTime();
        return ta !== tb ? ta - tb : a.no_stok.localeCompare(b.no_stok, "id", { numeric: true, sensitivity: "base" });
      });
    if (!available.length) {
      toast.info("Semua unit di grup ini sudah ada di keranjang");
      return;
    }
    if (!Number.isFinite(n) || n <= 0) {
      toast.info("Isi jumlah unit FIFO dulu");
      return;
    }
    const picked = available.slice(0, Math.min(n, available.length));
    const newLines = picked.map((u) => lineFromUnit(u, gudang));
    setLines((ls) => {
      const existing = new Set(ls.map((x) => x.key));
      const sameType = ls.find((x) => x.jenis === "Unit" && unitLineKey(x) === g.key);
      const filtered = newLines.filter((nl) => !existing.has(nl.key));
      const basePrice = sameType ? sameType.harga_deal : (filtered[0]?.harga_deal ?? 0);
      return [...ls, ...filtered.map((nl) => ({ ...nl, harga_deal: basePrice }))];
    });
    setPulse((p) => p + 1);
    setFifoQty((prev) => ({ ...prev, [g.key]: "" }));
    const info = modalSummary(newLines);
    if (n > available.length) {
      toast.info(`Tersisa ${picked.length} unit di grup ini — ditambahkan semua (FIFO: ${info})`);
    } else {
      toast.success(`${picked.length} unit gudang ditambahkan (FIFO: ${info})`);
    }
  };

  const upd = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const updGroupPrice = (groupKey: string, harga_deal: number) =>
    setLines((ls) => ls.map((l) => (l.jenis === "Unit" && unitLineKey(l) === groupKey ? { ...l, harga_deal } : l)));
  const removeGroup = (groupKey: string) =>
    setLines((ls) => ls.filter((l) => !(l.jenis === "Unit" && unitLineKey(l) === groupKey)));

  const reset = () => {
    setLines([]); setTxUuid(newUuid()); setPelangganId(""); setPembeli({ nama: "", hp: "", alamat: "" }); setSales(["", ""]);
    setKirim("BS"); setCatatan(""); setFormatManual(""); setCetakLabel(false); setExpandedGroups({}); setFifoQty({});
    setPays([]); setTunai(""); setQ(""); setTerm(""); setRetur(RETUR_OPTS[0]); setReturCustom("");
    scanRef.current?.focus();
  };

  const simpan = useMutation({
    mutationFn: async () => {
      const snapGudangIds = lines.filter((l) => l.jenis === "Unit" && l.dari_gudang && l.stok_unit_id).map((l) => l.stok_unit_id!);
      const snapLabel = cetakLabel && snapGudangIds.length > 0;
      const snapFormat = format;
      const resp = await withPin((pin) =>
        apiPost<PenjualanResp>("/pos/penjualan", {
          transaction_uuid: txUuid, cabang_id: cabangId, pelanggan_id: pelangganId || null,
          nama_pembeli: pembeli.nama || pel?.nama || null, hp_pembeli: pembeli.hp || null, alamat_pembeli: pembeli.alamat || null,
          sales1: sales[0] || null, sales2: sales[1] || null, pengiriman: kirim, catatan: catatan || null, format_nota: snapFormat,
          perjanjian_retur: retur === "Custom" ? returCustom || null : retur, tunai_diserahkan: tunai ? parseAngka(tunai) : null,
          items: lines.map((l) => ({
            jenis_item: l.jenis, stok_unit_id: l.stok_unit_id, stok_qty_id: l.stok_qty_id, tipe_id: l.tipe_id, jasa_id: l.jasa_id,
            nama_item: l.nama, qty: l.qty, harga_deal: l.harga_deal, dari_gudang: l.dari_gudang, no_seri_garansi: l.ns || null,
          })),
          payments: pays.filter((p) => p.nominal > 0).map((p) => ({ metode_id: p.metode_id, nominal: p.nominal })),
          owner_pin: pin,
        }),
      );
      return { resp, snapGudangIds, snapLabel, snapFormat };
    },
    onSuccess: ({ resp, snapGudangIds, snapLabel, snapFormat }) => {
      if (!resp) return;
      toast.success(`Nota ${resp.no_nota} tersimpan${resp.kembalian ? ` · Kembalian ${rupiah(resp.kembalian)}` : ""}`);
      if (snapFormat !== "Tanpa Cetak") {
        openPrint(`/cetak/nota/${resp.id}?format=${encodeURIComponent(snapFormat)}`);
      } else if (snapLabel) {
        openPrint(`/cetak/label?ids=${snapGudangIds.join(",")}`);
      }
      if (snapGudangIds.length > 0) {
        setSavedNotice({
          no_nota: resp.no_nota,
          nota_id: resp.id,
          format: snapFormat,
          gudang_ids: snapGudangIds,
          label_requested: snapLabel,
          printed_label_auto: snapLabel && snapFormat === "Tanpa Cetak",
        });
      } else {
        setSavedNotice(null);
      }
      qc.invalidateQueries({ queryKey: ["pos-cari"] });
      qc.invalidateQueries({ queryKey: ["penjualan"] });
      qc.invalidateQueries({ queryKey: ["stok"] });
      reset();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const nbMissing = format === "Nota Besar" && !(pembeli.nama || pel?.nama) ? true : format === "Nota Besar" && (!(pembeli.hp || pel?.no_hp) || !(pembeli.alamat || pel?.alamat));
  const canSave = lines.length > 0 && bayar === total && !nbMissing && (kembalian === null || kembalian >= 0);

  const res = cari.data;
  const salesOpts = useMemo(() => karyawan.map((k) => k.kode_karyawan), [karyawan]);

  const unitGroups = useMemo<UnitResGroup[]>(() => {
    const map = new Map<string, UnitResGroup>();
    for (const u of res?.units ?? []) {
      const k = unitGroupKey(u);
      let g = map.get(k);
      if (!g) {
        g = {
          key: k,
          nama: `${u.merk_nama ?? ""} ${u.seri_barang}`.trim(),
          spek: u.keterangan_spek,
          units: [],
        };
        map.set(k, g);
      }
      g.units.push(u);
    }
    const list = Array.from(map.values());
    for (const g of list) {
      g.units.sort((a, b) => a.no_stok.localeCompare(b.no_stok, "id", { numeric: true, sensitivity: "base" }));
    }
    list.sort((a, b) => a.nama.localeCompare(b.nama, "id", { numeric: true, sensitivity: "base" }));
    return list;
  }, [res?.units]);

  const cartEntries = useMemo<CartEntry[]>(() => {
    const unitBuckets = new Map<string, Line[]>();
    for (const l of lines) {
      if (l.jenis === "Unit") {
        const k = unitLineKey(l);
        let arr = unitBuckets.get(k);
        if (!arr) { arr = []; unitBuckets.set(k, arr); }
        arr.push(l);
      }
    }
    const out: CartEntry[] = [];
    const placed = new Set<string>();
    for (const l of lines) {
      if (l.jenis !== "Unit") {
        out.push({ kind: "single", line: l });
        continue;
      }
      const k = unitLineKey(l);
      if (placed.has(k)) continue;
      placed.add(k);
      const groupLines = unitBuckets.get(k) ?? [l];
      if (groupLines.length === 1) {
        out.push({ kind: "single", line: groupLines[0] });
      } else {
        const warnas = new Set(groupLines.map((x) => (x.warna ?? "").trim()));
        const nama = warnas.size === 1 ? groupLines[0].nama : (groupLines[0].nama_tipe || groupLines[0].nama);
        out.push({
          kind: "unit-group",
          key: k,
          nama,
          spek: groupLines[0].spek,
          tipe_id: groupLines[0].tipe_id,
          harga_acuan: groupLines[0].harga_acuan,
          lines: groupLines,
        });
      }
    }
    return out;
  }, [lines]);

  return (
    <div>
      <PageHeader title="Kasir POS" desc={`${cabang?.nama_cabang ?? ""} · scan barcode (F2), simpan (F8)`} />
      <div className="grid gap-5 xl:grid-cols-[1.25fr_1fr]">
        {/* LEFT: scanner & results grid */}
        <section className="space-y-4">
          <form onSubmit={onScan} className={cn("flex gap-2 rounded-lg border bg-card p-3 transition-shadow", pulse > 0 && "ring-2 ring-emerald-400")}>
            <div className="relative flex-1">
              <Barcode className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input ref={scanRef} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Scan barcode no. stok atau ketik seri / merk / jasa…"
                className="h-11 pl-9 font-mono" data-testid="pos-scan-input" />
            </div>
            <Button type="submit" className="h-11" data-testid="pos-search-button"><Search className="size-4" /> Cari</Button>
          </form>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant={gudang ? "default" : "outline"} size="sm" onClick={() => setGudang(!gudang)} data-testid="pos-toggle-gudang">
              <Warehouse className="size-4" /> {gudang ? "Mode: Jual Langsung dari Gudang" : "Jual Langsung dari Gudang"}
            </Button>
            <Select value="" onValueChange={(v: string) => {
              const j = jasaAll.find((x) => x.id === v);
              addLine({ key: newUuid(), jenis: "Jasa", nama: j?.nama_jasa ?? "Jasa", spek: null, satuan: "Jasa", jasa_id: j?.id, qty: 1, harga_acuan: j?.harga_default ?? null, harga_deal: j?.harga_default ?? 0, dari_gudang: false, ns: "", nota_besar: false });
            }}>
              <SelectTrigger size="sm" className="w-52" data-testid="pos-add-jasa"><SelectValue>{() => "+ Jasa / Ongkir"}</SelectValue></SelectTrigger>
              <SelectContent>{jasaAll.map((j) => <SelectItem key={j.id} value={j.id}>{j.nama_jasa}</SelectItem>)}</SelectContent>
            </Select>
            <Button variant="outline" size="sm" data-testid="pos-add-jasa-custom"
              onClick={() => addLine({ key: newUuid(), jenis: "Jasa", nama: "", spek: null, satuan: "Jasa", qty: 1, harga_acuan: null, harga_deal: 0, dari_gudang: false, ns: "", nota_besar: false })}>
              + Jasa custom
            </Button>
          </div>

          <div className="rounded-lg border bg-card">
            <div className="flex items-center justify-between border-b px-4 py-2.5 text-xs font-medium text-muted-foreground">
              <span>{term ? `Hasil untuk "${term}" ${gudang ? "(di Gudang)" : "(Ready di Toko)"}` : "Hasil pencarian tampil di sini"}</span>
              {res?.units.length ? <span>Klik nomor untuk pilih / batal pilih</span> : null}
            </div>
            <div className="max-h-[65vh] divide-y overflow-y-auto" data-testid="pos-results">
              {cari.isFetching && <div className="p-4 text-sm text-muted-foreground">Mencari…</div>}
              {cari.isError && <div className="p-4 text-sm text-destructive">{errMsg(cari.error)}</div>}

              {unitGroups.map((g) => {
                const pickedCount = g.units.filter((u) => selectedIds.has(u.id)).length;
                const availLeft = g.units.length - pickedCount;
                return (
                  <div key={g.key} className="space-y-2.5 px-4 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold">{g.nama}</span>
                          <Pill>Unit</Pill>
                          <span className="text-xs text-muted-foreground">{g.units.length} unit</span>
                          {pickedCount > 0 && (
                            <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium leading-none text-emerald-800">
                              {pickedCount} dipilih
                            </span>
                          )}
                        </div>
                        {g.spek && <div className="text-xs text-muted-foreground">{g.spek}</div>}
                      </div>
                      {gudang && (
                        <form
                          className="flex items-center gap-1.5"
                          onSubmit={(e) => { e.preventDefault(); addFifo(g); }}
                        >
                          <Input
                            type="number"
                            min={1}
                            max={Math.max(1, availLeft)}
                            value={fifoQty[g.key] ?? ""}
                            onChange={(e) => setFifoQty((prev) => ({ ...prev, [g.key]: e.target.value }))}
                            placeholder="Qty"
                            disabled={availLeft === 0}
                            className="tnum h-7 w-16 text-center text-xs"
                            data-testid={`pos-fifo-input-${g.key}`}
                          />
                          <Button type="submit" size="xs" variant="outline" disabled={availLeft === 0} data-testid={`pos-fifo-btn-${g.key}`}>
                            Ambil FIFO
                          </Button>
                        </form>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                      {g.units.map((u) => {
                        const isPicked = selectedIds.has(u.id);
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => toggleUnit(u)}
                            title={u.no_stok}
                            data-testid={`pos-result-unit-${u.no_stok}`}
                            className={cn(
                              "flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left transition-colors",
                              isPicked
                                ? "border-emerald-600 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-500/30"
                                : "border-border bg-background hover:border-primary/50 hover:bg-muted/50",
                            )}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-mono text-xs font-semibold">{shortNoStok(u.no_stok)}</div>
                              <div className="truncate font-mono text-[10px] text-muted-foreground">
                                {u.kode_modal_unit}
                                {u.warna ? ` · ${u.warna}` : ""}
                                {gudang ? ` · ${u.lokasi.nama_lokasi}` : ""}
                              </div>
                              {u.status_cetak === "Belum Dicetak" && (
                                <div className="text-[10px] font-medium text-amber-700">Belum cetak label</div>
                              )}
                            </div>
                            <span
                              className={cn(
                                "flex size-4 shrink-0 items-center justify-center rounded-full border",
                                isPicked ? "border-emerald-600 bg-emerald-600 text-white" : "border-muted-foreground/30",
                              )}
                            >
                              {isPicked && <Check className="size-3" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {res?.qty.map((r: StokQty) => (
                <button key={r.id} className="row-in flex w-full items-start justify-between gap-3 px-4 py-3 text-left hover:bg-muted/60" data-testid={`pos-result-qty-${r.id}`}
                  onClick={() => addLine({ key: r.id, jenis: "Qty", nama: `${r.tipe?.merk?.nama_merk ?? ""} ${r.tipe?.seri_barang ?? ""}`.trim(), spek: r.tipe?.keterangan_spek ?? null,
                    satuan: r.satuan, stok_qty_id: r.id, tipe_id: r.tipe_id, qty: 1, maxQty: r.qty_bisa, harga_acuan: r.tipe?.harga_jual_acuan ?? null,
                    harga_deal: r.tipe?.harga_jual_acuan ?? 0, dari_gudang: gudang, ns: "", nota_besar: !!r.tipe?.kategori?.is_nota_besar, kode_modal: r.tipe?.kode_modal_pl })}>
                  <div><div className="text-sm font-medium">{r.tipe?.merk?.nama_merk} {r.tipe?.seri_barang}</div><div className="text-xs text-muted-foreground">{r.lokasi.nama_lokasi}</div></div>
                  <div className="flex flex-col items-end gap-1"><Pill>Qty</Pill><span className="tnum text-xs">{r.qty_bisa} {r.satuan}</span></div>
                </button>
              ))}
              {!gudang && res?.tipe.map((t: Tipe) => (
                <button key={t.id} className="row-in flex w-full items-start justify-between gap-3 px-4 py-3 text-left hover:bg-muted/60" data-testid={`pos-result-tipe-${t.id}`}
                  onClick={() => addLine({ key: t.id, jenis: "Tidak Dilacak", nama: `${t.merk?.nama_merk ?? ""} ${t.seri_barang}`.trim(), spek: t.keterangan_spek, satuan: t.satuan,
                    tipe_id: t.id, qty: 1, harga_acuan: t.harga_jual_acuan, harga_deal: t.harga_jual_acuan ?? 0, dari_gudang: false, ns: "", nota_besar: !!t.kategori?.is_nota_besar, kode_modal: t.kode_modal_pl })}>
                  <div><div className="text-sm font-medium">{t.merk?.nama_merk} {t.seri_barang}</div><div className="text-xs text-muted-foreground">per {t.satuan}</div></div>
                  <Pill>Tidak Dilacak</Pill>
                </button>
              ))}
              {!gudang && res?.jasa.map((j) => (
                <button key={j.id} className="row-in flex w-full items-center justify-between px-4 py-3 text-left hover:bg-muted/60"
                  onClick={() => addLine({ key: newUuid(), jenis: "Jasa", nama: j.nama_jasa, spek: null, satuan: "Jasa", jasa_id: j.id, qty: 1, harga_acuan: j.harga_default, harga_deal: j.harga_default ?? 0, dari_gudang: false, ns: "", nota_besar: false })}>
                  <span className="text-sm font-medium">{j.nama_jasa}</span><Pill>Jasa</Pill>
                </button>
              ))}
              {res && !cari.isFetching && !res.units.length && !res.qty.length && !res.tipe.length && !res.jasa.length && (
                <div className="p-4 text-sm text-muted-foreground" data-testid="pos-no-results">Tidak ada stok {gudang ? "di gudang" : "Ready di Toko"} yang cocok.</div>
              )}
            </div>
          </div>
        </section>

        {/* RIGHT: cart & payment */}
        <section className="space-y-4">
          {savedNotice && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-950" data-testid="pos-saved-label-banner">
              <div className="min-w-0">
                <div className="font-medium">
                  Nota <span className="font-mono">{savedNotice.no_nota}</span> tersimpan
                </div>
                <div className="text-xs text-emerald-800">
                  {savedNotice.printed_label_auto
                    ? `Tab cetak label ${savedNotice.gudang_ids.length} unit gudang dibuka.`
                    : savedNotice.label_requested
                      ? `${savedNotice.gudang_ids.length} unit dari gudang siap dicetak labelnya.`
                      : `Ada ${savedNotice.gudang_ids.length} unit dari gudang (pilih tombol bila berubah pikiran).`}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {savedNotice.format !== "Tanpa Cetak" && (
                  <Button size="xs" variant="outline" onClick={() => openPrint(`/cetak/nota/${savedNotice.nota_id}?format=${encodeURIComponent(savedNotice.format)}`)}>
                    Nota
                  </Button>
                )}
                <Button
                  size="xs"
                  variant={savedNotice.label_requested ? "default" : "outline"}
                  onClick={() => openPrint(`/cetak/label?ids=${savedNotice.gudang_ids.join(",")}`)}
                  data-testid="pos-saved-print-label"
                >
                  <Printer className="size-3.5" /> Cetak Label ({savedNotice.gudang_ids.length})
                </Button>
                <Button size="icon-xs" variant="ghost" onClick={() => setSavedNotice(null)} aria-label="Tutup">
                  <X className="size-3.5" />
                </Button>
              </div>
            </div>
          )}

          <div className="rounded-lg border bg-card">
            <div className="flex items-center justify-between border-b px-4 py-2.5">
              <span className="text-sm font-semibold">Keranjang ({lines.length})</span>
              {lines.length > 0 && <Button variant="ghost" size="xs" onClick={reset} data-testid="pos-clear-cart"><X className="size-3.5" /> Kosongkan</Button>}
            </div>
            <div className="divide-y" data-testid="pos-cart">
              {!lines.length && <div className="p-6 text-center text-sm text-muted-foreground">Belum ada item. Scan barcode atau cari barang.</div>}
              {cartEntries.map((entry) => {
                if (entry.kind === "unit-group") {
                  const prices = Array.from(new Set(entry.lines.map((x) => x.harga_deal)));
                  const isMixed = prices.length > 1;
                  const minPrice = Math.min(...prices);
                  const maxPrice = Math.max(...prices);
                  const groupSubtotal = entry.lines.reduce((s, x) => s + x.harga_deal, 0);
                  const disk = !isMixed && entry.harga_acuan && entry.harga_acuan > 0
                    ? Math.round(((entry.harga_acuan - prices[0]) / entry.harga_acuan) * 1000) / 10
                    : 0;
                  const gudangCount = entry.lines.filter((x) => x.dari_gudang).length;
                  const isOpen = !!expandedGroups[entry.key];
                  return (
                    <div key={`grp-${entry.key}`} className="row-in space-y-2 px-4 py-3" data-testid={`cart-group-${entry.key}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold">{entry.nama}</span>
                            <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-semibold">{`× ${entry.lines.length} unit`}</span>
                            {isMixed && <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">Harga beda</span>}
                          </div>
                          {entry.spek && <div className="text-xs text-muted-foreground">{entry.spek}</div>}
                          <div className="font-mono text-[11px] text-muted-foreground">Modal: {modalSummary(entry.lines)}</div>
                          {pel && entry.tipe_id && <LastPrice pelangganId={pel.id} nama={pel.nama} tipeId={entry.tipe_id} />}
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <div className="flex items-center gap-1">
                            {gudangCount > 0 && <Pill tone="Dialokasikan">{gudangCount === entry.lines.length ? "Gudang" : `${gudangCount} Gudang`}</Pill>}
                            <Button variant="ghost" size="icon-xs" onClick={() => removeGroup(entry.key)} aria-label="Hapus grup" data-testid="cart-group-remove"><Trash2 className="size-3.5" /></Button>
                          </div>
                          <span className="tnum text-xs font-semibold">{rupiah(groupSubtotal)}</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="flex-1 min-w-[140px]">
                          <Label className="text-[11px] text-muted-foreground">
                            Harga / unit {entry.harga_acuan ? `(acuan ${rupiah(entry.harga_acuan)})` : ""}
                          </Label>
                          <Input
                            value={isMixed ? "" : angka(prices[0])}
                            placeholder={isMixed ? `${angka(minPrice)}–${angka(maxPrice)}` : ""}
                            onChange={(e) => {
                              if (e.target.value.trim() === "" && isMixed) return;
                              updGroupPrice(entry.key, parseAngka(e.target.value));
                            }}
                            className="tnum h-8 text-right"
                            data-testid="cart-group-price"
                          />
                        </div>
                        {entry.harga_acuan ? (
                          <div className="w-20">
                            <Label className="text-[11px] text-muted-foreground">Diskon %</Label>
                            <Input
                              defaultValue={isMixed ? "" : (disk || "")}
                              placeholder={isMixed ? "campur" : ""}
                              key={`${entry.key}-${isMixed ? "mixed" : prices[0]}`}
                              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
                              onBlur={(e) => {
                                const raw = e.target.value.trim();
                                if (!raw && isMixed) return;
                                const p = raw === "" ? 0 : Number(raw.replace(",", "."));
                                if (Number.isNaN(p)) return;
                                if (!isMixed && p === (disk || 0)) return;
                                updGroupPrice(entry.key, Math.round((entry.harga_acuan ?? 0) * (1 - p / 100)));
                              }}
                              className="tnum h-8 text-right"
                              data-testid="cart-group-discount"
                            />
                          </div>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1 text-xs"
                          onClick={() => setExpandedGroups((prev) => ({ ...prev, [entry.key]: !prev[entry.key] }))}
                          data-testid="cart-group-toggle"
                        >
                          {isOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                          Rincian ({entry.lines.length})
                        </Button>
                      </div>
                      {isOpen && (
                        <div className="divide-y rounded-md border bg-muted/20">
                          {entry.lines.map((l) => (
                            <div key={l.key} className="space-y-1.5 px-2.5 py-2" data-testid={`cart-line-${l.no_stok ?? l.key}`}>
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0 truncate font-mono text-[11px]">
                                  <span className="font-semibold">{l.no_stok}</span>
                                  <span className="text-muted-foreground">
                                    {l.kode_modal ? ` · ${l.kode_modal}` : ""}
                                    {l.warna ? ` · ${l.warna}` : ""}
                                  </span>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  {l.dari_gudang && <Pill tone="Dialokasikan">Gudang</Pill>}
                                  <Button variant="ghost" size="icon-xs" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="Hapus unit" data-testid="cart-remove"><Trash2 className="size-3" /></Button>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="tnum w-24 shrink-0 text-right text-xs text-muted-foreground" title="Harga mengikuti pengaturan global di atas">{rupiah(l.harga_deal)}</span>
                                <Input
                                  value={l.ns}
                                  onChange={(e) => upd(l.key, { ns: e.target.value.toUpperCase() })}
                                  placeholder="NS garansi (opsional)"
                                  className="h-7 flex-1 font-mono text-xs"
                                  data-testid="cart-ns"
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                }

                const l = entry.line;
                const disk = l.harga_acuan && l.harga_acuan > 0 ? Math.round(((l.harga_acuan - l.harga_deal) / l.harga_acuan) * 1000) / 10 : 0;
                return (
                  <div key={l.key} className="row-in space-y-2 px-4 py-3" data-testid={`cart-line-${l.no_stok ?? l.key}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        {l.jenis === "Jasa" && !l.jasa_id ? (
                          <Input value={l.nama} onChange={(e) => upd(l.key, { nama: e.target.value })} placeholder="Nama jasa custom" className="h-8" data-testid="cart-jasa-name" />
                        ) : <div className="text-sm font-medium">{l.nama}</div>}
                        {l.spek && <div className="text-xs text-muted-foreground">{l.spek}</div>}
                        {l.no_stok && <div className="font-mono text-[11px] text-muted-foreground">{l.no_stok}{l.kode_modal ? ` · ${l.kode_modal}` : ""}</div>}
                        {pel && l.tipe_id && <LastPrice pelangganId={pel.id} nama={pel.nama} tipeId={l.tipe_id} />}
                      </div>
                      <div className="flex items-center gap-1">
                        <Pill>{l.jenis}</Pill>{l.dari_gudang && <Pill tone="Dialokasikan">Gudang</Pill>}
                        <Button variant="ghost" size="icon-xs" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="Hapus" data-testid="cart-remove"><Trash2 className="size-3.5" /></Button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      {l.jenis !== "Unit" && (
                        <div className="flex items-center gap-1">
                          <Button variant="outline" size="icon-sm" onClick={() => upd(l.key, { qty: Math.max(l.jenis === "Tidak Dilacak" ? 0.5 : 1, l.qty - 1) })} aria-label="Kurang"><Minus className="size-3" /></Button>
                          <Input value={l.qty} onChange={(e) => { const v = Number(e.target.value.replace(",", ".")); if (!Number.isNaN(v)) upd(l.key, { qty: Math.min(v, l.maxQty ?? Infinity) }); }}
                            className="tnum h-8 w-16 text-center" data-testid="cart-qty" />
                          <Button variant="outline" size="icon-sm" onClick={() => upd(l.key, { qty: Math.min(l.qty + 1, l.maxQty ?? Infinity) })} aria-label="Tambah"><Plus className="size-3" /></Button>
                          <span className="text-xs text-muted-foreground">{l.satuan}</span>
                        </div>
                      )}
                      <div className="flex-1">
                        <Label className="text-[11px] text-muted-foreground">Harga deal {l.harga_acuan ? `(acuan ${rupiah(l.harga_acuan)})` : ""}</Label>
                        <Input value={angka(l.harga_deal)} onChange={(e) => upd(l.key, { harga_deal: parseAngka(e.target.value) })} className="tnum h-8 text-right" data-testid="cart-price" />
                      </div>
                      {l.harga_acuan ? (
                        <div className="w-20">
                          <Label className="text-[11px] text-muted-foreground">Diskon %</Label>
                          <Input
                            defaultValue={disk || ""}
                            key={`${l.key}-${l.harga_deal}`}
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
                            onBlur={(e) => {
                              const raw = e.target.value.trim();
                              const p = raw === "" ? 0 : Number(raw.replace(",", "."));
                              if (Number.isNaN(p) || p === (disk || 0)) return;
                              upd(l.key, { harga_deal: Math.round((l.harga_acuan ?? 0) * (1 - p / 100)) });
                            }}
                            className="tnum h-8 text-right"
                            data-testid="cart-discount"
                          />
                        </div>
                      ) : null}
                      {l.jenis === "Unit" && (
                        <div className="w-full sm:w-44">
                          <Label className="text-[11px] text-muted-foreground">No. Seri Garansi (NS)</Label>
                          <Input value={l.ns} onChange={(e) => upd(l.key, { ns: e.target.value.toUpperCase() })} placeholder="opsional, bisa susulan" className="h-8 font-mono" data-testid="cart-ns" />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between border-t bg-muted/40 px-4 py-3">
              <span className="text-sm font-medium">Total</span>
              <span className="tnum text-2xl font-semibold" data-testid="pos-total">{rupiah(total)}</span>
            </div>
          </div>

          <div className="space-y-3 rounded-lg border bg-card p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label>Pelanggan / Bakul terdaftar</Label>
                <Select value={pelangganId || NONE} onValueChange={(v: string) => setPelangganId(v === NONE ? "" : v)}>
                  <SelectTrigger className="w-full" data-testid="pos-customer-select"><SelectValue>{(v) => (v === NONE ? "Pembeli Umum" : (pelanggan.find((p) => p.id === v)?.nama ?? ""))}</SelectValue></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Pembeli Umum</SelectItem>
                    {pelanggan.map((p) => <SelectItem key={p.id} value={p.id}>{p.nama} {p.jenis === "Bakul" ? "· Bakul" : ""}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1"><Label>Nama pembeli</Label><Input value={pembeli.nama} placeholder={pel?.nama ?? "Pembeli Umum"} onChange={(e) => setPembeli({ ...pembeli, nama: e.target.value })} data-testid="pos-buyer-name" /></div>
              <div className="space-y-1"><Label>No. HP</Label><Input value={pembeli.hp} placeholder={pel?.no_hp ?? ""} onChange={(e) => setPembeli({ ...pembeli, hp: e.target.value })} data-testid="pos-buyer-phone" /></div>
              <div className="space-y-1 sm:col-span-2"><Label>Alamat {format === "Nota Besar" && <span className="text-destructive">*</span>}</Label><Input value={pembeli.alamat} placeholder={pel?.alamat ?? ""} onChange={(e) => setPembeli({ ...pembeli, alamat: e.target.value })} data-testid="pos-buyer-address" /></div>
              {[0, 1].map((i) => (
                <div key={i} className="space-y-1">
                  <Label>Kode Sales {i + 1}</Label>
                  <Select value={sales[i] || NONE} onValueChange={(v: string) => setSales((s) => (i === 0 ? [v === NONE ? "" : v, s[1]] : [s[0], v === NONE ? "" : v]))}>
                    <SelectTrigger className="w-full" data-testid={`pos-sales-${i + 1}`}><SelectValue>{(v) => (v === NONE ? "-" : (v as string))}</SelectValue></SelectTrigger>
                    <SelectContent><SelectItem value={NONE}>-</SelectItem>{salesOpts.map((k) => <SelectItem key={k} value={k}>{k}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              ))}
              <div className="space-y-1">
                <Label>Pengambilan</Label>
                <div className="flex gap-1">
                  {(["BS", "ANTAR"] as const).map((k) => (
                    <Button key={k} type="button" size="sm" variant={kirim === k ? "default" : "outline"} onClick={() => setKirim(k)} data-testid={`pos-delivery-${k}`}>{k === "BS" ? "BS (Bawa Sendiri)" : "ANTAR"}</Button>
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <Label>Perjanjian retur</Label>
                <Select value={retur} onValueChange={(v: string) => setRetur(v)}>
                  <SelectTrigger className="w-full" data-testid="pos-retur-select"><SelectValue /></SelectTrigger>
                  <SelectContent>{RETUR_OPTS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                </Select>
                {retur === "Custom" && <Input value={returCustom} onChange={(e) => setReturCustom(e.target.value)} placeholder="Tulis perjanjian" className="mt-1 h-8" data-testid="pos-retur-custom" />}
              </div>
              <div className="space-y-1 sm:col-span-2"><Label>Catatan pengiriman / pemasangan / keterangan</Label><Textarea rows={2} value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="+ Pemasangan Pipa 2m" data-testid="pos-note" /></div>
            </div>
          </div>

          <div className="space-y-3 rounded-lg border bg-card p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Pembayaran</span>
              <Button variant="outline" size="xs" onClick={() => setPays((p) => [...p, { key: newUuid(), metode_id: metode[0]?.id ?? "", nominal: Math.max(0, total - bayar) }])} data-testid="pos-add-payment">+ Split bayar</Button>
            </div>
            {pays.map((p) => (
              <div key={p.key} className="flex gap-2" data-testid="pos-payment-row">
                <Select value={p.metode_id} onValueChange={(v: string) => setPays((ps) => ps.map((x) => (x.key === p.key ? { ...x, metode_id: v } : x)))}>
                  <SelectTrigger className="w-48" data-testid="pos-payment-method"><SelectValue>{(v) => metode.find((m) => m.id === v)?.nama ?? ""}</SelectValue></SelectTrigger>
                  <SelectContent>{metode.map((m) => <SelectItem key={m.id} value={m.id}>{m.nama}</SelectItem>)}</SelectContent>
                </Select>
                <Input value={angka(p.nominal)} onChange={(e) => setPays((ps) => ps.map((x) => (x.key === p.key ? { ...x, nominal: parseAngka(e.target.value) } : x)))} className="tnum flex-1 text-right" data-testid="pos-payment-amount" />
                {pays.length > 1 && <Button variant="ghost" size="icon" onClick={() => setPays((ps) => ps.filter((x) => x.key !== p.key))} aria-label="Hapus pembayaran"><X className="size-4" /></Button>}
              </div>
            ))}
            <div className={cn("flex justify-between text-sm", bayar !== total ? "text-destructive" : "text-muted-foreground")}>
              <span>Dibayar {rupiah(bayar)}</span><span data-testid="pos-payment-diff">{bayar === total ? "Pas dengan total" : `Selisih ${rupiah(total - bayar)}`}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1"><Label>Tunai diserahkan (opsional)</Label><Input value={tunai} onChange={(e) => setTunai(angka(parseAngka(e.target.value)))} className="tnum text-right" data-testid="pos-cash-given" /></div>
              <div className="space-y-1"><Label>Kembalian</Label><div className={cn("tnum flex h-9 items-center justify-end rounded-md border bg-muted/40 px-3 font-semibold", kembalian !== null && kembalian < 0 && "text-destructive")} data-testid="pos-change">{kembalian === null ? "-" : rupiah(kembalian)}</div></div>
            </div>
            <div className="space-y-1.5">
              <Label>Format cetak {formatManual ? "" : <span className="text-xs text-muted-foreground">(otomatis: {autoFormat})</span>}</Label>
              <div className="flex flex-wrap gap-1">
                {(["Nota Besar", "Nota Kecil", "Tanpa Cetak"] as const).map((f) => (
                  <Button key={f} size="sm" variant={format === f ? "default" : "outline"} onClick={() => setFormatManual(f)} data-testid={`pos-format-${f.replace(" ", "-").toLowerCase()}`}>{f}</Button>
                ))}
              </div>
              {nbMissing && <p className="text-xs text-destructive">Nota Besar wajib Nama, No. HP, dan Alamat pembeli.</p>}
            </div>
            {gudangUnits.length > 0 && (
              <div className="space-y-1.5 rounded-md border border-amber-200 bg-amber-50/60 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                  <span className="font-medium text-amber-950">Label unit dari gudang ({gudangUnits.length} unit)</span>
                  {belumCetakCount > 0 && <span className="text-amber-800">{belumCetakCount} belum dicetak</span>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button type="button" size="xs" variant={!cetakLabel ? "default" : "outline"} onClick={() => setCetakLabel(false)} data-testid="pos-label-skip">
                    Tidak perlu cetak label
                  </Button>
                  <Button type="button" size="xs" variant={cetakLabel ? "default" : "outline"} onClick={() => setCetakLabel(true)} data-testid="pos-label-print">
                    <Printer className="size-3.5" /> Cetak label sekalian
                  </Button>
                </div>
              </div>
            )}
            <Button id="pos-save-btn" className="h-12 w-full text-base" disabled={!canSave || simpan.isPending} onClick={() => simpan.mutate()} data-testid="pos-save-button">
              <Printer className="size-4" /> {simpan.isPending ? "Menyimpan…" : `Simpan & ${format === "Tanpa Cetak" ? (cetakLabel && gudangUnits.length > 0 ? "Cetak Label" : "Selesai") : "Cetak"} (F8)`}
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
