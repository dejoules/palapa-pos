import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Plus } from "lucide-react";
import { apiPatch, apiPost, errMsg } from "@/lib/api";
import { useCabang } from "@/lib/session";
import { useMaster } from "@/lib/hooks";
import { usePinRetry } from "@/components/PinDialog";
import { PageHeader, Pill } from "@/components/common";
import { rupiah } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Row = Record<string, unknown> & { id: string; aktif: boolean };
interface Field { key: string; label: string; type?: "text" | "number" | "bool" | "select" | "ref" | "money"; options?: string[]; ref?: string; refLabel?: (r: Row) => string; hpp?: boolean; table?: boolean }

const NONE = "__none__";
const CONFIG: Record<string, { title: string; owner?: boolean; fields: Field[] }> = {
  cabang: { title: "Cabang", owner: true, fields: [{ key: "kode_cabang", label: "Kode (2-3 huruf)" }, { key: "nama_cabang", label: "Nama" }, { key: "alamat_cabang", label: "Alamat" }, { key: "wa_cabang", label: "WA" }, { key: "email_cabang", label: "Email", table: false }] },
  kategori: { title: "Kategori", fields: [{ key: "kode", label: "Kode" }, { key: "nama", label: "Nama" }, { key: "is_nota_besar", label: "Arahkan ke Nota Besar", type: "bool" }] },
  merk: { title: "Merk", fields: [{ key: "nama_merk", label: "Nama Merk" }, { key: "kode_merk", label: "Kode (3-4 huruf)" }] },
  tipe: { title: "Tipe Barang", fields: [
    { key: "kategori_id", label: "Kategori", type: "ref", ref: "kategori", refLabel: (r) => `${r.kode} · ${r.nama}` },
    { key: "merk_id", label: "Merk", type: "ref", ref: "merk", refLabel: (r) => String(r.nama_merk) },
    { key: "seri_barang", label: "Seri / Tipe" }, { key: "keterangan_spek", label: "Keterangan Spek" },
    { key: "mode_pelacakan", label: "Mode Pelacakan", type: "select", options: ["Unit", "Qty", "Tidak Dilacak"] },
    { key: "satuan", label: "Satuan (Unit/Roll/Pcs/Meter)" },
    { key: "hpp_pl_terbaru", label: "HPP PL Terbaru (global)", type: "money", hpp: true },
    { key: "kode_modal_pl", label: "Kode Modal PL", table: true },
    { key: "harga_jual_acuan", label: "Harga Jual Acuan", type: "money" },
    { key: "diskon_maks_nominal", label: "Maks Diskon (Rp)", type: "money", table: false },
    { key: "diskon_maks_persen", label: "Maks Diskon (%)", type: "number", table: false },
    { key: "cetak_label_harga", label: "Cetak label harga kecil", type: "bool", table: false }] },
  lokasi: { title: "Lokasi Fisik", fields: [{ key: "nama_lokasi", label: "Nama Lokasi" }, { key: "jenis", label: "Jenis", type: "select", options: ["Gudang", "Toko"] }, { key: "cabang_id", label: "Cabang (wajib utk Toko)", type: "ref", ref: "cabang", refLabel: (r) => String(r.nama_cabang) }] },
  supplier: { title: "Supplier", fields: [{ key: "kode_supplier", label: "Kode" }, { key: "nama_supplier", label: "Nama" }, { key: "kontak", label: "Kontak" }, { key: "perjanjian_retur", label: "Perjanjian Retur" }] },
  metode_bayar: { title: "Metode Bayar", fields: [{ key: "nama", label: "Nama" }, { key: "jenis", label: "Jenis", type: "select", options: ["Tunai", "Non-Tunai"] }, { key: "urutan", label: "Urutan", type: "number" }] },
  jasa: { title: "Jasa & Ongkir", fields: [{ key: "nama_jasa", label: "Nama Jasa" }, { key: "harga_default", label: "Harga Default", type: "money" }] },
  karyawan: { title: "Karyawan / Sales", fields: [{ key: "kode_karyawan", label: "Kode (JUL, KH…)" }, { key: "nama", label: "Nama" }, { key: "cabang_id", label: "Cabang", type: "ref", ref: "cabang", refLabel: (r) => String(r.nama_cabang) }] },
  pelanggan: { title: "Pelanggan & Bakul", fields: [{ key: "nama", label: "Nama" }, { key: "no_hp", label: "No. HP" }, { key: "alamat", label: "Alamat" }, { key: "jenis", label: "Jenis", type: "select", options: ["Pelanggan", "Bakul", "Instansi"] }] },
};

