import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, History, PackagePlus, Printer, Scissors, Search, Shuffle, X } from "lucide-react";
import { apiGet, apiPost, apiPut, errMsg, qs } from "@/lib/api";
import { useCabang } from "@/lib/session";
import { openPrint, useMaster, useStokSync } from "@/lib/hooks";
import { usePinRetry } from "@/components/PinDialog";
import { PageHeader, Pill } from "@/components/common";
import { angka, newUuid, parseAngka, rupiah, tglWIB } from "@/lib/format";
import type { CabangLainRow, Lokasi, StokMasukResp, StokQty, StokUnit, Supplier, Tipe } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const STATUS = ["aktif", "Ready", "Di Gudang / Belum Siap Jual", "Booked / DP", "Terjual", "Retur - Service"];
const todayWIB = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
const STICKY_BAR_CLS = "sticky top-14 z-[15] -mx-1 mb-3 flex flex-wrap items-center gap-2 bg-background/95 px-1 py-2 backdrop-blur";
const STICKY_TABLE_CLS = "max-h-[calc(100vh-12.5rem)] min-h-[260px] overflow-y-auto";
const STICKY_HEAD_CLS = "sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_0_var(--border)] [&_th]:bg-card";

function SortHead({
  label,
  active,
  dir,
  onClick,
  align = "left",
}: {
  label: string;
  active: boolean;
  dir?: "asc" | "desc";
  onClick: () => void;
  align?: "left" | "right";
}) {
  return (
    <TableHead className={align === "right" ? "text-right" : undefined}>
      <button
        type="button"
        onClick={onClick}
        className={`inline-flex items-center gap-1 font-medium hover:text-foreground ${align === "right" ? "ml-auto" : ""}`}
      >
        {label}
        {active ? (
          dir === "asc" ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />
        ) : (
          <ArrowUpDown className="size-3.5 opacity-40" />
        )}
      </button>
    </TableHead>
  );
}

function StokMasukDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { cabangId, canHpp } = useCabang();
  const qc = useQueryClient();
  const withPin = usePinRetry();
  const tipe = (useMaster<Tipe>("tipe").data ?? []).filter((t) => t.mode_pelacakan !== "Tidak Dilacak");
  const lokasi = (useMaster<Lokasi>("lokasi").data ?? []).filter((l) => l.jenis === "Gudang" || l.cabang_id === cabangId);
  const supplier = useMaster<Supplier>("supplier").data ?? [];
  const [f, setF] = useState({ tipe_id: "", lokasi_id: "", supplier_id: "", jumlah: "1", hpp: "", harga: "", warna: "", tgl_masuk: todayWIB() });
  const [uuid, setUuid] = useState(newUuid);
  const [hasil, setHasil] = useState<StokMasukResp | null>(null);
  const t = tipe.find((x) => x.id === f.tipe_id);
  const m = useMutation({
    mutationFn: () => apiPost<StokMasukResp>("/stok/masuk", {
      transaction_uuid: uuid, cabang_id: cabangId, tipe_id: f.tipe_id, lokasi_id: f.lokasi_id, supplier_id: f.supplier_id || null,
      jumlah: Number(f.jumlah), hpp_beli: f.hpp ? parseAngka(f.hpp) : null, harga_jual: f.harga ? parseAngka(f.harga) : null,
      warna: f.warna || null, tgl_masuk: f.tgl_masuk || null,
    }),
    onSuccess: (r) => {
      setHasil(r); setUuid(newUuid());
      toast.success(r.mode === "Unit" ? `${r.no_stok.length} unit masuk` : `${r.jumlah} ${t?.satuan ?? ""} masuk`);
      qc.invalidateQueries({ queryKey: ["stok"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const isUnit = t?.mode_pelacakan === "Unit";
  const valid = f.tipe_id && f.lokasi_id && Number(f.jumlah) >= 1 && (!isUnit || (f.supplier_id && parseAngka(f.hpp) > 0));
  const tipeLabel = (x: Tipe) => `${x.kategori?.kode ?? ""} · ${x.merk?.nama_merk ?? ""} ${x.seri_barang} (${x.mode_pelacakan})`;
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setHasil(null); }}>
      <DialogContent className="sm:max-w-lg" data-testid="stok-masuk-dialog">
        <DialogHeader><DialogTitle>Input Stok Masuk Massal</DialogTitle></DialogHeader>
        {hasil ? (
          <div className="space-y-3">
            <p className="text-sm">Tersimpan atomik. {hasil.mode === "Unit" ? "Nomor stok dibuat:" : ""}</p>
            <div className="max-h-48 overflow-y-auto rounded-md border bg-muted/40 p-2 font-mono text-xs" data-testid="stok-masuk-result">
              {hasil.no_stok.map((n) => <div key={n}>{n}</div>)}
              {hasil.mode === "Qty" && <div>+{hasil.jumlah} {t?.satuan}</div>}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setHasil(null)} data-testid="stok-masuk-again">Input lagi</Button>
              {hasil.mode === "Unit" && <Button onClick={async () => {
                const rows = await apiGet<StokUnit[]>(`/stok/unit${qs({ cabang_id: cabangId, status: "" })}`);
                const ids = rows.filter((r) => hasil.no_stok.includes(r.no_stok)).map((r) => r.id);
                openPrint(`/cetak/label?ids=${ids.join(",")}`);
              }} data-testid="stok-masuk-print-labels"><Printer className="size-4" /> Cetak Label</Button>}
            </DialogFooter>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2"><Label>Tipe barang</Label>
              <Select value={f.tipe_id} onValueChange={(v: string) => setF({ ...f, tipe_id: v })}>
                <SelectTrigger className="w-full" data-testid="stok-masuk-tipe"><SelectValue>{(v) => { const x = tipe.find((y) => y.id === v); return x ? tipeLabel(x) : "Pilih tipe"; }}</SelectValue></SelectTrigger>
                <SelectContent>{tipe.map((x) => <SelectItem key={x.id} value={x.id}>{tipeLabel(x)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label>Lokasi fisik</Label>
              <Select value={f.lokasi_id} onValueChange={(v: string) => setF({ ...f, lokasi_id: v })}>
                <SelectTrigger className="w-full" data-testid="stok-masuk-lokasi"><SelectValue>{(v) => lokasi.find((l) => l.id === v)?.nama_lokasi ?? "Pilih lokasi"}</SelectValue></SelectTrigger>
                <SelectContent>{lokasi.map((l) => <SelectItem key={l.id} value={l.id}>{l.nama_lokasi}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label>{isUnit ? "Jumlah unit masuk" : `Jumlah (${t?.satuan ?? "satuan"})`}</Label><Input type="number" min={1} value={f.jumlah} onChange={(e) => setF({ ...f, jumlah: e.target.value })} data-testid="stok-masuk-jumlah" /></div>
            <div className="space-y-1 sm:col-span-2">
              <Label>Tanggal masuk / kulak</Label>
              <Input type="date" value={f.tgl_masuk} max={todayWIB()} onChange={(e) => setF({ ...f, tgl_masuk: e.target.value })} data-testid="stok-masuk-tgl" />
              <p className="text-[11px] text-muted-foreground">Default hari ini; ubah ke tanggal faktur lama saat input stok transisi.</p>
            </div>
            {isUnit && <>
              <div className="space-y-1"><Label>Supplier</Label>
                <Select value={f.supplier_id} onValueChange={(v: string) => setF({ ...f, supplier_id: v })}>
                  <SelectTrigger className="w-full" data-testid="stok-masuk-supplier"><SelectValue>{(v) => supplier.find((s) => s.id === v)?.kode_supplier ?? "Pilih supplier"}</SelectValue></SelectTrigger>
                  <SelectContent>{supplier.map((s) => <SelectItem key={s.id} value={s.id}>{s.kode_supplier} · {s.nama_supplier}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1"><Label>HPP beli / unit</Label><Input value={f.hpp} onChange={(e) => setF({ ...f, hpp: angka(parseAngka(e.target.value)) })} className="tnum" data-testid="stok-masuk-hpp" /></div>
              <div className="space-y-1"><Label>Harga jual (opsional)</Label><Input value={f.harga} onChange={(e) => setF({ ...f, harga: angka(parseAngka(e.target.value)) })} className="tnum" data-testid="stok-masuk-harga" /></div>
              <div className="space-y-1"><Label>Warna (opsional)</Label><Input value={f.warna} onChange={(e) => setF({ ...f, warna: e.target.value })} data-testid="stok-masuk-warna" /></div>
            </>}
            {!isUnit && t && canHpp && <div className="space-y-1"><Label>Update HPP PL terbaru (opsional)</Label><Input value={f.hpp} onChange={(e) => setF({ ...f, hpp: angka(parseAngka(e.target.value)) })} className="tnum" data-testid="stok-masuk-hpp-pl" /></div>}
            <DialogFooter className="sm:col-span-2"><Button disabled={!valid || m.isPending} onClick={() => m.mutate()} data-testid="stok-masuk-submit"><PackagePlus className="size-4" /> {m.isPending ? "Menyimpan…" : "Simpan Stok Masuk"}</Button></DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface UnitGroup {
  key: string;
  katKode: string;
  namaBarang: string;
  spek: string;
  items: StokUnit[];
  tokoCount: number;
  gudangCount: number;
  gudangRincian: string;
  minHpp: number;
  maxHpp: number;
  kodeModals: string[];
}

type LedgerRaw = {
  id: number;
  waktu: string;
  cabang_id: string | null;
  lokasi_id: string | null;
  tipe_id: string | null;
  stok_unit_id: string | null;
  no_stok: string | null;
  qty_delta: number;
  jenis: string;
  ref_dokumen: string | null;
  keterangan: string | null;
  user_id: string | null;
  lokasi_nama: string | null;
  lokasi_jenis: string | null;
  user_nama: string | null;
  tipe_nama: string | null;
};

type LedgerGroup = {
  key: string;
  waktu: string;
  maxId: number;
  jenis: string;
  jenisLabel: string;
  tipeNama: string;
  isTransfer: boolean;
  pinOwner: boolean;
  qtyTotal: number;
  hasUnit: boolean;
  lokasiLabel: string;
  refDokumen: string | null;
  keterangan: string;
  userNama: string | null;
  items: { id: number; no_stok: string | null; qty_delta: number; ket: string }[];
};

const LEDGER_PAGE = 200;
const LEDGER_JENIS_OPTS = [
  { value: "", label: "Semua jenis" },
  { value: "PINDAH_GUDANG", label: "Pindah Gudang" },
  { value: "MUTASI_KELUAR", label: "Mutasi Cabang Keluar" },
  { value: "MUTASI_MASUK", label: "Mutasi Cabang Masuk" },
  { value: "AMBIL_GUDANG", label: "Ambil Barang" },
  { value: "PENJUALAN", label: "Penjualan" },
  { value: "STOK_MASUK", label: "Stok Masuk" },
  { value: "BUKA_SEGEL", label: "Buka Segel" },
  { value: "RETUR", label: "Retur" },
];

function ledgerJenisLabel(jenis: string): string {
  if (jenis === "PINDAH_GUDANG") return "Pindah Gudang";
  if (jenis === "MUTASI_KELUAR") return "Mutasi Cabang Keluar";
  if (jenis === "MUTASI_MASUK") return "Mutasi Cabang Masuk";
  if (jenis === "AMBIL_GUDANG" || jenis.startsWith("AMBIL_GUDANG_")) return "Ambil Barang";
  if (jenis === "PENJUALAN") return "Penjualan";
  if (jenis === "PENJUALAN_GUDANG") return "Penjualan Gudang";
  if (jenis === "STOK_MASUK") return "Stok Masuk";
  if (jenis === "BUKA_SEGEL") return "Buka Segel";
  return jenis
    .toLowerCase()
    .split("_")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
}

function escRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanPindahKet(outKet: string | null, inKet: string | null, tujuan: string): string {
  const o = (outKet ?? "").trim();
  if (o) {
    const m = o.match(new RegExp(`^Pindah(?: Toko)? ke ${escRe(tujuan)}(?:\\s*-\\s*(.*))?$`, "i"));
    if (m) return (m[1] ?? "").trim();
    return o;
  }
  const i = (inKet ?? "").trim();
  if (i) {
    const m = i.match(/^Pindahan (?:dari Toko \([^)]*\)|antar-gudang)(?:\s*-\s*(.*))?$/i);
    if (m) return (m[1] ?? "").trim();
    return i;
  }
  return "";
}

function groupLedgerRows(rawRows: LedgerRaw[]): LedgerGroup[] {
  const used = new Set<number>();
  const pairedTransfers: {
    key: string;
    waktu: string;
    maxId: number;
    jenis: string;
    tipeId: string;
    tipeNama: string;
    asalId: string;
    tujuanId: string;
    asalNama: string;
    tujuanNama: string;
    pinOwner: boolean;
    qty: number;
    hasUnit: boolean;
    refDokumen: string | null;
    ket: string;
    userId: string;
    userNama: string | null;
    id: number;
    no_stok: string | null;
  }[] = [];

  const pairBucket = (rows: LedgerRaw[], keyFn: (r: LedgerRaw) => string, jenisOut: string) => {
    const outs = new Map<string, LedgerRaw[]>();
    const ins = new Map<string, LedgerRaw[]>();
    for (const r of rows) {
      const k = keyFn(r);
      const tgt = r.qty_delta < 0 ? outs : ins;
      const arr = tgt.get(k);
      if (arr) arr.push(r);
      else tgt.set(k, [r]);
    }
    for (const [k, outList] of outs.entries()) {
      const inList = ins.get(k) ?? [];
      const n = Math.min(outList.length, inList.length);
      for (let idx = 0; idx < n; idx++) {
        const o = outList[idx];
        const i = inList[idx];
        used.add(o.id);
        used.add(i.id);
        const asalNama = o.lokasi_nama || "-";
        const tujuanNama = i.lokasi_nama || "-";
        const ket =
          jenisOut === "PINDAH_GUDANG"
            ? cleanPindahKet(o.keterangan, i.keterangan, tujuanNama)
            : (o.keterangan || i.keterangan || "");
        pairedTransfers.push({
          key: k,
          waktu: o.waktu,
          maxId: Math.max(o.id, i.id),
          jenis: jenisOut,
          tipeId: o.tipe_id || "",
          tipeNama: o.tipe_nama || i.tipe_nama || o.no_stok || "-",
          asalId: o.lokasi_id || "",
          tujuanId: i.lokasi_id || "",
          asalNama,
          tujuanNama,
          pinOwner: jenisOut === "PINDAH_GUDANG" && o.lokasi_jenis === "Toko",
          qty: Math.abs(i.qty_delta),
          hasUnit: !!o.stok_unit_id,
          refDokumen: o.ref_dokumen || i.ref_dokumen || null,
          ket,
          userId: o.user_id || i.user_id || "",
          userNama: o.user_nama || i.user_nama || null,
          id: Math.max(o.id, i.id),
          no_stok: o.no_stok || i.no_stok || null,
        });
      }
    }
  };

  pairBucket(
    rawRows.filter((r) => r.jenis === "PINDAH_GUDANG"),
    (r) => `PG|${r.waktu}|${r.user_id ?? ""}|${r.stok_unit_id ?? r.no_stok ?? r.id}`,
    "PINDAH_GUDANG",
  );
  pairBucket(
    rawRows.filter((r) => r.jenis === "AMBIL_GUDANG_KELUAR" || r.jenis === "AMBIL_GUDANG_MASUK"),
    (r) => `AG|${r.waktu}|${r.ref_dokumen ?? ""}|${r.user_id ?? ""}|${r.stok_unit_id ?? `${r.tipe_id ?? ""}|${Math.abs(r.qty_delta)}`}`,
    "AMBIL_GUDANG",
  );

  const map = new Map<string, LedgerGroup>();

  for (const p of pairedTransfers) {
    const gKey = `${p.jenis}|${p.waktu}|${p.refDokumen ?? ""}|${p.userId}|${p.asalId}|${p.tujuanId}|${p.tipeId}|${p.ket}`;
    let g = map.get(gKey);
    if (!g) {
      g = {
        key: gKey,
        waktu: p.waktu,
        maxId: p.maxId,
        jenis: p.jenis,
        jenisLabel: ledgerJenisLabel(p.jenis),
        tipeNama: p.tipeNama,
        isTransfer: true,
        pinOwner: p.pinOwner,
        qtyTotal: 0,
        hasUnit: p.hasUnit,
        lokasiLabel: `${p.asalNama} \u2192 ${p.tujuanNama}`,
        refDokumen: p.refDokumen,
        keterangan: p.ket,
        userNama: p.userNama,
        items: [],
      };
      map.set(gKey, g);
    }
    g.maxId = Math.max(g.maxId, p.maxId);
    g.qtyTotal += p.qty;
    g.pinOwner = g.pinOwner || p.pinOwner;
    g.hasUnit = g.hasUnit || p.hasUnit;
    g.items.push({ id: p.id, no_stok: p.no_stok, qty_delta: p.qty, ket: p.ket });
  }

  for (const r of rawRows) {
    if (used.has(r.id)) continue;
    const sign = r.qty_delta < 0 ? "out" : "in";
    const gKey = `S|${r.jenis}|${sign}|${r.waktu}|${r.ref_dokumen ?? ""}|${r.user_id ?? ""}|${r.lokasi_id ?? ""}|${r.tipe_id ?? ""}|${r.keterangan ?? ""}`;
    let g = map.get(gKey);
    if (!g) {
      g = {
        key: gKey,
        waktu: r.waktu,
        maxId: r.id,
        jenis: r.jenis,
        jenisLabel: ledgerJenisLabel(r.jenis),
        tipeNama: r.tipe_nama || r.no_stok || "-",
        isTransfer: false,
        pinOwner: false,
        qtyTotal: 0,
        hasUnit: !!r.stok_unit_id,
        lokasiLabel: r.lokasi_nama || "-",
        refDokumen: r.ref_dokumen || null,
        keterangan: r.keterangan || "",
        userNama: r.user_nama || null,
        items: [],
      };
      map.set(gKey, g);
    }
    g.maxId = Math.max(g.maxId, r.id);
    g.qtyTotal += Number(r.qty_delta);
    g.hasUnit = g.hasUnit || !!r.stok_unit_id;
    g.items.push({ id: r.id, no_stok: r.no_stok, qty_delta: Number(r.qty_delta), ket: r.keterangan || "" });
  }

  const out = Array.from(map.values());
  for (const g of out) {
    g.items.sort((a, b) => (a.no_stok || "").localeCompare(b.no_stok || "", "id", { numeric: true, sensitivity: "base" }));
  }
  out.sort((a, b) => {
    const ta = new Date(a.waktu).getTime();
    const tb = new Date(b.waktu).getTime();
    return tb !== ta ? tb - ta : b.maxId - a.maxId;
  });
  return out;
}

type MenipisCabangLain = {
  cabang_id: string;
  kode_cabang: string;
  nama_cabang: string;
  qty_total: number;
  qty_toko: number;
  qty_gudang: number;
  qty_booked: number;
};

type MenipisItem = {
  tipe_id: string;
  nama: string;
  spek: string | null;
  kategori_kode: string | null;
  mode_pelacakan: string;
  satuan: string;
  qty_total: number;
  qty_toko: number;
  qty_gudang: number;
  qty_booked: number;
  qty_dialokasikan: number;
  batas_minimum: number | null;
  last_alert_level: number;
  last_alert_at: string | null;
  status: "HABIS" | "MENIPIS" | "AMAN" | "BELUM_DIATUR";
  cabang_lain: MenipisCabangLain[];
};

type MenipisResp = {
  items: MenipisItem[];
  summary: { habis: number; menipis: number; terpantau: number; total_tipe: number };
};

function fmtQtyMin(v: number | null | undefined): string {
  if (v == null) return "";
  return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2)));
}

function StokMenipisTab({ cabangId, canEdit }: { cabangId: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const [filterMode, setFilterMode] = useState<"alert" | "all">("alert");
  const [q, setQ] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const qAll = useQuery({
    queryKey: ["stok", "menipis", cabangId],
    queryFn: () => apiGet<MenipisResp>(`/stok/menipis${qs({ cabang_id: cabangId, semua: true })}`),
    enabled: !!cabangId,
  });

  const saveMin = useMutation({
    mutationFn: (p: { tipe_id: string; batas_minimum: number | null }) =>
      apiPut<{ ok: boolean }>("/stok/minimum", { cabang_id: cabangId, ...p }),
    onSuccess: async (_r, vars) => {
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[vars.tipe_id];
        return next;
      });
      await qc.invalidateQueries({ queryKey: ["stok", "menipis", cabangId] });
      toast.success(vars.batas_minimum == null ? "Pemantauan dihapus" : "Batas stok disimpan");
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const summary = qAll.data?.summary ?? { habis: 0, menipis: 0, terpantau: 0, total_tipe: 0 };
  const visible = useMemo(() => {
    const base = qAll.data?.items ?? [];
    const term = q.trim().toLowerCase();
    return base.filter((it) => {
      if (filterMode === "alert" && it.status !== "HABIS" && it.status !== "MENIPIS") return false;
      if (term) {
        const hay = `${it.nama} ${it.spek ?? ""} ${it.kategori_kode ?? ""} ${it.mode_pelacakan}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [qAll.data, filterMode, q]);

  const handleSave = (it: MenipisItem) => {
    const raw = (drafts[it.tipe_id] ?? fmtQtyMin(it.batas_minimum)).trim();
    if (raw === "") {
      saveMin.mutate({ tipe_id: it.tipe_id, batas_minimum: null });
      return;
    }
    const num = Number(raw.replace(",", "."));
    if (!Number.isFinite(num) || num < 0) {
      toast.error("Batas minimum harus angka 0 atau lebih");
      return;
    }
    saveMin.mutate({ tipe_id: it.tipe_id, batas_minimum: num });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded border border-red-200 bg-red-50 px-2.5 py-1 font-medium text-red-800">Habis: {summary.habis}</span>
        <span className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1 font-medium text-amber-800">Menipis: {summary.menipis}</span>
        <span className="rounded border bg-muted/40 px-2.5 py-1 text-muted-foreground">Dipantau: {summary.terpantau} / {summary.total_tipe} barang</span>
        <span className="text-muted-foreground">Total cabang = Toko + semua Gudang (tanpa Booked/DP, Terjual, &amp; Retur).</span>
      </div>

      <div className="sticky top-14 z-[15] -mx-1 flex flex-wrap items-center gap-2 bg-background/95 px-1 py-2 backdrop-blur">
        <div className="flex rounded-md border p-0.5">
          <Button type="button" size="xs" variant={filterMode === "alert" ? "default" : "ghost"} onClick={() => setFilterMode("alert")} data-testid="menipis-filter-alert">
            Perlu Kulakan ({summary.habis + summary.menipis})
          </Button>
          <Button type="button" size="xs" variant={filterMode === "all" ? "default" : "ghost"} onClick={() => setFilterMode("all")} data-testid="menipis-filter-all">
            Semua Item / Atur Batas ({summary.total_tipe})
          </Button>
        </div>
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari merk / seri / kategori?" className="w-64 pl-8" data-testid="menipis-search" />
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border bg-card">
        <Table containerClassName={STICKY_TABLE_CLS}>
          <TableHeader className={STICKY_HEAD_CLS}>
            <TableRow>
              <TableHead>Barang</TableHead>
              <TableHead className="text-right">Stok Cabang Ini</TableHead>
              <TableHead className="w-48">Batas Min. (Cabang Ini)</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Stok Cabang Lain</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody data-testid="stok-menipis-table">
            {qAll.isLoading && <TableRow><TableCell colSpan={5} className="text-muted-foreground">Memuat?</TableCell></TableRow>}
            {qAll.isError && <TableRow><TableCell colSpan={5} className="text-destructive">{errMsg(qAll.error)}</TableCell></TableRow>}
            {!qAll.isLoading && !visible.length && (
              <TableRow>
                <TableCell colSpan={5} className="py-6 text-center text-sm text-muted-foreground">
                  {filterMode === "alert"
                    ? (summary.terpantau === 0
                        ? 'Belum ada batas minimum diatur di cabang ini. Klik "Semua Item / Atur Batas" untuk mulai memantau barang.'
                        : "Semua barang terpantau masih aman di atas batas minimum.")
                    : "Tidak ada barang yang cocok."}
                </TableCell>
              </TableRow>
            )}
            {visible.map((it) => {
              const savedStr = fmtQtyMin(it.batas_minimum);
              const val = drafts[it.tipe_id] ?? savedStr;
              const dirty = drafts[it.tipe_id] !== undefined && drafts[it.tipe_id].trim() !== savedStr;
              const badgeCls =
                it.status === "HABIS"
                  ? "border-red-300 bg-red-50 text-red-800"
                  : it.status === "MENIPIS"
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : it.status === "AMAN"
                      ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                      : "border-muted bg-muted/40 text-muted-foreground";
              const statusTxt =
                it.status === "HABIS" ? "HABIS" : it.status === "MENIPIS" ? "MENIPIS" : it.status === "AMAN" ? "AMAN" : "Tidak dipantau";
              return (
                <TableRow key={it.tipe_id} data-testid={`menipis-row-${it.tipe_id}`}>
                  <TableCell>
                    <div className="text-sm font-medium">{it.nama}</div>
                    <div className="text-xs text-muted-foreground">
                      {it.kategori_kode ? `${it.kategori_kode} ? ` : ""}{it.mode_pelacakan}{it.spek ? ` ? ${it.spek}` : ""}
                    </div>
                  </TableCell>
                  <TableCell className="tnum text-right">
                    <div className="text-sm font-semibold">{fmtQtyMin(it.qty_total)} <span className="text-xs font-normal text-muted-foreground">{it.satuan}</span></div>
                    <div className="text-[11px] text-muted-foreground">
                      T {fmtQtyMin(it.qty_toko)} ? G {fmtQtyMin(it.qty_gudang)}
                      {it.qty_booked > 0 && <span className="ml-1 text-amber-700">? Booked {fmtQtyMin(it.qty_booked)}</span>}
                    </div>
                  </TableCell>
                  <TableCell>
                    {canEdit ? (
                      <div className="flex items-center gap-1">
                        <Input
                          type="number"
                          min="0"
                          step={it.mode_pelacakan === "Qty" ? "any" : "1"}
                          value={val}
                          placeholder="-"
                          onChange={(e) => setDrafts((prev) => ({ ...prev, [it.tipe_id]: e.target.value }))}
                          onKeyDown={(e) => { if (e.key === "Enter") handleSave(it); }}
                          className="tnum h-8 w-20 text-right text-xs"
                          data-testid={`menipis-input-${it.tipe_id}`}
                        />
                        {dirty && (
                          <Button type="button" size="xs" disabled={saveMin.isPending} onClick={() => handleSave(it)}>Simpan</Button>
                        )}
                        {!dirty && it.batas_minimum != null && (
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            className="size-7 text-muted-foreground hover:text-destructive"
                            title="Hapus pemantauan"
                            disabled={saveMin.isPending}
                            onClick={() => saveMin.mutate({ tipe_id: it.tipe_id, batas_minimum: null })}
                          >
                            <X className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    ) : (
                      <span className="tnum text-xs">{it.batas_minimum != null ? fmtQtyMin(it.batas_minimum) : "-"}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <span className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium ${badgeCls}`}>{statusTxt}</span>
                  </TableCell>
                  <TableCell className="text-xs">
                    {it.cabang_lain.length ? it.cabang_lain.map((oc) => (
                      <div key={oc.cabang_id} className="whitespace-nowrap">
                        <span className="font-medium">{oc.kode_cabang}:</span> {fmtQtyMin(oc.qty_total)}
                        <span className="text-muted-foreground"> (T {fmtQtyMin(oc.qty_toko)} ? G {fmtQtyMin(oc.qty_gudang)})</span>
                      </div>
                    )) : <span className="text-muted-foreground">-</span>}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export default function Stok() {
  const { cabangId, can, canHpp, isKasir } = useCabang();
  const qc = useQueryClient();
  useStokSync((payload) => {
    if (payload.type === "labels-printed" && payload.ids?.length) {
      const printedSet = new Set(payload.ids);
      qc.setQueriesData<StokUnit[]>({ queryKey: ["stok", "unit"] }, (old) =>
        old ? old.map((u) => (printedSet.has(u.id) ? { ...u, status_cetak: "Sudah Dicetak" } : u)) : old,
      );
    }
  });
  const [status, setStatus] = useState("aktif");
  const isTerjual = !isKasir && status === "Terjual";
  const [jenisLok, setJenisLok] = useState("");
  const [katFilter, setKatFilter] = useState("");
  const [viewMode, setViewMode] = useState<"grouped" | "flat">("grouped");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [groupSort, setGroupSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [unitSort, setUnitSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [masuk, setMasuk] = useState(false);
  const [pindah, setPindah] = useState("");
  const groupAnchorRef = useRef<string | null>(null);
  const groupShiftRef = useRef(false);
  const flatAnchorRef = useRef<string | null>(null);
  const flatShiftRef = useRef(false);
  const subAnchorRef = useRef<{ groupKey: string; unitId: string } | null>(null);
  const subShiftRef = useRef(false);

  const resetAnchors = () => {
    groupAnchorRef.current = null;
    groupShiftRef.current = false;
    flatAnchorRef.current = null;
    flatShiftRef.current = false;
    subAnchorRef.current = null;
    subShiftRef.current = false;
  };

  const resetSel = () => {
    setSel([]);
    resetAnchors();
  };

  useEffect(() => {
    setSel([]);
    resetAnchors();
  }, [cabangId]);
  const gudang = (useMaster<Lokasi>("lokasi").data ?? []).filter((l) => l.jenis === "Gudang");
  const kategori = useMaster<{ id: string; kode: string; nama: string }>("kategori").data ?? [];

  const units = useQuery({ queryKey: ["stok", "unit", cabangId, status, jenisLok, term], queryFn: () => apiGet<StokUnit[]>(`/stok/unit${qs({ cabang_id: cabangId, status, jenis_lokasi: jenisLok, q: term })}`), enabled: !!cabangId });
  const qtys = useQuery({ queryKey: ["stok", "qty", cabangId], queryFn: () => apiGet<StokQty[]>(`/stok/qty${qs({ cabang_id: cabangId })}`), enabled: !!cabangId });
  const [lainQ, setLainQ] = useState("");
  const lain = useQuery({ queryKey: ["stok", "lain", lainQ], queryFn: () => apiGet<CabangLainRow[]>(`/stok/cabang-lain${qs({ q: lainQ })}`) });
  const [ledgerMode, setLedgerMode] = useState<"ringkas" | "detail">("ringkas");
  const [ledgerQ, setLedgerQ] = useState("");
  const [ledgerTerm, setLedgerTerm] = useState("");
  const [ledgerJenis, setLedgerJenis] = useState("");
  const [ledgerDari, setLedgerDari] = useState("");
  const [ledgerSampai, setLedgerSampai] = useState("");
  const [ledgerExtra, setLedgerExtra] = useState<LedgerRaw[]>([]);
  const [ledgerHasMoreState, setLedgerHasMoreState] = useState<boolean | null>(null);
  const [ledgerLoadingMore, setLedgerLoadingMore] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState<Record<string, boolean>>({});
  const [riwayatUnit, setRiwayatUnit] = useState<{ id: string; no_stok: string; nama: string; lokasi: string; status: string } | null>(null);

  const resetLedgerExtra = () => {
    setLedgerExtra([]);
    setLedgerHasMoreState(null);
    setLedgerOpen({});
  };

  const ledger = useQuery({
    queryKey: ["stok", "ledger", cabangId, ledgerTerm, ledgerJenis, ledgerDari, ledgerSampai],
    queryFn: () =>
      apiGet<LedgerRaw[]>(
        `/stok/ledger${qs({
          cabang_id: cabangId,
          q: ledgerTerm || undefined,
          jenis: ledgerJenis || undefined,
          dari: ledgerDari || undefined,
          sampai: ledgerSampai || undefined,
          limit: LEDGER_PAGE,
          offset: 0,
        })}`,
      ),
    enabled: !!cabangId && can("stok_masuk"),
  });

  const ledgerCombined = useMemo(() => {
    const base = ledger.data ?? [];
    if (!ledgerExtra.length) return base;
    const seen = new Set(base.map((r) => r.id));
    const merged = [...base];
    for (const r of ledgerExtra) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        merged.push(r);
      }
    }
    return merged;
  }, [ledger.data, ledgerExtra]);

  const ledgerGroups = useMemo(() => groupLedgerRows(ledgerCombined), [ledgerCombined]);
  const ledgerHasMore = ledgerHasMoreState !== null ? ledgerHasMoreState : (ledger.data?.length ?? 0) === LEDGER_PAGE;

  const loadMoreLedger = async () => {
    if (!cabangId || ledgerLoadingMore) return;
    setLedgerLoadingMore(true);
    try {
      const nextOffset = ledgerCombined.length;
      const batch = await apiGet<LedgerRaw[]>(
        `/stok/ledger${qs({
          cabang_id: cabangId,
          q: ledgerTerm || undefined,
          jenis: ledgerJenis || undefined,
          dari: ledgerDari || undefined,
          sampai: ledgerSampai || undefined,
          limit: LEDGER_PAGE,
          offset: nextOffset,
        })}`,
      );
      setLedgerExtra((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        return [...prev, ...batch.filter((r) => !seen.has(r.id))];
      });
      setLedgerHasMoreState(batch.length === LEDGER_PAGE);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLedgerLoadingMore(false);
    }
  };

  const riwayatQ = useQuery({
    queryKey: ["stok", "riwayat-unit", riwayatUnit?.id],
    queryFn: () => apiGet<LedgerRaw[]>(`/stok/unit/${riwayatUnit!.id}/riwayat`),
    enabled: !!riwayatUnit?.id,
  });
  const riwayatGroups = useMemo(() => groupLedgerRows(riwayatQ.data ?? []), [riwayatQ.data]);

  const segel = useMutation({
    mutationFn: (id: string) => apiPost("/stok/buka-segel", { transaction_uuid: newUuid(), stok_qty_id: id, jumlah: 1 }),
    onSuccess: () => { toast.success("1 roll dibuka segel untuk eceran"); qc.invalidateQueries({ queryKey: ["stok"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const withPin = usePinRetry();
  const pindahM = useMutation({
    mutationFn: () => withPin(
      (pin, alasan) => apiPost<{ ok: boolean; dipindah: number }>("/stok/pindah-gudang", {
        unit_ids: sel,
        lokasi_tujuan_id: pindah,
        owner_pin: pin,
        alasan: alasan?.trim() || null,
      }),
      { needAlasan: true },
    ),
    onSuccess: (r) => {
      if (!r) return; toast.success(`${r.dipindah} unit dipindah`); resetSel(); setPindah(""); qc.invalidateQueries({ queryKey: ["stok"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });

  const toggleGroupSort = (key: string) =>
    setGroupSort((prev) => (!prev || prev.key !== key ? { key, dir: "asc" } : prev.dir === "asc" ? { key, dir: "desc" } : null));
  const toggleUnitSort = (key: string) =>
    setUnitSort((prev) => (!prev || prev.key !== key ? { key, dir: "asc" } : prev.dir === "asc" ? { key, dir: "desc" } : null));

  const rows = useMemo(() => {
    const all = units.data ?? [];
    const filtered = katFilter
      ? all.filter((u) => ((u as unknown as { kategori_kode?: string }).kategori_kode || u.no_stok.split("-")[0]) === katFilter)
      : [...all];

    filtered.sort((a, b) => {
      const byNoStok = a.no_stok.localeCompare(b.no_stok, "id", { numeric: true, sensitivity: "base" });
      if (!unitSort) return byNoStok;
      const dir = unitSort.dir === "asc" ? 1 : -1;
      let cmp = 0;
      switch (unitSort.key) {
        case "no_stok":
          cmp = byNoStok;
          break;
        case "barang":
          cmp = `${a.merk_nama ?? ""} ${a.seri_barang}`.localeCompare(`${b.merk_nama ?? ""} ${b.seri_barang}`, "id", { numeric: true, sensitivity: "base" });
          break;
        case "warna":
          cmp = (a.warna ?? "").localeCompare(b.warna ?? "", "id", { numeric: true, sensitivity: "base" });
          break;
        case "lokasi":
          cmp = a.lokasi.nama_lokasi.localeCompare(b.lokasi.nama_lokasi, "id", { numeric: true, sensitivity: "base" });
          break;
        case "status":
          cmp = a.status_stok.localeCompare(b.status_stok, "id", { numeric: true, sensitivity: "base" });
          break;
        case "label":
          cmp = a.status_cetak.localeCompare(b.status_cetak, "id", { numeric: true, sensitivity: "base" });
          break;
        case "kode_modal":
          cmp = (a.kode_modal_unit ?? "").localeCompare(b.kode_modal_unit ?? "", "id", { numeric: true, sensitivity: "base" });
          break;
        case "hpp":
          cmp = (a.hpp_beli ?? -Infinity) - (b.hpp_beli ?? -Infinity);
          break;
        case "masuk":
          cmp = new Date(a.tgl_masuk).getTime() - new Date(b.tgl_masuk).getTime();
          break;
        case "harga_laku":
          cmp = (a.harga_laku ?? -Infinity) - (b.harga_laku ?? -Infinity);
          break;
        case "bakul":
          cmp = (a.bakul_nama ?? "").localeCompare(b.bakul_nama ?? "", "id", { numeric: true, sensitivity: "base" });
          break;
        case "no_nota":
          cmp = (a.no_nota ?? "").localeCompare(b.no_nota ?? "", "id", { numeric: true, sensitivity: "base" });
          break;
        case "tgl_jual":
          cmp = (a.tgl_jual ? new Date(a.tgl_jual).getTime() : -Infinity) - (b.tgl_jual ? new Date(b.tgl_jual).getTime() : -Infinity);
          break;
      }
      return cmp !== 0 ? cmp * dir : byNoStok;
    });
    return filtered;
  }, [units.data, katFilter, unitSort]);

  const groups = useMemo<UnitGroup[]>(() => {
    const map = new Map<string, UnitGroup>();
    for (const u of rows) {
      const katKode = (u as unknown as { kategori_kode?: string }).kategori_kode || u.no_stok.split("-")[0] || "-";
      const namaBarang = `${u.merk_nama ?? ""} ${u.seri_barang}`.trim();
      const spek = u.keterangan_spek ?? "";
      const key = (u as StokUnit & { tipe_id?: string }).tipe_id || `${katKode}|${namaBarang}|${spek}`;
      let g = map.get(key);
      if (!g) {
        g = { key, katKode, namaBarang, spek, items: [], tokoCount: 0, gudangCount: 0, gudangRincian: "", minHpp: Infinity, maxHpp: -Infinity, kodeModals: [] };
        map.set(key, g);
      }
      g.items.push(u);
      const lokJenis = (u.lokasi as { jenis?: string }).jenis;
      if (lokJenis === "Toko" || u.lokasi.nama_lokasi === "Toko") g.tokoCount += 1;
      else g.gudangCount += 1;
      if (u.hpp_beli != null) {
        if (u.hpp_beli < g.minHpp) g.minHpp = u.hpp_beli;
        if (u.hpp_beli > g.maxHpp) g.maxHpp = u.hpp_beli;
      }
      if (u.kode_modal_unit && !g.kodeModals.includes(u.kode_modal_unit)) g.kodeModals.push(u.kode_modal_unit);
    }
    for (const g of map.values()) {
      const perGudang: Record<string, number> = {};
      for (const it of g.items) {
        const lokJenis = (it.lokasi as { jenis?: string }).jenis;
        if (!(lokJenis === "Toko" || it.lokasi.nama_lokasi === "Toko")) {
          perGudang[it.lokasi.nama_lokasi] = (perGudang[it.lokasi.nama_lokasi] ?? 0) + 1;
        }
      }
      g.gudangRincian = Object.entries(perGudang).map(([k, v]) => `${k}: ${v}`).join(", ");
    }
    const list = Array.from(map.values());
    list.sort((a, b) => {
      const base = a.katKode.localeCompare(b.katKode, "id", { numeric: true, sensitivity: "base" }) ||
        a.namaBarang.localeCompare(b.namaBarang, "id", { numeric: true, sensitivity: "base" });
      if (!groupSort) return base;
      const dir = groupSort.dir === "asc" ? 1 : -1;
      let cmp = 0;
      switch (groupSort.key) {
        case "kat":
          cmp = a.katKode.localeCompare(b.katKode, "id", { numeric: true, sensitivity: "base" });
          break;
        case "nama":
          cmp = a.namaBarang.localeCompare(b.namaBarang, "id", { numeric: true, sensitivity: "base" });
          break;
        case "toko":
          cmp = a.tokoCount - b.tokoCount;
          break;
        case "gudang":
          cmp = a.gudangCount - b.gudangCount;
          break;
        case "total":
          cmp = a.items.length - b.items.length;
          break;
        case "kode_modal":
          cmp = (a.kodeModals[0] ?? "").localeCompare(b.kodeModals[0] ?? "", "id", { numeric: true, sensitivity: "base" });
          break;
        case "hpp":
          cmp = (a.minHpp === Infinity ? -Infinity : a.minHpp) - (b.minHpp === Infinity ? -Infinity : b.minHpp);
          break;
      }
      return cmp !== 0 ? cmp * dir : base;
    });
    return list;
  }, [rows, groupSort]);

  const toggleFlat = (id: string, useShift = false) => {
    const shift = useShift || flatShiftRef.current;
    flatShiftRef.current = false;
    if (shift && flatAnchorRef.current) {
      const startIdx = rows.findIndex((u) => u.id === flatAnchorRef.current);
      const endIdx = rows.findIndex((u) => u.id === id);
      if (startIdx >= 0 && endIdx >= 0) {
        const lo = Math.min(startIdx, endIdx);
        const hi = Math.max(startIdx, endIdx);
        const rangeIds = rows.slice(lo, hi + 1).map((u) => u.id);
        window.getSelection()?.removeAllRanges();
        setSel((prev) => {
          const shouldCheck = !prev.includes(id);
          if (shouldCheck) {
            const next = new Set(prev);
            for (const rid of rangeIds) next.add(rid);
            return Array.from(next);
          }
          const rm = new Set(rangeIds);
          return prev.filter((x) => !rm.has(x));
        });
        flatAnchorRef.current = id;
        return;
      }
    }
    flatAnchorRef.current = id;
    setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };

  const toggleSubUnit = (groupKey: string, groupItems: StokUnit[], id: string, useShift = false) => {
    const shift = useShift || subShiftRef.current;
    subShiftRef.current = false;
    if (shift && subAnchorRef.current && subAnchorRef.current.groupKey === groupKey) {
      const startIdx = groupItems.findIndex((u) => u.id === subAnchorRef.current!.unitId);
      const endIdx = groupItems.findIndex((u) => u.id === id);
      if (startIdx >= 0 && endIdx >= 0) {
        const lo = Math.min(startIdx, endIdx);
        const hi = Math.max(startIdx, endIdx);
        const rangeIds = groupItems.slice(lo, hi + 1).map((u) => u.id);
        window.getSelection()?.removeAllRanges();
        setSel((prev) => {
          const shouldCheck = !prev.includes(id);
          if (shouldCheck) {
            const next = new Set(prev);
            for (const rid of rangeIds) next.add(rid);
            return Array.from(next);
          }
          const rm = new Set(rangeIds);
          return prev.filter((x) => !rm.has(x));
        });
        subAnchorRef.current = { groupKey, unitId: id };
        return;
      }
    }
    subAnchorRef.current = { groupKey, unitId: id };
    setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };

  const toggleGroupSelect = (groupKey: string, items: StokUnit[], useShift = false) => {
    const shift = useShift || groupShiftRef.current;
    groupShiftRef.current = false;
    if (shift && groupAnchorRef.current) {
      const startIdx = groups.findIndex((g) => g.key === groupAnchorRef.current);
      const endIdx = groups.findIndex((g) => g.key === groupKey);
      if (startIdx >= 0 && endIdx >= 0) {
        const lo = Math.min(startIdx, endIdx);
        const hi = Math.max(startIdx, endIdx);
        const rangeIds = groups.slice(lo, hi + 1).flatMap((g) => g.items.map((x) => x.id));
        window.getSelection()?.removeAllRanges();
        setSel((prev) => {
          const targetIds = items.map((x) => x.id);
          const targetAllSel = targetIds.length > 0 && targetIds.every((x) => prev.includes(x));
          if (!targetAllSel) {
            const next = new Set(prev);
            for (const rid of rangeIds) next.add(rid);
            return Array.from(next);
          }
          const rm = new Set(rangeIds);
          return prev.filter((x) => !rm.has(x));
        });
        groupAnchorRef.current = groupKey;
        return;
      }
    }
    groupAnchorRef.current = groupKey;
    const ids = items.map((x) => x.id);
    const allSelected = ids.length > 0 && ids.every((id) => sel.includes(id));
    setSel((s) => (allSelected ? s.filter((id) => !ids.includes(id)) : Array.from(new Set([...s, ...ids]))));
  };

  const visibleIds = useMemo(() => new Set(rows.map((u) => u.id)), [rows]);
  const hiddenSelCount = useMemo(() => sel.filter((id) => !visibleIds.has(id)).length, [sel, visibleIds]);
  const toggleExpand = (key: string) => setExpanded((e) => ({ ...e, [key]: !e[key] }));
  const canRiwayat = !isKasir && (can("stok_masuk") || can("ambil_barang"));
  const canAturMin = !isKasir && (can("stok_masuk") || can("master_data"));
  const menipisSummaryQ = useQuery({
    queryKey: ["stok", "menipis", cabangId],
    queryFn: () => apiGet<MenipisResp>(`/stok/menipis${qs({ cabang_id: cabangId, semua: true })}`),
    enabled: !!cabangId && !isKasir,
  });
  const menipisCount = (menipisSummaryQ.data?.summary.habis ?? 0) + (menipisSummaryQ.data?.summary.menipis ?? 0);
  const groupColSpan = (can("cetak_label") ? 1 : 0) + 7 + (canHpp ? 1 : 0);
  const flatColSpan = (can("cetak_label") ? 1 : 0) + 7 + (canHpp ? 1 : 0) + (isTerjual ? 4 : 0);
  const jenisBadgeCls = (jenis?: string | null) => {
    switch (jenis) {
      case "Bakul":
        return "border-amber-300 bg-amber-50 text-amber-800";
      case "Instansi":
        return "border-sky-300 bg-sky-50 text-sky-800";
      case "Pelanggan":
        return "border-emerald-300 bg-emerald-50 text-emerald-800";
      default:
        return "border-slate-300 bg-slate-50 text-slate-700";
    }
  };
  const renderPembeli = (nama?: string | null, jenis?: string | null) =>
    nama ? (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="text-xs">{nama}</span>
        {jenis && (
          <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium leading-none ${jenisBadgeCls(jenis)}`}>
            {jenis}
          </span>
        )}
      </span>
    ) : (
      <span className="text-xs text-muted-foreground">-</span>
    );
  const renderNotaLink = (u: StokUnit) =>
    u.no_nota && u.penjualan_id ? (
      <Link
        to={`/penjualan?nota=${encodeURIComponent(u.no_nota)}&open=${encodeURIComponent(u.penjualan_id)}`}
        onClick={(e) => e.stopPropagation()}
        className="font-mono text-xs text-primary underline underline-offset-2 hover:opacity-80"
        data-testid={`stok-nota-${u.no_stok}`}
      >
        {u.no_nota}
      </Link>
    ) : (
      <span className="text-xs text-muted-foreground">-</span>
    );

  return (
    <div>
      <PageHeader title="Manajemen Stok" desc={isKasir ? "Menampilkan stok Ready di Toko cabang Anda" : "Unit barcode, Qty roll/pcs, dan buku mutasi"}>
        {can("stok_masuk") && <Button onClick={() => setMasuk(true)} data-testid="stok-masuk-open"><PackagePlus className="size-4" /> Stok Masuk</Button>}
      </PageHeader>
      <StokMasukDialog open={masuk} onOpenChange={setMasuk} />
      <Tabs defaultValue="unit">
        <TabsList className="mb-4 flex-wrap">
          <TabsTrigger value="unit" data-testid="tab-stok-unit">Mode Unit</TabsTrigger>
          <TabsTrigger value="qty" data-testid="tab-stok-qty">Mode Qty</TabsTrigger>
          <TabsTrigger value="lain" data-testid="tab-stok-lain">Cek Stok Cabang Lain</TabsTrigger>
          {!isKasir && (
            <TabsTrigger value="menipis" data-testid="tab-stok-menipis" className="gap-1.5">
              <AlertTriangle className="size-3.5" /> Stok Menipis
              {menipisCount > 0 && (
                <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">{menipisCount}</span>
              )}
            </TabsTrigger>
          )}
          {can("stok_masuk") && <TabsTrigger value="ledger" data-testid="tab-stok-ledger">Buku Mutasi</TabsTrigger>}
        </TabsList>

        <TabsContent value="unit" className={sel.length > 0 && can("cetak_label") ? "pb-16" : undefined}>
          <div className={STICKY_BAR_CLS}>
            <form className="relative" onSubmit={(e) => { e.preventDefault(); setTerm(q); resetAnchors(); }}>
              <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="No. stok / seri / merk / NS" className="w-56 pl-8" data-testid="stok-search" />
            </form>
            <Select value={katFilter || "__all__"} onValueChange={(v: string) => { setKatFilter(v === "__all__" ? "" : v); resetAnchors(); }}>
              <SelectTrigger className="w-44"><SelectValue>{(v) => (v === "__all__" ? "Semua kategori" : `${v} · ${kategori.find((k) => k.kode === v)?.nama ?? ""}`)}</SelectValue></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Semua kategori</SelectItem>
                {kategori.map((k) => <SelectItem key={k.id} value={k.kode}>{k.kode} · {k.nama}</SelectItem>)}
              </SelectContent>
            </Select>
            {!isKasir && <>
              <Select value={status} onValueChange={(v: string) => { setStatus(v); resetSel(); setPindah(""); }}>
                <SelectTrigger className="w-52" data-testid="stok-filter-status"><SelectValue>{(v) => (v === "aktif" ? "Semua (belum terjual)" : (v as string))}</SelectValue></SelectTrigger>
                <SelectContent>{STATUS.map((s) => <SelectItem key={s} value={s}>{s === "aktif" ? "Semua (belum terjual)" : s}</SelectItem>)}</SelectContent>
              </Select>
              <div className="flex gap-1">
                {["", "Toko", "Gudang"].map((j) => <Button key={j} size="sm" variant={jenisLok === j ? "default" : "outline"} onClick={() => { setJenisLok(j); resetAnchors(); }} data-testid={`stok-filter-lokasi-${j || "semua"}`}>{j || "Semua lokasi"}</Button>)}
              </div>
            </>}
            <div className="flex rounded-md border p-0.5">
              <Button type="button" size="xs" variant={viewMode === "grouped" ? "default" : "ghost"} onClick={() => { setViewMode("grouped"); resetAnchors(); }}>Per Tipe ({groups.length})</Button>
              <Button type="button" size="xs" variant={viewMode === "flat" ? "default" : "ghost"} onClick={() => { setViewMode("flat"); resetAnchors(); }}>Semua Unit ({rows.length})</Button>
            </div>
          </div>

          {can("cetak_label") && (
            <div className="mb-2 text-[11px] text-muted-foreground">
              Tip: Klik 1 checkbox, lalu tahan <kbd className="rounded border bg-muted px-1 py-0.5 font-mono text-[10px] font-semibold text-foreground">Shift</kbd> + Klik baris / checkbox lain untuk pilih atau batal pilih berurutan.
            </div>
          )}

          {viewMode === "grouped" ? (
            <div className="overflow-hidden rounded-lg border bg-card">
              <Table containerClassName={STICKY_TABLE_CLS}>
                <TableHeader className={STICKY_HEAD_CLS}><TableRow>
                  <TableHead className="w-8" />
                  {can("cetak_label") && <TableHead className="w-8" />}
                  <SortHead label="Kategori" active={groupSort?.key === "kat"} dir={groupSort?.dir} onClick={() => toggleGroupSort("kat")} />
                  <SortHead label="Tipe / Model Barang" active={groupSort?.key === "nama"} dir={groupSort?.dir} onClick={() => toggleGroupSort("nama")} />
                  <SortHead label="Toko" align="right" active={groupSort?.key === "toko"} dir={groupSort?.dir} onClick={() => toggleGroupSort("toko")} />
                  <SortHead label="Gudang" align="right" active={groupSort?.key === "gudang"} dir={groupSort?.dir} onClick={() => toggleGroupSort("gudang")} />
                  <SortHead label="Total" align="right" active={groupSort?.key === "total"} dir={groupSort?.dir} onClick={() => toggleGroupSort("total")} />
                  <SortHead label="Kode Modal" active={groupSort?.key === "kode_modal"} dir={groupSort?.dir} onClick={() => toggleGroupSort("kode_modal")} />
                  {canHpp && <SortHead label="HPP" align="right" active={groupSort?.key === "hpp"} dir={groupSort?.dir} onClick={() => toggleGroupSort("hpp")} />}
                </TableRow></TableHeader>
                <TableBody data-testid="stok-unit-grouped-table">
                  {units.isLoading && <TableRow><TableCell colSpan={groupColSpan} className="text-muted-foreground">Memuat…</TableCell></TableRow>}
                  {units.isError && <TableRow><TableCell colSpan={groupColSpan} className="text-destructive">{errMsg(units.error)}</TableCell></TableRow>}
                  {!units.isLoading && !groups.length && <TableRow><TableCell colSpan={groupColSpan} className="text-muted-foreground">Belum ada stok unit.</TableCell></TableRow>}
                  {groups.map((g) => {
                    const isOpen = !!expanded[g.key];
                    const selectedInGroup = g.items.filter((it) => sel.includes(it.id)).length;
                    const allSel = g.items.length > 0 && selectedInGroup === g.items.length;
                    const someSel = selectedInGroup > 0 && !allSel;
                    const rowTone = allSel ? "bg-primary/5 hover:bg-primary/10" : someSel ? "bg-amber-50/50 hover:bg-amber-50/80" : "hover:bg-muted/40";
                    return (
                      <Fragment key={g.key}>
                        <TableRow
                          className={`cursor-pointer transition-colors ${rowTone}`}
                          onMouseDown={(e) => {
                            if (!can("cetak_label")) return;
                            groupShiftRef.current = e.shiftKey;
                            if (e.shiftKey) e.preventDefault();
                          }}
                          onClick={(e) => {
                            if (can("cetak_label") && e.shiftKey) {
                              toggleGroupSelect(g.key, g.items, true);
                            } else {
                              toggleExpand(g.key);
                            }
                          }}
                        >
                          <TableCell className="pr-0">{isOpen ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}</TableCell>
                          {can("cetak_label") && <TableCell onClick={(e) => e.stopPropagation()}><Checkbox checked={allSel} onCheckedChange={() => toggleGroupSelect(g.key, g.items, groupShiftRef.current)} /></TableCell>}
                          <TableCell className="font-mono text-xs">{g.katKode}</TableCell>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                              <span>{g.namaBarang}</span>
                              {someSel && (
                                <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium leading-none text-amber-800">
                                  {selectedInGroup}/{g.items.length} dipilih
                                </span>
                              )}
                            </div>
                            {g.spek && <div className="text-xs text-muted-foreground">{g.spek}</div>}
                          </TableCell>
                          <TableCell className="tnum text-right font-medium">{g.tokoCount}</TableCell>
                          <TableCell className="tnum text-right">
                            <div className="font-medium">{g.gudangCount}</div>
                            {g.gudangRincian && <div className="text-[11px] text-muted-foreground">{g.gudangRincian}</div>}
                          </TableCell>
                          <TableCell className="tnum text-right font-semibold">{g.items.length} unit</TableCell>
                          <TableCell className="font-mono text-xs">{g.kodeModals.join(", ") || "-"}</TableCell>
                          {canHpp && (
                            <TableCell className="tnum text-right text-sm">
                              {g.minHpp === Infinity ? "-" : g.minHpp === g.maxHpp ? rupiah(g.minHpp) : `${rupiah(g.minHpp)} – ${rupiah(g.maxHpp)}`}
                            </TableCell>
                          )}
                        </TableRow>
                        {isOpen && (
                          <TableRow className="bg-muted/20 hover:bg-muted/20">
                            <TableCell colSpan={groupColSpan} className="p-2 pl-8">
                              <div className="overflow-hidden rounded-md border bg-background">
                                <Table containerClassName="max-h-[55vh] overflow-y-auto">
                                  <TableHeader className="sticky top-0 z-10 bg-background shadow-[inset_0_-1px_0_0_var(--border)] [&_th]:h-8 [&_th]:bg-background [&_th]:text-xs"><TableRow>
                                    {can("cetak_label") && <TableHead className="w-8" />}
                                    <SortHead label="No. Stok" active={unitSort?.key === "no_stok"} dir={unitSort?.dir} onClick={() => toggleUnitSort("no_stok")} />
                                    <SortHead label="Warna" active={unitSort?.key === "warna"} dir={unitSort?.dir} onClick={() => toggleUnitSort("warna")} />
                                    <SortHead label="Lokasi" active={unitSort?.key === "lokasi"} dir={unitSort?.dir} onClick={() => toggleUnitSort("lokasi")} />
                                    <SortHead label="Status" active={unitSort?.key === "status"} dir={unitSort?.dir} onClick={() => toggleUnitSort("status")} />
                                    <SortHead label="Label" active={unitSort?.key === "label"} dir={unitSort?.dir} onClick={() => toggleUnitSort("label")} />
                                    <SortHead label="Kode Modal" active={unitSort?.key === "kode_modal"} dir={unitSort?.dir} onClick={() => toggleUnitSort("kode_modal")} />
                                    {canHpp && <SortHead label="HPP" align="right" active={unitSort?.key === "hpp"} dir={unitSort?.dir} onClick={() => toggleUnitSort("hpp")} />}
                                    <SortHead label="Masuk" active={unitSort?.key === "masuk"} dir={unitSort?.dir} onClick={() => toggleUnitSort("masuk")} />
                                    {isTerjual && <SortHead label="Harga Laku" align="right" active={unitSort?.key === "harga_laku"} dir={unitSort?.dir} onClick={() => toggleUnitSort("harga_laku")} />}
                                    {isTerjual && <SortHead label="Pembeli" active={unitSort?.key === "bakul"} dir={unitSort?.dir} onClick={() => toggleUnitSort("bakul")} />}
                                    {isTerjual && <SortHead label="No. Nota" active={unitSort?.key === "no_nota"} dir={unitSort?.dir} onClick={() => toggleUnitSort("no_nota")} />}
                                    {isTerjual && <SortHead label="Tgl Jual" active={unitSort?.key === "tgl_jual"} dir={unitSort?.dir} onClick={() => toggleUnitSort("tgl_jual")} />}
                                  </TableRow></TableHeader>
                                  <TableBody>
                                    {g.items.map((u) => (
                                      <TableRow
                                        key={u.id}
                                        className={sel.includes(u.id) ? "bg-primary/5 hover:bg-primary/10" : undefined}
                                        onMouseDown={(e) => {
                                          if (!can("cetak_label")) return;
                                          subShiftRef.current = e.shiftKey;
                                          if (e.shiftKey) e.preventDefault();
                                        }}
                                        onClick={(e) => {
                                          if (!can("cetak_label") || !e.shiftKey) return;
                                          if ((e.target as HTMLElement).closest("a,button")) return;
                                          toggleSubUnit(g.key, g.items, u.id, true);
                                        }}
                                        data-testid={`stok-row-${u.no_stok}`}
                                      >
                                        {can("cetak_label") && <TableCell onClick={(e) => e.stopPropagation()}><Checkbox checked={sel.includes(u.id)} onCheckedChange={() => toggleSubUnit(g.key, g.items, u.id, subShiftRef.current)} data-testid={`stok-select-${u.no_stok}`} /></TableCell>}
                                        <TableCell><div className="flex items-center gap-1.5 whitespace-nowrap"><span className="font-mono text-xs">{u.no_stok}</span>{canRiwayat && (<button type="button" onClick={() => setRiwayatUnit({ id: u.id, no_stok: u.no_stok, nama: `${u.merk_nama ?? ""} ${u.seri_barang}`.trim(), lokasi: u.lokasi.nama_lokasi, status: u.status_stok })} title="Lihat riwayat pergerakan unit" className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" data-testid={`stok-history-${u.no_stok}`}><History className="size-3.5" /></button>)}</div></TableCell>
                                        <TableCell className="text-xs">{u.warna || "-"}</TableCell>
                                        <TableCell className="text-xs">{u.lokasi.nama_lokasi}</TableCell>
                                        <TableCell><div className="flex flex-wrap items-center gap-1"><Pill>{u.status_stok}</Pill>{u.kunci_dokumen && <Pill>{u.kunci_dokumen}</Pill>}{u.is_display && <Pill tone="Dialokasikan">DISPLAY</Pill>}</div></TableCell>
                                        <TableCell className="text-xs text-muted-foreground">{u.status_cetak}</TableCell>
                                        <TableCell className="font-mono text-xs">{u.kode_modal_unit}</TableCell>
                                        {canHpp && <TableCell className="tnum text-right text-xs">{rupiah(u.hpp_beli)}</TableCell>}
                                        <TableCell className="tnum text-xs text-muted-foreground">{tglWIB(u.tgl_masuk)}</TableCell>
                                        {isTerjual && <TableCell className="tnum text-right text-xs font-medium">{u.harga_laku != null ? rupiah(u.harga_laku) : "-"}</TableCell>}
                                        {isTerjual && <TableCell className="text-xs">{renderPembeli(u.bakul_nama, u.pembeli_jenis)}</TableCell>}
                                        {isTerjual && <TableCell>{renderNotaLink(u)}</TableCell>}
                                        {isTerjual && <TableCell className="tnum text-xs text-muted-foreground">{u.tgl_jual ? tglWIB(u.tgl_jual) : "-"}</TableCell>}
                                      </TableRow>
                                    ))}
                                  </TableBody>
                                </Table>
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border bg-card">
              <Table containerClassName={STICKY_TABLE_CLS}>
                <TableHeader className={STICKY_HEAD_CLS}><TableRow>
                  {can("cetak_label") && <TableHead className="w-8" />}
                  <SortHead label="No. Stok" active={unitSort?.key === "no_stok"} dir={unitSort?.dir} onClick={() => toggleUnitSort("no_stok")} />
                  <SortHead label="Barang" active={unitSort?.key === "barang"} dir={unitSort?.dir} onClick={() => toggleUnitSort("barang")} />
                  <SortHead label="Lokasi" active={unitSort?.key === "lokasi"} dir={unitSort?.dir} onClick={() => toggleUnitSort("lokasi")} />
                  <SortHead label="Status" active={unitSort?.key === "status"} dir={unitSort?.dir} onClick={() => toggleUnitSort("status")} />
                  <SortHead label="Label" active={unitSort?.key === "label"} dir={unitSort?.dir} onClick={() => toggleUnitSort("label")} />
                  <SortHead label="Kode Modal" active={unitSort?.key === "kode_modal"} dir={unitSort?.dir} onClick={() => toggleUnitSort("kode_modal")} />
                  {canHpp && <SortHead label="HPP" align="right" active={unitSort?.key === "hpp"} dir={unitSort?.dir} onClick={() => toggleUnitSort("hpp")} />}
                  <SortHead label="Masuk" active={unitSort?.key === "masuk"} dir={unitSort?.dir} onClick={() => toggleUnitSort("masuk")} />
                  {isTerjual && <SortHead label="Harga Laku" align="right" active={unitSort?.key === "harga_laku"} dir={unitSort?.dir} onClick={() => toggleUnitSort("harga_laku")} />}
                  {isTerjual && <SortHead label="Pembeli" active={unitSort?.key === "bakul"} dir={unitSort?.dir} onClick={() => toggleUnitSort("bakul")} />}
                  {isTerjual && <SortHead label="No. Nota" active={unitSort?.key === "no_nota"} dir={unitSort?.dir} onClick={() => toggleUnitSort("no_nota")} />}
                  {isTerjual && <SortHead label="Tgl Jual" active={unitSort?.key === "tgl_jual"} dir={unitSort?.dir} onClick={() => toggleUnitSort("tgl_jual")} />}
                </TableRow></TableHeader>
                <TableBody data-testid="stok-unit-table">
                  {units.isLoading && <TableRow><TableCell colSpan={flatColSpan} className="text-muted-foreground">Memuat…</TableCell></TableRow>}
                  {units.isError && <TableRow><TableCell colSpan={flatColSpan} className="text-destructive">{errMsg(units.error)}</TableCell></TableRow>}
                  {!units.isLoading && !rows.length && <TableRow><TableCell colSpan={flatColSpan} className="text-muted-foreground">Belum ada stok unit.</TableCell></TableRow>}
                  {rows.map((u) => (
                    <TableRow
                      key={u.id}
                      className={sel.includes(u.id) ? "bg-primary/5 hover:bg-primary/10" : undefined}
                      onMouseDown={(e) => {
                        if (!can("cetak_label")) return;
                        flatShiftRef.current = e.shiftKey;
                        if (e.shiftKey) e.preventDefault();
                      }}
                      onClick={(e) => {
                        if (!can("cetak_label") || !e.shiftKey) return;
                        if ((e.target as HTMLElement).closest("a,button")) return;
                        toggleFlat(u.id, true);
                      }}
                      data-testid={`stok-row-${u.no_stok}`}
                    >
                      {can("cetak_label") && <TableCell onClick={(e) => e.stopPropagation()}><Checkbox checked={sel.includes(u.id)} onCheckedChange={() => toggleFlat(u.id, flatShiftRef.current)} data-testid={`stok-select-${u.no_stok}`} /></TableCell>}
                      <TableCell><div className="flex items-center gap-1.5 whitespace-nowrap"><span className="font-mono text-xs">{u.no_stok}</span>{canRiwayat && (<button type="button" onClick={() => setRiwayatUnit({ id: u.id, no_stok: u.no_stok, nama: `${u.merk_nama ?? ""} ${u.seri_barang}`.trim(), lokasi: u.lokasi.nama_lokasi, status: u.status_stok })} title="Lihat riwayat pergerakan unit" className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" data-testid={`stok-history-${u.no_stok}`}><History className="size-3.5" /></button>)}</div></TableCell>
                      <TableCell><div className="text-sm font-medium">{u.merk_nama} {u.seri_barang} {u.warna}</div><div className="text-xs text-muted-foreground">{u.keterangan_spek}</div></TableCell>
                      <TableCell className="text-sm">{u.lokasi.nama_lokasi}</TableCell>
                      <TableCell><div className="flex flex-col items-start gap-1"><Pill>{u.status_stok}</Pill>{u.kunci_dokumen && <Pill>{u.kunci_dokumen}</Pill>}{u.is_display && <Pill tone="Dialokasikan">DISPLAY</Pill>}</div></TableCell>
                      <TableCell className="text-xs text-muted-foreground">{u.status_cetak}</TableCell>
                      <TableCell className="font-mono text-xs">{u.kode_modal_unit}</TableCell>
                      {canHpp && <TableCell className="tnum text-right text-sm">{rupiah(u.hpp_beli)}</TableCell>}
                      <TableCell className="tnum text-xs text-muted-foreground">{tglWIB(u.tgl_masuk)}</TableCell>
                      {isTerjual && <TableCell className="tnum text-right text-xs font-medium">{u.harga_laku != null ? rupiah(u.harga_laku) : "-"}</TableCell>}
                      {isTerjual && <TableCell className="text-xs">{renderPembeli(u.bakul_nama, u.pembeli_jenis)}</TableCell>}
                      {isTerjual && <TableCell>{renderNotaLink(u)}</TableCell>}
                      {isTerjual && <TableCell className="tnum text-xs text-muted-foreground">{u.tgl_jual ? tglWIB(u.tgl_jual) : "-"}</TableCell>}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {sel.length > 0 && can("cetak_label") && (
            <div
              className="fixed inset-x-0 bottom-14 z-20 border-t border-primary/25 bg-background shadow-[0_-4px_16px_-2px_rgba(0,0,0,0.08)] lg:bottom-0 lg:left-56"
              data-testid="stok-bulk-bar"
            >
              <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-2 px-4 py-2.5 md:px-6">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold text-foreground">{sel.length} dipilih</span>
                {hiddenSelCount > 0 && (
                  <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                    {hiddenSelCount} di luar filter
                  </span>
                )}
                <button
                  type="button"
                  onClick={resetSel}
                  className="inline-flex items-center gap-0.5 text-xs font-medium text-rose-700 hover:underline"
                  data-testid="stok-clear-selection"
                >
                  <X className="size-3.5" /> Kosongkan
                </button>
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={() => { openPrint(`/cetak/label?ids=${sel.join(",")}`); resetSel(); }} data-testid="stok-print-labels"><Printer className="size-4" /> Cetak Label</Button>
                {!isTerjual && <>
                  <Select value={pindah} onValueChange={(v: string) => setPindah(v)}>
                    <SelectTrigger size="sm" className="w-44" data-testid="stok-move-target"><SelectValue>{(v) => gudang.find((g) => g.id === v)?.nama_lokasi ?? "Pindah ke gudang…"}</SelectValue></SelectTrigger>
                    <SelectContent>{gudang.map((g) => <SelectItem key={g.id} value={g.id}>{g.nama_lokasi}</SelectItem>)}</SelectContent>
                  </Select>
                  <Button size="sm" variant="outline" disabled={!pindah || pindahM.isPending} onClick={() => pindahM.mutate()} data-testid="stok-move-submit"><Shuffle className="size-4" /> Pindah</Button>
                </>}
              </div>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="qty">
          <div className="overflow-hidden rounded-lg border bg-card">
            <Table containerClassName={STICKY_TABLE_CLS}>
              <TableHeader className={STICKY_HEAD_CLS}><TableRow><TableHead>Barang</TableHead><TableHead>Lokasi</TableHead><TableHead className="text-right">Tersedia</TableHead><TableHead className="text-right">Dialokasikan</TableHead><TableHead className="text-right">Bisa Digunakan</TableHead>{canHpp && <TableHead className="text-right">HPP PL</TableHead>}<TableHead /></TableRow></TableHeader>
              <TableBody data-testid="stok-qty-table">
                {!qtys.data?.length && <TableRow><TableCell colSpan={7} className="text-muted-foreground">{qtys.isError ? errMsg(qtys.error) : "Belum ada stok Qty."}</TableCell></TableRow>}
                {qtys.data?.map((r) => (
                  <TableRow key={r.id} data-testid={`stok-qty-row-${r.id}`}>
                    <TableCell><div className="text-sm font-medium">{r.tipe?.merk?.nama_merk} {r.tipe?.seri_barang}</div><div className="text-xs text-muted-foreground">{r.satuan}</div></TableCell>
                    <TableCell className="text-sm">{r.lokasi.nama_lokasi}</TableCell>
                    <TableCell className="tnum text-right">{r.qty_tersedia}</TableCell>
                    <TableCell className="tnum text-right">{r.qty_dialokasikan}</TableCell>
                    <TableCell className="tnum text-right font-semibold">{r.qty_bisa}</TableCell>
                    {canHpp && <TableCell className="tnum text-right text-sm">{rupiah(r.tipe?.hpp_pl_terbaru)}</TableCell>}
                    <TableCell className="text-right">{can("stok_masuk") && r.satuan.toLowerCase() === "roll" && <Button size="xs" variant="outline" disabled={r.qty_bisa < 1 || segel.isPending} onClick={() => segel.mutate(r.id)} data-testid={`stok-buka-segel-${r.id}`}><Scissors className="size-3.5" /> Buka Segel 1 Roll</Button>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="lain">
          <form className={STICKY_BAR_CLS} onSubmit={(e) => { e.preventDefault(); setLainQ((e.currentTarget.elements.namedItem("lq") as HTMLInputElement).value); }}>
            <Input name="lq" placeholder="Cari seri / merk" className="w-64" data-testid="stok-lain-search" /><Button type="submit" variant="outline">Cari</Button>
            <span className="self-center text-xs text-muted-foreground">Mode lihat saja · tanpa HPP</span>
          </form>
          <div className="overflow-hidden rounded-lg border bg-card">
            <Table containerClassName={STICKY_TABLE_CLS}>
              <TableHeader className={STICKY_HEAD_CLS}><TableRow><TableHead>Cabang</TableHead><TableHead>Barang</TableHead><TableHead className="text-right">Ready di Toko</TableHead><TableHead className="text-right">Di Gudang</TableHead></TableRow></TableHeader>
              <TableBody data-testid="stok-lain-table">
                {!lain.data?.length && <TableRow><TableCell colSpan={4} className="text-muted-foreground">Tidak ada data.</TableCell></TableRow>}
                {lain.data?.map((r, i) => (
                  <TableRow key={i}><TableCell>{r.cabang}</TableCell><TableCell><div className="text-sm font-medium">{r.merk} {r.seri}</div><div className="text-xs text-muted-foreground">{r.spek}</div></TableCell><TableCell className="tnum text-right">{r.toko}</TableCell><TableCell className="tnum text-right">{r.gudang}</TableCell></TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="ledger">
          <div className={STICKY_BAR_CLS}>
            <form
              className="relative"
              onSubmit={(e) => {
                e.preventDefault();
                resetLedgerExtra();
                setLedgerTerm(ledgerQ.trim());
              }}
            >
              <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={ledgerQ}
                onChange={(e) => setLedgerQ(e.target.value)}
                placeholder="No. stok / nota / alasan (mis. 002-fbp)"
                className="w-64 pl-8"
                data-testid="ledger-search"
              />
            </form>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                resetLedgerExtra();
                setLedgerTerm(ledgerQ.trim());
              }}
            >
              Cari
            </Button>
            <Select
              value={ledgerJenis || "__all__"}
              onValueChange={(v: string) => {
                resetLedgerExtra();
                setLedgerJenis(v === "__all__" ? "" : v);
              }}
            >
              <SelectTrigger className="w-40" data-testid="ledger-filter-jenis">
                <SelectValue>
                  {(v) => LEDGER_JENIS_OPTS.find((o) => o.value === (v === "__all__" ? "" : v))?.label ?? "Semua jenis"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {LEDGER_JENIS_OPTS.map((o) => (
                  <SelectItem key={o.value || "__all__"} value={o.value || "__all__"}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              type="date"
              value={ledgerDari}
              onChange={(e) => { resetLedgerExtra(); setLedgerDari(e.target.value); }}
              className="h-9 w-36 text-xs"
              aria-label="Dari tanggal"
              data-testid="ledger-filter-dari"
            />
            <span className="text-xs text-muted-foreground">s/d</span>
            <Input
              type="date"
              value={ledgerSampai}
              onChange={(e) => { resetLedgerExtra(); setLedgerSampai(e.target.value); }}
              className="h-9 w-36 text-xs"
              aria-label="Sampai tanggal"
              data-testid="ledger-filter-sampai"
            />
            {(ledgerTerm || ledgerJenis || ledgerDari || ledgerSampai) && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setLedgerQ("");
                  setLedgerTerm("");
                  setLedgerJenis("");
                  setLedgerDari("");
                  setLedgerSampai("");
                  resetLedgerExtra();
                }}
              >
                Reset
              </Button>
            )}
            <div className="ml-auto flex rounded-md border p-0.5">
              <Button
                type="button"
                size="xs"
                variant={ledgerMode === "ringkas" ? "default" : "ghost"}
                onClick={() => setLedgerMode("ringkas")}
                data-testid="ledger-mode-ringkas"
              >
                Ringkas
              </Button>
              <Button
                type="button"
                size="xs"
                variant={ledgerMode === "detail" ? "default" : "ghost"}
                onClick={() => setLedgerMode("detail")}
                data-testid="ledger-mode-detail"
              >
                Detail (+/-)
              </Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border bg-card">
            {ledgerMode === "ringkas" ? (
              <Table containerClassName={STICKY_TABLE_CLS}>
                <TableHeader className={STICKY_HEAD_CLS}>
                  <TableRow>
                    <TableHead className="w-8" />
                    <TableHead>Waktu</TableHead>
                    <TableHead>Jenis</TableHead>
                    <TableHead>Barang</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead>Lokasi / Arah</TableHead>
                    <TableHead>Dokumen / Alasan</TableHead>
                    <TableHead>Oleh</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody data-testid="stok-ledger-table">
                  {ledger.isLoading && (
                    <TableRow><TableCell colSpan={8} className="text-muted-foreground">Memuat riwayat?</TableCell></TableRow>
                  )}
                  {ledger.isError && (
                    <TableRow><TableCell colSpan={8} className="text-destructive">{errMsg(ledger.error)}</TableCell></TableRow>
                  )}
                  {!ledger.isLoading && !ledgerGroups.length && (
                    <TableRow><TableCell colSpan={8} className="text-muted-foreground">Belum ada catatan mutasi yang cocok.</TableCell></TableRow>
                  )}
                  {ledgerGroups.map((g) => {
                    const isOpen = !!ledgerOpen[g.key];
                    const canExpand = g.items.some((it) => !!it.no_stok);
                    const qtyText = g.isTransfer
                      ? `${g.qtyTotal}${g.hasUnit ? " unit" : ""}`
                      : `${g.qtyTotal > 0 ? "+" : ""}${g.qtyTotal}`;
                    const qtyClass = g.isTransfer
                      ? "font-medium text-foreground"
                      : g.qtyTotal < 0
                        ? "text-destructive"
                        : "text-primary";
                    return (
                      <Fragment key={g.key}>
                        <TableRow
                          className={canExpand ? "cursor-pointer hover:bg-muted/40" : ""}
                          onClick={() => canExpand && setLedgerOpen((prev) => ({ ...prev, [g.key]: !prev[g.key] }))}
                        >
                          <TableCell className="pr-0">
                            {canExpand ? (isOpen ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />) : null}
                          </TableCell>
                          <TableCell className="tnum whitespace-nowrap text-xs">{tglWIB(g.waktu, true)}</TableCell>
                          <TableCell className="whitespace-nowrap text-xs font-medium">{g.jenisLabel}</TableCell>
                          <TableCell className="text-xs">{g.tipeNama}</TableCell>
                          <TableCell className={`tnum whitespace-nowrap text-right text-xs ${qtyClass}`}>{qtyText}</TableCell>
                          <TableCell className="whitespace-nowrap text-xs">{g.lokasiLabel}</TableCell>
                          <TableCell className="text-xs">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {g.refDokumen && <span className="font-mono">{g.refDokumen}</span>}
                              {g.keterangan && <span className="text-muted-foreground">{g.keterangan}</span>}
                              {g.pinOwner && (
                                <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium leading-none text-amber-800">
                                  PIN Owner
                                </span>
                              )}
                              {!g.refDokumen && !g.keterangan && !g.pinOwner && <span className="text-muted-foreground">-</span>}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{g.userNama || "-"}</TableCell>
                        </TableRow>
                        {isOpen && (
                          <TableRow className="bg-muted/20 hover:bg-muted/20">
                            <TableCell colSpan={8} className="py-2 pl-10">
                              <div className="mb-1 text-[11px] font-medium text-muted-foreground">Rincian {g.items.filter((x) => x.no_stok).length} nomor stok:</div>
                              <div className="flex flex-wrap gap-1.5">
                                {g.items.map((it) => (
                                  <span
                                    key={it.id}
                                    className="rounded border bg-background px-2 py-0.5 font-mono text-[11px]"
                                  >
                                    {it.no_stok || `${it.qty_delta > 0 ? "+" : ""}${it.qty_delta}`}
                                  </span>
                                ))}
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            ) : (
              <Table containerClassName={STICKY_TABLE_CLS}>
                <TableHeader className={STICKY_HEAD_CLS}>
                  <TableRow>
                    <TableHead>Waktu</TableHead>
                    <TableHead>Jenis</TableHead>
                    <TableHead>No. Stok</TableHead>
                    <TableHead>Lokasi</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead>Dokumen</TableHead>
                    <TableHead>Keterangan</TableHead>
                    <TableHead>Oleh</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody data-testid="stok-ledger-table-detail">
                  {ledgerCombined.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="tnum whitespace-nowrap text-xs">{tglWIB(r.waktu, true)}</TableCell>
                      <TableCell className="text-xs font-medium">{r.jenis}</TableCell>
                      <TableCell className="font-mono text-xs">{r.no_stok ?? "-"}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs">{r.lokasi_nama ?? "-"}</TableCell>
                      <TableCell className={`tnum text-right text-xs ${r.qty_delta < 0 ? "text-destructive" : "text-primary"}`}>{r.qty_delta > 0 ? "+" : ""}{r.qty_delta}</TableCell>
                      <TableCell className="font-mono text-xs">{r.ref_dokumen ?? "-"}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{r.keterangan}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{r.user_nama || "-"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>Menampilkan {ledgerCombined.length} catatan mutasi mentah{ledgerMode === "ringkas" ? ` (${ledgerGroups.length} baris ringkas)` : ""}.</span>
            {ledgerHasMore && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={ledgerLoadingMore}
                onClick={loadMoreLedger}
                data-testid="ledger-load-more"
              >
                {ledgerLoadingMore ? "Memuat?" : "Muat lebih lama"}
              </Button>
            )}
          </div>
        </TabsContent>
        {!isKasir && (
          <TabsContent value="menipis">
            <StokMenipisTab cabangId={cabangId} canEdit={canAturMin} />
          </TabsContent>
        )}
      </Tabs>

      <Dialog open={!!riwayatUnit} onOpenChange={(o) => !o && setRiwayatUnit(null)}>
        <DialogContent className="sm:max-w-2xl" data-testid="unit-history-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="size-4 text-primary" /> Riwayat Unit
            </DialogTitle>
            {riwayatUnit && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs text-muted-foreground">
                <span className="font-mono font-semibold text-foreground">{riwayatUnit.no_stok}</span>
                <span>? {riwayatUnit.nama}</span>
                <Pill>{riwayatUnit.lokasi}</Pill>
                <Pill>{riwayatUnit.status}</Pill>
              </div>
            )}
          </DialogHeader>
          <div className="max-h-[60vh] divide-y overflow-y-auto rounded-md border">
            {riwayatQ.isLoading && <div className="p-4 text-sm text-muted-foreground">Memuat riwayat?</div>}
            {riwayatQ.isError && <div className="p-4 text-sm text-destructive">{errMsg(riwayatQ.error)}</div>}
            {!riwayatQ.isLoading && !riwayatGroups.length && (
              <div className="p-4 text-sm text-muted-foreground">Belum ada catatan mutasi untuk unit ini.</div>
            )}
            {riwayatGroups.map((g) => (
              <div key={g.key} className="space-y-1 px-3 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold">{g.jenisLabel}</span>
                    <span className="text-muted-foreground">{g.lokasiLabel}</span>
                    {g.pinOwner && (
                      <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium leading-none text-amber-800">
                        PIN Owner
                      </span>
                    )}
                  </div>
                  <span className="tnum text-muted-foreground">{tglWIB(g.waktu, true)}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {g.refDokumen && <span className="font-mono text-foreground">{g.refDokumen}</span>}
                    {g.keterangan && <span>{g.keterangan}</span>}
                  </div>
                  <span>Oleh: {g.userNama || "-"}</span>
                </div>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRiwayatUnit(null)}>Tutup</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
