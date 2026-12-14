# Palapa Elektronik Salatiga — POS & Manajemen Stok Hybrid (Tahap 1)

## Arsitektur
- Frontend: Vite + React 19 + TS + shadcn (bahasa Indonesia, zona waktu Asia/Jakarta).
- Backend: FastAPI (`/api/*`), data di **Supabase PostgreSQL** via PostgREST memakai `SUPABASE_SECRET_KEY` (hanya backend). MongoDB TIDAK dipakai.
- `/app/schema.sql` = skema lengkap (tabel, RLS, RPC atomik, data awal master). Idempoten. Dev helper: `cd backend && python apply_schema.py` (pakai SUPABASE_DB_URL).
- Login: Emergent-managed Clerk (email + password). Peran/izin disimpan di tabel `app_users` (Supabase), dicek setiap request.

## Peran & akses
- Owner: semua cabang, semua izin, PIN Owner, Pengguna/Pengaturan/Audit.
- Admin: cabang di `akses_cabang` (+cabang asal), izin default semua (bisa dimatikan per akun).
- Kasir / Sales: terkunci 1 cabang asal, stok hanya Ready di Toko, izin default pos/tutup_buku/kas.
- `can_view_hpp` per akun; tanpa izin -> hpp_beli/hpp_pl_terbaru/hpp_snapshot dihapus di backend (lib/auth.strip_hpp).
- Akun baru (daftar sendiri) = role "Menunggu", nonaktif sampai Owner mengaktifkan. Nonaktifkan = cabut sesi Clerk + 403 di setiap request.
- Owner pertama: halaman setup (muncul otomatis saat belum ada Owner) + `SETUP_TOKEN` (backend/.env, sekali pakai) + email harus ada di `ADMIN_EMAIL`.

## RPC atomik (schema.sql)
rpc_stok_masuk (massal, no_stok berurutan), rpc_buka_segel, rpc_simpan_penjualan (FOR UPDATE, idempotensi transaction_uuid, cek HPP/diskon -> BUTUH_PIN_OWNER),
rpc_input_ns (1x lalu terkunci; ubah via PIN), rpc_cetak_label (1x; reprint PIN + log_reprint), rpc_ambil_buat / rpc_ambil_terima (Dialokasikan -> Diterima Sebagian/Selesai/Dibatalkan),
rpc_pindah_gudang, rpc_ringkasan_tutup_buku / rpc_simpan_tutup_buku, rpc_migrasi_mode (Owner), rpc_set_owner_pin / rpc_verify_owner_pin (bcrypt, 5x salah = kunci 10 menit).
Error "BUTUH_PIN_OWNER: ..." -> HTTP 409 {detail:{butuh_pin:true,pesan}}; frontend `usePinRetry` meminta PIN & mengulang dengan transaction_uuid yang sama.

## Penomoran
INV-[CAB]-[YYMM]-0001, AB-[CAB]-00001 (doc_counter). No. stok: KAT-MERK-SERI-001-SUPPLIER (stok_counter per KAT-MERK-SERI, tidak pernah dipakai ulang).

## Halaman
/pos, /stok (Unit, Qty + Buka Segel, Cek Cabang Lain, Buku Mutasi), /ambil, /penjualan (detail nota, NS susulan, kartu garansi, riwayat pelanggan), /tutup-buku (PO/CI, toko libur),
/master (cabang, kategori, merk, tipe, lokasi, supplier, metode bayar, jasa, karyawan, pelanggan), /pengguna, /pengaturan (kode modal, PIN, template cetak & logo), /audit,
/cetak/nota/:id (Nota Besar LX-310 9.5x5.5in / Nota Kecil 58/80mm, stempel COPY saat cetak ulang), /cetak/label (Code-128 50x30mm + label sementara).

## Data awal
Hanya master: cabang TL/TB, 9 kategori, 9 merk, supplier FBP, lokasi Toko per cabang + 4 gudang bersama, 14 metode bayar, 4 jasa, karyawan JUL/KH/Hdr, kode modal ABCDEFGHIJ, template cetak. Tanpa transaksi & tanpa tipe barang.

## Belum (tahap berikutnya)
Mutasi antar-cabang + Surat Jalan, Stock Opname, DP/indent, COD driver, service (kilat & titip), Invoice PRF, tukar/retur, void nota, buku rusak, laporan & export, offline queue, backup/restore.
Potongan DP, refund, saldo amplop DP & COD di tutup buku masih 0 (modul belum ada).
