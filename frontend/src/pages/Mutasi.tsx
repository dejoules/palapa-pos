import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeftRight,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Minus,
  Plus,
  Printer,
  Search,
  Send,
  Trash2,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import { apiGet, apiPost, errMsg } from "@/lib/api";
import { openPrint, useMaster, useStokSync } from "@/lib/hooks";
import { useCabang } from "@/lib/session";
import { PageHeader, Pill } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

type CabangItem = { id: string; kode_cabang: string; nama_cabang: string; alamat_cabang?: string | null; wa_cabang?: string | null; aktif: boolean };
type LokasiRef = { id: string; nama_lokasi: string; jenis: string };
type StokUnitTersedia = {
  id: string;
  no_stok: string;
  tipe_id: string;
  kategori_kode: string;
  merk_nama: string | null;
  seri_barang: string;
  keterangan_spek: string | null;
  warna: string | null;
  supplier_id: string;
  supplier_kode: string;
  cabang_id: string;
  lokasi_id: string;
  status_stok: string;
  status_cetak: string;
  is_display: boolean;
  tgl_masuk: string;
  lokasi: LokasiRef;
  supplier?: { id: string; kode_supplier: string; nama_supplier: string } | null;
};
type GroupedTipe = {
  tipe_id: string;
  merk_nama: string | null;
  seri_barang: string;
  keterangan_spek: string | null;
  total: number;
  lokasiBreakdown: { nama: string; jenis: string; count: number }[];
  supplierBreakdown: { kode: string; nama: string; count: number }[];
  warnaBreakdown: { warna: string; count: number }[];
  belumCetakCount: number;
};
type CartItem = {
  tipe_id: string;
  merk_nama?: string | null;
  seri_barang: string;
  keterangan_spek?: string | null;
  qty: number;
  catatan: string;
};
type DigantiInfo = { no_stok: string; dari: string; alasan: string };
type RequestItem = {
  tipe_id: string;
  merk_nama?: string | null;
  seri_barang: string;
  keterangan_spek?: string | null;
  qty: number;
  no_stok_ref?: string | null;
  catatan?: string | null;
  qty_dikirim?: number;
  qty_ditolak?: number;
  status_req?: "DIKIRIM" | "DIGANTI" | "SEBAGIAN" | "DITOLAK";
  alasan_tolak?: string | null;
  diganti_ke?: DigantiInfo[];
};
type MutasiRow = {
  id: string;
  no_dokumen: string;
  no_request: string | null;
  cabang_asal_id: string;
  cabang_tujuan_id: string;
  cabang_asal_kode: string | null;
  cabang_asal_nama: string | null;
  cabang_tujuan_kode: string | null;
  cabang_tujuan_nama: string | null;
  status: "DIMINTA" | "DALAM PERJALANAN" | "SEBAGIAN" | "DITERIMA" | "BATAL" | "DITOLAK";
  nama_supir: string | null;
  catatan: string | null;
  alasan_batal: string | null;
  request_items: RequestItem[];
  diminta_by_nama: string | null;
  diminta_at: string | null;
  dikirim_by_nama: string | null;
  dikirim_at: string | null;
  diterima_by_nama: string | null;
  diterima_at: string | null;
  dibatalkan_by_nama: string | null;
  dibatalkan_at: string | null;
  created_at: string;
  total_unit: number;
  diterima_count: number;
  batal_count: number;
  diganti_count?: number;
  belum_cetak_count: number;
  request_qty_total: number;
  req_ditolak_count?: number;
};
type MutasiDetailItem = {
  id: string;
  stok_unit_id: string;
  no_stok: string;
  tipe_id: string;
  merk_nama: string | null;
  seri_barang: string;
  keterangan_spek: string | null;
  warna: string | null;
  supplier_kode: string | null;
  supplier_nama: string | null;
  lokasi_asal_nama: string | null;
  lokasi_asal_jenis: string | null;
  status_stok_asal: string | null;
  status_cetak_asal: string | null;
  status_cetak_sekarang: string | null;
  status_item: "Dalam Perjalanan" | "Diterima" | "Dibatalkan";
  alasan_batal: string | null;
  diganti_dari_no_stok?: string | null;
  alasan_ganti?: string | null;
};
type MutasiDetail = Omit<MutasiRow, "cabang_asal_kode" | "cabang_asal_nama" | "cabang_tujuan_kode" | "cabang_tujuan_nama" | "total_unit" | "diterima_count" | "batal_count" | "belum_cetak_count" | "request_qty_total" | "diganti_count" | "req_ditolak_count"> & {
  cabang_asal: CabangItem | null;
  cabang_tujuan: CabangItem | null;
  items: MutasiDetailItem[];
};
type MutasiListResp = {
  rows: MutasiRow[];
  summary: { diminta_keluar: number; diminta_masuk: number; perjalanan_masuk: number; perjalanan_keluar: number };
};

const QUICK_TOLAK_REASONS = [
  "Sudah laku di toko",
  "Stok fisik kosong / selisih",
  "Barang rusak / cacat",
  "Sudah dipesan pelanggan",
];

const QUICK_GANTI_REASONS = [
  "Unit ref sudah laku",
  "Ambil dari gudang",
  "FIFO / stok lebih lama",
  "Dus / fisik ref rusak",
];

function extractSupplierFromCatatan(catatan: string | null | undefined): string {
  const m = /\(([^)]+)\)\s*$/.exec(catatan ?? "");
  return m ? m[1].trim() : "";
}

