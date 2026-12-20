import { Fragment, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, PackagePlus, Printer, Scissors, Search, Shuffle } from "lucide-react";
import { apiGet, apiPost, errMsg, qs } from "@/lib/api";
import { useCabang } from "@/lib/session";
import { openPrint, useMaster } from "@/lib/hooks";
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

export default function Stok() {
  const { cabangId, can, canHpp, isKasir } = useCabang();
  const qc = useQueryClient();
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
  const gudang = (useMaster<Lokasi>("lokasi").data ?? []).filter((l) => l.jenis === "Gudang");
  const kategori = useMaster<{ id: string; kode: string; nama: string }>("kategori").data ?? [];

  const units = useQuery({ queryKey: ["stok", "unit", cabangId, status, jenisLok, term], queryFn: () => apiGet<StokUnit[]>(`/stok/unit${qs({ cabang_id: cabangId, status, jenis_lokasi: jenisLok, q: term })}`), enabled: !!cabangId });
  const qtys = useQuery({ queryKey: ["stok", "qty", cabangId], queryFn: () => apiGet<StokQty[]>(`/stok/qty${qs({ cabang_id: cabangId })}`), enabled: !!cabangId });
  const [lainQ, setLainQ] = useState("");
  const lain = useQuery({ queryKey: ["stok", "lain", lainQ], queryFn: () => apiGet<CabangLainRow[]>(`/stok/cabang-lain${qs({ q: lainQ })}`) });
  const ledger = useQuery({ queryKey: ["stok", "ledger", cabangId], queryFn: () => apiGet<{ id: number; waktu: string; no_stok: string | null; qty_delta: number; jenis: string; ref_dokumen: string | null; keterangan: string | null }[]>(`/stok/ledger${qs({ cabang_id: cabangId })}`), enabled: !!cabangId && can("stok_masuk") });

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
      if (!r) return; toast.success(`${r.dipindah} unit dipindah`); setSel([]); setPindah(""); qc.invalidateQueries({ queryKey: ["stok"] }); },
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

  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const toggleGroupSelect = (items: StokUnit[]) => {
    const ids = items.map((x) => x.id);
    const allSelected = ids.every((id) => sel.includes(id));
    setSel((s) => (allSelected ? s.filter((id) => !ids.includes(id)) : Array.from(new Set([...s, ...ids]))));
  };
  const toggleExpand = (key: string) => setExpanded((e) => ({ ...e, [key]: !e[key] }));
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
          {can("stok_masuk") && <TabsTrigger value="ledger" data-testid="tab-stok-ledger">Buku Mutasi</TabsTrigger>}
        </TabsList>

        <TabsContent value="unit">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <form className="relative" onSubmit={(e) => { e.preventDefault(); setTerm(q); }}>
              <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="No. stok / seri / merk / NS" className="w-56 pl-8" data-testid="stok-search" />
            </form>
            <Select value={katFilter || "__all__"} onValueChange={(v: string) => setKatFilter(v === "__all__" ? "" : v)}>
              <SelectTrigger className="w-44"><SelectValue>{(v) => (v === "__all__" ? "Semua kategori" : `${v} · ${kategori.find((k) => k.kode === v)?.nama ?? ""}`)}</SelectValue></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Semua kategori</SelectItem>
                {kategori.map((k) => <SelectItem key={k.id} value={k.kode}>{k.kode} · {k.nama}</SelectItem>)}
              </SelectContent>
            </Select>
            {!isKasir && <>
              <Select value={status} onValueChange={(v: string) => { setStatus(v); setSel([]); setPindah(""); }}>
                <SelectTrigger className="w-52" data-testid="stok-filter-status"><SelectValue>{(v) => (v === "aktif" ? "Semua (belum terjual)" : (v as string))}</SelectValue></SelectTrigger>
                <SelectContent>{STATUS.map((s) => <SelectItem key={s} value={s}>{s === "aktif" ? "Semua (belum terjual)" : s}</SelectItem>)}</SelectContent>
              </Select>
              <div className="flex gap-1">
                {["", "Toko", "Gudang"].map((j) => <Button key={j} size="sm" variant={jenisLok === j ? "default" : "outline"} onClick={() => setJenisLok(j)} data-testid={`stok-filter-lokasi-${j || "semua"}`}>{j || "Semua lokasi"}</Button>)}
              </div>
            </>}
            <div className="flex rounded-md border p-0.5">
              <Button type="button" size="xs" variant={viewMode === "grouped" ? "default" : "ghost"} onClick={() => setViewMode("grouped")}>Per Tipe ({groups.length})</Button>
              <Button type="button" size="xs" variant={viewMode === "flat" ? "default" : "ghost"} onClick={() => setViewMode("flat")}>Semua Unit ({rows.length})</Button>
            </div>
            {sel.length > 0 && can("cetak_label") && (
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">{sel.length} dipilih</span>
                <Button size="sm" onClick={() => { openPrint(`/cetak/label?ids=${sel.join(",")}`); setSel([]); }} data-testid="stok-print-labels"><Printer className="size-4" /> Cetak Label</Button>
                {!isTerjual && <>
                  <Select value={pindah} onValueChange={(v: string) => setPindah(v)}>
                    <SelectTrigger size="sm" className="w-44" data-testid="stok-move-target"><SelectValue>{(v) => gudang.find((g) => g.id === v)?.nama_lokasi ?? "Pindah ke gudang…"}</SelectValue></SelectTrigger>
                    <SelectContent>{gudang.map((g) => <SelectItem key={g.id} value={g.id}>{g.nama_lokasi}</SelectItem>)}</SelectContent>
                  </Select>
                  <Button size="sm" variant="outline" disabled={!pindah || pindahM.isPending} onClick={() => pindahM.mutate()} data-testid="stok-move-submit"><Shuffle className="size-4" /> Pindah</Button>
                </>}
              </div>
            )}
          </div>

          {viewMode === "grouped" ? (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader><TableRow>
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
                    const allSel = g.items.length > 0 && g.items.every((it) => sel.includes(it.id));
                    return (
                      <Fragment key={g.key}>
                        <TableRow className="cursor-pointer hover:bg-muted/40" onClick={() => toggleExpand(g.key)}>
                          <TableCell className="pr-0">{isOpen ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}</TableCell>
                          {can("cetak_label") && <TableCell onClick={(e) => e.stopPropagation()}><Checkbox checked={allSel} onCheckedChange={() => toggleGroupSelect(g.items)} /></TableCell>}
                          <TableCell className="font-mono text-xs">{g.katKode}</TableCell>
                          <TableCell>
                            <div className="text-sm font-medium">{g.namaBarang}</div>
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
                              <div className="rounded-md border bg-background">
                                <Table>
                                  <TableHeader><TableRow>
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
                                      <TableRow key={u.id} data-testid={`stok-row-${u.no_stok}`}>
                                        {can("cetak_label") && <TableCell><Checkbox checked={sel.includes(u.id)} onCheckedChange={() => toggle(u.id)} data-testid={`stok-select-${u.no_stok}`} /></TableCell>}
                                        <TableCell className="font-mono text-xs">{u.no_stok}</TableCell>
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
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader><TableRow>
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
                    <TableRow key={u.id} data-testid={`stok-row-${u.no_stok}`}>
                      {can("cetak_label") && <TableCell><Checkbox checked={sel.includes(u.id)} onCheckedChange={() => toggle(u.id)} data-testid={`stok-select-${u.no_stok}`} /></TableCell>}
                      <TableCell className="font-mono text-xs">{u.no_stok}</TableCell>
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
        </TabsContent>

        <TabsContent value="qty">
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader><TableRow><TableHead>Barang</TableHead><TableHead>Lokasi</TableHead><TableHead className="text-right">Tersedia</TableHead><TableHead className="text-right">Dialokasikan</TableHead><TableHead className="text-right">Bisa Digunakan</TableHead>{canHpp && <TableHead className="text-right">HPP PL</TableHead>}<TableHead /></TableRow></TableHeader>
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
          <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); setLainQ((e.currentTarget.elements.namedItem("lq") as HTMLInputElement).value); }}>
            <Input name="lq" placeholder="Cari seri / merk" className="w-64" data-testid="stok-lain-search" /><Button type="submit" variant="outline">Cari</Button>
            <span className="self-center text-xs text-muted-foreground">Mode lihat saja · tanpa HPP</span>
          </form>
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader><TableRow><TableHead>Cabang</TableHead><TableHead>Barang</TableHead><TableHead className="text-right">Ready di Toko</TableHead><TableHead className="text-right">Di Gudang</TableHead></TableRow></TableHeader>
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
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader><TableRow><TableHead>Waktu</TableHead><TableHead>Jenis</TableHead><TableHead>No. Stok</TableHead><TableHead className="text-right">Qty</TableHead><TableHead>Dokumen</TableHead><TableHead>Keterangan</TableHead></TableRow></TableHeader>
              <TableBody data-testid="stok-ledger-table">
                {ledger.data?.map((r) => (
                  <TableRow key={r.id}><TableCell className="tnum text-xs">{tglWIB(r.waktu, true)}</TableCell><TableCell className="text-xs font-medium">{r.jenis}</TableCell><TableCell className="font-mono text-xs">{r.no_stok ?? "-"}</TableCell><TableCell className={`tnum text-right ${r.qty_delta < 0 ? "text-destructive" : "text-primary"}`}>{r.qty_delta > 0 ? "+" : ""}{r.qty_delta}</TableCell><TableCell className="font-mono text-xs">{r.ref_dokumen ?? "-"}</TableCell><TableCell className="text-xs text-muted-foreground">{r.keterangan}</TableCell></TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
