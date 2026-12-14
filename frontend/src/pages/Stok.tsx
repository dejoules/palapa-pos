import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PackagePlus, Printer, Scissors, Search, Shuffle } from "lucide-react";
import { apiGet, apiPost, errMsg, qs } from "@/lib/api";
import { useCabang } from "@/lib/session";
import { openPrint, useMaster } from "@/lib/hooks";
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

function StokMasukDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { cabangId, canHpp } = useCabang();
  const qc = useQueryClient();
  const tipe = (useMaster<Tipe>("tipe").data ?? []).filter((t) => t.mode_pelacakan !== "Tidak Dilacak");
  const lokasi = (useMaster<Lokasi>("lokasi").data ?? []).filter((l) => l.jenis === "Gudang" || l.cabang_id === cabangId);
  const supplier = useMaster<Supplier>("supplier").data ?? [];
  const [f, setF] = useState({ tipe_id: "", lokasi_id: "", supplier_id: "", jumlah: "1", hpp: "", harga: "", warna: "" });
  const [uuid, setUuid] = useState(newUuid);
  const [hasil, setHasil] = useState<StokMasukResp | null>(null);
  const t = tipe.find((x) => x.id === f.tipe_id);
  const m = useMutation({
    mutationFn: () => apiPost<StokMasukResp>("/stok/masuk", {
      transaction_uuid: uuid, cabang_id: cabangId, tipe_id: f.tipe_id, lokasi_id: f.lokasi_id, supplier_id: f.supplier_id || null,
      jumlah: Number(f.jumlah), hpp_beli: f.hpp ? parseAngka(f.hpp) : null, harga_jual: f.harga ? parseAngka(f.harga) : null, warna: f.warna || null,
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

export default function Stok() {
  const { cabangId, can, canHpp, isKasir } = useCabang();
  const qc = useQueryClient();
  const [status, setStatus] = useState("aktif");
  const [jenisLok, setJenisLok] = useState("");
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [masuk, setMasuk] = useState(false);
  const [pindah, setPindah] = useState("");
  const gudang = (useMaster<Lokasi>("lokasi").data ?? []).filter((l) => l.jenis === "Gudang");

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
  const pindahM = useMutation({
    mutationFn: () => apiPost<{ dipindah: number }>("/stok/pindah-gudang", { unit_ids: sel, lokasi_tujuan_id: pindah }),
    onSuccess: (r) => { toast.success(`${r.dipindah} unit dipindah`); setSel([]); setPindah(""); qc.invalidateQueries({ queryKey: ["stok"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const rows = units.data ?? [];
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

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
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="No. stok / seri / merk / NS" className="w-64 pl-8" data-testid="stok-search" />
            </form>
            {!isKasir && <>
              <Select value={status} onValueChange={(v: string) => setStatus(v)}>
                <SelectTrigger className="w-56" data-testid="stok-filter-status"><SelectValue>{(v) => (v === "aktif" ? "Semua (belum terjual)" : (v as string))}</SelectValue></SelectTrigger>
                <SelectContent>{STATUS.map((s) => <SelectItem key={s} value={s}>{s === "aktif" ? "Semua (belum terjual)" : s}</SelectItem>)}</SelectContent>
              </Select>
              <div className="flex gap-1">
                {["", "Toko", "Gudang"].map((j) => <Button key={j} size="sm" variant={jenisLok === j ? "default" : "outline"} onClick={() => setJenisLok(j)} data-testid={`stok-filter-lokasi-${j || "semua"}`}>{j || "Semua lokasi"}</Button>)}
              </div>
            </>}
            {sel.length > 0 && can("cetak_label") && (
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">{sel.length} dipilih</span>
                <Button size="sm" onClick={() => { openPrint(`/cetak/label?ids=${sel.join(",")}`); setSel([]); }} data-testid="stok-print-labels"><Printer className="size-4" /> Cetak Label</Button>
                <Select value={pindah} onValueChange={(v: string) => setPindah(v)}>
                  <SelectTrigger size="sm" className="w-44" data-testid="stok-move-target"><SelectValue>{(v) => gudang.find((g) => g.id === v)?.nama_lokasi ?? "Pindah ke gudang…"}</SelectValue></SelectTrigger>
                  <SelectContent>{gudang.map((g) => <SelectItem key={g.id} value={g.id}>{g.nama_lokasi}</SelectItem>)}</SelectContent>
                </Select>
                <Button size="sm" variant="outline" disabled={!pindah || pindahM.isPending} onClick={() => pindahM.mutate()} data-testid="stok-move-submit"><Shuffle className="size-4" /> Pindah</Button>
              </div>
            )}
          </div>
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader><TableRow>
                {can("cetak_label") && <TableHead className="w-8" />}
                <TableHead>No. Stok</TableHead><TableHead>Barang</TableHead><TableHead>Lokasi</TableHead><TableHead>Status</TableHead>
                <TableHead>Label</TableHead><TableHead>Kode Modal</TableHead>{canHpp && <TableHead className="text-right">HPP</TableHead>}<TableHead>Masuk</TableHead>
              </TableRow></TableHeader>
              <TableBody data-testid="stok-unit-table">
                {units.isLoading && <TableRow><TableCell colSpan={9} className="text-muted-foreground">Memuat…</TableCell></TableRow>}
                {units.isError && <TableRow><TableCell colSpan={9} className="text-destructive">{errMsg(units.error)}</TableCell></TableRow>}
                {!units.isLoading && !rows.length && <TableRow><TableCell colSpan={9} className="text-muted-foreground">Belum ada stok unit.</TableCell></TableRow>}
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
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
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
