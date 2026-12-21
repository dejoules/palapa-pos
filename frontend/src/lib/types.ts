// Hand-written mirrors of the backend shapes (Pydantic models in backend/models/schemas.py
// and the Supabase rows returned by backend/routers/*). Keep in sync manually.

export type Role = "Owner" | "Admin" | "Kasir / Sales" | "Menunggu";
export type ModePelacakan = "Unit" | "Qty" | "Tidak Dilacak";

export interface Cabang {
  id: string; kode_cabang: string; nama_cabang: string; alamat_cabang: string | null;
  wa_cabang: string | null; email_cabang: string | null; aktif: boolean;
}
export interface MeUser {
  id: string; email: string | null; nama: string | null; role: Role; cabang_asal_id: string | null;
  can_view_hpp: boolean; aktif: boolean;
}
export interface Me { user: MeUser; aktif: boolean; setup_needed: boolean; cabang: Cabang[]; perms: Record<string, boolean> }

export interface AppUser extends MeUser {
  clerk_user_id: string | null; akses_cabang: string[]; izin: Record<string, boolean>; created_at: string;
}
export interface UsersResp { users: AppUser[]; roles: Role[]; perms: string[]; role_defaults: Record<string, Record<string, boolean>> }

export interface Kategori { id: string; kode: string; nama: string; is_nota_besar: boolean; aktif: boolean }
export interface Merk { id: string; nama_merk: string; kode_merk: string; aktif: boolean }
export interface Supplier { id: string; kode_supplier: string; nama_supplier: string; kontak: string | null; perjanjian_retur: string | null; aktif: boolean }
export interface Lokasi { id: string; nama_lokasi: string; jenis: "Toko" | "Gudang"; cabang_id: string | null; aktif: boolean }
export interface MetodeBayar { id: string; nama: string; nama_nota: string | null; jenis: "Tunai" | "Non-Tunai"; urutan: number; aktif: boolean }
export interface Jasa { id: string; nama_jasa: string; harga_default: number | null; aktif: boolean }
export interface Karyawan { id: string; kode_karyawan: string; nama: string; cabang_id: string | null; aktif: boolean }
export interface Pelanggan { id: string; nama: string; no_hp: string | null; alamat: string | null; jenis: "Pelanggan" | "Bakul" | "Instansi"; aktif: boolean }
export interface Tipe {
  id: string; kategori_id: string; merk_id: string | null; seri_barang: string; keterangan_spek: string | null;
  mode_pelacakan: ModePelacakan; satuan: string; hpp_pl_terbaru?: number | null; harga_jual_acuan: number | null;
  diskon_maks_nominal: number | null; diskon_maks_persen: number | null; cetak_label_harga: boolean; punya_transaksi: boolean;
  aktif: boolean; kode_modal_pl?: string | null;
  kategori?: { kode: string; nama: string; is_nota_besar: boolean } | null;
  merk?: { nama_merk: string; kode_merk: string } | null;
}

export interface StokUnit {
  id: string; no_stok: string; tipe_id: string; kategori_kode: string; merk_nama: string | null; kode_merk: string | null;
  seri_barang: string; keterangan_spek: string | null; warna: string | null; supplier_kode: string; cabang_id: string;
  lokasi_id: string; status_stok: string; kunci_dokumen: string | null; booked_nama: string | null; hpp_beli?: number;
  kode_modal_unit: string; harga_jual: number | null; is_display: boolean; status_cetak: string; tgl_masuk: string;
  no_seri_garansi: string | null; ns_terkunci: boolean; status_kartu_garansi: string;
  penjualan_id?: string | null; harga_laku?: number | null; no_nota?: string | null; tgl_jual?: string | null; bakul_nama?: string | null; pembeli_jenis?: string | null;
  lokasi: { nama_lokasi: string; jenis: "Toko" | "Gudang" };
  supplier?: { nama_supplier: string; perjanjian_retur: string | null } | null;
  is_nota_besar?: boolean; saran?: boolean;
}
export interface StokQty {
  id: string; cabang_id: string; lokasi_id: string; tipe_id: string; satuan: string; qty_tersedia: number;
  qty_dialokasikan: number; qty_bisa: number; lokasi: { nama_lokasi: string; jenis: string }; tipe: Tipe | null;
}
export interface CabangLainRow { cabang: string; merk: string | null; seri: string; spek: string | null; toko: number; gudang: number }
export interface StokMasukResp { ok: boolean; mode: ModePelacakan; no_stok: string[]; jumlah: number; replay?: boolean }
export interface LabelRow {
  id: string; no_stok: string; merk_nama: string | null; seri_barang: string; warna: string | null; supplier_kode: string;
  kode_modal_unit: string; harga_jual: number | null; keterangan_spek: string | null;
}

