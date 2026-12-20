import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Printer, Search } from "lucide-react";
import { apiGet, apiPatch, apiPost, errMsg, qs } from "@/lib/api";
import { useCabang } from "@/lib/session";
import { openPrint, useMaster } from "@/lib/hooks";
import { usePinRetry } from "@/components/PinDialog";
import { PageHeader, Pill } from "@/components/common";
import { rupiah, tglWIB } from "@/lib/format";
import type { Pelanggan, Penjualan, PenjualanItem } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

function NsEditor({ it, notaId }: { it: PenjualanItem; notaId: string }) {
  const qc = useQueryClient();
  const withPin = usePinRetry();
  const [v, setV] = useState("");
  const [edit, setEdit] = useState(!it.no_seri_garansi);
  const m = useMutation({
    mutationFn: () => withPin((pin) => apiPost(`/penjualan/item/${it.id}/ns`, { no_seri_garansi: v, owner_pin: pin })),
    onSuccess: (r) => { if (r) { toast.success("No. seri tersimpan & terkunci"); setEdit(false); qc.invalidateQueries({ queryKey: ["nota-detail", notaId] }); } },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (!edit) return (
    <div className="flex items-center gap-2"><span className="font-mono text-xs" data-testid={`ns-value-${it.no_stok}`}>{it.no_seri_garansi}</span><Pill tone="Dibatalkan">Terkunci</Pill>
      <Button size="xs" variant="ghost" onClick={() => { setV(it.no_seri_garansi ?? ""); setEdit(true); }} data-testid={`ns-unlock-${it.no_stok}`}>Ubah (PIN)</Button></div>
  );
  return (
    <div className="flex gap-1">
      <Input value={v} onChange={(e) => setV(e.target.value.toUpperCase())} placeholder="Input NS (1x, lalu terkunci)" className="h-8 font-mono" data-testid={`ns-input-${it.no_stok}`} />
      <Button size="sm" disabled={!v.trim() || m.isPending} onClick={() => m.mutate()} data-testid={`ns-save-${it.no_stok}`}>Simpan</Button>
    </div>
  );
}

function Detail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { canHpp } = useCabang();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["nota-detail", id], queryFn: () => apiGet<Penjualan>(`/penjualan/${id}`), enabled: !!id });
  const kartu = useMutation({
    mutationFn: ({ item, status }: { item: string; status: string }) => apiPatch(`/penjualan/item/${item}/kartu-garansi`, { status }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["nota-detail", id] }); qc.invalidateQueries({ queryKey: ["penjualan"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const p = q.data;
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl" data-testid="nota-detail-sheet">
        <SheetHeader><SheetTitle className="font-mono">{p?.no_nota ?? "…"}</SheetTitle></SheetHeader>
        {p && (
          <div className="space-y-4 px-4 pb-6 text-sm">
            <div className="flex flex-wrap gap-2"><Pill>{p.status}</Pill><Pill>{p.pengiriman}</Pill><Pill tone="Dibatalkan">{p.format_nota}</Pill>{p.cetak_count > 0 && <Pill tone="Dibatalkan">Dicetak {p.cetak_count}x</Pill>}</div>
            <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
              <div>Pembeli: <b className="text-foreground">{p.nama_pembeli}</b> {p.hp_pembeli}</div><div>{tglWIB(p.waktu, true)}</div>
              <div>Sales: {[p.sales1, p.sales2].filter(Boolean).join(" / ") || "-"}</div><div>Kasir: {p.kasir_nama}</div>
              {p.catatan && <div className="col-span-2">Catatan: {p.catatan}</div>}
            </div>
            <div className="space-y-2">
              {p.items.map((i) => (
                <div key={i.id} className="rounded-md border p-3" data-testid={`nota-item-${i.urut}`}>
                  <div className="flex justify-between gap-2"><div><b>{i.nama_item}</b> <Pill>{i.jenis_item}</Pill>{i.override_pin && <Pill tone="SELISIH">Override PIN</Pill>}</div><span className="tnum">{rupiah(i.subtotal)}</span></div>
                  <div className="mt-1 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                    {i.no_stok && <div>No. stok: <span className="font-mono">{i.no_stok}</span>{i.dari_gudang ? " (dari gudang)" : ""}</div>}
                    {i.supplier_kode && <div>Supplier: {i.supplier_nama} ({i.supplier_kode})</div>}
                    {i.perjanjian_retur_supplier && <div>Retur supplier: {i.perjanjian_retur_supplier}</div>}
                    <div>{i.qty} {i.satuan} × {rupiah(i.harga_deal)} {i.harga_acuan ? `(acuan ${rupiah(i.harga_acuan)})` : ""}</div>
                    <div>Kode modal: <span className="font-mono">{i.kode_modal ?? "-"}</span>{canHpp && <> · HPP {i.hpp_belum_diisi ? <b className="text-amber-700">HPP Belum Diisi</b> : rupiah(i.hpp_snapshot)}</>}</div>
                  </div>
                  {i.jenis_item === "Unit" && (
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <NsEditor it={i} notaId={p.id} />
                      <Select value={i.status_kartu_garansi ?? "Belum Dipotong"} onValueChange={(v: string) => kartu.mutate({ item: i.id, status: v })}>
                        <SelectTrigger size="sm" className="w-44" data-testid={`kartu-garansi-${i.no_stok}`}><SelectValue /></SelectTrigger>
                        <SelectContent>{["Belum Dipotong", "Sudah Dipotong", "Sudah Diklaim"].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="rounded-md bg-muted/50 p-3">
              {p.bayar.map((b, i) => <div key={i} className="flex justify-between text-xs"><span>{b.metode_nama}</span><span className="tnum">{rupiah(b.nominal)}</span></div>)}
              <div className="mt-1 flex justify-between font-semibold"><span>Total</span><span className="tnum">{rupiah(p.total)}</span></div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => openPrint(`/cetak/nota/${p.id}?format=Nota%20Besar`)} data-testid="reprint-nota-besar"><Printer className="size-4" /> Nota Besar</Button>
              <Button variant="outline" onClick={() => openPrint(`/cetak/nota/${p.id}?format=Nota%20Kecil`)} data-testid="reprint-nota-kecil"><Printer className="size-4" /> Nota Kecil</Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export default function Riwayat() {
  const { cabangId } = useCabang();
  const today = useQuery({ queryKey: ["today"], queryFn: () => apiGet<{ tanggal: string }>("/today") }).data?.tanggal ?? "";
  const [sp] = useSearchParams();
  const initNota = sp.get("nota") ?? "";
  const initOpen = sp.get("open") || null;
  const [tgl, setTgl] = useState<string | null>(null);
  const [q, setQ] = useState(initNota);
  const [term, setTerm] = useState(initNota);
  const [kartu, setKartu] = useState(false);
  const [open, setOpen] = useState<string | null>(initOpen);
  const [pelId, setPelId] = useState("");
  const tanggal = tgl ?? (kartu || term ? "" : today);
  const list = useQuery({
    queryKey: ["penjualan", cabangId, tanggal, term, kartu],
    queryFn: () => apiGet<Penjualan[]>(`/penjualan${qs({ cabang_id: cabangId, tanggal, q: term, kartu_belum: kartu || undefined })}`),
    enabled: !!cabangId && (tgl !== null || !!today || kartu || !!term),
  });
  const pelanggan = useMaster<Pelanggan>("pelanggan").data ?? [];
  const riw = useQuery({ queryKey: ["riwayat-pel", pelId], queryFn: () => apiGet<Penjualan[]>(`/pelanggan/${pelId}/riwayat`), enabled: !!pelId });

  return (
    <div>
      <PageHeader title="Riwayat Penjualan" desc="Nota, NS susulan, kartu garansi, dan riwayat pelanggan & bakul" />
      <Tabs defaultValue="nota">
        <TabsList className="mb-4"><TabsTrigger value="nota" data-testid="tab-riwayat-nota">Nota</TabsTrigger><TabsTrigger value="pelanggan" data-testid="tab-riwayat-pelanggan">Riwayat Pelanggan & Bakul</TabsTrigger></TabsList>
        <TabsContent value="nota">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Input type="date" value={tanggal} onChange={(e) => setTgl(e.target.value)} className="w-44" data-testid="riwayat-date" />
            <form className="relative" onSubmit={(e) => { e.preventDefault(); setTerm(q); }}>
              <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="No. nota / nama / HP" className="w-60 pl-8" data-testid="riwayat-search" />
            </form>
            <Button size="sm" variant={kartu ? "default" : "outline"} onClick={() => { setKartu(!kartu); setTgl(null); }} data-testid="riwayat-filter-kartu">Kartu Garansi Belum Dipotong</Button>
          </div>
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader><TableRow><TableHead>No. Nota</TableHead><TableHead>Waktu</TableHead><TableHead>Pembeli</TableHead><TableHead>Item</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
              <TableBody data-testid="riwayat-table">
                {list.isError && <TableRow><TableCell colSpan={6} className="text-destructive">{errMsg(list.error)}</TableCell></TableRow>}
                {!list.isLoading && !list.data?.length && <TableRow><TableCell colSpan={6} className="text-muted-foreground">Tidak ada nota.</TableCell></TableRow>}
                {list.data?.map((p) => (
                  <TableRow key={p.id} className="cursor-pointer" onClick={() => setOpen(p.id)} data-testid={`riwayat-row-${p.no_nota}`}>
                    <TableCell className="font-mono text-xs">{p.no_nota}</TableCell>
                    <TableCell className="tnum text-xs">{tglWIB(p.waktu, true)}</TableCell>
                    <TableCell className="text-sm">{p.nama_pembeli}</TableCell>
                    <TableCell className="max-w-xs truncate text-xs text-muted-foreground">{p.items.map((i) => i.nama_item).join(", ")}</TableCell>
                    <TableCell><div className="flex gap-1"><Pill>{p.status}</Pill>{p.kartu_belum && <Pill tone="Booked / DP">Kartu belum</Pill>}</div></TableCell>
                    <TableCell className="tnum text-right font-medium">{rupiah(p.total)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
        <TabsContent value="pelanggan">
          <Select value={pelId} onValueChange={(v: string) => setPelId(v)}>
            <SelectTrigger className="mb-3 w-72" data-testid="riwayat-pelanggan-select"><SelectValue>{(v) => pelanggan.find((p) => p.id === v)?.nama ?? "Pilih pelanggan / bakul"}</SelectValue></SelectTrigger>
            <SelectContent>{pelanggan.map((p) => <SelectItem key={p.id} value={p.id}>{p.nama} ({p.jenis})</SelectItem>)}</SelectContent>
          </Select>
          <div className="space-y-2" data-testid="riwayat-pelanggan-list">
            {riw.data?.map((p) => (
              <button key={p.id} onClick={() => setOpen(p.id)} className="w-full rounded-md border bg-card p-3 text-left text-sm hover:bg-muted/50">
                <div className="flex justify-between"><span className="font-mono text-xs">{p.no_nota} · {tglWIB(p.tanggal)} · {p.format_nota}</span><span className="tnum font-medium">{rupiah(p.total)}</span></div>
                <div className="text-xs text-muted-foreground">{p.items.map((i) => `${i.nama_item} @${rupiah(i.harga_deal)}`).join(", ")}</div>
              </button>
            ))}
            {pelId && !riw.data?.length && <p className="text-sm text-muted-foreground">Belum ada riwayat.</p>}
          </div>
        </TabsContent>
      </Tabs>
      <Detail id={open} onClose={() => setOpen(null)} />
    </div>
  );
}
