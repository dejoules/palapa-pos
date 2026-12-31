import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { apiGet, errMsg } from "@/lib/api";
import type { PengaturanCetak } from "@/lib/types";
import { Button } from "@/components/ui/button";

type SortMode = "barang" | "lokasi";

type SjReqItem = {
  merk_nama?: string | null;
  seri_barang: string;
  qty: number;
  qty_dikirim?: number;
  qty_ditolak?: number;
  no_stok_ref?: string | null;
  status_req?: string;
  alasan_tolak?: string | null;
};

type SjItem = {
  id: string;
  no_stok: string;
  tipe_id?: string | null;
  merk_nama: string | null;
  seri_barang: string;
  keterangan_spek: string | null;
  warna: string | null;
  supplier_kode: string | null;
  supplier_nama: string | null;
  lokasi_asal_nama: string | null;
  lokasi_asal_jenis: string | null;
  status_cetak_asal: string | null;
  status_item: string;
  alasan_batal: string | null;
  diganti_dari_no_stok?: string | null;
  alasan_ganti?: string | null;
};

type SjSubGroup = {
  key: string;
  merk_nama: string | null;
  seri_barang: string;
  warna: string | null;
  keterangan_spek: string | null;
  supplier_kode: string | null;
  supplier_nama: string | null;
  lokasi_asal_nama: string | null;
  lokasi_asal_jenis: string | null;
  units: SjItem[];
  printedUnits: SjItem[];
  unprintedUnits: SjItem[];
  belumCetak: number;
  diterimaCount: number;
  batalCount: number;
  perjalananCount: number;
};

type SjTipeGroup = {
  key: string;
  labelUrut: string;
  merk_nama: string | null;
  seri_barang: string;
  warna: string | null;
  keterangan_spek: string | null;
  totalUnits: number;
  distinctSuppliers: number;
  distinctLokasi: number;
  subGroups: SjSubGroup[];
};

type SjLokasiSection = {
  key: string;
  nama: string;
  jenis: string | null;
  totalUnits: number;
  rows: SjSubGroup[];
};

type SjDetail = {
  id: string;
  no_dokumen: string;
  no_request: string | null;
  status: string;
  nama_supir: string | null;
  catatan: string | null;
  alasan_batal: string | null;
  dikirim_by_nama: string | null;
  dikirim_at: string | null;
  diterima_by_nama: string | null;
  diterima_at: string | null;
  cabang_asal: { kode_cabang: string; nama_cabang: string; alamat_cabang?: string | null; wa_cabang?: string | null } | null;
  cabang_tujuan: { kode_cabang: string; nama_cabang: string; alamat_cabang?: string | null; wa_cabang?: string | null } | null;
  request_items?: SjReqItem[];
  items: SjItem[];
};

