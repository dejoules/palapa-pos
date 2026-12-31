import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { apiGet, errMsg } from "@/lib/api";
import type { PengaturanCetak } from "@/lib/types";
import { Button } from "@/components/ui/button";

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

export default function CetakSuratJalan() {
  const { id } = useParams();
  const q = useQuery({
    queryKey: ["mutasi", "detail", id],
    queryFn: () => apiGet<SjDetail>(`/mutasi/${id}`),
    enabled: !!id,
  });
  const ct = useQuery({
    queryKey: ["cetak"],
    queryFn: () => apiGet<PengaturanCetak>("/pengaturan/cetak"),
  });

  if (q.isLoading) return <div className="p-8 text-sm">Memuat surat jalan...</div>;
  if (q.isError || !q.data) return <div className="p-8 text-sm text-red-700">{errMsg(q.error)}</div>;
  const d = q.data;
  const belumCetak = d.items.filter((i) => i.status_cetak_asal === "Belum Dicetak").length;
  const unfulfilledReqs = (d.request_items ?? []).filter((r) => (r.qty_ditolak ?? 0) > 0);

  return (
    <div className="min-h-screen bg-muted/30 p-4 print:bg-white print:p-0">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between gap-2 rounded-lg border bg-white p-3">
        <div className="text-sm font-medium">Preview Surat Jalan: <span className="font-mono">{d.no_dokumen}</span></div>
        <div className="flex gap-2">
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
            <div>Masuk ke: <b>Toko {d.cabang_tujuan?.kode_cabang} (Ready)</b></div>
          </div>
        </div>

        {d.catatan && (
          <div className="mb-3 rounded border border-neutral-300 px-2.5 py-1.5 text-xs">
            <b>Catatan:</b> {d.catatan}
          </div>
        )}

        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-neutral-100">
              <th className="w-7 border border-black px-1.5 py-1.5 text-center">No</th>
              <th className="w-8 border border-black px-1 py-1.5 text-center">Cek</th>
              <th className="border border-black px-1.5 py-1.5 text-left">No. Stok</th>
              <th className="border border-black px-1.5 py-1.5 text-left">Nama Barang / Warna / Spek</th>
              <th className="border border-black px-1.5 py-1.5 text-left">Supplier</th>
              <th className="border border-black px-1.5 py-1.5 text-left">Asal Lokasi</th>
              <th className="border border-black px-1.5 py-1.5 text-left">Label</th>
              {(d.status === "SEBAGIAN" || d.status === "BATAL") && (
                <th className="border border-black px-1.5 py-1.5 text-left">Hasil / Alasan</th>
              )}
            </tr>
          </thead>
          <tbody>
            {d.items.map((it, idx) => (
              <tr key={it.id}>
                <td className="border border-black px-1.5 py-1.5 text-center">{idx + 1}</td>
                <td className="border border-black px-1 py-1.5 text-center">
                  <span className="inline-block size-3.5 border border-black align-middle" />
                </td>
                <td className="whitespace-nowrap border border-black px-1.5 py-1.5">
                  <div className="font-mono text-[11px] font-semibold">{it.no_stok}</div>
                  {it.diganti_dari_no_stok && (
                    <div className="text-[10px] text-neutral-700">
                      <b>Ganti dr:</b> <span className="font-mono">{it.diganti_dari_no_stok}</span>
                      {it.alasan_ganti ? ` (${it.alasan_ganti})` : ""}
                    </div>
                  )}
                </td>
                <td className="border border-black px-1.5 py-1.5">
                  <div className="font-semibold">{it.merk_nama} {it.seri_barang} {it.warna}</div>
                  {it.keterangan_spek && <div className="text-[10px] text-neutral-600">{it.keterangan_spek}</div>}
                </td>
                <td className="border border-black px-1.5 py-1.5">
                  <span className="font-mono font-bold">{it.supplier_kode || "-"}</span>
                  {it.supplier_nama && <div className="text-[10px] text-neutral-700">{it.supplier_nama}</div>}
                </td>
                <td className="border border-black px-1.5 py-1.5">{it.lokasi_asal_nama || "-"}</td>
                <td className="whitespace-nowrap border border-black px-1.5 py-1.5 font-semibold">
                  {it.status_cetak_asal === "Belum Dicetak" ? "[!] Belum Dicetak" : "Sudah Dicetak"}
                </td>
                {(d.status === "SEBAGIAN" || d.status === "BATAL") && (
                  <td className="border border-black px-1.5 py-1.5 text-[11px]">
                    <b>{it.status_item}</b>
                    {it.alasan_batal && <div>{it.alasan_batal}</div>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-2 flex items-center justify-between text-xs">
          <div>
            Total: <b>{d.items.length} unit</b>
            {belumCetak > 0 && <span className="ml-3 font-semibold">({belumCetak} unit belum ditempel label - cetak mandiri di tujuan bila belum dicetak dari asal)</span>}
          </div>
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