function fmtWaktu(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function statusBadgeCls(st: string): string {
  switch (st) {
    case "DIMINTA":
      return "border-sky-300 bg-sky-50 text-sky-800";
    case "DALAM PERJALANAN":
      return "border-amber-300 bg-amber-50 text-amber-800";
    case "DITERIMA":
      return "border-emerald-300 bg-emerald-50 text-emerald-800";
    case "SEBAGIAN":
      return "border-orange-300 bg-orange-50 text-orange-800";
    case "DITOLAK":
      return "border-rose-300 bg-rose-50 text-rose-800";
    case "BATAL":
      return "border-zinc-300 bg-zinc-100 text-zinc-700";
    default:
      return "border-muted bg-muted/40 text-muted-foreground";
  }
}

function reqStatusCls(st: string | undefined): string {
  switch (st) {
    case "DIKIRIM":
      return "border-emerald-300 bg-emerald-50 text-emerald-800";
    case "DIGANTI":
      return "border-amber-300 bg-amber-50 text-amber-900";
    case "SEBAGIAN":
      return "border-orange-300 bg-orange-50 text-orange-900";
    case "DITOLAK":
      return "border-rose-300 bg-rose-50 text-rose-800";
    default:
      return "border-muted bg-muted/40 text-muted-foreground";
  }
}

function labelCetakBadge(status: string | null | undefined) {
  const belum = status === "Belum Dicetak";
  return (
    <span className={`inline-flex rounded border px-1.5 py-0.5 text-[11px] font-medium ${belum ? "border-amber-300 bg-amber-50 text-amber-800" : "border-emerald-300 bg-emerald-50 text-emerald-800"}`}>
      {status || "-"}
    </span>
  );
}

function groupUnitsByTipe(units: StokUnitTersedia[]): GroupedTipe[] {
  const map = new Map<
    string,
    {
      tipe_id: string;
      merk_nama: string | null;
      seri_barang: string;
      keterangan_spek: string | null;
      total: number;
      lok: Map<string, { nama: string; jenis: string; count: number }>;
      sup: Map<string, { kode: string; nama: string; count: number }>;
      wrn: Map<string, number>;
      belumCetakCount: number;
    }
  >();

  for (const u of units) {
    let g = map.get(u.tipe_id);
    if (!g) {
      g = {
        tipe_id: u.tipe_id,
        merk_nama: u.merk_nama,
        seri_barang: u.seri_barang,
        keterangan_spek: u.keterangan_spek,
        total: 0,
        lok: new Map(),
        sup: new Map(),
        wrn: new Map(),
        belumCetakCount: 0,
      };
      map.set(u.tipe_id, g);
    }
    g.total += 1;
    if (u.status_cetak === "Belum Dicetak") g.belumCetakCount += 1;

    const lokKey = u.lokasi?.id || u.lokasi_id;
    const lokNama = u.lokasi?.nama_lokasi || "-";
    const lokJenis = u.lokasi?.jenis || "Gudang";
    const curLok = g.lok.get(lokKey);
    if (curLok) curLok.count += 1;
    else g.lok.set(lokKey, { nama: lokNama, jenis: lokJenis, count: 1 });

    const supKode = u.supplier_kode || "-";
    const supNama = u.supplier?.nama_supplier || "";
    const curSup = g.sup.get(supKode);
    if (curSup) curSup.count += 1;
    else g.sup.set(supKode, { kode: supKode, nama: supNama, count: 1 });

    const w = (u.warna || "").trim();
    if (w) g.wrn.set(w, (g.wrn.get(w) ?? 0) + 1);
  }

  return Array.from(map.values())
    .map((g) => ({
      tipe_id: g.tipe_id,
      merk_nama: g.merk_nama,
      seri_barang: g.seri_barang,
      keterangan_spek: g.keterangan_spek,
      total: g.total,
      lokasiBreakdown: Array.from(g.lok.values()).sort((a, b) => {
        const dj = (a.jenis === "Toko" ? 0 : 1) - (b.jenis === "Toko" ? 0 : 1);
        return dj !== 0 ? dj : a.nama.localeCompare(b.nama);
      }),
      supplierBreakdown: Array.from(g.sup.values()).sort((a, b) => a.kode.localeCompare(b.kode)),
      warnaBreakdown: Array.from(g.wrn.entries())
        .map(([warna, count]) => ({ warna, count }))
        .sort((a, b) => a.warna.localeCompare(b.warna)),
      belumCetakCount: g.belumCetakCount,
    }))
    .sort((a, b) => {
      const na = `${a.merk_nama ?? ""} ${a.seri_barang}`.trim();
      const nb = `${b.merk_nama ?? ""} ${b.seri_barang}`.trim();
      return na.localeCompare(nb);
    });
}

function DetailDialog({
  mutasiId,
  onClose,
  onProsesRequest,
}: {
  mutasiId: string;
  onClose: () => void;
  onProsesRequest: (m: MutasiDetail) => void;
}) {
  const qc = useQueryClient();
  const { cabangId, me, isOwner } = useCabang();
  const [keputusan, setKeputusan] = useState<Record<string, { aksi: "terima" | "batal"; alasan: string }>>({});
  const [bulkAlasan, setBulkAlasan] = useState("");
  const [catatanTerima, setCatatanTerima] = useState("");
  const [actionMode, setActionMode] = useState<null | "tolak" | "batal">(null);
  const [alasanDoc, setAlasanDoc] = useState("");
  const [viewMode, setViewMode] = useState<"lokasi" | "barang">("barang");
  const [highlightTipeId, setHighlightTipeId] = useState<string | null>(null);
  const modeInitForRef = useRef<string | null>(null);

  const q = useQuery({
    queryKey: ["mutasi", "detail", mutasiId],
    queryFn: () => apiGet<MutasiDetail>(`/mutasi/${mutasiId}`),
    enabled: !!mutasiId,
  });

  const m = q.data;
  const mine = useMemo(() => new Set(me.cabang.map((c) => c.id)), [me.cabang]);
  const canAsal = !!m && (isOwner || mine.has(m.cabang_asal_id));
  const canTujuan = !!m && (isOwner || mine.has(m.cabang_tujuan_id));
  const canTolak = !!m && m.status === "DIMINTA" && canAsal;
  const canBatalReq = !!m && m.status === "DIMINTA" && canTujuan;
  const canBatalSj = !!m && m.status === "DALAM PERJALANAN" && (canAsal || canTujuan);

  useEffect(() => {
    if (!m || modeInitForRef.current === m.id) return;
    modeInitForRef.current = m.id;
    const isSenderActive = m.status === "DALAM PERJALANAN" && m.cabang_asal_id === cabangId;
    setViewMode(isSenderActive ? "lokasi" : "barang");
    setHighlightTipeId(null);
  }, [m, cabangId]);

  useEffect(() => {
    if (!m || m.status !== "DALAM PERJALANAN") return;
    setKeputusan((prev) => {
      const next: Record<string, { aksi: "terima" | "batal"; alasan: string }> = {};
      for (const it of m.items) {
        if (it.status_item === "Dalam Perjalanan") {
          next[it.id] = prev[it.id] ?? { aksi: "terima", alasan: "" };
        }
      }
      return next;
    });
  }, [m]);

  const terimaMut = useMutation({
    mutationFn: () => {
      if (!m) throw new Error("Data belum siap");
      const list = m.items
        .filter((it) => it.status_item === "Dalam Perjalanan")
        .map((it) => {
          const dec = keputusan[it.id] ?? { aksi: "terima", alasan: "" };
          return { item_id: it.id, aksi: dec.aksi, alasan: dec.aksi === "batal" ? dec.alasan.trim() : null };
        });
      return apiPost<{ ok: boolean; status: string; diterima: number; dibatalkan: number }>(`/mutasi/${m.id}/terima`, {
        keputusan: list,
        catatan: catatanTerima.trim() || null,
      });
    },
    onSuccess: (r) => {
      toast.success(`Penerimaan selesai (${r.status}): ${r.diterima} diterima, ${r.dibatalkan} batal`);
      qc.invalidateQueries({ queryKey: ["mutasi"] });
      qc.invalidateQueries({ queryKey: ["stok"] });
      setActionMode(null);
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const tolakMut = useMutation({
    mutationFn: () => apiPost<{ ok: boolean }>(`/mutasi/${mutasiId}/tolak`, { alasan: alasanDoc.trim() }),
    onSuccess: () => {
      toast.success("Request ditolak");
      qc.invalidateQueries({ queryKey: ["mutasi"] });
      setActionMode(null);
      setAlasanDoc("");
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const batalMut = useMutation({
    mutationFn: () => apiPost<{ ok: boolean }>(`/mutasi/${mutasiId}/batal`, { alasan: alasanDoc.trim() }),
    onSuccess: () => {
      toast.success("Dokumen mutasi dibatalkan & kunci stok dilepas");
      qc.invalidateQueries({ queryKey: ["mutasi"] });
      qc.invalidateQueries({ queryKey: ["stok"] });
      setActionMode(null);
      setAlasanDoc("");
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const inTransitItems = m ? m.items.filter((i) => i.status_item === "Dalam Perjalanan") : [];
  const isConfirming = !!m && m.status === "DALAM PERJALANAN" && canTujuan && inTransitItems.length > 0;
  const hasNonTransitStatus = !!m && m.items.some((i) => i.status_item !== "Dalam Perjalanan");
  const diterimaTotal = m ? m.items.filter((i) => i.status_item === "Diterima").length : 0;
  const dibatalkanTotal = m ? m.items.filter((i) => i.status_item === "Dibatalkan").length : 0;
  const belumCetakIds = m
    ? m.items
        .filter((i) => i.status_item !== "Dibatalkan" && i.status_cetak_sekarang === "Belum Dicetak")
        .map((i) => i.stok_unit_id)
    : [];
  const batalCount = inTransitItems.filter((i) => (keputusan[i.id]?.aksi ?? "terima") === "batal").length;
  const missingAlasan = inTransitItems.some(
    (i) => (keputusan[i.id]?.aksi ?? "terima") === "batal" && !(keputusan[i.id]?.alasan ?? "").trim(),
  );

  const barangGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        tipe_id: string;
        nama: string;
        items: MutasiDetailItem[];
        suppliers: Map<string, number>;
        belumCetakCount: number;
        inTransitIds: string[];
      }
    >();
    for (const it of m?.items ?? []) {
      let g = map.get(it.tipe_id);
      if (!g) {
        g = {
          tipe_id: it.tipe_id,
          nama: `${it.merk_nama ?? ""} ${it.seri_barang}`.trim() || it.no_stok,
          items: [],
          suppliers: new Map(),
          belumCetakCount: 0,
          inTransitIds: [],
        };
        map.set(it.tipe_id, g);
      }
      g.items.push(it);
      const sup = (it.supplier_kode || "-").trim();
      g.suppliers.set(sup, (g.suppliers.get(sup) ?? 0) + 1);
      if (it.status_item !== "Dibatalkan" && it.status_cetak_sekarang === "Belum Dicetak") g.belumCetakCount += 1;
      if (it.status_item === "Dalam Perjalanan") g.inTransitIds.push(it.id);
    }
    return Array.from(map.values())
      .map((g) => ({
        tipe_id: g.tipe_id,
        nama: g.nama,
        items: [...g.items].sort((a, b) => {
          const ds = (a.supplier_kode || "-").localeCompare(b.supplier_kode || "-");
          return ds !== 0 ? ds : a.no_stok.localeCompare(b.no_stok);
        }),
        suppliers: Array.from(g.suppliers.entries()).sort((a, b) => a[0].localeCompare(b[0])),
        belumCetakCount: g.belumCetakCount,
        inTransitIds: g.inTransitIds,
      }))
      .sort((a, b) => a.nama.localeCompare(b.nama));
  }, [m?.items]);

  const lokasiGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        nama: string;
        jenis: string;
        items: MutasiDetailItem[];
        belumCetakIds: string[];
      }
    >();
    for (const it of m?.items ?? []) {
      const nama = (it.lokasi_asal_nama || "-").trim();
      const jenis = it.lokasi_asal_jenis || (nama.toLowerCase() === "toko" ? "Toko" : "Gudang");
      const key = `${jenis}::${nama}`;
      let g = map.get(key);
      if (!g) {
        g = { key, nama, jenis, items: [], belumCetakIds: [] };
        map.set(key, g);
      }
      g.items.push(it);
      if (it.status_item !== "Dibatalkan" && it.status_cetak_sekarang === "Belum Dicetak") {
        g.belumCetakIds.push(it.stok_unit_id);
      }
    }
    return Array.from(map.values())
      .map((g) => ({
        ...g,
        items: [...g.items].sort((a, b) => {
          const na = `${a.merk_nama ?? ""} ${a.seri_barang} ${a.warna ?? ""}`.trim();
          const nb = `${b.merk_nama ?? ""} ${b.seri_barang} ${b.warna ?? ""}`.trim();
          const dn = na.localeCompare(nb);
          return dn !== 0 ? dn : a.no_stok.localeCompare(b.no_stok);
        }),
      }))
      .sort((a, b) => {
        const dj = (a.jenis === "Toko" ? 0 : 1) - (b.jenis === "Toko" ? 0 : 1);
        return dj !== 0 ? dj : a.nama.localeCompare(b.nama);
      });
  }, [m?.items]);

  const applyBulkAlasan = () => {
    const val = bulkAlasan.trim();
    if (!val) return toast.error("Ketik alasannya dulu");
    setKeputusan((prev) => {
      const next = { ...prev };
      for (const it of inTransitItems) {
        if ((next[it.id]?.aksi ?? "terima") === "batal") {
          next[it.id] = { aksi: "batal", alasan: val };
        }
      }
      return next;
    });
  };

  const toggleGroupKeputusan = (ids: string[], aksi: "terima" | "batal") => {
    setKeputusan((prev) => {
      const next = { ...prev };
      for (const id of ids) {
        next[id] =
          aksi === "terima"
            ? { aksi: "terima", alasan: "" }
            : { aksi: "batal", alasan: prev[id]?.alasan ?? "" };
      }
      return next;
    });
  };

  const onChipClick = (tipeId: string) => {
    if (highlightTipeId === tipeId) {
      setHighlightTipeId(null);
      return;
    }
    setHighlightTipeId(tipeId);
    setTimeout(() => {
      const nodes = document.querySelectorAll<HTMLElement>("[data-sj-tipe-id]");
      for (const el of nodes) {
        if (el.dataset.sjTipeId === tipeId) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          break;
        }
      }
    }, 0);
  };

  const hasReqOutcome = !!m && m.request_items.some((r) => !!r.status_req);
  const hasAnyRef = !!m && m.request_items.some((r) => !!r.no_stok_ref);
  const showLokasiCol = viewMode === "barang";
  const showStatusCol = isConfirming || hasNonTransitStatus;
  const unitColSpan = 4 + (showLokasiCol ? 1 : 0) + (showStatusCol ? 1 : 0);

  const renderUnitRow = (it: MutasiDetailItem) => {
    const dec = keputusan[it.id] ?? { aksi: "terima", alasan: "" };
    const showConfirm = isConfirming && it.status_item === "Dalam Perjalanan";
    const isBatalMark = showConfirm && dec.aksi === "batal";
    const isHighlighted = highlightTipeId === it.tipe_id;
    const rowCls = isHighlighted
      ? "bg-sky-50/90 hover:bg-sky-100/70"
      : it.status_item === "Dibatalkan"
        ? "opacity-60"
        : isBatalMark
          ? "bg-rose-50/50 hover:bg-rose-50/80"
          : "";

    return (
      <TableRow key={it.id} data-sj-tipe-id={it.tipe_id} className={rowCls}>
        <TableCell className="whitespace-nowrap">
          <div className="font-mono text-xs">{it.no_stok}</div>
          {it.diganti_dari_no_stok && (
            <div className="mt-0.5 space-y-0.5">
              <span className="inline-flex rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-amber-900">
                Ganti dr {it.diganti_dari_no_stok}
              </span>
              {it.alasan_ganti && (
                <div className="max-w-[180px] whitespace-normal text-[10px] italic text-amber-800">{it.alasan_ganti}</div>
              )}
            </div>
          )}
        </TableCell>
        <TableCell>
          <div className="text-[13px] font-medium leading-snug">
            {it.merk_nama} {it.seri_barang}
            {it.warna && <span className="ml-1 font-normal text-muted-foreground">{it.warna}</span>}
          </div>
          {it.keterangan_spek && <div className="text-[11px] leading-tight text-muted-foreground">{it.keterangan_spek}</div>}
        </TableCell>
        <TableCell className="whitespace-nowrap text-xs">
          <span
            className="inline-flex cursor-help rounded border border-border/80 bg-muted/40 px-1.5 py-0.5 font-mono text-[11px] font-semibold"
            title={it.supplier_nama || undefined}
          >
            {it.supplier_kode || "-"}
          </span>
        </TableCell>
        {showLokasiCol && (
          <TableCell className={`whitespace-nowrap text-xs ${isConfirming ? "text-muted-foreground" : ""}`}>
            {it.lokasi_asal_nama || "-"}
          </TableCell>
        )}
        <TableCell className="whitespace-nowrap">{labelCetakBadge(it.status_cetak_sekarang)}</TableCell>
        {showStatusCol && (
          <TableCell className="min-w-[185px]">
            {showConfirm ? (
              <div className="space-y-1">
                <div className="flex gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant={dec.aksi === "terima" ? "default" : "outline"}
                    onClick={() => setKeputusan((p) => ({ ...p, [it.id]: { aksi: "terima", alasan: "" } }))}
                    data-testid={`terima-ok-${it.no_stok}`}
                  >
                    Terima
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={dec.aksi === "batal" ? "destructive" : "outline"}
                    onClick={() => setKeputusan((p) => ({ ...p, [it.id]: { aksi: "batal", alasan: p[it.id]?.alasan ?? "" } }))}
                    data-testid={`terima-batal-${it.no_stok}`}
                  >
                    Batal
                  </Button>
                </div>
                {dec.aksi === "batal" && (
                  <Input
                    value={dec.alasan}
                    onChange={(e) => setKeputusan((p) => ({ ...p, [it.id]: { aksi: "batal", alasan: e.target.value } }))}
                    placeholder="Wajib isi alasan batal..."
                    className="h-7 bg-white text-xs"
                    data-testid={`terima-alasan-${it.no_stok}`}
                  />
                )}
              </div>
            ) : (
              <div>
                <Pill tone={it.status_item === "Diterima" ? "Ready" : it.status_item === "Dibatalkan" ? "Dibatalkan" : "Dialokasikan"}>
                  {it.status_item}
                </Pill>
                {it.alasan_batal && <div className="mt-0.5 text-[11px] text-rose-700">{it.alasan_batal}</div>}
              </div>
            )}
          </TableCell>
        )}
      </TableRow>
    );
  };

  return (
    <Dialog open={!!mutasiId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl"
        data-testid="mutasi-detail-dialog"
      >
        <DialogHeader className="shrink-0 space-y-2 border-b bg-background px-5 pb-3 pt-4 pr-12">
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{m?.no_dokumen ?? "Memuat..."}</span>
            {m && (
              <span className={`inline-flex rounded border px-2 py-0.5 text-xs font-semibold ${statusBadgeCls(m.status)}`}>
                {m.status}
              </span>
            )}
            {m?.no_request && <span className="text-xs font-normal text-muted-foreground">(dari {m.no_request})</span>}
          </DialogTitle>

          {m && (
            <div className="flex flex-wrap gap-1.5">
              {m.no_dokumen.startsWith("SJ-") && (
                <Button type="button" size="xs" variant="outline" onClick={() => openPrint(`/cetak/surat-jalan/${m.id}`)} data-testid="mutasi-print-sj">
                  <FileText className="size-3.5" /> Cetak Surat Jalan
                </Button>
              )}
              {belumCetakIds.length > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => openPrint(`/cetak/label?ids=${encodeURIComponent(belumCetakIds.join(","))}`)}
                  data-testid="mutasi-print-label"
                >
                  <Printer className="size-3.5" /> Cetak Label ({belumCetakIds.length} Belum Dicetak)
                </Button>
              )}
              {m.status === "DIMINTA" && canAsal && (
                <Button type="button" size="xs" onClick={() => { onProsesRequest(m); onClose(); }} data-testid="mutasi-proses-req">
                  <Truck className="size-3.5" /> Proses &rarr; Buat Surat Jalan
                </Button>
              )}
              {canTolak && actionMode !== "tolak" && (
                <Button type="button" size="xs" variant="outline" className="border-rose-300 text-rose-700 hover:bg-rose-50" onClick={() => { setActionMode("tolak"); setAlasanDoc(""); }} data-testid="mutasi-tolak-open">
                  <XCircle className="size-3.5" /> Tolak Request
                </Button>
              )}
              {(canBatalReq || canBatalSj) && actionMode !== "batal" && (
                <Button type="button" size="xs" variant="outline" className="text-muted-foreground" onClick={() => { setActionMode("batal"); setAlasanDoc(""); }} data-testid="mutasi-batal-open">
                  <XCircle className="size-3.5" /> {m.status === "DIMINTA" ? "Batalkan Request" : "Batalkan Surat Jalan"}
                </Button>
              )}
            </div>
          )}
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-3">
          {q.isLoading && <div className="py-6 text-sm text-muted-foreground">Memuat detail...</div>}
          {q.isError && <div className="py-4 text-sm text-destructive">{errMsg(q.error)}</div>}

          {m && (
            <>
              <div className="grid gap-2.5 rounded-lg border bg-muted/20 px-3 py-2.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <div className="text-muted-foreground">Asal &rarr; Tujuan</div>
                  <div className="font-semibold">
                    {m.cabang_asal?.kode_cabang} ({m.cabang_asal?.nama_cabang}) &rarr; {m.cabang_tujuan?.kode_cabang} ({m.cabang_tujuan?.nama_cabang})
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Supir / Kurir</div>
                  <div className="font-medium">{m.nama_supir || "-"}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Diminta / Dikirim</div>
                  <div>{m.diminta_at ? `Req: ${m.diminta_by_nama || "-"} (${fmtWaktu(m.diminta_at)})` : "Langsung kirim"}</div>
                  {m.dikirim_at && <div>Kirim: {m.dikirim_by_nama || "-"} ({fmtWaktu(m.dikirim_at)})</div>}
                </div>
                <div>
                  <div className="text-muted-foreground">Diterima / {m.status === "DITOLAK" ? "Ditolak" : "Dibatalkan"}</div>
                  {m.diterima_at && <div>Terima: {m.diterima_by_nama || "-"} ({fmtWaktu(m.diterima_at)})</div>}
                  {m.dibatalkan_at && (
                    <div>{m.status === "DITOLAK" ? "Tolak" : "Batal"}: {m.dibatalkan_by_nama || "-"} ({fmtWaktu(m.dibatalkan_at)})</div>
                  )}
                  {!m.diterima_at && !m.dibatalkan_at && <div>-</div>}
                </div>
                {m.catatan && (
                  <div className="sm:col-span-2 lg:col-span-4">
                    <span className="text-muted-foreground">Catatan: </span>
                    <span>{m.catatan}</span>
                  </div>
                )}
                {m.alasan_batal && (
                  <div className={`rounded border px-2 py-1 sm:col-span-2 lg:col-span-4 ${m.status === "DITOLAK" ? "border-rose-200 bg-rose-50 text-rose-800" : "border-zinc-300 bg-zinc-100 text-zinc-800"}`}>
                    <span className="font-semibold">{m.status === "DITOLAK" ? "Alasan Penolakan: " : "Alasan Batal: "}</span>
                    {m.alasan_batal}
                  </div>
                )}
              </div>

              {actionMode && (
                <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50 p-3">
                  <Label className="text-xs text-rose-900">
                    {actionMode === "tolak"
                      ? "Alasan penolakan request (wajib diisi) - status menjadi DITOLAK."
                      : `Alasan pembatalan penuh (wajib diisi)${m.status === "DALAM PERJALANAN" ? " - semua kunci unit akan dilepas kembali ke asal." : " - status menjadi BATAL."}`}
                  </Label>
                  {actionMode === "tolak" && (
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_TOLAK_REASONS.map((rs) => (
                        <Button key={rs} type="button" size="xs" variant={alasanDoc === rs ? "default" : "outline"} className="bg-white text-[11px]" onClick={() => setAlasanDoc(rs)}>
                          {rs}
                        </Button>
                      ))}
                    </div>
                  )}
                  <Input
                    value={alasanDoc}
                    onChange={(e) => setAlasanDoc(e.target.value)}
                    placeholder={actionMode === "tolak" ? "Contoh: stok fisik kosong / sudah laku di TL..." : "Contoh: tidak jadi minta / batal kirim..."}
                    className="bg-white"
                    data-testid="mutasi-alasan-doc"
                  />
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={!alasanDoc.trim() || tolakMut.isPending || batalMut.isPending}
                      onClick={() => (actionMode === "tolak" ? tolakMut.mutate() : batalMut.mutate())}
                      data-testid="mutasi-alasan-confirm"
                    >
                      {actionMode === "tolak" ? "Konfirmasi Tolak Request" : "Konfirmasi Batal"}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setActionMode(null)}>Tutup</Button>
                  </div>
                </div>
              )}

              {m.request_items.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-muted-foreground">Daftar Barang Diminta ({m.request_items.length} baris)</div>
                  <div className="overflow-hidden rounded-lg border">
                    <Table className="[&_td]:py-1.5">
                      <TableHeader className="bg-muted/30 [&_th]:h-8 [&_th]:text-xs">
                        <TableRow>
                          <TableHead>Barang</TableHead>
                          <TableHead className="w-24 text-right">{hasReqOutcome ? "Kirim / Minta" : "Qty"}</TableHead>
                          {hasAnyRef && <TableHead>Ref No. Stok</TableHead>}
                          <TableHead>{hasReqOutcome ? "Hasil / Alasan" : "Catatan"}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {m.request_items.map((r, i) => (
                          <TableRow key={`${r.tipe_id}-${i}`}>
                            <TableCell>
                              <div className="text-sm font-medium">{r.merk_nama} {r.seri_barang}</div>
                              {r.keterangan_spek && <div className="text-xs text-muted-foreground">{r.keterangan_spek}</div>}
                            </TableCell>
                            <TableCell className="tnum text-right text-sm font-semibold">
                              {hasReqOutcome ? `${r.qty_dikirim ?? 0} / ${r.qty}` : r.qty}
                            </TableCell>
                            {hasAnyRef && <TableCell className="font-mono text-xs">{r.no_stok_ref || "-"}</TableCell>}
                            <TableCell className="text-xs">
                              {hasReqOutcome ? (
                                <div className="space-y-1">
                                  <span className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold ${reqStatusCls(r.status_req)}`}>
                                    {r.status_req || "-"}
                                  </span>
                                  {(r.diganti_ke ?? []).map((g, gi) => (
                                    <div key={gi} className="text-[11px] text-amber-800">
                                      Ganti ke <span className="font-mono font-semibold">{g.no_stok}</span> ({g.alasan})
                                    </div>
                                  ))}
                                  {r.alasan_tolak && (
                                    <div className="text-[11px] text-rose-700">
                                      Tidak dikirim ({r.qty_ditolak ?? r.qty}): {r.alasan_tolak}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-muted-foreground">{r.catatan || "-"}</span>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}

              {m.items.length > 0 && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-foreground">
                        {barangGroups.length} tipe &middot; {m.items.length} unit
                      </span>
                      {hasNonTransitStatus && !isConfirming && (
                        <span className="text-muted-foreground">
                          ({diterimaTotal} diterima{dibatalkanTotal > 0 ? ` ? ${dibatalkanTotal} batal` : ""})
                        </span>
                      )}
                      {isConfirming && (
                        <span className="text-muted-foreground">
                          &middot; Diterima masuk ke <b>Toko {m.cabang_tujuan?.kode_cabang} (Ready)</b>
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {highlightTipeId && (
                        <button
                          type="button"
                          onClick={() => setHighlightTipeId(null)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-sky-700 hover:underline"
                        >
                          <X className="size-3" /> Lepas sorotan
                        </button>
                      )}
                      <div className="flex rounded-md border p-0.5">
                        <Button
                          type="button"
                          size="xs"
                          variant={viewMode === "lokasi" ? "default" : "ghost"}
                          className="h-6 px-2 text-[11px]"
                          onClick={() => setViewMode("lokasi")}
                          data-testid="mutasi-view-lokasi"
                        >
                          Per Lokasi
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant={viewMode === "barang" ? "default" : "ghost"}
                          className="h-6 px-2 text-[11px]"
                          onClick={() => setViewMode("barang")}
                          data-testid="mutasi-view-barang"
                        >
                          Per Barang
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {barangGroups.map((g) => {
                      const active = highlightTipeId === g.tipe_id;
                      return (
                        <button
                          key={g.tipe_id}
                          type="button"
                          onClick={() => onChipClick(g.tipe_id)}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition-colors ${
                            active
                              ? "border-sky-400 bg-sky-100 text-sky-950"
                              : "bg-muted/30 text-foreground hover:bg-muted/70"
                          }`}
                        >
                          <span className="font-medium">{g.nama}</span>
                          <span className="tnum font-bold">{g.items.length}</span>
                          {g.suppliers.length > 1 && (
                            <span className="font-mono text-[10px] text-muted-foreground">
                              ({g.suppliers.map(([k, c]) => `${k}: ${c}`).join(" ? ")})
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {isConfirming && batalCount > 0 && (
                    <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs">
                      <span className="font-medium text-amber-900">{batalCount} unit ditandai Batal - isi alasan sekaligus:</span>
                      <Input
                        value={bulkAlasan}
                        onChange={(e) => setBulkAlasan(e.target.value)}
                        placeholder="Contoh: salah ambil supplier (Atlanta vs Candi)"
                        className="h-7 max-w-xs bg-white text-xs"
                      />
                      <Button type="button" size="xs" variant="outline" onClick={applyBulkAlasan}>Terapkan ke Semua Batal</Button>
                    </div>
                  )}

                  <div className="overflow-hidden rounded-lg border bg-card">
                    <Table
                      containerClassName="max-h-[58vh] min-h-[200px] overflow-y-auto"
                      className="[&_td]:py-1.5"
                    >
                      <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_0_var(--border)] [&_th]:h-8 [&_th]:bg-card [&_th]:text-xs">
                        <TableRow>
                          <TableHead>No. Stok</TableHead>
                          <TableHead>Barang</TableHead>
                          <TableHead>Supplier</TableHead>
                          {showLokasiCol && <TableHead>Asal Lokasi</TableHead>}
                          <TableHead>Label</TableHead>
                          {showStatusCol && <TableHead>{isConfirming ? "Konfirmasi Terima" : "Status"}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {viewMode === "lokasi"
                          ? lokasiGroups.map((grp) => (
                              <Fragment key={grp.key}>
                                <TableRow className="bg-muted/50 hover:bg-muted/50">
                                  <TableCell colSpan={unitColSpan} className="py-1.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-semibold text-foreground">{grp.nama}</span>
                                        <span className="tnum rounded bg-background px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-border">
                                          {grp.items.length} unit
                                        </span>
                                        {grp.belumCetakIds.length > 0 && (
                                          <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                                            {grp.belumCetakIds.length} blm cetak
                                          </span>
                                        )}
                                      </div>
                                      {grp.belumCetakIds.length > 0 && (
                                        <Button
                                          type="button"
                                          size="xs"
                                          variant="outline"
                                          className="h-6 bg-white px-2 text-[10px] font-medium text-amber-900 hover:bg-amber-50"
                                          onClick={() => openPrint(`/cetak/label?ids=${encodeURIComponent(grp.belumCetakIds.join(","))}`)}
                                        >
                                          <Printer className="size-3" /> Cetak {grp.belumCetakIds.length}
                                        </Button>
                                      )}
                                    </div>
                                  </TableCell>
                                </TableRow>
                                {grp.items.map(renderUnitRow)}
                              </Fragment>
                            ))
                          : barangGroups.map((grp) => {
                              const groupBatalCount = grp.inTransitIds.filter(
                                (id) => (keputusan[id]?.aksi ?? "terima") === "batal",
                              ).length;
                              const allGroupBatal = grp.inTransitIds.length > 0 && groupBatalCount === grp.inTransitIds.length;
                              return (
                                <Fragment key={grp.tipe_id}>
                                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                                    <TableCell colSpan={unitColSpan} className="py-1.5">
                                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="font-semibold text-foreground">{grp.nama}</span>
                                          <span className="tnum rounded bg-background px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-border">
                                            {grp.items.length} unit
                                          </span>
                                          {grp.suppliers.map(([k, cnt]) => (
                                            <span
                                              key={k}
                                              className="rounded border border-border/80 bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                                            >
                                              {k}: <b className="text-foreground">{cnt}</b>
                                            </span>
                                          ))}
                                          {groupBatalCount > 0 && (
                                            <span className="rounded border border-rose-300 bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-800">
                                              {groupBatalCount} batal
                                            </span>
                                          )}
                                        </div>
                                        {isConfirming && grp.inTransitIds.length > 0 && (
                                          <Button
                                            type="button"
                                            size="xs"
                                            variant="outline"
                                            className={`h-6 bg-white px-2 text-[10px] font-medium ${
                                              allGroupBatal
                                                ? "border-emerald-300 text-emerald-800 hover:bg-emerald-50"
                                                : "border-rose-200 text-rose-700 hover:bg-rose-50"
                                            }`}
                                            onClick={() => toggleGroupKeputusan(grp.inTransitIds, allGroupBatal ? "terima" : "batal")}
                                          >
                                            {allGroupBatal ? "Terima semua" : "Batal semua"}
                                          </Button>
                                        )}
                                      </div>
                                    </TableCell>
                                  </TableRow>
                                  {grp.items.map(renderUnitRow)}
                                </Fragment>
                              );
                            })}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {isConfirming && (
          <DialogFooter className="shrink-0 items-center gap-2 border-t bg-background px-5 py-2.5 sm:flex-row sm:justify-between">
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <span className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-emerald-800">
                  {inTransitItems.length - batalCount} Terima
                </span>
                {batalCount > 0 && (
                  <span className="rounded border border-rose-300 bg-rose-50 px-2 py-0.5 text-rose-800">
                    {batalCount} Batal
                  </span>
                )}
              </div>
              <Input
                value={catatanTerima}
                onChange={(e) => setCatatanTerima(e.target.value)}
                placeholder="Catatan penerimaan (opsional)..."
                className="h-8 min-w-[200px] flex-1 text-xs sm:max-w-xs"
              />
              {missingAlasan && (
                <span className="text-[11px] font-medium text-rose-700">Lengkapi alasan unit Batal.</span>
              )}
            </div>
            <Button
              type="button"
              size="sm"
              disabled={missingAlasan || terimaMut.isPending}
              onClick={() => terimaMut.mutate()}
              data-testid="mutasi-terima-submit"
              className="w-full sm:w-auto"
            >
              <ClipboardCheck className="size-4" />
              {terimaMut.isPending
                ? "Menyimpan..."
                : `Simpan Penerimaan (${inTransitItems.length - batalCount}${batalCount > 0 ? ` / ${batalCount} batal` : ""})`}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function Mutasi() {
  const qc = useQueryClient();
  const { cabangId, isKasir, isOwner } = useCabang();
  useStokSync((payload) => {
    if (payload.type === "labels-printed") {
      qc.invalidateQueries({ queryKey: ["mutasi"] });
    }
  });
  const allCabs = (useMaster<CabangItem>("cabang").data ?? []).filter((c) => c.aktif);
  const otherCabs = useMemo(() => allCabs.filter((c) => c.id !== cabangId), [allCabs, cabangId]);

  const [tab, setTab] = useState("daftar");
  const [arah, setArah] = useState<"semua" | "masuk" | "keluar">("semua");
  const [statusFilter, setStatusFilter] = useState("");
  const [detailId, setDetailId] = useState<string | null>(null);

  // --- Request tab state (minta per Tipe + Qty, tanpa campuri no_stok asal) ---
  const [reqAsalId, setReqAsalId] = useState("");
  const [reqQ, setReqQ] = useState("");
  const [reqLok, setReqLok] = useState("__all__");
  const [reqSup, setReqSup] = useState("__all__");
  const [reqCart, setReqCart] = useState<CartItem[]>([]);
  const [reqCatatan, setReqCatatan] = useState("");

  // --- Kirim SJ tab state ---
  const [activeReq, setActiveReq] = useState<MutasiDetail | null>(null);
  const [kirimTujuanId, setKirimTujuanId] = useState("");
  const [kirimQ, setKirimQ] = useState("");
  const [kirimLok, setKirimLok] = useState("__all__");
  const [kirimSel, setKirimSel] = useState<string[]>([]);
  const [namaSupir, setNamaSupir] = useState("");
  const [kirimCatatan, setKirimCatatan] = useState("");
  const [gantiAlasan, setGantiAlasan] = useState<Record<string, string>>({});
  const [tolakAlasan, setTolakAlasan] = useState<Record<number, string>>({});
  const [tolakReqOpen, setTolakReqOpen] = useState(false);
  const [tolakReqText, setTolakReqText] = useState("");
  const lastKirimAnchorRef = useRef<string | null>(null);
  const kirimShiftRef = useRef(false);

  useEffect(() => {
    if (otherCabs.length && !otherCabs.some((c) => c.id === reqAsalId)) {
      setReqAsalId(otherCabs[0].id);
    }
    if (otherCabs.length && !activeReq && !otherCabs.some((c) => c.id === kirimTujuanId)) {
      setKirimTujuanId(otherCabs[0].id);
    }
  }, [otherCabs, reqAsalId, kirimTujuanId, activeReq]);

  const listQ = useQuery({
    queryKey: ["mutasi", "list", cabangId, arah, statusFilter],
    queryFn: () =>
      apiGet<MutasiListResp>(
        `/mutasi?cabang_id=${encodeURIComponent(cabangId)}&arah=${encodeURIComponent(arah)}${statusFilter ? `&status=${encodeURIComponent(statusFilter)}` : ""}`,
      ),
    enabled: !!cabangId && !isKasir,
  });

  const reqAllQ = useQuery({
    queryKey: ["mutasi", "stok-all", reqAsalId],
    queryFn: () => apiGet<{ units: StokUnitTersedia[]; lokasi: LokasiRef[] }>(`/mutasi/stok-tersedia?cabang_id=${encodeURIComponent(reqAsalId)}`),
    enabled: tab === "request" && !!reqAsalId && !isKasir,
  });

  const reqStockQ = useQuery({
    queryKey: ["mutasi", "stok", reqAsalId, reqQ],
    queryFn: () => apiGet<{ units: StokUnitTersedia[]; lokasi: LokasiRef[] }>(`/mutasi/stok-tersedia?cabang_id=${encodeURIComponent(reqAsalId)}&q=${encodeURIComponent(reqQ)}`),
    enabled: tab === "request" && !!reqAsalId && !isKasir,
  });

  const kirimStockQ = useQuery({
    queryKey: ["mutasi", "stok", cabangId, kirimQ],
    queryFn: () => apiGet<{ units: StokUnitTersedia[]; lokasi: LokasiRef[] }>(`/mutasi/stok-tersedia?cabang_id=${encodeURIComponent(cabangId)}&q=${encodeURIComponent(kirimQ)}`),
    enabled: tab === "kirim" && !!cabangId && !isKasir,
  });

  const kirimAllQ = useQuery({
    queryKey: ["mutasi", "stok-all", cabangId],
    queryFn: () => apiGet<{ units: StokUnitTersedia[]; lokasi: LokasiRef[] }>(`/mutasi/stok-tersedia?cabang_id=${encodeURIComponent(cabangId)}`),
    enabled: tab === "kirim" && !!cabangId && !isKasir,
  });

  const allReqTipeTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const u of reqAllQ.data?.units ?? reqStockQ.data?.units ?? []) {
      map.set(u.tipe_id, (map.get(u.tipe_id) ?? 0) + 1);
    }
    return map;
  }, [reqAllQ.data, reqStockQ.data]);

  const reqLokasiOpts = reqAllQ.data?.lokasi ?? reqStockQ.data?.lokasi ?? [];

  const reqSuppliers = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of reqAllQ.data?.units ?? reqStockQ.data?.units ?? []) {
      map.set(u.supplier_kode, u.supplier?.nama_supplier ? `${u.supplier_kode} - ${u.supplier.nama_supplier}` : u.supplier_kode);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [reqAllQ.data, reqStockQ.data]);

  const reqGrouped = useMemo(() => {
    const filtered = (reqStockQ.data?.units ?? []).filter((u) => {
      if (reqLok !== "__all__" && u.lokasi_id !== reqLok) return false;
      if (reqSup !== "__all__" && u.supplier_kode !== reqSup) return false;
      return true;
    });
    return groupUnitsByTipe(filtered);
  }, [reqStockQ.data, reqLok, reqSup]);

  const reqCartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of reqCart) map.set(c.tipe_id, c.qty);
    return map;
  }, [reqCart]);

  const allKirimUnitsMap = useMemo(() => {
    const map = new Map<string, StokUnitTersedia>();
    for (const u of kirimAllQ.data?.units ?? kirimStockQ.data?.units ?? []) {
      map.set(u.id, u);
    }
    return map;
  }, [kirimAllQ.data, kirimStockQ.data]);

  const availNoStokMap = useMemo(() => {
    const map = new Map<string, StokUnitTersedia>();
    for (const u of kirimAllQ.data?.units ?? kirimStockQ.data?.units ?? []) {
      map.set(u.no_stok, u);
    }
    return map;
  }, [kirimAllQ.data, kirimStockQ.data]);

  const reqRefSet = useMemo(() => {
    const s = new Set<string>();
    for (const r of activeReq?.request_items ?? []) {
      if (r.no_stok_ref) s.add(r.no_stok_ref);
    }
    return s;
  }, [activeReq]);

  const reqTipeSet = useMemo(() => {
    const s = new Set<string>();
    for (const r of activeReq?.request_items ?? []) {
      if (r.tipe_id) s.add(r.tipe_id);
    }
    return s;
  }, [activeReq]);

  const reqTipeNeedMap = useMemo(() => {
    const map = new Map<string, { need: number; picked: number }>();
    if (!activeReq) return map;
    for (const r of activeReq.request_items ?? []) {
      const qty = Math.max(Number(r.qty) || 1, 1);
      const cur = map.get(r.tipe_id);
      if (cur) cur.need += qty;
      else map.set(r.tipe_id, { need: qty, picked: 0 });
    }
    for (const id of kirimSel) {
      const u = allKirimUnitsMap.get(id);
      if (!u) continue;
      const cur = map.get(u.tipe_id);
      if (cur) cur.picked += 1;
    }
    return map;
  }, [activeReq, kirimSel, allKirimUnitsMap]);

  const reqEval = useMemo(() => {
    if (!activeReq) {
      return {
        rows: [] as {
          idx: number;
          req: RequestItem;
          qty: number;
          qtyDikirim: number;
          qtyDitolak: number;
          exactHit: boolean;
          replacementUnit: StokUnitTersedia | null;
          refMissing: boolean;
          supplierDiff: string | null;
          tipeOver: number;
        }[],
        penggantiPayload: [] as { unit_id: string; diganti_dari_no_stok: string; alasan_ganti: string }[],
        tolakPayload: [] as { idx: number; alasan: string }[],
        missingGanti: [] as string[],
        missingTolak: [] as string[],
        replacementUnitMap: new Map<string, { dari: string; reqIdx: number }>(),
        fulfilledRows: 0,
      };
    }

    const reqs = activeReq.request_items ?? [];
    const selUnits = kirimSel
      .map((id) => allKirimUnitsMap.get(id))
      .filter((x): x is StokUnitTersedia => !!x)
      .sort((a, b) => a.no_stok.localeCompare(b.no_stok));

    const used = new Set<string>();
    const alloc = reqs.map(() => 0);
    const exactHit = reqs.map(() => false);
    const repUnit: (StokUnitTersedia | null)[] = reqs.map(() => null);
    const replacementUnitMap = new Map<string, { dari: string; reqIdx: number }>();

    // Pass 1: exact no_stok_ref (hanya untuk request lama yang punya ref)
    reqs.forEach((r, idx) => {
      const ref = (r.no_stok_ref ?? "").trim();
      if (!ref) return;
      const hit = selUnits.find((u) => u.no_stok === ref && !used.has(u.id));
      if (hit) {
        used.add(hit.id);
        alloc[idx] += 1;
        exactHit[idx] = true;
      }
    });

    // Pass 2: cocokkan unit dengan tipe_id sama
    reqs.forEach((r, idx) => {
      const qty = Math.max(Number(r.qty) || 1, 1);
      const ref = (r.no_stok_ref ?? "").trim();
      while (alloc[idx] < qty) {
        const hit = selUnits.find((u) => u.tipe_id === r.tipe_id && !used.has(u.id));
        if (!hit) break;
        used.add(hit.id);
        alloc[idx] += 1;
        if (ref && !exactHit[idx] && !repUnit[idx]) {
          repUnit[idx] = hit;
          replacementUnitMap.set(hit.id, { dari: ref, reqIdx: idx });
        }
      }
    });

    const penggantiPayload: { unit_id: string; diganti_dari_no_stok: string; alasan_ganti: string }[] = [];
    const tolakPayload: { idx: number; alasan: string }[] = [];
    const missingGanti: string[] = [];
    const missingTolak: string[] = [];
    let fulfilledRows = 0;

    const rows = reqs.map((req, idx) => {
      const qty = Math.max(Number(req.qty) || 1, 1);
      const qtyDikirim = alloc[idx];
      const qtyDitolak = Math.max(qty - qtyDikirim, 0);
      const ref = (req.no_stok_ref ?? "").trim();
      const refUnit = ref ? availNoStokMap.get(ref) : undefined;
      const refMissing = !!ref && kirimAllQ.isSuccess && !refUnit;
      const rp = repUnit[idx];
      const tipeStat = reqTipeNeedMap.get(req.tipe_id);
      const tipeOver = tipeStat ? Math.max(tipeStat.picked - tipeStat.need, 0) : 0;

      if (qtyDikirim >= qty && !rp) fulfilledRows += 1;

      let supplierDiff: string | null = null;
      if (rp) {
        const oldSup = refUnit?.supplier_kode || extractSupplierFromCatatan(req.catatan);
        if (oldSup && rp.supplier_kode && oldSup !== rp.supplier_kode) {
          supplierDiff = `${oldSup} -> ${rp.supplier_kode}`;
        }
        const ag = (gantiAlasan[rp.id] ?? "").trim();
        if (!ag) missingGanti.push(rp.no_stok);
        else penggantiPayload.push({ unit_id: rp.id, diganti_dari_no_stok: ref, alasan_ganti: ag });
      }
      if (qtyDitolak > 0) {
        const at = (tolakAlasan[idx] ?? "").trim();
        if (!at) missingTolak.push(`${req.merk_nama ?? ""} ${req.seri_barang}`.trim());
        else tolakPayload.push({ idx, alasan: at });
      }
      return {
        idx,
        req,
        qty,
        qtyDikirim,
        qtyDitolak,
        exactHit: exactHit[idx],
        replacementUnit: rp,
        refMissing,
        supplierDiff,
        tipeOver,
      };
    });

    return { rows, penggantiPayload, tolakPayload, missingGanti, missingTolak, replacementUnitMap, fulfilledRows };
  }, [activeReq, kirimSel, allKirimUnitsMap, availNoStokMap, kirimAllQ.isSuccess, gantiAlasan, tolakAlasan, reqTipeNeedMap]);

  const kirimLokasiOpts = kirimAllQ.data?.lokasi ?? kirimStockQ.data?.lokasi ?? [];

  const kirimUnits = useMemo(() => {
    const filtered = (kirimStockQ.data?.units ?? []).filter((u) => {
      if (kirimLok !== "__all__" && u.lokasi_id !== kirimLok) return false;
      return true;
    });
    if (!activeReq) return filtered;
    const score = (u: StokUnitTersedia) => {
      if (reqRefSet.has(u.no_stok)) return 0;
      if (reqTipeSet.has(u.tipe_id)) return 1;
      return 2;
    };
    return [...filtered].sort((a, b) => {
      const ds = score(a) - score(b);
      if (ds !== 0) return ds;
      return a.no_stok.localeCompare(b.no_stok);
    });
  }, [kirimStockQ.data, kirimLok, activeReq, reqRefSet, reqTipeSet]);

  const selectedUnitsInfo = useMemo(() => {
    return kirimSel.map((id) => allKirimUnitsMap.get(id)).filter((x): x is StokUnitTersedia => !!x);
  }, [kirimSel, allKirimUnitsMap]);

  const kirimBelumCetak = selectedUnitsInfo.filter((u) => u.status_cetak === "Belum Dicetak").length;

  const selectedSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        tipe_id: string;
        nama: string;
        count: number;
        belumCetak: number;
        unitIds: string[];
        suppliers: Map<string, number>;
      }
    >();
    for (const u of selectedUnitsInfo) {
      let g = map.get(u.tipe_id);
      if (!g) {
        g = {
          tipe_id: u.tipe_id,
          nama: `${u.merk_nama ?? ""} ${u.seri_barang}`.trim() || u.no_stok,
          count: 0,
          belumCetak: 0,
          unitIds: [],
          suppliers: new Map(),
        };
        map.set(u.tipe_id, g);
      }
      g.count += 1;
      g.unitIds.push(u.id);
      if (u.status_cetak === "Belum Dicetak") g.belumCetak += 1;
      const sup = (u.supplier_kode || "-").trim();
      g.suppliers.set(sup, (g.suppliers.get(sup) ?? 0) + 1);
    }
    return Array.from(map.values())
      .map((g) => ({
        ...g,
        supplierList: Array.from(g.suppliers.entries()).sort((a, b) => a[0].localeCompare(b[0])),
      }))
      .sort((a, b) => a.nama.localeCompare(b.nama));
  }, [selectedUnitsInfo]);

  const kirimMissingCount = Math.max(kirimSel.length - selectedUnitsInfo.length, 0);
  const visibleKirimIds = useMemo(() => new Set(kirimUnits.map((u) => u.id)), [kirimUnits]);
  const kirimHiddenCount = useMemo(
    () => kirimSel.filter((id) => !visibleKirimIds.has(id)).length,
    [kirimSel, visibleKirimIds],
  );

  const removeTipeFromKirim = (unitIds: string[]) => {
    const rm = new Set(unitIds);
    setKirimSel((prev) => prev.filter((id) => !rm.has(id)));
    if (lastKirimAnchorRef.current && rm.has(lastKirimAnchorRef.current)) {
      lastKirimAnchorRef.current = null;
    }
  };

  const submitRequest = useMutation({
    mutationFn: () =>
      apiPost<{ ok: boolean; id: string; no_dokumen: string }>("/mutasi/request", {
        cabang_asal_id: reqAsalId,
        cabang_tujuan_id: cabangId,
        items: reqCart.map((x) => ({
          tipe_id: x.tipe_id,
          qty: x.qty,
          no_stok_ref: null,
          catatan: x.catatan.trim() || null,
        })),
        catatan: reqCatatan.trim() || null,
      }),
    onSuccess: (r) => {
      toast.success(`Request ${r.no_dokumen} terkirim`);
      setReqCart([]);
      setReqCatatan("");
      qc.invalidateQueries({ queryKey: ["mutasi"] });
      setTab("daftar");
      setDetailId(r.id);
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const submitKirim = useMutation({
    mutationFn: () =>
      apiPost<{ ok: boolean; id: string; no_dokumen: string; jumlah_diganti?: number; jumlah_req_tolak?: number }>("/mutasi/kirim", {
        cabang_asal_id: activeReq ? activeReq.cabang_asal_id : cabangId,
        cabang_tujuan_id: activeReq ? activeReq.cabang_tujuan_id : kirimTujuanId,
        unit_ids: kirimSel,
        request_id: activeReq?.id ?? null,
        nama_supir: namaSupir.trim() || null,
        catatan: kirimCatatan.trim() || null,
        pengganti: activeReq ? reqEval.penggantiPayload : [],
        tolak_req: activeReq ? reqEval.tolakPayload : [],
      }),
    onSuccess: (r) => {
      const extra: string[] = [];
      if (r.jumlah_diganti) extra.push(`${r.jumlah_diganti} unit pengganti`);
      if (r.jumlah_req_tolak) extra.push(`${r.jumlah_req_tolak} baris req ditolak/kurang`);
      toast.success(`Surat Jalan ${r.no_dokumen} dibuat${extra.length ? ` (${extra.join(", ")})` : ""}`);
      setKirimSel([]);
      lastKirimAnchorRef.current = null;
      kirimShiftRef.current = false;
      setNamaSupir("");
      setKirimCatatan("");
      setGantiAlasan({});
      setTolakAlasan({});
      setTolakReqOpen(false);
      setTolakReqText("");
      setActiveReq(null);
      qc.invalidateQueries({ queryKey: ["mutasi"] });
      qc.invalidateQueries({ queryKey: ["stok"] });
      setTab("daftar");
      setDetailId(r.id);
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const tolakActiveReq = useMutation({
    mutationFn: () => {
      if (!activeReq) throw new Error("Tidak ada request aktif");
      return apiPost<{ ok: boolean }>(`/mutasi/${activeReq.id}/tolak`, { alasan: tolakReqText.trim() });
    },
    onSuccess: () => {
      toast.success(`Request ${activeReq?.no_dokumen ?? ""} ditolak`);
      setActiveReq(null);
      setKirimSel([]);
      setGantiAlasan({});
      setTolakAlasan({});
      setTolakReqOpen(false);
      setTolakReqText("");
      qc.invalidateQueries({ queryKey: ["mutasi"] });
      setTab("daftar");
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const addTipeToReq = (g: GroupedTipe) => {
    setReqCart((prev) => {
      const idx = prev.findIndex((x) => x.tipe_id === g.tipe_id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [
        ...prev,
        {
          tipe_id: g.tipe_id,
          merk_nama: g.merk_nama,
          seri_barang: g.seri_barang,
          keterangan_spek: g.keterangan_spek,
          qty: 1,
          catatan: reqSup !== "__all__" ? `Pref. supplier: ${reqSup}` : "",
        },
      ];
    });
  };

  const toggleKirimUnit = (id: string, useShift = false) => {
    const shift = useShift || kirimShiftRef.current;
    kirimShiftRef.current = false;
    if (shift && lastKirimAnchorRef.current) {
      const startIdx = kirimUnits.findIndex((u) => u.id === lastKirimAnchorRef.current);
      const endIdx = kirimUnits.findIndex((u) => u.id === id);
      if (startIdx >= 0 && endIdx >= 0) {
        const lo = Math.min(startIdx, endIdx);
        const hi = Math.max(startIdx, endIdx);
        const rangeIds = kirimUnits.slice(lo, hi + 1).map((u) => u.id);
        window.getSelection()?.removeAllRanges();
        setKirimSel((prev) => {
          const shouldCheck = !prev.includes(id);
          if (shouldCheck) {
            const next = new Set(prev);
            for (const rid of rangeIds) next.add(rid);
            return Array.from(next);
          }
          const rm = new Set(rangeIds);
          return prev.filter((x) => !rm.has(x));
        });
        lastKirimAnchorRef.current = id;
        return;
      }
    }
    lastKirimAnchorRef.current = id;
    setKirimSel((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const pilihSisaTipe = (tipeId: string, kurang: number) => {
    if (kurang <= 0) return;
    const kandidat = kirimUnits
      .filter((u) => u.tipe_id === tipeId && !kirimSel.includes(u.id))
      .slice(0, kurang);
    if (kandidat.length === 0) {
      toast.info("Tidak ada unit sisa yang cocok dengan filter lokasi / pencarian saat ini.");
      return;
    }
    setKirimSel((prev) => {
      const next = new Set(prev);
      for (const u of kandidat) next.add(u.id);
      return Array.from(next);
    });
    lastKirimAnchorRef.current = kandidat[kandidat.length - 1].id;
    if (kandidat.length < kurang) {
      toast.warning(`Hanya ${kandidat.length} unit tersedia di tampilan ini (kurang ${kurang - kandidat.length}).`);
    } else {
      toast.success(`${kandidat.length} unit dipilih`);
    }
  };

  const clearActiveReq = () => {
    setActiveReq(null);
    setGantiAlasan({});
    setTolakAlasan({});
    setTolakReqOpen(false);
    setTolakReqText("");
    lastKirimAnchorRef.current = null;
    kirimShiftRef.current = false;
  };

  const handleProsesRequest = (m: MutasiDetail) => {
    setActiveReq(m);
    setKirimTujuanId(m.cabang_tujuan_id);
    setKirimQ("");
    setKirimLok("__all__");
    setKirimSel([]);
    lastKirimAnchorRef.current = null;
    kirimShiftRef.current = false;
    setGantiAlasan({});
    setTolakAlasan({});
    setTolakReqOpen(false);
    setTolakReqText("");
    setKirimCatatan(m.catatan ?? "");
    setTab("kirim");
  };

  if (isKasir && !isOwner) {
    return (
      <div>
        <PageHeader title="Mutasi Cabang" desc="Khusus Owner / Admin" />
        <div className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          Akun Kasir / Sales tidak memiliki akses ke Mutasi Cabang.
        </div>
      </div>
    );
  }

  const summary = listQ.data?.summary ?? { diminta_keluar: 0, diminta_masuk: 0, perjalanan_masuk: 0, perjalanan_keluar: 0 };
  const cabLabel = (id: string) => {
    const c = allCabs.find((x) => x.id === id);
    return c ? `${c.kode_cabang} - ${c.nama_cabang}` : "-";
  };

  const totalReqCartQty = reqCart.reduce((s, r) => s + r.qty, 0);
  const allReqFulfilled = !!activeReq && reqEval.rows.length > 0 && reqEval.fulfilledRows === reqEval.rows.length;

  const kirimBlocked =
    kirimSel.length === 0 ||
    (!activeReq && !kirimTujuanId) ||
    (!!activeReq && (reqEval.missingGanti.length > 0 || reqEval.missingTolak.length > 0)) ||
    submitKirim.isPending;

  return (
    <div>
      <PageHeader
        title="Mutasi Cabang & Surat Jalan"
        desc="Request per tipe & jumlah; cabang pengirim yang menentukan no. stok & lokasi pengambilan."
      />

      <div className="mb-3 flex flex-wrap gap-2 text-xs">
        <span className="rounded border border-sky-200 bg-sky-50 px-2.5 py-1 text-sky-900">
          Request Masuk (perlu dikirim): <b>{summary.diminta_keluar}</b>
        </span>
        <span className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-900">
          SJ Dalam Perjalanan ke Cabang Ini: <b>{summary.perjalanan_masuk}</b>
        </span>
        <span className="rounded border bg-muted/40 px-2.5 py-1 text-muted-foreground">
          SJ Keluar Aktif: <b>{summary.perjalanan_keluar}</b> &middot; Request Saya: <b>{summary.diminta_masuk}</b>
        </span>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4 flex-wrap">
          <TabsTrigger value="daftar" data-testid="tab-mutasi-daftar" className="gap-1.5">
            <ArrowLeftRight className="size-3.5" /> Daftar Mutasi
            {summary.diminta_keluar + summary.perjalanan_masuk > 0 && (
              <span className="rounded-full bg-amber-600 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
                {summary.diminta_keluar + summary.perjalanan_masuk}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="request" data-testid="tab-mutasi-request" className="gap-1.5">
            <Search className="size-3.5" /> Cek Stok &amp; Request
          </TabsTrigger>
          <TabsTrigger value="kirim" data-testid="tab-mutasi-kirim" className="gap-1.5">
            <Truck className="size-3.5" /> Kirim / Buat Surat Jalan
          </TabsTrigger>
        </TabsList>

        {/* ================= TAB 1: DAFTAR MUTASI ================= */}
        <TabsContent value="daftar" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-md border p-0.5">
              {(["semua", "masuk", "keluar"] as const).map((a) => (
                <Button key={a} type="button" size="xs" variant={arah === a ? "default" : "ghost"} onClick={() => setArah(a)}>
                  {a === "semua" ? "Semua" : a === "masuk" ? "Masuk ke Sini" : "Keluar dari Sini"}
                </Button>
              ))}
            </div>
            <Select value={statusFilter || "__all__"} onValueChange={(v) => setStatusFilter(v === "__all__" ? "" : String(v))}>
              <SelectTrigger className="h-8 w-48 text-xs">
                <SelectValue>
                  {(v) => (v === "__all__" ? "Semua Status" : String(v))}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Semua Status</SelectItem>
                <SelectItem value="DIMINTA">DIMINTA</SelectItem>
                <SelectItem value="DALAM PERJALANAN">DALAM PERJALANAN</SelectItem>
                <SelectItem value="SEBAGIAN">SEBAGIAN</SelectItem>
                <SelectItem value="DITERIMA">DITERIMA</SelectItem>
                <SelectItem value="DITOLAK">DITOLAK</SelectItem>
                <SelectItem value="BATAL">BATAL</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>No. Dokumen</TableHead>
                  <TableHead>Arah</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Jumlah</TableHead>
                  <TableHead>Supir / Catatan</TableHead>
                  <TableHead>Waktu</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody data-testid="mutasi-list-table">
                {listQ.isLoading && <TableRow><TableCell colSpan={7} className="text-muted-foreground">Memuat...</TableCell></TableRow>}
                {listQ.isError && <TableRow><TableCell colSpan={7} className="text-destructive">{errMsg(listQ.error)}</TableCell></TableRow>}
                {!listQ.isLoading && !(listQ.data?.rows.length) && (
                  <TableRow><TableCell colSpan={7} className="py-6 text-center text-sm text-muted-foreground">Belum ada dokumen mutasi.</TableCell></TableRow>
                )}
                {(listQ.data?.rows ?? []).map((r) => (
                  <TableRow key={r.id} data-testid={`mutasi-row-${r.no_dokumen}`}>
                    <TableCell>
                      <div className="font-mono text-xs font-semibold">{r.no_dokumen}</div>
                      {r.no_request && <div className="font-mono text-[11px] text-muted-foreground">ex {r.no_request}</div>}
                    </TableCell>
                    <TableCell className="text-xs">
                      <span className="font-semibold">{r.cabang_asal_kode}</span> &rarr; <span className="font-semibold">{r.cabang_tujuan_kode}</span>
                    </TableCell>
                    <TableCell>
                      <span className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeCls(r.status)}`}>{r.status}</span>
                    </TableCell>
                    <TableCell className="tnum text-right text-xs">
                      {r.status === "DIMINTA" || r.status === "DITOLAK" || (r.status === "BATAL" && r.total_unit === 0) ? (
                        <span>{r.request_qty_total} unit diminta</span>
                      ) : (
                        <div>
                          <div className="font-semibold">{r.total_unit} unit</div>
                          {r.belum_cetak_count > 0 && <div className="text-[11px] text-amber-700">{r.belum_cetak_count} blm cetak</div>}
                          {(r.diganti_count ?? 0) > 0 && <div className="text-[11px] text-sky-700">{r.diganti_count} unit ganti</div>}
                          {(r.req_ditolak_count ?? 0) > 0 && <div className="text-[11px] text-rose-700">{r.req_ditolak_count} req ditolak</div>}
                          {r.batal_count > 0 && <div className="text-[11px] text-rose-700">{r.batal_count} batal</div>}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="max-w-[240px] truncate text-xs text-muted-foreground">
                      {r.status === "DITOLAK"
                        ? (r.alasan_batal ? `Ditolak: ${r.alasan_batal}` : "Ditolak")
                        : r.nama_supir
                          ? `Supir: ${r.nama_supir}`
                          : (r.alasan_batal || r.catatan || "-")}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{fmtWaktu(r.dikirim_at || r.dibatalkan_at || r.diminta_at || r.created_at)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        {r.no_dokumen.startsWith("SJ-") && (
                          <Button type="button" size="xs" variant="outline" onClick={() => openPrint(`/cetak/surat-jalan/${r.id}`)}>
                            <FileText className="size-3.5" /> SJ
                          </Button>
                        )}
                        <Button type="button" size="xs" onClick={() => setDetailId(r.id)} data-testid={`mutasi-open-${r.no_dokumen}`}>
                          {r.status === "DALAM PERJALANAN" && r.cabang_tujuan_id === cabangId ? "Terima" : "Detail"}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        {/* ================= TAB 2: CEK STOK & REQUEST (PER TIPE + QTY) ================= */}
        <TabsContent value="request" className="space-y-3">
          {otherCabs.length === 0 ? (
            <div className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">Belum ada cabang lain yang aktif.</div>
          ) : (
            <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
              <div className="min-w-0 space-y-3">
                <div className="sticky top-14 z-[15] -mx-1 flex flex-wrap items-center gap-2 bg-background/95 px-1 py-2 backdrop-blur">
                  <div className="w-56">
                    <Select value={reqAsalId} onValueChange={(v) => { setReqAsalId(String(v)); setReqLok("__all__"); setReqSup("__all__"); setReqCart([]); }}>
                      <SelectTrigger data-testid="req-asal-select">
                        <SelectValue>{(v) => `Minta dari: ${cabLabel(String(v))}`}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {otherCabs.map((c) => <SelectItem key={c.id} value={c.id}>{c.kode_cabang} - {c.nama_cabang}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="relative min-w-[200px] flex-1">
                    <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input value={reqQ} onChange={(e) => setReqQ(e.target.value)} placeholder="Cari merk, seri, spek, warna, supplier..." className="pl-8" data-testid="req-search" />
                  </div>
                  <Select value={reqLok} onValueChange={(v) => setReqLok(String(v))}>
                    <SelectTrigger className="w-44 text-xs">
                      <SelectValue>
                        {(v) => v === "__all__" ? "Semua Lokasi" : (reqLokasiOpts.find((l) => l.id === v)?.nama_lokasi ?? "Lokasi")}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">Semua Lokasi</SelectItem>
                      {reqLokasiOpts.map((l) => <SelectItem key={l.id} value={l.id}>{l.nama_lokasi}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Select value={reqSup} onValueChange={(v) => setReqSup(String(v))}>
                    <SelectTrigger className="w-44 text-xs">
                      <SelectValue>
                        {(v) => v === "__all__" ? "Semua Supplier" : (reqSuppliers.find(([k]) => k === v)?.[1] ?? String(v))}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">Semua Supplier</SelectItem>
                      {reqSuppliers.map(([k, lbl]) => <SelectItem key={k} value={k}>{lbl}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                <div className="overflow-hidden rounded-lg border bg-card">
                  <Table containerClassName="max-h-[calc(100vh-12rem)] min-h-[260px] overflow-y-auto">
                    <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_0_var(--border)] [&_th]:bg-card">
                      <TableRow>
                        <TableHead>Barang (Tipe)</TableHead>
                        <TableHead>Stok Tersedia</TableHead>
                        <TableHead>Supplier</TableHead>
                        <TableHead>Label</TableHead>
                        <TableHead />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {reqStockQ.isLoading && <TableRow><TableCell colSpan={5} className="text-muted-foreground">Memuat stok cabang...</TableCell></TableRow>}
                      {reqStockQ.isError && <TableRow><TableCell colSpan={5} className="text-destructive">{errMsg(reqStockQ.error)}</TableCell></TableRow>}
                      {!reqStockQ.isLoading && !reqGrouped.length && (
                        <TableRow><TableCell colSpan={5} className="py-6 text-center text-sm text-muted-foreground">Tidak ada barang tersedia yang cocok.</TableCell></TableRow>
                      )}
                      {reqGrouped.map((g) => {
                        const inCartQty = reqCartQtyMap.get(g.tipe_id) ?? 0;
                        return (
                          <TableRow key={g.tipe_id} className={inCartQty > 0 ? "bg-sky-50/60" : ""}>
                            <TableCell>
                              <div className="text-sm font-medium">{g.merk_nama} {g.seri_barang}</div>
                              {g.keterangan_spek && <div className="text-xs text-muted-foreground">{g.keterangan_spek}</div>}
                              {g.warnaBreakdown.length > 0 && (
                                <div className="mt-0.5 text-[11px] text-muted-foreground">
                                  Warna: {g.warnaBreakdown.map((w) => `${w.warna} (${w.count})`).join(", ")}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="text-xs">
                              <div className="tnum font-semibold">{g.total} unit</div>
                              <div className="mt-0.5 flex flex-wrap gap-1">
                                {g.lokasiBreakdown.map((l) => (
                                  <span key={l.nama} className="rounded border bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                    {l.nama}: {l.count}
                                  </span>
                                ))}
                              </div>
                            </TableCell>
                            <TableCell className="text-xs">
                              <div className="space-y-0.5">
                                {g.supplierBreakdown.map((s) => (
                                  <div key={s.kode}>
                                    <span className="font-mono font-semibold">{s.kode}</span>
                                    <span className="text-muted-foreground"> ({s.count}){s.nama ? ` - ${s.nama}` : ""}</span>
                                  </div>
                                ))}
                              </div>
                            </TableCell>
                            <TableCell className="whitespace-nowrap">
                              {g.belumCetakCount === 0 ? (
                                <span className="inline-flex rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800">
                                  Tercetak semua
                                </span>
                              ) : g.belumCetakCount === g.total ? (
                                <span className="inline-flex rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                                  Belum Dicetak
                                </span>
                              ) : (
                                <span className="inline-flex rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                                  {g.belumCetakCount}/{g.total} blm cetak
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                type="button"
                                size="xs"
                                variant={inCartQty > 0 ? "default" : "outline"}
                                onClick={() => addTipeToReq(g)}
                                data-testid={`req-add-${g.tipe_id}`}
                              >
                                <Plus className="size-3.5" /> {inCartQty > 0 ? `Tambah (${inCartQty})` : "Minta"}
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
                <p className="text-xs text-muted-foreground">
                  Mode baca saja (tanpa HPP/kode modal). Cukup minta tipe &amp; jumlah - penentuan no. stok dan lokasi pengambilan dilakukan cabang pengirim saat membuat Surat Jalan.
                </p>
              </div>

              <div className="flex flex-col space-y-3 rounded-lg border bg-card p-4 lg:sticky lg:top-[4.25rem] lg:max-h-[calc(100vh-5rem)] lg:overflow-y-auto">
                <div className="font-semibold">
                  Keranjang Request ({reqCart.length} tipe{totalReqCartQty > 0 ? `, ${totalReqCartQty} unit` : ""})
                </div>
                <div className="text-xs text-muted-foreground">
                  Dari <b>{cabLabel(reqAsalId)}</b> &rarr; ke <b>{cabLabel(cabangId)}</b>
                </div>
                {reqCart.length === 0 ? (
                  <div className="rounded border border-dashed p-4 text-center text-xs text-muted-foreground">
                    Klik "+ Minta" pada tipe barang yang ingin diminta.
                  </div>
                ) : (
                  <div className="max-h-80 space-y-2 overflow-y-auto">
                    {reqCart.map((it, idx) => {
                      const avail = allReqTipeTotals.get(it.tipe_id);
                      const overAvail = avail !== undefined && it.qty > avail;
                      return (
                        <div key={it.tipe_id} className="space-y-1.5 rounded border p-2 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-medium">{it.merk_nama} {it.seri_barang}</div>
                              {it.keterangan_spek && <div className="text-[11px] text-muted-foreground">{it.keterangan_spek}</div>}
                              {avail !== undefined && (
                                <div className={`text-[11px] ${overAvail ? "font-medium text-amber-700" : "text-muted-foreground"}`}>
                                  Tersedia di asal: {avail} unit{overAvail ? " (melebihi stok)" : ""}
                                </div>
                              )}
                            </div>
                            <Button type="button" size="icon-sm" variant="ghost" className="size-6 text-muted-foreground hover:text-destructive" onClick={() => setReqCart((p) => p.filter((_, i) => i !== idx))}>
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-muted-foreground">Qty:</span>
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="outline"
                              className="size-6"
                              onClick={() =>
                                setReqCart((p) => p.map((row, i) => (i === idx ? { ...row, qty: Math.max(1, row.qty - 1) } : row)))
                              }
                            >
                              <Minus className="size-3" />
                            </Button>
                            <Input
                              type="number"
                              min={1}
                              value={it.qty}
                              onChange={(e) => {
                                const n = Math.max(1, Number(e.target.value) || 1);
                                setReqCart((p) => p.map((row, i) => (i === idx ? { ...row, qty: n } : row)));
                              }}
                              className="tnum h-7 w-14 text-center text-xs"
                            />
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="outline"
                              className="size-6"
                              onClick={() =>
                                setReqCart((p) => p.map((row, i) => (i === idx ? { ...row, qty: row.qty + 1 } : row)))
                              }
                            >
                              <Plus className="size-3" />
                            </Button>
                          </div>
                          <Input
                            value={it.catatan}
                            onChange={(e) =>
                              setReqCart((p) => p.map((row, i) => (i === idx ? { ...row, catatan: e.target.value } : row)))
                            }
                            placeholder="Catatan opsional (mis. warna putih / supplier)"
                            className="h-7 text-[11px]"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="space-y-1">
                  <Label className="text-xs">Catatan Request (opsional)</Label>
                  <Textarea rows={2} value={reqCatatan} onChange={(e) => setReqCatatan(e.target.value)} placeholder="Contoh: butuh sore ini buat display..." />
                </div>
                <Button className="w-full" disabled={reqCart.length === 0 || submitRequest.isPending} onClick={() => submitRequest.mutate()} data-testid="req-submit">
                  <Send className="size-3.5" /> {submitRequest.isPending ? "Mengirim..." : `Kirim Request (${totalReqCartQty} unit)`}
                </Button>
              </div>
            </div>
          )}
        </TabsContent>

        {/* ================= TAB 3: KIRIM / BUAT SURAT JALAN ================= */}
        <TabsContent value="kirim" className="space-y-3">
          {otherCabs.length === 0 ? (
            <div className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">Belum ada cabang tujuan lain.</div>
          ) : (
            <div className="space-y-3">
              {activeReq && (
                <div className={`space-y-2.5 rounded-lg border p-3 text-xs transition-colors ${allReqFulfilled ? "border-emerald-300 bg-emerald-50/70" : "border-sky-300 bg-sky-50"}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                      <span>
                        Memproses Request <span className="font-mono">{activeReq.no_dokumen}</span> &rarr; {activeReq.cabang_tujuan?.kode_cabang}
                      </span>
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${allReqFulfilled ? "border-emerald-400 bg-emerald-100 text-emerald-900" : "border-sky-300 bg-white text-sky-900"}`}>
                        {allReqFulfilled && <CheckCircle2 className="size-3" />}
                        Terpenuhi {reqEval.fulfilledRows}/{reqEval.rows.length} baris
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button type="button" size="xs" variant="outline" className="border-rose-300 bg-white text-rose-700 hover:bg-rose-50" onClick={() => setTolakReqOpen((v) => !v)} data-testid="kirim-tolak-req-open">
                        <XCircle className="size-3.5" /> Tolak Request
                      </Button>
                      <Button type="button" size="xs" variant="ghost" onClick={clearActiveReq}>Lepas Request</Button>
                    </div>
                  </div>

                  {tolakReqOpen && (
                    <div className="space-y-2 rounded-md border border-rose-200 bg-rose-50 p-2.5">
                      <div className="font-semibold text-rose-900">Tolak seluruh request {activeReq.no_dokumen} (status menjadi DITOLAK):</div>
                      <div className="flex flex-wrap gap-1.5">
                        {QUICK_TOLAK_REASONS.map((rs) => (
                          <Button key={rs} type="button" size="xs" variant={tolakReqText === rs ? "default" : "outline"} className="bg-white text-[11px]" onClick={() => setTolakReqText(rs)}>
                            {rs}
                          </Button>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          value={tolakReqText}
                          onChange={(e) => setTolakReqText(e.target.value)}
                          placeholder="Tulis alasan penolakan (wajib)..."
                          className="h-8 flex-1 bg-white text-xs"
                          data-testid="kirim-tolak-req-input"
                        />
                        <Button type="button" size="sm" variant="destructive" disabled={!tolakReqText.trim() || tolakActiveReq.isPending} onClick={() => tolakActiveReq.mutate()} data-testid="kirim-tolak-req-confirm">
                          {tolakActiveReq.isPending ? "Menolak..." : "Konfirmasi Tolak"}
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    {reqEval.rows.map((row) => {
                      const rp = row.replacementUnit;
                      const isFulfilled = row.qtyDikirim >= row.qty && !rp;
                      const showPartialReason = kirimSel.length > 0 && row.qtyDitolak > 0;
                      const agVal = rp ? (gantiAlasan[rp.id] ?? "") : "";
                      const atVal = tolakAlasan[row.idx] ?? "";
                      const cardCls = rp
                        ? "border-amber-300 bg-amber-50/80"
                        : isFulfilled
                          ? "border-emerald-300 bg-emerald-50/90"
                          : showPartialReason
                            ? "border-rose-300 bg-rose-50/70"
                            : "border-sky-200 bg-white";
                      return (
                        <div key={row.idx} className={`rounded-md border p-2 transition-colors ${cardCls}`}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <b>{row.qty}x</b> {row.req.merk_nama} {row.req.seri_barang}
                              {row.req.no_stok_ref && <span className="ml-1 font-mono text-[11px] text-muted-foreground">(ref {row.req.no_stok_ref})</span>}
                              {row.req.catatan && (
                                <span className="ml-1.5 rounded border border-slate-200 bg-white/80 px-1.5 py-0.5 text-[10px] text-slate-700">
                                  Note: {row.req.catatan}
                                </span>
                              )}
                              {row.refMissing && (
                                <span className="ml-1.5 rounded border border-rose-300 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800">
                                  Ref tidak tersedia
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isFulfilled && (
                                <span className="inline-flex items-center gap-1 rounded border border-emerald-400 bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-900">
                                  <CheckCircle2 className="size-3" /> Terpenuhi ({row.qtyDikirim}/{row.qty})
                                </span>
                              )}
                              {isFulfilled && row.tipeOver > 0 && (
                                <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                  +{row.tipeOver} lebih dr req
                                </span>
                              )}
                              {rp && (
                                <span className="rounded border border-amber-400 bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-950">
                                  Diganti &rarr; {rp.no_stok}{row.supplierDiff ? ` (beda supplier: ${row.supplierDiff})` : ""}
                                </span>
                              )}
                              {row.qtyDitolak > 0 && (
                                <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${kirimSel.length > 0 ? "border-rose-300 bg-rose-100 text-rose-900" : "border-sky-200 bg-sky-50 text-sky-900"}`}>
                                  {row.qtyDikirim === 0 ? "Belum dipilih" : `Kurang ${row.qtyDitolak}`} ({row.qtyDikirim}/{row.qty})
                                </span>
                              )}
                              {row.qtyDitolak > 0 && !row.req.no_stok_ref && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  className="h-5 bg-white px-1.5 text-[10px] font-semibold text-sky-900 hover:bg-sky-50"
                                  onClick={() => pilihSisaTipe(row.req.tipe_id, row.qtyDitolak)}
                                  data-testid={`kirim-auto-pick-${row.idx}`}
                                >
                                  + Pilih {row.qtyDitolak} teratas
                                </Button>
                              )}
                            </div>
                          </div>

                          {rp && (
                            <div className="mt-2 space-y-1.5 rounded border border-amber-200 bg-white/80 p-2">
                              <div className="text-[11px] font-semibold text-amber-950">
                                Alasan ganti unit <span className="font-mono">{row.req.no_stok_ref}</span> &rarr; <span className="font-mono">{rp.no_stok}</span> (wajib):
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {QUICK_GANTI_REASONS.map((rs) => (
                                  <Button key={rs} type="button" size="xs" variant={agVal === rs ? "default" : "outline"} className="h-6 bg-white text-[10px]" onClick={() => setGantiAlasan((p) => ({ ...p, [rp.id]: rs }))}>
                                    {rs}
                                  </Button>
                                ))}
                              </div>
                              <Input
                                value={agVal}
                                onChange={(e) => setGantiAlasan((p) => ({ ...p, [rp.id]: e.target.value }))}
                                placeholder="Wajib isi alasan memilih unit pengganti..."
                                className="h-7 bg-white text-xs"
                                data-testid={`ganti-alasan-${rp.no_stok}`}
                              />
                            </div>
                          )}

                          {showPartialReason && (
                            <div className="mt-2 space-y-1.5 rounded border border-rose-200 bg-white/80 p-2">
                              <div className="text-[11px] font-semibold text-rose-900">
                                Alasan {row.qtyDikirim === 0 ? "tidak dikirim (tolak baris ini)" : `kurang ${row.qtyDitolak} unit`} (wajib):
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {QUICK_TOLAK_REASONS.map((rs) => (
                                  <Button key={rs} type="button" size="xs" variant={atVal === rs ? "default" : "outline"} className="h-6 bg-white text-[10px]" onClick={() => setTolakAlasan((p) => ({ ...p, [row.idx]: rs }))}>
                                    {rs}
                                  </Button>
                                ))}
                              </div>
                              <Input
                                value={atVal}
                                onChange={(e) => setTolakAlasan((p) => ({ ...p, [row.idx]: e.target.value }))}
                                placeholder="Wajib isi alasan barang tidak ikut dikirim..."
                                className="h-7 bg-white text-xs"
                                data-testid={`tolak-req-alasan-${row.idx}`}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
                <div className="min-w-0 space-y-3">
                  <div className="sticky top-14 z-[15] -mx-1 flex flex-wrap items-center gap-2 bg-background/95 px-1 py-2 backdrop-blur">
                    <div className="relative min-w-[220px] flex-1">
                      <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                      <Input value={kirimQ} onChange={(e) => setKirimQ(e.target.value)} placeholder="Scan / cari no. stok, merk, seri, supplier..." className="pl-8" data-testid="kirim-search" />
                    </div>
                    <Select value={kirimLok} onValueChange={(v) => setKirimLok(String(v))}>
                      <SelectTrigger className="w-48 text-xs">
                        <SelectValue>
                          {(v) => v === "__all__" ? "Semua Lokasi (Toko + Gudang)" : (kirimLokasiOpts.find((l) => l.id === v)?.nama_lokasi ?? "Lokasi")}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__">Semua Lokasi (Toko + Gudang)</SelectItem>
                        {kirimLokasiOpts.map((l) => <SelectItem key={l.id} value={l.id}>{l.nama_lokasi}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span>
                      Tip: Klik 1 unit, lalu tahan <kbd className="rounded border bg-muted px-1 py-0.5 font-mono text-[10px] font-semibold text-foreground">Shift</kbd> + Klik unit lain untuk pilih / batal pilih berurutan.
                    </span>
                    {kirimSel.length > 0 && (
                      <button
                        type="button"
                        className="font-medium text-rose-700 hover:underline"
                        onClick={() => { setKirimSel([]); lastKirimAnchorRef.current = null; }}
                      >
                        Kosongkan pilihan ({kirimSel.length})
                      </button>
                    )}
                  </div>

                  <div className="overflow-hidden rounded-lg border bg-card">
                    <Table containerClassName="max-h-[calc(100vh-12.5rem)] min-h-[280px] overflow-y-auto">
                      <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_0_var(--border)] [&_th]:bg-card">
                        <TableRow>
                          <TableHead className="w-10" />
                          <TableHead>No. Stok</TableHead>
                          <TableHead>Barang</TableHead>
                          <TableHead>Supplier</TableHead>
                          <TableHead>Asal Lokasi</TableHead>
                          <TableHead>Label</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {kirimStockQ.isLoading && <TableRow><TableCell colSpan={6} className="text-muted-foreground">Memuat stok cabang ini...</TableCell></TableRow>}
                        {kirimStockQ.isError && <TableRow><TableCell colSpan={6} className="text-destructive">{errMsg(kirimStockQ.error)}</TableCell></TableRow>}
                        {!kirimStockQ.isLoading && !kirimUnits.length && (
                          <TableRow><TableCell colSpan={6} className="py-6 text-center text-sm text-muted-foreground">Tidak ada unit siap kirim.</TableCell></TableRow>
                        )}
                        {kirimUnits.map((u) => {
                          const checked = kirimSel.includes(u.id);
                          const isRef = !!activeReq && reqRefSet.has(u.no_stok);
                          const isReqTipe = !!activeReq && reqTipeSet.has(u.tipe_id);
                          const tipeStat = reqTipeNeedMap.get(u.tipe_id);
                          const tipeFulfilled = !!tipeStat && tipeStat.picked >= tipeStat.need;
                          const tipeOver = !!tipeStat && tipeStat.picked > tipeStat.need;
                          const isReplacing = reqEval.replacementUnitMap.has(u.id);

                          const rowCls = checked
                            ? isReplacing
                              ? "bg-amber-50/95 hover:bg-amber-100/80"
                              : isReqTipe
                                ? "bg-emerald-100/75 hover:bg-emerald-100"
                                : "bg-emerald-50/80 hover:bg-emerald-100/70"
                            : isReqTipe && tipeFulfilled
                              ? "bg-muted/35 opacity-60 hover:opacity-100"
                              : isRef
                                ? "bg-sky-100/90 hover:bg-sky-100"
                                : isReqTipe
                                  ? "bg-sky-50/80 hover:bg-sky-100/70"
                                  : "";

                          return (
                            <TableRow
                              key={u.id}
                              className={`cursor-pointer transition-colors ${rowCls}`}
                              onMouseDown={(e) => {
                                kirimShiftRef.current = e.shiftKey;
                                if (e.shiftKey) e.preventDefault();
                              }}
                              onClick={(e) => toggleKirimUnit(u.id, e.shiftKey)}
                            >
                              <TableCell onClick={(e) => e.stopPropagation()}>
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={() => toggleKirimUnit(u.id, kirimShiftRef.current)}
                                  data-testid={`kirim-check-${u.no_stok}`}
                                />
                              </TableCell>
                              <TableCell className="whitespace-nowrap">
                                <div className="font-mono text-xs">{u.no_stok}</div>
                                {checked && isReplacing && (
                                  <span className="mt-0.5 inline-flex rounded border border-amber-400 bg-amber-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-amber-950">
                                    Pengganti
                                  </span>
                                )}
                                {checked && !isReplacing && isReqTipe && (
                                  <span className="mt-0.5 inline-flex items-center gap-1 font-sans text-[10px]">
                                    <span className="rounded border border-emerald-400 bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-900">
                                      Terpilih
                                    </span>
                                    {tipeOver && (
                                      <span className="rounded border border-amber-300 bg-amber-50 px-1 py-0.5 font-medium text-amber-900">
                                        Lebih
                                      </span>
                                    )}
                                  </span>
                                )}
                                {checked && !isReqTipe && (
                                  <span className="mt-0.5 inline-flex rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 font-sans text-[10px] font-medium text-emerald-800">
                                    Tambahan
                                  </span>
                                )}
                                {!checked && isReqTipe && tipeFulfilled && (
                                  <span className="mt-0.5 inline-flex rounded border border-zinc-300 bg-white px-1.5 py-0.5 font-sans text-[10px] font-medium text-zinc-600">
                                    Sudah cukup
                                  </span>
                                )}
                                {!checked && isReqTipe && !tipeFulfilled && (
                                  <span className={`mt-0.5 inline-flex rounded border px-1.5 py-0.5 font-sans text-[10px] font-semibold ${isRef ? "border-sky-400 bg-sky-200/80 text-sky-950" : "border-sky-300 bg-white text-sky-900"}`}>
                                    Diminta{tipeStat ? ` (${tipeStat.picked}/${tipeStat.need})` : ""}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell>
                                <div className="text-sm font-medium">{u.merk_nama} {u.seri_barang} {u.warna}</div>
                                {u.keterangan_spek && <div className="text-xs text-muted-foreground">{u.keterangan_spek}</div>}
                              </TableCell>
                              <TableCell className="text-xs">
                                <span className="font-mono font-semibold">{u.supplier_kode}</span>
                                {u.supplier?.nama_supplier && <div className="text-muted-foreground">{u.supplier.nama_supplier}</div>}
                              </TableCell>
                              <TableCell className="text-xs">{u.lokasi.nama_lokasi}</TableCell>
                              <TableCell>{labelCetakBadge(u.status_cetak)}</TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </div>

                <div className="flex flex-col rounded-lg border bg-card p-3.5 shadow-sm lg:sticky lg:top-[4.25rem] lg:max-h-[calc(100vh-5rem)]">
                  <div className="shrink-0 border-b pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-sm font-semibold">
                        Surat Jalan (
                        {selectedSummary.length > 0 ? `${selectedSummary.length} tipe ? ` : ""}
                        {kirimSel.length} unit)
                      </div>
                      {kirimSel.length > 0 && (
                        <button
                          type="button"
                          onClick={() => { setKirimSel([]); lastKirimAnchorRef.current = null; }}
                          className="shrink-0 text-[11px] font-medium text-rose-700 hover:underline"
                        >
                          Kosongkan
                        </button>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span>Asal: <b>{cabLabel(activeReq ? activeReq.cabang_asal_id : cabangId)}</b></span>
                      {kirimHiddenCount > 0 && (
                        <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium leading-none text-amber-800">
                          {kirimHiddenCount} di luar filter
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto py-2.5 pr-1">
                    {kirimSel.length === 0 ? (
                      <div className="rounded border border-dashed px-2.5 py-2.5 text-center text-[11px] text-muted-foreground">
                        Belum ada unit dipilih. Centang di tabel kiri{activeReq ? " (baris biru = diminta)" : ""}.
                      </div>
                    ) : (
                      <div className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5" data-testid="kirim-summary-list">
                        {selectedSummary.map((g) => (
                          <div key={g.tipe_id} className="rounded border bg-muted/20 px-2.5 py-1.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="min-w-0 truncate font-medium text-foreground" title={g.nama}>
                                {g.nama}
                              </span>
                              <div className="flex shrink-0 items-center gap-1">
                                <span className="tnum rounded bg-background px-1.5 py-0.5 text-[11px] font-bold ring-1 ring-border">
                                  {g.count}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => removeTipeFromKirim(g.unitIds)}
                                  className="rounded p-0.5 text-muted-foreground hover:bg-rose-50 hover:text-rose-700"
                                  title={`Hapus semua ${g.nama}`}
                                  aria-label={`Hapus ${g.nama}`}
                                >
                                  <X className="size-3.5" />
                                </button>
                              </div>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
                              {g.supplierList.map(([sup, cnt]) => (
                                <span
                                  key={sup}
                                  className="rounded border border-border/80 bg-background px-1.5 py-0.5 font-mono text-muted-foreground"
                                >
                                  {sup}: <b className="text-foreground">{cnt}</b>
                                </span>
                              ))}
                              {g.belumCetak > 0 && (
                                <span className="text-amber-700">? {g.belumCetak} blm cetak</span>
                              )}
                            </div>
                          </div>
                        ))}
                        {kirimMissingCount > 0 && (
                          <div className="px-1 text-[11px] text-muted-foreground">
                            +{kirimMissingCount} unit lain (memuat detail...)
                          </div>
                        )}
                      </div>
                    )}

                    <div className="space-y-1">
                      <Label className="text-xs">Cabang Tujuan</Label>
                      <Select value={activeReq ? activeReq.cabang_tujuan_id : kirimTujuanId} onValueChange={(v) => setKirimTujuanId(String(v))} disabled={!!activeReq}>
                        <SelectTrigger className="h-8 text-xs" data-testid="kirim-tujuan-select">
                          <SelectValue>{(v) => cabLabel(String(v))}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {otherCabs.map((c) => <SelectItem key={c.id} value={c.id}>{c.kode_cabang} - {c.nama_cabang}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Nama Supir / Kurir (opsional)</Label>
                      <Input className="h-8 text-xs" value={namaSupir} onChange={(e) => setNamaSupir(e.target.value)} placeholder="Contoh: Joko" data-testid="kirim-supir" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Catatan Surat Jalan (opsional)</Label>
                      <Textarea rows={2} className="min-h-[54px] text-xs" value={kirimCatatan} onChange={(e) => setKirimCatatan(e.target.value)} placeholder="Contoh: titip sekalian kabel..." />
                    </div>
                  </div>

                  <div className="shrink-0 space-y-2 border-t pt-2.5">
                    {kirimBelumCetak > 0 && (
                      <div className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-snug text-amber-900">
                        <b>{kirimBelumCetak} unit Belum Dicetak.</b> Tetap bisa dicetak dari TL atau TB setelah SJ dibuat.
                      </div>
                    )}
                    <div className="text-[11px] leading-snug text-muted-foreground">
                      Unit langsung dikunci <b>Dalam Perjalanan</b> (tanpa PIN Owner).
                    </div>
                    <Button
                      className="w-full"
                      disabled={kirimBlocked}
                      onClick={() => submitKirim.mutate()}
                      data-testid="kirim-submit"
                    >
                      <CheckCircle2 className="size-4" />
                      {submitKirim.isPending ? "Memproses..." : `Kirim & Buat Surat Jalan (${kirimSel.length})`}
                    </Button>
                    {kirimSel.length > 0 && activeReq && reqEval.missingGanti.length > 0 && (
                      <p className="text-center text-[11px] text-amber-800">
                        Lengkapi alasan ganti unit di banner atas ({reqEval.missingGanti.join(", ")}).
                      </p>
                    )}
                    {kirimSel.length > 0 && activeReq && reqEval.missingTolak.length > 0 && (
                      <p className="text-center text-[11px] text-rose-700">
                        Lengkapi alasan barang request yang kurang / tidak dikirim di banner atas.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {detailId && (
        <DetailDialog
          mutasiId={detailId}
          onClose={() => setDetailId(null)}
          onProsesRequest={handleProsesRequest}
        />
      )}
    </div>
  );
}
