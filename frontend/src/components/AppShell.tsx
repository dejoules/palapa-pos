import { useEffect } from "react";
import { NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { Show, UserButton, useAuth } from "@clerk/react";
import { ArrowLeftRight, BarChart3, Boxes, ClipboardList, Database, Loader2, ReceiptText, Settings, ShoppingCart, Truck, Users, Wallet } from "lucide-react";
import { setTokenGetter } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import { CabangProvider, useCabang, useMe } from "@/lib/session";
import { PinProvider } from "@/components/PinDialog";
import { Logo } from "@/components/common";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Toaster } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";
import Setup from "@/pages/Setup";

// Registers the Clerk token for api.ts and wipes the react-query cache whenever the signed-in
// account changes, so one account's data never renders for the next login on this browser.
let lastUser: string | null | undefined;
function ApiAuthBridge() {
  const { getToken, userId } = useAuth();
  setTokenGetter(() => getToken());
  if (lastUser !== undefined && lastUser !== userId) queryClient.clear();
  lastUser = userId;
  return null;
}

/** Signed-in + active account gate; renders children with branch context. */
export function AuthGate({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Show when="signed-out"><Navigate to="/sign-in" replace /></Show>
      <Show when="signed-in">
        <ApiAuthBridge />
        <MemberGate>{children}</MemberGate>
      </Show>
    </>
  );
}

function MemberGate({ children }: { children: React.ReactNode }) {
  const { data: me, isLoading, error } = useMe();
  if (isLoading) return <div className="grid h-screen place-items-center"><Loader2 className="size-6 animate-spin text-primary" /></div>;
  if (error || !me) return <div className="grid h-screen place-items-center p-6 text-center text-sm text-muted-foreground">Server tidak dapat dihubungi. Coba muat ulang.</div>;
  if (me.setup_needed && !me.aktif) return <Setup />;
  if (!me.aktif)
    return (
      <div className="grid min-h-screen place-items-center bg-background p-6">
        <div className="max-w-md rounded-xl border bg-card p-8 text-center" data-testid="pending-approval">
          <Logo className="mb-6 justify-center" />
          <h1 className="text-lg font-semibold">Akun menunggu aktivasi</h1>
          <p className="mt-2 text-sm text-muted-foreground">Akun <b>{me.user.email}</b> sudah terdaftar. Minta Owner mengaktifkan akun, mengatur peran dan akses cabang Anda di menu Pengguna.</p>
          <div className="mt-6 flex justify-center"><UserButton /></div>
        </div>
      </div>
    );
  return (
    <CabangProvider me={me}>
      <PinProvider>{children}</PinProvider>
    </CabangProvider>
  );
}

const NAV: { to: string; label: string; icon: typeof ShoppingCart; perm?: string; owner?: boolean; nonKasir?: boolean }[] = [
  { to: "/pos", label: "Kasir", icon: ShoppingCart, perm: "pos" },
  { to: "/stok", label: "Stok", icon: Boxes },
  { to: "/ambil", label: "Ambil Barang", icon: Truck, perm: "ambil_barang" },
  { to: "/mutasi", label: "Mutasi Cabang", icon: ArrowLeftRight, perm: "ambil_barang", nonKasir: true },
  { to: "/penjualan", label: "Riwayat Nota", icon: ReceiptText },
  { to: "/tutup-buku", label: "Tutup Buku", icon: Wallet, perm: "tutup_buku" },
  { to: "/master", label: "Master Data", icon: Database },
  { to: "/pengguna", label: "Pengguna", icon: Users, owner: true },
  { to: "/pengaturan", label: "Pengaturan", icon: Settings, owner: true },
  { to: "/audit", label: "Audit Log", icon: ClipboardList, owner: true },
];

function BranchSwitcher() {
  const { me, cabangId, setCabangId, isKasir } = useCabang();
  const labels = Object.fromEntries(me.cabang.map((c) => [c.id, `${c.kode_cabang} · ${c.nama_cabang}`]));
  return (
    <Select value={cabangId} onValueChange={(v: string) => setCabangId(v)} disabled={isKasir || me.cabang.length < 2}>
      <SelectTrigger className="h-9 min-w-44 font-medium" data-testid="branch-switcher">
        <SelectValue>{(v) => labels[v as string] ?? "Pilih cabang"}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {me.cabang.map((c) => (
          <SelectItem key={c.id} value={c.id} data-testid={`branch-option-${c.kode_cabang}`}>{labels[c.id]}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Shell() {
  const { me, can, isOwner } = useCabang();
  const loc = useLocation();
  const items = NAV.filter((n) => (n.owner ? isOwner : n.nonKasir && me.user.role === "Kasir / Sales" ? false : n.perm ? can(n.perm) : true));
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  return (
    <div className="min-h-screen bg-background">
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-56 flex-col border-r bg-sidebar lg:flex">
        <div className="flex h-14 items-center border-b px-4"><Logo /></div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
          {items.map((n) => (
            <NavLink key={n.to} to={n.to} data-testid={`nav-${n.to.slice(1)}`}
              className={({ isActive }) => cn("flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors duration-150",
                isActive ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
              <n.icon className="size-4" /> {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t p-3 text-xs text-muted-foreground">
          <div className="font-medium text-foreground" data-testid="current-user-name">{me.user.nama}</div>
          <div data-testid="current-user-role">{me.user.role}</div>
        </div>
      </aside>
      <div className="lg:pl-56">
        <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur">
          <div className="lg:hidden"><Logo compact /></div>
          <div className="ml-auto flex items-center gap-3">
            <BranchSwitcher />
            <span className="hidden items-center gap-1 text-xs text-muted-foreground sm:flex"><BarChart3 className="size-3.5" /> WIB</span>
            <UserButton />
          </div>
        </header>
        <main className="mx-auto max-w-[1400px] p-4 pb-24 md:p-6 lg:pb-6"><Outlet /></main>
      </div>
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 flex overflow-x-auto border-t bg-background lg:hidden">
        {items.map((n) => (
          <NavLink key={n.to} to={n.to} data-testid={`mnav-${n.to.slice(1)}`}
            className={({ isActive }) => cn("flex min-w-[68px] flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-medium",
              isActive ? "text-primary" : "text-muted-foreground")}>
            <n.icon className="size-5" /> {n.label}
          </NavLink>
        ))}
      </nav>
      <Toaster richColors />
    </div>
  );
}

export default function AppShell() {
  return (
    <AuthGate>
      <Shell />
    </AuthGate>
  );
}
