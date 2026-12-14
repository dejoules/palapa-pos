import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Power } from "lucide-react";
import { apiGet, apiPatch, errMsg } from "@/lib/api";
import { useMaster } from "@/lib/hooks";
import { PageHeader, Pill } from "@/components/common";
import type { AppUser, Cabang, UsersResp } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const PERM_LABEL: Record<string, string> = { pos: "Kasir POS", stok_masuk: "Stok masuk / buka segel / pindah", cetak_label: "Cetak label", ambil_barang: "Daftar ambil barang", master_data: "Ubah master data", tutup_buku: "Tutup buku", kas: "PO / CI" };

export default function Pengguna() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UsersResp>("/users") });
  const cabang = useMaster<Cabang>("cabang").data ?? [];
  const [edit, setEdit] = useState<AppUser | null>(null);
  const upd = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<AppUser> }) => apiPatch(`/users/${id}`, body),
    onSuccess: () => { toast.success("Akun diperbarui"); qc.invalidateQueries({ queryKey: ["users"] }); setEdit(null); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const nm = (id: string | null) => cabang.find((c) => c.id === id)?.kode_cabang ?? "-";
  const d = q.data;
  return (
    <div>
      <PageHeader title="Pengguna & Hak Akses" desc="Karyawan mendaftar sendiri di halaman login, lalu Owner mengaktifkan dan mengatur aksesnya." />
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader><TableRow><TableHead>Nama / Email</TableHead><TableHead>Peran</TableHead><TableHead>Cabang asal</TableHead><TableHead>Akses cabang</TableHead><TableHead>HPP</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody data-testid="users-table">
            {q.isError && <TableRow><TableCell colSpan={7} className="text-destructive">{errMsg(q.error)}</TableCell></TableRow>}
            {d?.users.map((u) => (
              <TableRow key={u.id} data-testid={`user-row-${u.email}`}>
                <TableCell><div className="text-sm font-medium">{u.nama}</div><div className="text-xs text-muted-foreground">{u.email}</div></TableCell>
                <TableCell><Pill tone={u.role === "Menunggu" ? "Booked / DP" : "Dialokasikan"}>{u.role}</Pill></TableCell>
                <TableCell className="text-sm">{nm(u.cabang_asal_id)}</TableCell>
                <TableCell className="text-xs">{u.role === "Owner" ? "Semua" : u.akses_cabang.map(nm).join(", ") || "-"}</TableCell>
                <TableCell>{u.can_view_hpp || u.role === "Owner" ? <Pill tone="Ready">Boleh</Pill> : "-"}</TableCell>
                <TableCell><Pill tone={u.aktif ? "Ready" : "Dibatalkan"}>{u.aktif ? "Aktif" : "Nonaktif"}</Pill></TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  <Button size="icon-sm" variant="ghost" onClick={() => setEdit(u)} aria-label="Atur" data-testid={`user-edit-${u.email}`}><Pencil className="size-3.5" /></Button>
                  {u.aktif && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => upd.mutate({ id: u.id, body: { aktif: false } })} data-testid={`user-deactivate-${u.email}`}><Power className="size-3.5" /> Nonaktifkan</Button>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {edit && d && (
        <Dialog open onOpenChange={(o) => !o && setEdit(null)}>
          <DialogContent className="sm:max-w-lg" data-testid="user-editor">
            <DialogHeader><DialogTitle>Atur akun {edit.email}</DialogTitle></DialogHeader>
            <div className="grid max-h-[65vh] gap-3 overflow-y-auto">
              <div className="space-y-1"><Label>Nama</Label><Input value={edit.nama ?? ""} onChange={(e) => setEdit({ ...edit, nama: e.target.value })} data-testid="user-field-nama" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label>Peran</Label>
                  <Select value={edit.role} onValueChange={(v: string) => setEdit({ ...edit, role: v as AppUser["role"] })}>
                    <SelectTrigger className="w-full" data-testid="user-field-role"><SelectValue /></SelectTrigger>
                    <SelectContent>{d.roles.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1"><Label>Cabang asal</Label>
                  <Select value={edit.cabang_asal_id ?? ""} onValueChange={(v: string) => setEdit({ ...edit, cabang_asal_id: v })}>
                    <SelectTrigger className="w-full" data-testid="user-field-cabang-asal"><SelectValue>{(v) => cabang.find((c) => c.id === v)?.nama_cabang ?? "Pilih"}</SelectValue></SelectTrigger>
                    <SelectContent>{cabang.map((c) => <SelectItem key={c.id} value={c.id}>{c.nama_cabang}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              {edit.role === "Admin" && (
                <div className="space-y-1"><Label>Akses cabang (Admin)</Label>
                  <div className="flex flex-wrap gap-3">{cabang.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 text-sm"><Checkbox checked={edit.akses_cabang.includes(c.id)} onCheckedChange={(ch) => setEdit({ ...edit, akses_cabang: ch ? [...edit.akses_cabang, c.id] : edit.akses_cabang.filter((x) => x !== c.id) })} data-testid={`user-akses-${c.kode_cabang}`} />{c.nama_cabang}</label>
                  ))}</div>
                </div>
              )}
              {edit.role === "Kasir / Sales" && <p className="text-xs text-muted-foreground">Kasir/Sales terkunci di 1 cabang asal dan hanya melihat stok Ready di Toko.</p>}
              <label className="flex items-center gap-2 text-sm"><Checkbox checked={edit.can_view_hpp} onCheckedChange={(c) => setEdit({ ...edit, can_view_hpp: !!c })} data-testid="user-field-hpp" /> Boleh melihat angka HPP (can_view_hpp)</label>
              {edit.role !== "Owner" && edit.role !== "Menunggu" && (
                <div className="space-y-1.5 rounded-md border p-3"><Label>Izin tindakan</Label>
                  {d.perms.map((p) => {
                    const def = d.role_defaults[edit.role]?.[p] ?? false;
                    const val = edit.izin?.[p] ?? def;
                    return <label key={p} className="flex items-center gap-2 text-sm"><Checkbox checked={val} onCheckedChange={(c) => setEdit({ ...edit, izin: { ...edit.izin, [p]: !!c } })} data-testid={`user-perm-${p}`} />{PERM_LABEL[p] ?? p}</label>;
                  })}
                </div>
              )}
              <label className="flex items-center gap-2 text-sm"><Checkbox checked={edit.aktif} onCheckedChange={(c) => setEdit({ ...edit, aktif: !!c })} data-testid="user-field-aktif" /> Akun aktif</label>
            </div>
            <DialogFooter><Button disabled={upd.isPending} onClick={() => upd.mutate({ id: edit.id, body: { nama: edit.nama, role: edit.role, cabang_asal_id: edit.cabang_asal_id, akses_cabang: edit.akses_cabang, can_view_hpp: edit.can_view_hpp, izin: edit.izin, aktif: edit.aktif } })} data-testid="user-save">Simpan</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
