import { useQuery } from "@tanstack/react-query";
import { apiGet, errMsg } from "@/lib/api";
import { PageHeader } from "@/components/common";
import { tglWIB } from "@/lib/format";
import type { AuditRow } from "@/lib/types";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function Audit() {
  const q = useQuery({ queryKey: ["audit"], queryFn: () => apiGet<AuditRow[]>("/audit") });
  return (
    <div>
      <PageHeader title="Audit Log" desc="200 aktivitas terbaru (PIN tidak pernah dicatat)" />
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader><TableRow><TableHead>Waktu</TableHead><TableHead>User</TableHead><TableHead>Aksi</TableHead><TableHead>Entitas</TableHead><TableHead>Detail</TableHead></TableRow></TableHeader>
          <TableBody data-testid="audit-table">
            {q.isError && <TableRow><TableCell colSpan={5} className="text-destructive">{errMsg(q.error)}</TableCell></TableRow>}
            {q.data?.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="tnum whitespace-nowrap text-xs">{tglWIB(a.waktu, true)}</TableCell>
                <TableCell className="text-sm">{a.user_nama}</TableCell>
                <TableCell className="font-mono text-xs">{a.aksi}</TableCell>
                <TableCell className="text-xs">{a.entitas} {a.entitas_id}</TableCell>
                <TableCell className="max-w-md truncate font-mono text-[11px] text-muted-foreground">{a.detail ? JSON.stringify(a.detail) : ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