function fmtTgl(iso: string | null | undefined) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("id-ID", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function namaBarang(merk: string | null, seri: string, warna: string | null) {
  return [merk, seri, warna].map((x) => (x ?? "").trim()).filter(Boolean).join(" ");
}

function lokasiRank(jenis: string | null | undefined, nama: string | null | undefined) {
  const j = (jenis ?? "").trim().toLowerCase();
  const n = (nama ?? "").trim().toLowerCase();
  if (j === "toko" || n === "toko" || n.startsWith("toko ")) return 0;
  return 1;
}

function makeSubGroup(key: string, it: SjItem): SjSubGroup {
  return {
    key,
    merk_nama: it.merk_nama,
    seri_barang: it.seri_barang,
    warna: it.warna,
    keterangan_spek: it.keterangan_spek,
    supplier_kode: it.supplier_kode,
    supplier_nama: it.supplier_nama,
    lokasi_asal_nama: it.lokasi_asal_nama,
    lokasi_asal_jenis: it.lokasi_asal_jenis,
    units: [],
    printedUnits: [],
    unprintedUnits: [],
    belumCetak: 0,
    diterimaCount: 0,
    batalCount: 0,
    perjalananCount: 0,
  };
}

function pushUnitToSub(sub: SjSubGroup, it: SjItem) {
  sub.units.push(it);
  if (it.status_cetak_asal === "Belum Dicetak") {
    sub.unprintedUnits.push(it);
    sub.belumCetak += 1;
  } else {
    sub.printedUnits.push(it);
  }
  if (it.status_item === "Diterima") sub.diterimaCount += 1;
  else if (it.status_item === "Dibatalkan") sub.batalCount += 1;
  else sub.perjalananCount += 1;
}

function finalizeSub(sub: SjSubGroup): SjSubGroup {
  const cmp = (a: SjItem, b: SjItem) => a.no_stok.localeCompare(b.no_stok);
  return {
    ...sub,
    units: [...sub.units].sort(cmp),
    printedUnits: [...sub.printedUnits].sort(cmp),
    unprintedUnits: [...sub.unprintedUnits].sort(cmp),
  };
}

function tipeKeyOf(it: SjItem) {
  return [
    (it.tipe_id ?? "").trim(),
    (it.merk_nama ?? "").trim().toLowerCase(),
    (it.seri_barang ?? "").trim().toLowerCase(),
    (it.warna ?? "").trim().toLowerCase(),
    (it.keterangan_spek ?? "").trim().toLowerCase(),
  ].join("||");
}

function groupByBarang(items: SjItem[]): SjTipeGroup[] {
  const tipeMap = new Map<string, { meta: SjItem; subs: Map<string, SjSubGroup> }>();
  for (const it of items) {
    const tKey = tipeKeyOf(it);
    let bucket = tipeMap.get(tKey);
    if (!bucket) {
      bucket = { meta: it, subs: new Map<string, SjSubGroup>() };
      tipeMap.set(tKey, bucket);
    }
    const sKey = `${tKey}__${(it.supplier_kode ?? "").trim().toUpperCase()}__${(it.lokasi_asal_nama ?? "").trim().toLowerCase()}`;
    let sub = bucket.subs.get(sKey);
    if (!sub) {
      sub = makeSubGroup(sKey, it);
      bucket.subs.set(sKey, sub);
    }
    pushUnitToSub(sub, it);
  }

  return Array.from(tipeMap.entries())
    .map(([key, bucket]) => {
      const subGroups = Array.from(bucket.subs.values())
        .map(finalizeSub)
        .sort((a, b) => {
          const ra = lokasiRank(a.lokasi_asal_jenis, a.lokasi_asal_nama);
          const rb = lokasiRank(b.lokasi_asal_jenis, b.lokasi_asal_nama);
          if (ra !== rb) return ra - rb;
          const locCmp = (a.lokasi_asal_nama ?? "").localeCompare(b.lokasi_asal_nama ?? "", "id-ID");
          if (locCmp !== 0) return locCmp;
          return (a.supplier_kode ?? "").localeCompare(b.supplier_kode ?? "", "id-ID");
        });
      const distinctSuppliers = new Set(subGroups.map((s) => (s.supplier_kode ?? "-").trim().toUpperCase())).size;
      const distinctLokasi = new Set(subGroups.map((s) => (s.lokasi_asal_nama ?? "-").trim().toLowerCase())).size;
      const totalUnits = subGroups.reduce((acc, s) => acc + s.units.length, 0);
      return {
        key,
        labelUrut: namaBarang(bucket.meta.merk_nama, bucket.meta.seri_barang, bucket.meta.warna),
        merk_nama: bucket.meta.merk_nama,
        seri_barang: bucket.meta.seri_barang,
        warna: bucket.meta.warna,
        keterangan_spek: bucket.meta.keterangan_spek,
        totalUnits,
        distinctSuppliers,
        distinctLokasi,
        subGroups,
      };
    })
    .sort((a, b) => a.labelUrut.localeCompare(b.labelUrut, "id-ID"));
}

function groupByLokasi(items: SjItem[]): SjLokasiSection[] {
  const locMap = new Map<string, { nama: string; jenis: string | null; rows: Map<string, SjSubGroup> }>();
  for (const it of items) {
    const nama = (it.lokasi_asal_nama ?? "-").trim() || "-";
    const lKey = nama.toLowerCase();
    let sec = locMap.get(lKey);
    if (!sec) {
      sec = { nama, jenis: it.lokasi_asal_jenis, rows: new Map<string, SjSubGroup>() };
      locMap.set(lKey, sec);
    }
    const rKey = `${lKey}__${tipeKeyOf(it)}__${(it.supplier_kode ?? "").trim().toUpperCase()}`;
    let row = sec.rows.get(rKey);
    if (!row) {
      row = makeSubGroup(rKey, it);
      sec.rows.set(rKey, row);
    }
    pushUnitToSub(row, it);
  }

  return Array.from(locMap.entries())
    .map(([key, sec]) => {
      const rows = Array.from(sec.rows.values())
        .map(finalizeSub)
        .sort((a, b) => {
          const nameCmp = namaBarang(a.merk_nama, a.seri_barang, a.warna).localeCompare(
            namaBarang(b.merk_nama, b.seri_barang, b.warna),
            "id-ID",
          );
          if (nameCmp !== 0) return nameCmp;
          return (a.supplier_kode ?? "").localeCompare(b.supplier_kode ?? "", "id-ID");
        });
      return {
        key,
        nama: sec.nama,
        jenis: sec.jenis,
        totalUnits: rows.reduce((acc, r) => acc + r.units.length, 0),
        rows,
      };
    })
    .sort((a, b) => {
      const ra = lokasiRank(a.jenis, a.nama);
      const rb = lokasiRank(b.jenis, b.nama);
      if (ra !== rb) return ra - rb;
      return a.nama.localeCompare(b.nama, "id-ID");
    });
}

function UnitPill({ u, showHasil, plain = false, bold = false }: { u: SjItem; showHasil: boolean; plain?: boolean; bold?: boolean }) {
  return (
    <span
      className={
        plain
          ? `inline-flex items-baseline gap-0.5 ${bold ? "font-semibold text-black" : "text-neutral-800"}`
          : "inline-flex items-baseline gap-0.5 rounded bg-neutral-100 px-1 py-px print:border print:border-neutral-300 print:bg-transparent"
      }
    >
      <span>{u.no_stok}</span>
      {showHasil && u.status_item === "Dibatalkan" && (
        <b className="font-sans text-[7.5px] text-black">(Batal)</b>
      )}
    </span>
  );
}

function SubUnitList({ sub, tujuanKode, showHasil, prefixArrow = false }: { sub: SjSubGroup; tujuanKode: string; showHasil: boolean; prefixArrow?: boolean }) {
  const isMixed = sub.belumCetak > 0 && sub.belumCetak < sub.units.length;
  const penggantiUnits = sub.units.filter((u) => !!u.diganti_dari_no_stok);

  return (
    <div className={prefixArrow ? "flex items-start gap-1" : ""}>
      {prefixArrow && <span className="mt-0.5 select-none text-[10px] leading-none text-neutral-500">&#8627;</span>}
      <div className="min-w-0 flex-1">
        {isMixed ? (
          <div className="space-y-1">
            <div className="rounded border border-dashed border-neutral-400 px-1.5 py-0.5">
              <div className="text-[8.5px] font-medium leading-tight text-neutral-700">
                &#10003; Sudah berlabel ({sub.printedUnits.length}):
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-[8px] leading-tight">
                {sub.printedUnits.map((u) => (
                  <UnitPill key={u.id} u={u} showHasil={showHasil} plain />
                ))}
              </div>
            </div>
            <div className="rounded border border-black bg-neutral-100 px-1.5 py-0.5 print:bg-transparent">
              <div className="text-[8.5px] font-bold leading-tight text-black">
                [!] Cetak di {tujuanKode} ({sub.unprintedUnits.length}):
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-[8px] leading-tight">
                {sub.unprintedUnits.map((u) => (
                  <UnitPill key={u.id} u={u} showHasil={showHasil} plain bold />
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-x-1 gap-y-0.5 font-mono text-[8px] leading-tight text-neutral-800">
            {sub.units.map((u) => (
              <UnitPill key={u.id} u={u} showHasil={showHasil} />
            ))}
          </div>
        )}

        {penggantiUnits.length > 0 && (
          <div className="mt-1 space-y-0.5 text-[8.5px] text-neutral-700">
            {penggantiUnits.map((u) => (
              <div key={`g-${u.id}`}>
                <b className="font-mono">{u.no_stok}</b> ganti dr{" "}
                <span className="font-mono">{u.diganti_dari_no_stok}</span>
                {u.alasan_ganti ? ` (${u.alasan_ganti})` : ""}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function LabelCellContent({ sub }: { sub: SjSubGroup }) {
  const total = sub.units.length;
  if (sub.belumCetak === total) {
    return <span className="font-semibold">[!] Belum ({total})</span>;
  }
  if (sub.belumCetak === 0) {
    return <span className="font-medium">&#10003; Sudah ada</span>;
  }
  return (
    <div className="leading-tight">
      <div className="font-bold">[!] Cetak {sub.belumCetak}/{total}</div>
      <div className="text-[8.5px] font-normal text-neutral-600">({sub.printedUnits.length} sdh ada)</div>
    </div>
  );
}

function HasilCellContent({ sub }: { sub: SjSubGroup }) {
  const batalUnits = sub.units.filter((u) => u.status_item === "Dibatalkan");
  return (
    <>
      <div className="font-semibold">
        {[
          sub.diterimaCount > 0 ? `${sub.diterimaCount} Diterima` : "",
          sub.batalCount > 0 ? `${sub.batalCount} Batal` : "",
          sub.perjalananCount > 0 ? `${sub.perjalananCount} Jalan` : "",
        ].filter(Boolean).join(", ")}
      </div>
      {batalUnits.map((u) => (
        <div key={`b-${u.id}`} className="mt-0.5 text-[8.5px] text-neutral-700">
          <span className="font-mono">{u.no_stok}</span>: {u.alasan_batal || "Dibatalkan"}
        </div>
      ))}
    </>
  );
}

export default function CetakSuratJalan() {
  const { id } = useParams();
  const [sortMode, setSortMode] = useState<SortMode>("barang");

  const q = useQuery({
    queryKey: ["mutasi", "detail", id],
    queryFn: () => apiGet<SjDetail>(`/mutasi/${id}`),
    enabled: !!id,
  });
  const ct = useQuery({
    queryKey: ["cetak"],
    queryFn: () => apiGet<PengaturanCetak>("/pengaturan/cetak"),
  });

  const tipeGroups = useMemo(() => groupByBarang(q.data?.items ?? []), [q.data?.items]);
  const lokasiSections = useMemo(() => groupByLokasi(q.data?.items ?? []), [q.data?.items]);
  const titikAmbil = useMemo(
    () => lokasiSections.map((sec) => ({ nama: sec.nama, count: sec.totalUnits })),
    [lokasiSections],
  );
  const totalBarisBarang = useMemo(
    () => tipeGroups.reduce((acc, g) => acc + g.subGroups.length, 0),
    [tipeGroups],
  );
  const totalBarisLokasi = useMemo(
    () => lokasiSections.reduce((acc, sec) => acc + sec.rows.length, 0),
    [lokasiSections],
  );

  if (q.isLoading) return <div className="p-8 text-sm">Memuat surat jalan...</div>;
  if (q.isError || !q.data) return <div className="p-8 text-sm text-red-700">{errMsg(q.error)}</div>;

  const d = q.data;
  const belumCetak = d.items.filter((i) => i.status_cetak_asal === "Belum Dicetak").length;
  const unfulfilledReqs = (d.request_items ?? []).filter((r) => (r.qty_ditolak ?? 0) > 0);
  const showHasil = d.status === "SEBAGIAN" || d.status === "BATAL";
  const tujuanKode = d.cabang_tujuan?.kode_cabang || "Tujuan";

  return (
    <div className="min-h-screen bg-muted/30 p-4 print:bg-white print:p-0">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-between gap-2 rounded-lg border bg-white p-3 print:hidden">
        <div className="text-sm font-medium">
          Preview Surat Jalan: <span className="font-mono">{d.no_dokumen}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-md border bg-muted/40 p-0.5 text-xs">
            <span className="px-1.5 text-[11px] text-muted-foreground">Urut:</span>
            <button
              type="button"
              onClick={() => setSortMode("barang")}
              className={`rounded px-2 py-1 font-medium transition-colors ${
                sortMode === "barang" ? "bg-black text-white" : "text-neutral-700 hover:bg-neutral-200"
              }`}
            >
              Per Barang
            </button>
            <button
              type="button"
              onClick={() => setSortMode("lokasi")}
              className={`rounded px-2 py-1 font-medium transition-colors ${
                sortMode === "lokasi" ? "bg-black text-white" : "text-neutral-700 hover:bg-neutral-200"
              }`}
            >
              Per Lokasi
            </button>
          </div>
          <Button size="sm" onClick={() => window.print()}><Printer className="size-4" /> Cetak</Button>
          <Button size="sm" variant="outline" onClick={() => window.close()}>Tutup</Button>
        </div>
      </div>

      <div className="mx-auto max-w-[210mm] bg-white p-6 text-black shadow print:max-w-none print:p-4 print:shadow-none">
        <div className="flex items-start justify-between border-b-2 border-black pb-3">
          <div className="flex items-center gap-3">
            {ct.data?.logo_data_url && (
              <img src={ct.data.logo_data_url} alt="Logo" className="h-12 object-contain" />
            )}
            <div>
              <div className="text-lg font-bold tracking-wide">{ct.data?.nama_toko || "PALAPA ELEKTRONIK SALATIGA"}</div>
              <div className="text-xs text-neutral-700">
                {d.cabang_asal?.nama_cabang}{d.cabang_asal?.alamat_cabang ? ` - ${d.cabang_asal.alamat_cabang}` : ""}
              </div>
              {d.cabang_asal?.wa_cabang && <div className="text-xs text-neutral-700">WA: {d.cabang_asal.wa_cabang}</div>}
            </div>
          </div>
          <div className="text-right">
            <div className="text-base font-bold uppercase">Surat Jalan Mutasi</div>
            <div className="font-mono text-sm font-semibold">{d.no_dokumen}</div>
            {d.no_request && <div className="font-mono text-[11px] text-neutral-600">Ref: {d.no_request}</div>}
            <div className="mt-1 inline-block rounded border border-black px-2 py-0.5 text-[11px] font-bold">{d.status}</div>
          </div>
        </div>

        <div className="my-3 grid grid-cols-2 gap-3 text-xs">
          <div className="rounded border border-neutral-400 p-2">
            <div className="text-[10px] font-bold uppercase text-neutral-600">Dari Cabang (Asal)</div>
            <div className="font-bold">{d.cabang_asal?.kode_cabang} - {d.cabang_asal?.nama_cabang}</div>
            <div>Waktu kirim: {fmtTgl(d.dikirim_at)}</div>
            <div>Admin kirim: {d.dikirim_by_nama || "-"}</div>
          </div>
          <div className="rounded border border-neutral-400 p-2">
            <div className="text-[10px] font-bold uppercase text-neutral-600">Ke Cabang (Tujuan)</div>
            <div className="font-bold">{d.cabang_tujuan?.kode_cabang} - {d.cabang_tujuan?.nama_cabang}</div>
            <div>Supir / Kurir: <b>{d.nama_supir || "-"}</b></div>
            <div>Masuk ke: <b>Toko {tujuanKode} (Ready)</b></div>
          </div>
        </div>

        {d.catatan && (
          <div className="mb-3 rounded border border-neutral-300 px-2.5 py-1.5 text-xs">
            <b>Catatan:</b> {d.catatan}
          </div>
        )}

        {sortMode === "barang" ? (
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-neutral-100">
                <th className="w-6 border border-b-2 border-black px-1 py-1.5 text-center">No</th>
                <th className="border border-b-2 border-black px-2 py-1.5 text-left">Nama Barang &amp; No. Stok</th>
                <th className="w-9 border border-b-2 border-black px-1 py-1.5 text-center">Total</th>
                <th className="w-7 border border-b-2 border-black px-1 py-1.5 text-center">Cek</th>
                <th className="w-8 border border-b-2 border-black px-1 py-1.5 text-center">Qty</th>
                <th className="w-24 border border-b-2 border-black px-1.5 py-1.5 text-left">Supplier</th>
                <th className="w-20 border border-b-2 border-black px-1.5 py-1.5 text-left">Asal Lokasi</th>
                <th className="w-[84px] border border-b-2 border-black px-1.5 py-1.5 text-left">Label</th>
                {showHasil && (
                  <th className="w-28 border border-b-2 border-black px-1.5 py-1.5 text-left">Hasil / Alasan</th>
                )}
              </tr>
            </thead>
            {tipeGroups.map((g, gIdx) => {
              const rowCount = g.subGroups.length;
              const multiParts: string[] = [];
              if (g.distinctSuppliers > 1) multiParts.push(`${g.distinctSuppliers} supplier`);
              if (g.distinctLokasi > 1) multiParts.push(`${g.distinctLokasi} lokasi`);
              const title = namaBarang(g.merk_nama, g.seri_barang, g.warna);

              return (
                <tbody key={g.key} className="print:break-inside-avoid">
                  {g.subGroups.map((sub, sIdx) => {
                    const isFirst = sIdx === 0;
                    const topBorder = isFirst
                      ? "border-t-2 border-t-black"
                      : "border-t border-t-dashed border-t-neutral-400";
                    const sideCell = `border border-black ${topBorder} px-1.5 py-1.5`;

                    return (
                      <tr key={sub.key} className="align-top">
                        {isFirst && (
                          <td
                            rowSpan={rowCount}
                            className="border border-t-2 border-black px-1 py-1.5 text-center font-medium tabular-nums"
                          >
                            {gIdx + 1}
                          </td>
                        )}
                        <td className={`border border-black ${topBorder} px-2 py-1.5`}>
                          {isFirst && (
                            <div className="mb-1">
                              <div className="flex flex-wrap items-baseline gap-x-1.5 leading-snug">
                                <span className="font-semibold">{title}</span>
                                {multiParts.length > 0 && (
                                  <span className="text-[9.5px] font-medium italic text-neutral-600">
                                    ({multiParts.join(", ")})
                                  </span>
                                )}
                              </div>
                              {g.keterangan_spek && (
                                <div className="text-[9.5px] text-neutral-600">{g.keterangan_spek}</div>
                              )}
                            </div>
                          )}
                          <SubUnitList
                            sub={sub}
                            tujuanKode={tujuanKode}
                            showHasil={showHasil}
                            prefixArrow={rowCount > 1}
                          />
                        </td>
                        {isFirst && (
                          <td
                            rowSpan={rowCount}
                            className="border border-t-2 border-black px-1 py-1.5 text-center text-sm font-bold tabular-nums"
                          >
                            {g.totalUnits}
                          </td>
                        )}
                        <td className={`border border-black ${topBorder} px-1 py-1.5 text-center`}>
                          <span className="mt-0.5 inline-block size-3.5 border border-black align-middle" />
                        </td>
                        <td className={`border border-black ${topBorder} px-1 py-1.5 text-center font-bold tabular-nums`}>
                          {sub.units.length}
                        </td>
                        <td className={sideCell}>
                          <span className="font-mono font-bold">{sub.supplier_kode || "-"}</span>
                          {sub.supplier_nama && (
                            <div className="text-[9.5px] leading-tight text-neutral-700">{sub.supplier_nama}</div>
                          )}
                        </td>
                        <td className={`${sideCell} leading-tight`}>{sub.lokasi_asal_nama || "-"}</td>
                        <td className={`${sideCell} whitespace-nowrap text-[10px]`}>
                          <LabelCellContent sub={sub} />
                        </td>
                        {showHasil && (
                          <td className={`${sideCell} text-[9.5px]`}>
                            <HasilCellContent sub={sub} />
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              );
            })}
          </table>
        ) : (
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-neutral-100">
                <th className="w-6 border border-b-2 border-black px-1 py-1.5 text-center">No</th>
                <th className="w-7 border border-b-2 border-black px-1 py-1.5 text-center">Cek</th>
                <th className="border border-b-2 border-black px-2 py-1.5 text-left">Nama Barang &amp; No. Stok</th>
                <th className="w-9 border border-b-2 border-black px-1 py-1.5 text-center">Qty</th>
                <th className="w-24 border border-b-2 border-black px-1.5 py-1.5 text-left">Supplier</th>
                <th className="w-[84px] border border-b-2 border-black px-1.5 py-1.5 text-left">Label</th>
                {showHasil && (
                  <th className="w-28 border border-b-2 border-black px-1.5 py-1.5 text-left">Hasil / Alasan</th>
                )}
              </tr>
            </thead>
            {lokasiSections.map((sec) => {
              const offsetBefore = lokasiSections
                .slice(0, lokasiSections.indexOf(sec))
                .reduce((acc, s) => acc + s.rows.length, 0);
              return (
                <tbody key={sec.key}>
                  <tr className="bg-neutral-100 print:break-after-avoid">
                    <td
                      colSpan={showHasil ? 7 : 6}
                      className="border border-t-2 border-black px-2 py-1 text-[11px] font-bold uppercase tracking-wide"
                    >
                      &#9656; Titik Ambil: {sec.nama}{" "}
                      <span className="font-normal normal-case text-neutral-700">({sec.totalUnits} unit)</span>
                    </td>
                  </tr>
                  {sec.rows.map((sub, rIdx) => (
                    <tr key={sub.key} className="align-top print:break-inside-avoid">
                      <td className="border border-black px-1 py-1.5 text-center tabular-nums">
                        {offsetBefore + rIdx + 1}
                      </td>
                      <td className="border border-black px-1 py-1.5 text-center">
                        <span className="mt-0.5 inline-block size-3.5 border border-black align-middle" />
                      </td>
                      <td className="border border-black px-2 py-1.5">
                        <div className="mb-1">
                          <div className="font-semibold leading-snug">
                            {namaBarang(sub.merk_nama, sub.seri_barang, sub.warna)}
                          </div>
                          {sub.keterangan_spek && (
                            <div className="text-[9.5px] text-neutral-600">{sub.keterangan_spek}</div>
                          )}
                        </div>
                        <SubUnitList sub={sub} tujuanKode={tujuanKode} showHasil={showHasil} />
                      </td>
                      <td className="border border-black px-1 py-1.5 text-center text-sm font-bold tabular-nums">
                        {sub.units.length}
                      </td>
                      <td className="border border-black px-1.5 py-1.5">
                        <span className="font-mono font-bold">{sub.supplier_kode || "-"}</span>
                        {sub.supplier_nama && (
                          <div className="text-[9.5px] leading-tight text-neutral-700">{sub.supplier_nama}</div>
                        )}
                      </td>
                      <td className="whitespace-nowrap border border-black px-1.5 py-1.5 text-[10px]">
                        <LabelCellContent sub={sub} />
                      </td>
                      {showHasil && (
                        <td className="border border-black px-1.5 py-1.5 text-[9.5px]">
                          <HasilCellContent sub={sub} />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
        )}

        <div className="mt-2 space-y-0.5 text-xs">
          <div>
            Total:{" "}
            <b>
              {sortMode === "barang"
                ? totalBarisBarang !== tipeGroups.length
                  ? `${tipeGroups.length} tipe / ${totalBarisBarang} baris (${d.items.length} unit)`
                  : `${tipeGroups.length} tipe (${d.items.length} unit)`
                : `${totalBarisLokasi} baris (${d.items.length} unit)`}
            </b>
            {belumCetak > 0 && (
              <span className="ml-2 font-semibold">
                ({belumCetak} unit belum ditempel label - cetak mandiri di {tujuanKode} bila belum dicetak dari asal)
              </span>
            )}
          </div>
          {titikAmbil.length > 0 && (
            <div className="text-[11px] text-neutral-700">
              <b>Titik ambil:</b>{" "}
              {titikAmbil.map((t) => `${t.nama} (${t.count})`).join(" \u00b7 ")}
            </div>
          )}
        </div>

        {unfulfilledReqs.length > 0 && (
          <div className="mt-3 rounded border border-neutral-500 p-2 text-xs">
            <div className="mb-1 text-[10px] font-bold uppercase">Barang Request Tidak Dikirim / Kurang:</div>
            <ul className="list-disc space-y-0.5 pl-4">
              {unfulfilledReqs.map((r, i) => (
                <li key={i}>
                  <b>{r.qty_ditolak}x</b> {r.merk_nama} {r.seri_barang}
                  {r.no_stok_ref ? ` (ref ${r.no_stok_ref})` : ""} - Alasan: {r.alasan_tolak || "-"}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-8 grid grid-cols-3 gap-6 text-center text-xs">
          <div>
            <div>Pengirim (Admin Asal)</div>
            <div className="h-16" />
            <div className="border-t border-black pt-1 font-medium">{d.dikirim_by_nama || "(.......................)"}</div>
          </div>
          <div>
            <div>Supir / Kurir</div>
            <div className="h-16" />
            <div className="border-t border-black pt-1 font-medium">{d.nama_supir || "(.......................)"}</div>
          </div>
          <div>
            <div>Penerima (Admin Tujuan)</div>
            <div className="h-16" />
            <div className="border-t border-black pt-1 font-medium">{d.diterima_by_nama || "(.......................)"}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