export interface CariResp { units: StokUnit[]; qty: StokQty[]; tipe: Tipe[]; jasa: Jasa[] }
export interface PenjualanResp { ok: boolean; id: string; no_nota: string; total: number; kembalian: number | null; replay?: boolean }

export interface PenjualanItem {
  id: string; urut: number; jenis_item: "Unit" | "Qty" | "Tidak Dilacak" | "Jasa"; nama_item: string; keterangan_spek: string | null;
  kategori_kode: string | null; no_stok: string | null; supplier_kode: string | null; supplier_nama?: string | null;
  perjanjian_retur_supplier?: string | null; no_seri_garansi: string | null; qty: number; satuan: string | null;
  harga_acuan: number | null; harga_deal: number; subtotal: number; hpp_snapshot?: number | null; hpp_belum_diisi: boolean;
  kode_modal: string | null; dari_gudang: boolean; override_pin: boolean; stok_unit_id: string | null;
  ns_terkunci?: boolean; status_kartu_garansi?: string | null;
}
export interface PenjualanBayar { metode_nama: string; nama_nota?: string | null; nominal: number; jenis?: string }
export interface Penjualan {
  id: string; no_nota: string; cabang_id: string; tanggal: string; waktu: string; kasir_nama: string | null;
  pelanggan_id: string | null; nama_pembeli: string; hp_pembeli: string | null; alamat_pembeli: string | null;
  sales1: string | null; sales2: string | null; pengiriman: "ANTAR" | "BS"; catatan: string | null;
  format_nota: "Nota Besar" | "Nota Kecil" | "Tanpa Cetak"; perjanjian_retur: string | null; total: number;
  tunai_diserahkan: number | null; kembalian: number | null; status: string; cetak_count: number;
  items: PenjualanItem[]; bayar: PenjualanBayar[]; kartu_belum?: boolean;
  cabang?: Cabang; pengaturan?: PengaturanCetak;
}

export interface AmbilItem {
  id: string; stok_unit_id: string | null; stok_qty_id: string | null; tipe_id: string; nama_item: string; no_stok: string | null;
  qty: number; booked: boolean; status: "Dialokasikan" | "Diterima" | "Dibatalkan"; gudang: { nama_lokasi: string } | null;
}
export interface Ambil {
  id: string; no_dokumen: string; cabang_id: string; jenis: string; status: string; catatan: string | null;
  dibuat_nama: string | null; created_at: string; items: AmbilItem[];
}
export interface KandidatResp { fifo: StokUnit[]; booked: StokUnit[]; qty: StokQty[] }
export interface AmbilTerimaResp { ok: boolean; status: string; labels: { id: string; no_stok: string; booked: boolean; booked_nama: string | null; status_cetak: string }[] }

export interface Kas { id: string; jenis: "PO" | "CI"; nominal: number; keterangan: string; user_nama: string | null; created_at: string }
export interface Ringkasan {
  tanggal: string; toko_libur: boolean; ra_awal: number; ra_awal_dari: string | null; total_transaksi: number;
  non_tunai: { metode: string; nominal: number }[]; total_non_tunai: number; potongan_dp: number; po: number; ci: number;
  refund: number; ra_seharusnya: number; sudah_ditutup: boolean; ra_fisik: number | null; selisih: number | null; status: string | null;
}
export interface TutupBuku { id: string; tanggal: string; ra_awal: number; total_transaksi: number; ra_seharusnya: number; ra_fisik: number; selisih: number; status: string; user_nama: string | null }
export interface Libur { id: string; cabang_id: string | null; tgl_mulai: string; tgl_selesai: string; keterangan: string | null }

export interface PengaturanCetak {
  nama_toko: string; logo_data_url: string | null; perhatian_nota_besar: string | null; perhatian_nota_kecil: string | null;
  catatan_invoice: string | null; klausul_dp: string | null; rekening: { bank: string; nama: string; nomor: string }[];
}
export interface AuditRow { id: number; waktu: string; user_nama: string | null; aksi: string; entitas: string | null; entitas_id: string | null; detail: unknown }
