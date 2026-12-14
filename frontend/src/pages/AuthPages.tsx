import { SignIn, SignUp } from "@clerk/react";
import { Logo } from "@/components/common";

function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-emerald-950 p-10 text-emerald-50 lg:flex">
        <div className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "repeating-linear-gradient(90deg,#fff 0 2px,transparent 2px 6px,#fff 6px 7px,transparent 7px 12px)" }} />
        <div className="relative flex items-center gap-3">
          <span className="size-3 rounded-full bg-red-500" /><span className="size-3 rounded-full bg-amber-400" /><span className="size-3 rounded-full bg-sky-500" />
        </div>
        <div className="relative">
          <div className="text-4xl font-bold tracking-tight">PALAPA</div>
          <div className="mt-1 text-sm tracking-[0.3em] text-emerald-200">ELEKTRONIK SALATIGA</div>
          <p className="mt-8 max-w-sm text-sm leading-relaxed text-emerald-100/80">Kasir, stok unit barcode, roll & eceran, daftar ambil gudang, dan tutup buku harian — satu sistem untuk Toko Lama, Toko Baru, dan cabang berikutnya.</p>
        </div>
        <div className="relative font-mono text-xs text-emerald-300/70">MGC-YMA-SMC8033-001-FBP</div>
      </div>
      <div className="flex flex-col items-center justify-center gap-6 bg-background p-4">
        <Logo className="lg:hidden" />
        {children}
      </div>
    </div>
  );
}

export function SignInPage() {
  return <AuthLayout><SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp /></AuthLayout>;
}
export function SignUpPage() {
  return <AuthLayout><SignUp routing="path" path="/sign-up" signInUrl="/sign-in" /></AuthLayout>;
}
