import { Routes, Route, Navigate } from "react-router-dom";
import ClerkAuthProvider from "@/components/auth/ClerkAuthProvider";
import AppShell, { AuthGate } from "@/components/AppShell";
import { SignInPage, SignUpPage } from "@/pages/AuthPages";
import Pos from "@/pages/Pos";
import Stok from "@/pages/Stok";
import Ambil from "@/pages/Ambil";
import Mutasi from "@/pages/Mutasi";
import Riwayat from "@/pages/Riwayat";
import TutupBuku from "@/pages/TutupBuku";
import Master from "@/pages/Master";
import Pengguna from "@/pages/Pengguna";
import Pengaturan from "@/pages/Pengaturan";
import Audit from "@/pages/Audit";
import CetakNota from "@/pages/CetakNota";
import CetakLabel from "@/pages/CetakLabel";
import CetakSuratJalan from "@/pages/CetakSuratJalan";

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
export default function App() {
  return (
    <ClerkAuthProvider>
      <Routes>
        <Route path="/sign-in/*" element={<SignInPage />} />
        <Route path="/sign-up/*" element={<SignUpPage />} />
        <Route path="/cetak/nota/:id" element={<AuthGate><CetakNota /></AuthGate>} />
        <Route path="/cetak/label" element={<AuthGate><CetakLabel /></AuthGate>} />
        <Route path="/cetak/surat-jalan/:id" element={<AuthGate><CetakSuratJalan /></AuthGate>} />
        <Route element={<AppShell />}>
          <Route path="/" element={<Navigate to="/pos" replace />} />
          <Route path="/pos" element={<Pos />} />
          <Route path="/stok" element={<Stok />} />
          <Route path="/ambil" element={<Ambil />} />
          <Route path="/mutasi" element={<Mutasi />} />
          <Route path="/penjualan" element={<Riwayat />} />
          <Route path="/tutup-buku" element={<TutupBuku />} />
          <Route path="/master" element={<Master />} />
          <Route path="/pengguna" element={<Pengguna />} />
          <Route path="/pengaturan" element={<Pengaturan />} />
          <Route path="/audit" element={<Audit />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ClerkAuthProvider>
  );
}
