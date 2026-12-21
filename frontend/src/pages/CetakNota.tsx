import { useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { apiGet, apiPost, errMsg } from "@/lib/api";
import { rupiah, tglWIB } from "@/lib/format";
import type { Penjualan } from "@/lib/types";
import { Button } from "@/components/ui/button";

function Kop({ p, small }: { p: Penjualan; small?: boolean }) {
  const set = p.pengaturan;
  return (
    <div className={small ? "text-center" : "flex items-start justify-between gap-4"}>
      <div className={small ? "flex flex-col items-center" : "flex items-center gap-3"}>
        {set?.logo_data_url ? <img src={set.logo_data_url} alt="Logo" className={small ? "mb-1 h-10 object-contain" : "h-12 object-contain"} /> : (
          <div className="flex gap-1"><span className="size-2.5 rounded-full bg-red-500" /><span className="size-2.5 rounded-full bg-amber-400" /><span className="size-2.5 rounded-full bg-sky-500" /></div>
        )}
        <div>
          <div className={small ? "text-[11pt] font-bold" : "text-[14pt] font-bold tracking-wide"}>{set?.nama_toko ?? "PALAPA ELEKTRONIK SALATIGA"}</div>
          <div className="text-[8pt]">{p.cabang?.nama_cabang} · {p.cabang?.alamat_cabang}</div>
          {p.cabang?.wa_cabang && <div className="text-[8pt]">WA: {p.cabang.wa_cabang}</div>}
        </div>
      </div>
      {!small && (
        <div className="text-right text-[9pt]">
          <div className="text-[13pt] font-bold">NOTA PENJUALAN</div>
          <div className="font-mono">{p.no_nota}</div>
          <div>{tglWIB(p.waktu, true)}</div>
        </div>
      )}
    </div>
  );
}

type NotaLine = {
  key: string;
  nama_item: string;
  keterangan_spek: string | null;
  satuan: string | null;
  harga_deal: number;
  qty: number;
  subtotal: number;
  ns_list: string[];
};

function groupNotaItems(items: Penjualan["items"]): NotaLine[] {
  const map = new Map<string, NotaLine>();
  const out: NotaLine[] = [];
  for (const i of items) {
    const jenis = (i as { jenis_item?: string }).jenis_item ?? "";
    const key = [
      jenis.trim().toUpperCase(),
      (i.nama_item ?? "").trim().toUpperCase(),
      (i.keterangan_spek ?? "").trim().toUpperCase(),
      (i.satuan ?? "").trim().toUpperCase(),
      Number(i.harga_deal),
    ].join("|");
    let g = map.get(key);
    if (!g) {
      g = {
        key: `${key}|${i.id}`,
        nama_item: i.nama_item,
        keterangan_spek: i.keterangan_spek ?? null,
        satuan: i.satuan ?? null,
        harga_deal: Number(i.harga_deal),
        qty: 0,
        subtotal: 0,
        ns_list: [],
      };
      map.set(key, g);
      out.push(g);
    }
    g.qty = Number((g.qty + Number(i.qty)).toFixed(2));
    g.subtotal += Number(i.subtotal);
    if (i.no_seri_garansi && !g.ns_list.includes(i.no_seri_garansi)) {
      g.ns_list.push(i.no_seri_garansi);
    }
  }
  return out;
}

function gabungBayarNota(bayar: Penjualan["bayar"]) {
  const map = new Map<string, { label: string; nominal: number }>();
  for (const b of bayar) {
    const label = (b.nama_nota ?? "").trim() || b.metode_nama;
    const key = label.toLowerCase();
    const ex = map.get(key);
    if (ex) ex.nominal += Number(b.nominal) || 0;
    else map.set(key, { label, nominal: Number(b.nominal) || 0 });
  }
  return Array.from(map.values());
}

function NotaBesar({ p, copy }: { p: Penjualan; copy: boolean }) {
  const sales = [p.sales1, p.sales2].filter(Boolean).join(" / ");
  return (
    <div className="nota-besar relative mx-auto h-[5.5in] w-[9.5in] overflow-hidden bg-white p-[0.3in] text-[9pt] text-black" data-testid="nota-besar">
      {copy && <div className="absolute right-[2.4in] top-[0.3in] rotate-[-8deg] rounded border-2 border-black px-2 py-0.5 text-[10pt] font-bold">COPY / CETAK ULANG</div>}
      <Kop p={p} />
      <div className="mt-2 grid grid-cols-[1fr_auto] gap-4 border-y border-black py-1.5">
        <div>
          <div><b>Kepada:</b> {p.nama_pembeli} {p.hp_pembeli ? `· ${p.hp_pembeli}` : ""}</div>
          <div>{p.alamat_pembeli}</div>
        </div>
        <div className="text-right">
          <span className="mr-2 rounded border border-black px-1.5 font-bold">{p.pengiriman}</span>
          {sales && <span>Sales: <b>{sales}</b></span>}
          <div>Bayar: {gabungBayarNota(p.bayar).map((b) => b.label).join(" + ")}</div>
        </div>
      </div>
      <table className="mt-1 w-full border-collapse">
        <thead><tr className="border-b border-black text-left"><th className="w-6 py-0.5">No</th><th>Nama Barang / Spesifikasi</th><th className="w-12 text-right">Qty</th><th className="w-28 text-right">Harga</th><th className="w-28 text-right">Jumlah</th></tr></thead>
        <tbody>
          {groupNotaItems(p.items).map((g, idx) => (
            <tr key={g.key} className="align-top">
              <td className="py-0.5">{idx + 1}</td>
              <td>
                <b>{g.nama_item}</b>{g.keterangan_spek ? ` — ${g.keterangan_spek}` : ""}
                {g.ns_list.length > 0 && <div className="font-mono text-[8pt]">NS: {g.ns_list.join(", ")}</div>}
              </td>
              <td className="text-right">{g.qty} {g.satuan === "Unit" ? "" : (g.satuan ?? "")}</td>
              <td className="text-right">{rupiah(g.harga_deal)}</td>
              <td className="text-right">{rupiah(g.subtotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-1 flex justify-between border-t border-black pt-1">
        <div className="max-w-[5.5in] text-[8pt]">
          {p.catatan && <div><b>Catatan:</b> {p.catatan}</div>}
          {p.perjanjian_retur && <div><b>Retur:</b> {p.perjanjian_retur}</div>}
          <div className="mt-1 italic">{p.pengaturan?.perhatian_nota_besar}</div>
        </div>
        <div className="text-right text-[12pt] font-bold">TOTAL {rupiah(p.total)}</div>
      </div>
      <div className="absolute inset-x-[0.3in] bottom-[0.3in] flex justify-between text-center text-[9pt]">
        <div className="w-48">Penerima / Pembeli<div className="mt-10 border-t border-black" /></div>
        <div className="w-48">Hormat Kami,<div className="mt-10 border-t border-black" /></div>
      </div>
    </div>
  );
}

function NotaKecil({ p, copy, width }: { p: Penjualan; copy: boolean; width: 58 | 80 }) {
  const sales = [p.sales1, p.sales2].filter(Boolean).join(" / ");
  return (
    <div className="mx-auto bg-white p-2 font-mono text-[8pt] leading-snug text-black" style={{ width: `${width}mm` }} data-testid="nota-kecil">
      <Kop p={p} small />
      {copy && <div className="my-1 text-center font-bold">[COPY / CETAK ULANG]</div>}
      <div className="my-1 border-y border-dashed border-black py-1">
        <div>{p.no_nota}</div><div>{tglWIB(p.waktu, true)}</div>
        <div>Pembeli: {p.nama_pembeli}</div>
        <div>{p.pengiriman}{sales ? ` · Sales ${sales}` : ""}</div>
      </div>
      {groupNotaItems(p.items).map((g) => (
        <div key={g.key} className="mb-0.5">
          <div>{g.nama_item}</div>
          {g.ns_list.length > 0 && <div>NS: {g.ns_list.join(", ")}</div>}
          <div className="flex justify-between"><span>{g.qty} x {rupiah(g.harga_deal)}</span><span>{rupiah(g.subtotal)}</span></div>
        </div>
      ))}
      <div className="mt-1 border-t border-dashed border-black pt-1">
        <div className="flex justify-between font-bold"><span>TOTAL</span><span>{rupiah(p.total)}</span></div>
        {gabungBayarNota(p.bayar).map((b, i) => <div key={i} className="flex justify-between"><span>{b.label}</span><span>{rupiah(b.nominal)}</span></div>)}
        {p.tunai_diserahkan != null && <div className="flex justify-between"><span>Tunai</span><span>{rupiah(p.tunai_diserahkan)}</span></div>}
        {p.kembalian != null && <div className="flex justify-between"><span>Kembali</span><span>{rupiah(p.kembalian)}</span></div>}
      </div>
      {p.perjanjian_retur && <div className="mt-1">Retur: {p.perjanjian_retur}</div>}
      <div className="mt-1 text-center">{p.pengaturan?.perhatian_nota_kecil}</div>
    </div>
  );
}

export default function CetakNota() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const [format, setFormat] = useState(sp.get("format") ?? "");
  const [width, setWidth] = useState<58 | 80>(80);
  const [copy, setCopy] = useState<boolean | null>(null);
  const q = useQuery({ queryKey: ["nota", id], queryFn: () => apiGet<Penjualan>(`/penjualan/${id}`) });
  const cetak = useMutation({
    mutationFn: () => apiPost<{ copy: boolean }>(`/penjualan/${id}/cetak`),
    onSuccess: (r) => { setCopy(r.copy); setTimeout(() => window.print(), 250); },
  });
  if (q.isLoading) return <div className="p-6 text-sm">Memuat nota…</div>;
  if (q.isError || !q.data) return <div className="p-6 text-sm text-red-600">{errMsg(q.error)}</div>;
  const p = q.data;
  const f = format || (p.format_nota === "Tanpa Cetak" ? "Nota Kecil" : p.format_nota);
  const isCopy = copy ?? p.cetak_count > 0;
  return (
    <div className="min-h-screen bg-slate-100 p-4 print:bg-white print:p-0">
      <style>{f === "Nota Besar" ? "@media print { @page { size: 9.5in 5.5in; margin: 0; } }" : `@media print { @page { size: ${width}mm auto; margin: 0; } }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-3xl flex-wrap items-center gap-2 rounded-lg border bg-white p-3">
        {["Nota Besar", "Nota Kecil"].map((x) => <Button key={x} size="sm" variant={f === x ? "default" : "outline"} onClick={() => setFormat(x)} data-testid={`print-format-${x.replace(" ", "-").toLowerCase()}`}>{x}</Button>)}
        {f === "Nota Kecil" && ([58, 80] as const).map((w) => <Button key={w} size="sm" variant={width === w ? "secondary" : "ghost"} onClick={() => setWidth(w)}>{w}mm</Button>)}
        <Button size="sm" className="ml-auto" onClick={() => cetak.mutate()} disabled={cetak.isPending} data-testid="print-nota-button"><Printer className="size-4" /> Cetak {isCopy ? "Ulang" : ""}</Button>
      </div>
      {f === "Nota Besar" ? <NotaBesar p={p} copy={isCopy} /> : <NotaKecil p={p} copy={isCopy} width={width} />}
    </div>
  );
}