function RefSelect({ f, value, onChange }: { f: Field; value: string; onChange: (v: string | null) => void }) {
  const rows = useMaster<Row>(f.ref!).data ?? [];
  return (
    <Select value={value || NONE} onValueChange={(v: string) => onChange(v === NONE ? null : v)}>
      <SelectTrigger className="w-full" data-testid={`master-field-${f.key}`}><SelectValue>{(v) => (v === NONE ? "-" : (rows.find((r) => r.id === v) ? f.refLabel!(rows.find((r) => r.id === v)!) : "-"))}</SelectValue></SelectTrigger>
      <SelectContent><SelectItem value={NONE}>-</SelectItem>{rows.map((r) => <SelectItem key={r.id} value={r.id}>{f.refLabel!(r)}</SelectItem>)}</SelectContent>
    </Select>
  );
}

function Editor({ entity, row, onClose }: { entity: string; row: Row | null | "new"; onClose: () => void }) {
  const cfg = CONFIG[entity];
  const { canHpp, isOwner } = useCabang();
  const qc = useQueryClient();
  const withPin = usePinRetry();
  const isNew = row === "new";
  const [f, setF] = useState<Record<string, unknown>>(() => (row && row !== "new" ? { ...row } : { aktif: true, ...(entity === "tipe" ? { mode_pelacakan: "Unit", satuan: "Unit" } : {}) }));
  const fields = cfg.fields.filter((x) => x.key !== "kode_modal_pl" && (!x.hpp || canHpp));
  const lockedMode = entity === "tipe" && !isNew && !!(row as Row).punya_transaksi;
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {};
      for (const x of [...fields, { key: "aktif" } as Field]) if (!(lockedMode && x.key === "mode_pelacakan")) body[x.key] = f[x.key];
      return isNew ? apiPost(`/master/${entity}`, body) : apiPatch(`/master/${entity}/${(row as Row).id}`, body);
    },
    onSuccess: () => { toast.success("Tersimpan"); qc.invalidateQueries({ queryKey: ["master", entity] }); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const migrasi = useMutation({
    mutationFn: (mode: string) => withPin((pin) => apiPost(`/master/tipe/${(row as Row).id}/migrasi-mode`, { mode, owner_pin: pin ?? "" })),
    onSuccess: (r) => { if (r) { toast.success("Mode dimigrasi & tercatat di audit log"); qc.invalidateQueries({ queryKey: ["master", entity] }); onClose(); } },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="master-editor">
        <DialogHeader><DialogTitle>{isNew ? "Tambah" : "Ubah"} {cfg.title}</DialogTitle></DialogHeader>
        <div className="grid max-h-[65vh] gap-3 overflow-y-auto sm:grid-cols-2">
          {fields.map((x) => (
            <div key={x.key} className={x.type === "bool" ? "flex items-center gap-2 sm:col-span-2" : "space-y-1"}>
              {x.type === "bool" ? (
                <><Checkbox checked={!!f[x.key]} onCheckedChange={(c) => setF({ ...f, [x.key]: !!c })} data-testid={`master-field-${x.key}`} /><Label>{x.label}</Label></>
              ) : <>
                <Label>{x.label}</Label>
                {x.type === "ref" ? <RefSelect f={x} value={String(f[x.key] ?? "")} onChange={(v) => setF({ ...f, [x.key]: v })} /> :
                  x.type === "select" ? (
                    <Select value={String(f[x.key] ?? "")} onValueChange={(v: string) => setF({ ...f, [x.key]: v })} disabled={lockedMode && x.key === "mode_pelacakan"}>
                      <SelectTrigger className="w-full" data-testid={`master-field-${x.key}`}><SelectValue /></SelectTrigger>
                      <SelectContent>{x.options!.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
                    </Select>
                  ) : (
                    <Input value={f[x.key] == null ? "" : String(f[x.key])} inputMode={x.type === "money" || x.type === "number" ? "numeric" : undefined}
                      onChange={(e) => setF({ ...f, [x.key]: x.type === "money" || x.type === "number" ? (e.target.value === "" ? null : Number(e.target.value.replace(/[^0-9.]/g, ""))) : e.target.value })}
                      data-testid={`master-field-${x.key}`} />
                  )}
                {lockedMode && x.key === "mode_pelacakan" && <p className="text-[11px] text-amber-700">Terkunci: sudah ada transaksi.</p>}
              </>}
            </div>
          ))}
          <div className="flex items-center gap-2 sm:col-span-2"><Checkbox checked={!!f.aktif} onCheckedChange={(c) => setF({ ...f, aktif: !!c })} data-testid="master-field-aktif" /><Label>Aktif</Label></div>
          {lockedMode && isOwner && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs sm:col-span-2">
              Migrasi mode (Owner + PIN):
              {["Unit", "Qty", "Tidak Dilacak"].filter((m) => m !== f.mode_pelacakan).map((m) => <Button key={m} size="xs" variant="outline" onClick={() => migrasi.mutate(m)} data-testid={`master-migrasi-${m}`}>{m}</Button>)}
            </div>
          )}
        </div>
        <DialogFooter><Button onClick={() => save.mutate()} disabled={save.isPending} data-testid="master-save">Simpan</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function cell(x: Field, r: Row, refs: Record<string, Row[]>) {
  const v = r[x.key];
  if (x.type === "bool") return v ? "Ya" : "-";
  if (x.type === "money") return v == null ? "-" : rupiah(Number(v));
  if (x.type === "ref") { const t = refs[x.ref!]?.find((y) => y.id === v); return t ? x.refLabel!(t) : "-"; }
  return v == null || v === "" ? "-" : String(v);
}

export default function Master() {
  const { can, isOwner, canHpp } = useCabang();
  const [entity, setEntity] = useState("tipe");
  const [edit, setEdit] = useState<Row | null | "new">(null);
  const cfg = CONFIG[entity];
  const rows = useMaster<Row>(entity, true);
  const refs: Record<string, Row[]> = { kategori: useMaster<Row>("kategori").data ?? [], merk: useMaster<Row>("merk").data ?? [], cabang: useMaster<Row>("cabang").data ?? [] };
  const writable = cfg.owner ? isOwner : entity === "pelanggan" ? can("pos") : can("master_data");
  const cols = cfg.fields.filter((x) => x.table !== false && (!x.hpp || canHpp));
  return (
    <div>
      <PageHeader title="Master Data" desc="Data yang sudah dipakai transaksi tidak dihapus — cukup nonaktifkan.">
        {writable && <Button onClick={() => setEdit("new")} data-testid="master-add"><Plus className="size-4" /> Tambah {cfg.title}</Button>}
      </PageHeader>
      <Tabs value={entity} onValueChange={(v) => setEntity(String(v))}>
        <TabsList className="mb-4 h-auto flex-wrap">{Object.entries(CONFIG).map(([k, c]) => <TabsTrigger key={k} value={k} data-testid={`master-tab-${k}`}>{c.title}</TabsTrigger>)}</TabsList>
      </Tabs>
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader><TableRow>{cols.map((x) => <TableHead key={x.key}>{x.label}</TableHead>)}<TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody data-testid="master-table">
            {rows.isError && <TableRow><TableCell colSpan={cols.length + 2} className="text-destructive">{errMsg(rows.error)}</TableCell></TableRow>}
            {rows.data?.map((r) => (
              <TableRow key={r.id} className={r.aktif ? "" : "opacity-50"} data-testid={`master-row-${r.id}`}>
                {cols.map((x) => <TableCell key={x.key} className={x.key.startsWith("kode") ? "font-mono text-xs" : "text-sm"}>{cell(x, r, refs)}</TableCell>)}
                <TableCell><div className="flex gap-1"><Pill tone={r.aktif ? "Ready" : "Dibatalkan"}>{r.aktif ? "Aktif" : "Nonaktif"}</Pill>{entity === "tipe" && <Pill>{String(r.mode_pelacakan)}</Pill>}</div></TableCell>
                <TableCell className="text-right">{writable && <Button size="icon-sm" variant="ghost" onClick={() => setEdit(r)} aria-label="Ubah" data-testid={`master-edit-${r.id}`}><Pencil className="size-3.5" /></Button>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {edit && <Editor key={edit === "new" ? "new" : edit.id} entity={entity} row={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
