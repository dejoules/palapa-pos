-- =====================================================================
-- PALAPA ELEKTRONIK SALATIGA — POS & Manajemen Stok Hybrid
-- schema.sql (Tahap 1) — jalankan utuh di Supabase SQL Editor.
-- Idempoten: aman dijalankan ulang (CREATE IF NOT EXISTS / OR REPLACE).
-- Zona waktu bisnis: Asia/Jakarta.
--
-- Model keamanan:
--  * Seluruh tabel mengaktifkan Row Level Security (RLS).
--  * Backend FastAPI memakai SUPABASE_SECRET_KEY (role service_role) dan
--    memvalidasi akun aktif, akses cabang, izin, dan can_view_hpp di setiap request.
--  * Login aplikasi dikelola Emergent (Clerk), bukan Supabase Auth. Kolom
--    app_users.auth_uid disiapkan agar kebijakan RLS berbasis auth.uid() di bawah
--    langsung berlaku bila suatu saat klien membaca Supabase secara langsung.
--  * Fungsi RPC kritis SECURITY DEFINER, search_path terkunci, EXECUTE hanya
--    untuk service_role (dicabut dari PUBLIC/anon/authenticated), dan memvalidasi
--    izin pelaku (p_actor) secara eksplisit.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- MASTER DATA
-- ---------------------------------------------------------------------
create table if not exists master_cabang (
  id uuid primary key default gen_random_uuid(),
  kode_cabang text not null unique check (kode_cabang ~ '^[A-Z0-9]{2,3}$'),
  nama_cabang text not null,
  alamat_cabang text,
  wa_cabang text,
  email_cabang text,
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists master_kategori (
  id uuid primary key default gen_random_uuid(),
  kode text not null unique check (kode ~ '^[A-Z0-9]{2,4}$'),
  nama text not null,
  is_nota_besar boolean not null default false,
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists master_merk (
  id uuid primary key default gen_random_uuid(),
  nama_merk text not null unique,
  kode_merk text not null unique check (kode_merk ~ '^[A-Z]{2,4}$'),
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists master_supplier (
  id uuid primary key default gen_random_uuid(),
  kode_supplier text not null unique check (kode_supplier ~ '^[A-Z0-9]{2,6}$'),
  nama_supplier text not null,
  kontak text,
  perjanjian_retur text,
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists master_lokasi (
  id uuid primary key default gen_random_uuid(),
  nama_lokasi text not null,
  jenis text not null check (jenis in ('Toko','Gudang')),
  cabang_id uuid references master_cabang(id),
  aktif boolean not null default true,
  created_at timestamptz not null default now(),
  check ((jenis = 'Toko' and cabang_id is not null) or jenis = 'Gudang')
);
create unique index if not exists ux_lokasi_nama on master_lokasi (nama_lokasi, coalesce(cabang_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table if not exists master_metode_bayar (
  id uuid primary key default gen_random_uuid(),
  nama text not null unique,
  nama_nota text,
  jenis text not null check (jenis in ('Tunai','Non-Tunai')),
  urutan int not null default 100,
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists master_jasa (
  id uuid primary key default gen_random_uuid(),
  nama_jasa text not null unique,
  harga_default numeric(14,0),
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists master_karyawan (
  id uuid primary key default gen_random_uuid(),
  kode_karyawan text not null unique,
  nama text not null,
  cabang_id uuid references master_cabang(id),
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists master_pelanggan (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  no_hp text,
  alamat text,
  jenis text not null default 'Pelanggan' check (jenis in ('Pelanggan','Bakul','Instansi')),
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists master_tipe (
  id uuid primary key default gen_random_uuid(),
  kategori_id uuid not null references master_kategori(id),
  merk_id uuid references master_merk(id),
  seri_barang text not null check (seri_barang = upper(seri_barang)),
  keterangan_spek text,
  mode_pelacakan text not null check (mode_pelacakan in ('Unit','Qty','Tidak Dilacak')),
  satuan text not null default 'Unit',
  hpp_pl_terbaru numeric(14,0),
  harga_jual_acuan numeric(14,0),
  diskon_maks_nominal numeric(14,0),
  diskon_maks_persen numeric(5,2),
  cetak_label_harga boolean not null default false,
  punya_transaksi boolean not null default false,
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);
alter table master_tipe
  add column if not exists seri_norm text
  generated always as (upper(regexp_replace(seri_barang, '[\s\-]+', '', 'g'))) stored;
alter table stok_unit
  add column if not exists seri_norm text
  generated always as (upper(regexp_replace(seri_barang, '[\s\-]+', '', 'g'))) stored;
drop index if exists ux_tipe;
create unique index ux_tipe on master_tipe (coalesce(merk_id, '00000000-0000-0000-0000-000000000000'::uuid), seri_norm);

create or replace function trg_tipe_norm_seri() returns trigger
language plpgsql set search_path = public as $$
begin
  new.seri_barang := upper(regexp_replace(btrim(coalesce(new.seri_barang, '')), '\s+', ' ', 'g'));
  if regexp_replace(new.seri_barang, '[\s\-]+', '', 'g') = '' then
    raise exception 'Seri / Tipe barang tidak boleh kosong atau hanya berisi strip/spasi';
  end if;
  return new;
end $$;
drop trigger if exists tipe_norm_seri on master_tipe;
create trigger tipe_norm_seri before insert or update on master_tipe
  for each row execute function trg_tipe_norm_seri();

-- ---------------------------------------------------------------------
-- PENGATURAN
-- ---------------------------------------------------------------------
create table if not exists pengaturan_kode_modal (
  id int primary key default 1 check (id = 1),
  huruf text not null default 'ABCDEFGHIJ' check (huruf ~ '^[A-Z]{10}$'), -- posisi 1..10 = digit 1..9,0
  updated_at timestamptz not null default now()
);

create table if not exists pengaturan_cetak (
  id int primary key default 1 check (id = 1),
  nama_toko text not null default 'PALAPA ELEKTRONIK SALATIGA',
  logo_data_url text,
  perhatian_nota_besar text,
  perhatian_nota_kecil text,
  catatan_invoice text,
  klausul_dp text,
  rekening jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists app_settings (
  key text primary key,
  value jsonb,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- AKUN & KEAMANAN
-- ---------------------------------------------------------------------
create table if not exists app_users (
  id uuid primary key default gen_random_uuid(),
  clerk_user_id text unique,
  auth_uid uuid unique,
  email text,
  nama text,
  role text not null default 'Menunggu' check (role in ('Owner','Admin','Kasir / Sales','Menunggu')),
  cabang_asal_id uuid references master_cabang(id),
  akses_cabang uuid[] not null default '{}',
  izin jsonb not null default '{}'::jsonb,
  can_view_hpp boolean not null default false,
  aktif boolean not null default false,
  dinonaktifkan_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists owner_pin (
  id int primary key default 1 check (id = 1),
  pin_hash text not null,
  gagal int not null default 0,
  terkunci_sampai timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists audit_log (
  id bigserial primary key,
  waktu timestamptz not null default now(),
  user_id uuid,
  user_nama text,
  aksi text not null,
  entitas text,
  entitas_id text,
  detail jsonb
);

create table if not exists idempotency (
  transaction_uuid uuid primary key,
  jenis text not null,
  hasil jsonb,
  created_at timestamptz not null default now()
);

create table if not exists doc_counter (
  prefix text not null,
  cabang_kode text not null,
  periode text not null,
  last_no int not null default 0,
  primary key (prefix, cabang_kode, periode)
);

create table if not exists stok_counter (
  prefix text primary key,
  last_no int not null default 0
);

-- ---------------------------------------------------------------------
-- STOK
-- ---------------------------------------------------------------------
create table if not exists stok_unit (
  id uuid primary key default gen_random_uuid(),
  no_stok text not null unique,
  tipe_id uuid not null references master_tipe(id),
  kategori_kode text not null,
  merk_nama text,
  kode_merk text,
  seri_barang text not null,
  keterangan_spek text,
  warna text,
  supplier_id uuid not null references master_supplier(id),
  supplier_kode text not null,
  cabang_id uuid not null references master_cabang(id),
  lokasi_id uuid not null references master_lokasi(id),
  status_stok text not null check (status_stok in ('Di Gudang / Belum Siap Jual','Ready','Booked / DP','Terjual','Retur - Service','Retur - Potong Nota')),
  kunci_dokumen text check (kunci_dokumen in ('Dalam Pengambilan','COD Dalam Pengiriman','Dalam Perjalanan Mutasi')),
  kunci_ref uuid,
  booked_nama text,
  hpp_beli numeric(14,0) not null,
  kode_modal_unit text not null,
  kode_modal_pl_cetak text,
  harga_jual numeric(14,0),
  is_display boolean not null default false,
  status_cetak text not null default 'Belum Dicetak' check (status_cetak in ('Belum Dicetak','Sudah Dicetak','Reprint Disetujui','Label Pengganti Ex-Service')),
  tgl_masuk timestamptz not null default now(),
  asal_mutasi text,
  tgl_retur date,
  tgl_potong_nota date,
  keterangan_retur text,
  no_seri_garansi text,
  ns_terkunci boolean not null default false,
  status_kartu_garansi text not null default 'Belum Dipotong' check (status_kartu_garansi in ('Belum Dipotong','Sudah Dipotong','Sudah Diklaim')),
  penjualan_id uuid,
  batch_uuid uuid,
  created_by uuid,
  created_at timestamptz not null default now()
);
alter table stok_unit add column if not exists kode_modal_pl_cetak text;
create index if not exists ix_unit_cabang_status on stok_unit (cabang_id, status_stok, lokasi_id);
create index if not exists ix_unit_tipe_fifo on stok_unit (tipe_id, tgl_masuk);

create table if not exists stok_qty (
  id uuid primary key default gen_random_uuid(),
  cabang_id uuid not null references master_cabang(id),
  lokasi_id uuid not null references master_lokasi(id),
  tipe_id uuid not null references master_tipe(id),
  satuan text not null,
  qty_tersedia int not null default 0 check (qty_tersedia >= 0),
  qty_dialokasikan int not null default 0 check (qty_dialokasikan >= 0),
  updated_at timestamptz not null default now(),
  unique (cabang_id, lokasi_id, tipe_id, satuan),
  check (qty_dialokasikan <= qty_tersedia)
);

create table if not exists inventory_ledger (
  id bigserial primary key,
  waktu timestamptz not null default now(),
  cabang_id uuid,
  lokasi_id uuid,
  tipe_id uuid,
  stok_unit_id uuid,
  no_stok text,
  qty_delta numeric not null,
  jenis text not null,
  ref_dokumen text,
  keterangan text,
  user_id uuid
);
create index if not exists ix_ledger_waktu on inventory_ledger (cabang_id, waktu desc);
create index if not exists ix_ledger_unit on inventory_ledger (stok_unit_id, waktu desc);
create index if not exists ix_ledger_no_stok on inventory_ledger (cabang_id, no_stok);

create or replace function trg_ledger_immutable() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'inventory_ledger bersifat permanen dan tidak dapat diubah/dihapus';
end $$;
drop trigger if exists ledger_immutable on inventory_ledger;
create trigger ledger_immutable before update or delete on inventory_ledger
  for each row execute function trg_ledger_immutable();

create table if not exists log_reprint (
  id bigserial primary key,
  waktu timestamptz not null default now(),
  stok_unit_id uuid not null,
  no_stok text,
  alasan text,
  disetujui_pin boolean not null default false,
  user_id uuid
);

-- ---------------------------------------------------------------------
-- PENJUALAN
-- ---------------------------------------------------------------------
create table if not exists penjualan (
  id uuid primary key default gen_random_uuid(),
  transaction_uuid uuid not null unique,
  no_nota text not null unique,
  cabang_id uuid not null references master_cabang(id),
  tanggal date not null,
  waktu timestamptz not null default now(),
  kasir_id uuid,
  kasir_nama text,
  pelanggan_id uuid references master_pelanggan(id),
  nama_pembeli text not null default 'Pembeli Umum',
  hp_pembeli text,
  alamat_pembeli text,
  sales1 text,
  sales2 text,
  pengiriman text not null default 'BS' check (pengiriman in ('ANTAR','BS')),
  catatan text,
  format_nota text not null default 'Nota Kecil' check (format_nota in ('Nota Besar','Nota Kecil','Tanpa Cetak')),
  perjanjian_retur text,
  subtotal numeric(14,0) not null,
  total numeric(14,0) not null,
  tunai_diserahkan numeric(14,0),
  kembalian numeric(14,0),
  status text not null default 'Lunas' check (status in ('Lunas','DIBATALKAN (VOID)')),
  cetak_count int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ix_penjualan_cabang_tgl on penjualan (cabang_id, tanggal desc);
create index if not exists ix_penjualan_pelanggan on penjualan (pelanggan_id, waktu desc);

create table if not exists penjualan_item (
  id uuid primary key default gen_random_uuid(),
  penjualan_id uuid not null references penjualan(id),
  urut int not null,
  jenis_item text not null check (jenis_item in ('Unit','Qty','Tidak Dilacak','Jasa')),
  tipe_id uuid references master_tipe(id),
  stok_unit_id uuid references stok_unit(id),
  stok_qty_id uuid references stok_qty(id),
  jasa_id uuid references master_jasa(id),
  nama_item text not null,
  keterangan_spek text,
  kategori_kode text,
  no_stok text,
  supplier_kode text,
  no_seri_garansi text,
  qty numeric(12,2) not null check (qty > 0),
  satuan text,
  harga_acuan numeric(14,0),
  harga_deal numeric(14,0) not null check (harga_deal >= 0),
  subtotal numeric(14,0) not null,
  hpp_snapshot numeric(14,0),
  hpp_belum_diisi boolean not null default false,
  kode_modal text,
  dari_gudang boolean not null default false,
  override_pin boolean not null default false
);
create index if not exists ix_item_penjualan on penjualan_item (penjualan_id);

create table if not exists penjualan_bayar (
  id uuid primary key default gen_random_uuid(),
  penjualan_id uuid not null references penjualan(id),
  metode_id uuid not null references master_metode_bayar(id),
  metode_nama text not null,
  jenis text not null,
  nominal numeric(14,0) not null check (nominal > 0)
);
create index if not exists ix_bayar_penjualan on penjualan_bayar (penjualan_id);

-- ---------------------------------------------------------------------
-- DAFTAR AMBIL BARANG
-- ---------------------------------------------------------------------
create table if not exists ambil_barang (
  id uuid primary key default gen_random_uuid(),
  transaction_uuid uuid not null unique,
  no_dokumen text not null unique,
  cabang_id uuid not null references master_cabang(id),
  jenis text not null default 'Terjadwal' check (jenis in ('Terjadwal','Mendadak')),
  status text not null default 'Dialokasikan' check (status in ('Dialokasikan','Diterima Sebagian','Selesai','Dibatalkan')),
  catatan text,
  dibuat_oleh uuid,
  dibuat_nama text,
  created_at timestamptz not null default now()
);

create table if not exists ambil_barang_item (
  id uuid primary key default gen_random_uuid(),
  ambil_id uuid not null references ambil_barang(id),
  stok_unit_id uuid references stok_unit(id),
  stok_qty_id uuid references stok_qty(id),
  tipe_id uuid not null references master_tipe(id),
  nama_item text not null,
  no_stok text,
  gudang_lokasi_id uuid not null references master_lokasi(id),
  qty int not null default 1 check (qty > 0),
  booked boolean not null default false,
  status text not null default 'Dialokasikan' check (status in ('Dialokasikan','Diterima','Dibatalkan')),
  waktu_selesai timestamptz
);
create index if not exists ix_ambil_item on ambil_barang_item (ambil_id);

-- ---------------------------------------------------------------------
-- KAS & TUTUP BUKU
-- ---------------------------------------------------------------------
create table if not exists kas_harian (
  id uuid primary key default gen_random_uuid(),
  cabang_id uuid not null references master_cabang(id),
  tanggal date not null,
  jenis text not null check (jenis in ('PO','CI')),
  nominal numeric(14,0) not null check (nominal > 0),
  keterangan text not null,
  user_id uuid,
  user_nama text,
  created_at timestamptz not null default now()
);
create index if not exists ix_kas on kas_harian (cabang_id, tanggal);

create table if not exists toko_libur (
  id uuid primary key default gen_random_uuid(),
  cabang_id uuid references master_cabang(id), -- null = semua cabang
  tgl_mulai date not null,
  tgl_selesai date not null,
  keterangan text,
  created_at timestamptz not null default now(),
  check (tgl_selesai >= tgl_mulai)
);

create table if not exists tutup_buku (
  id uuid primary key default gen_random_uuid(),
  cabang_id uuid not null references master_cabang(id),
  tanggal date not null,
  ra_awal numeric(14,0) not null,
  total_transaksi numeric(14,0) not null,
  non_tunai jsonb not null default '[]'::jsonb,
  total_non_tunai numeric(14,0) not null,
  potongan_dp numeric(14,0) not null default 0,
  po numeric(14,0) not null,
  ci numeric(14,0) not null,
  refund numeric(14,0) not null default 0,
  ra_seharusnya numeric(14,0) not null,
  ra_fisik numeric(14,0) not null,
  selisih numeric(14,0) not null,
  status text not null check (status in ('PAS','SELISIH')),
  catatan text,
  user_id uuid,
  user_nama text,
  created_at timestamptz not null default now(),
  unique (cabang_id, tanggal)
);

-- =====================================================================
-- FUNGSI BANTU
-- =====================================================================
create or replace function fn_today_jkt() returns date
language sql stable set search_path = public as $$
  select (now() at time zone 'Asia/Jakarta')::date
$$;

create or replace function fn_kode_modal(p_nilai numeric) returns text
language plpgsql stable set search_path = public as $$
declare
  v_huruf text;
  v_ribuan bigint;
  v_digits text;
  v_out text := '';
  v_d int;
  i int;
begin
  if p_nilai is null then return null; end if;
  select huruf into v_huruf from pengaturan_kode_modal where id = 1;
  v_huruf := coalesce(v_huruf, 'ABCDEFGHIJ');
  v_ribuan := trunc((p_nilai + 499) / 1000)::bigint;
  if v_ribuan <= 0 and p_nilai > 0 then v_ribuan := 1; end if;
  v_digits := v_ribuan::text;
  while length(v_digits) > 3 and right(v_digits, 1) = '0' loop
    v_digits := left(v_digits, length(v_digits) - 1);
  end loop;
  for i in 1..length(v_digits) loop
    v_d := substr(v_digits, i, 1)::int;
    v_out := v_out || substr(v_huruf, case when v_d = 0 then 10 else v_d end, 1);
  end loop;
  return v_out;
end $$;

-- Nomor dokumen server-generated: PREFIX-KODE-[YYMM-]URUT
create or replace function fn_next_doc(p_prefix text, p_cabang uuid, p_with_period boolean, p_digits int) returns text
language plpgsql volatile set search_path = public as $$
declare v_kode text; v_periode text; v_no int;
begin
  select kode_cabang into v_kode from master_cabang where id = p_cabang;
  if v_kode is null then raise exception 'Cabang tidak ditemukan'; end if;
  v_periode := case when p_with_period then to_char(now() at time zone 'Asia/Jakarta', 'YYMM') else '-' end;
  insert into doc_counter(prefix, cabang_kode, periode, last_no) values (p_prefix, v_kode, v_periode, 1)
  on conflict (prefix, cabang_kode, periode) do update set last_no = doc_counter.last_no + 1
  returning last_no into v_no;
  if p_with_period then
    return p_prefix || '-' || v_kode || '-' || v_periode || '-' || lpad(v_no::text, p_digits, '0');
  end if;
  return p_prefix || '-' || v_kode || '-' || lpad(v_no::text, p_digits, '0');
end $$;

-- Validasi pelaku: akun aktif + akses cabang (+ peran opsional)
create or replace function fn_assert_actor(p_actor uuid, p_cabang uuid, p_roles text[] default null) returns app_users
language plpgsql stable set search_path = public as $$
declare u app_users;
begin
  select * into u from app_users where id = p_actor;
  if u.id is null or not u.aktif or u.role = 'Menunggu' then raise exception 'AKSES_DITOLAK: akun tidak aktif'; end if;
  if p_roles is not null and not (u.role = any(p_roles)) then raise exception 'AKSES_DITOLAK: peran tidak diizinkan'; end if;
  if p_cabang is not null and u.role <> 'Owner' and not (p_cabang = any(u.akses_cabang) or p_cabang = u.cabang_asal_id) then
    raise exception 'AKSES_DITOLAK: tidak punya akses cabang ini';
  end if;
  return u;
end $$;

create or replace function fn_assert_buka(p_cabang uuid, p_tanggal date) returns void
language plpgsql stable set search_path = public as $$
begin
  if exists (select 1 from toko_libur where (cabang_id is null or cabang_id = p_cabang) and p_tanggal between tgl_mulai and tgl_selesai) then
    raise exception 'TOKO LIBUR: transaksi & kas terkunci pada tanggal ini';
  end if;
  if exists (select 1 from tutup_buku where cabang_id = p_cabang and tanggal = p_tanggal) then
    raise exception 'Buku hari ini sudah ditutup untuk cabang ini';
  end if;
end $$;

-- Idempotensi: kembalikan hasil lama bila transaction_uuid sudah dipakai
create or replace function fn_idem_begin(p_uuid uuid, p_jenis text) returns jsonb
language plpgsql volatile set search_path = public as $$
declare v_hasil jsonb; v_ins int;
begin
  if p_uuid is null then raise exception 'transaction_uuid wajib diisi'; end if;
  insert into idempotency(transaction_uuid, jenis) values (p_uuid, p_jenis) on conflict do nothing;
  get diagnostics v_ins = row_count;
  if v_ins = 1 then return null; end if;
  select hasil into v_hasil from idempotency where transaction_uuid = p_uuid;
  if v_hasil is null then raise exception 'Transaksi sedang diproses, coba lagi'; end if;
  return v_hasil || jsonb_build_object('replay', true);
end $$;

create or replace function fn_idem_end(p_uuid uuid, p_hasil jsonb) returns jsonb
language sql volatile set search_path = public as $$
  update idempotency set hasil = p_hasil where transaction_uuid = p_uuid returning hasil;
$$;

-- Penguncian mode pelacakan setelah ada transaksi
create or replace function trg_tipe_mode_lock() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.punya_transaksi and coalesce(current_setting('app.migrasi_mode', true), '') <> 'on' then
    if new.mode_pelacakan <> old.mode_pelacakan then
      raise exception 'Mode pelacakan terkunci karena tipe sudah memiliki riwayat transaksi (hanya Owner via migrasi)';
    end if;
    if new.kategori_id <> old.kategori_id
       or new.merk_id is distinct from old.merk_id
       or new.seri_barang <> old.seri_barang then
      raise exception 'Kategori, merk, dan seri barang terkunci karena tipe sudah memiliki riwayat transaksi';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists tipe_mode_lock on master_tipe;
create trigger tipe_mode_lock before update on master_tipe for each row execute function trg_tipe_mode_lock();

-- =====================================================================
-- RPC: PIN OWNER (hash bcrypt, maks 5x salah -> terkunci 10 menit)
-- =====================================================================
create or replace function rpc_set_owner_pin(p_actor uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform fn_assert_actor(p_actor, null, array['Owner']);
  if p_pin !~ '^[0-9]{6}$' then raise exception 'PIN harus 6 digit angka'; end if;
  insert into owner_pin(id, pin_hash, gagal, terkunci_sampai) values (1, extensions.crypt(p_pin, extensions.gen_salt('bf')), 0, null)
  on conflict (id) do update set pin_hash = excluded.pin_hash, gagal = 0, terkunci_sampai = null, updated_at = now();
  insert into audit_log(user_id, aksi, entitas) values (p_actor, 'UBAH_PIN_OWNER', 'owner_pin'); -- PIN tidak pernah dicatat
  return jsonb_build_object('ok', true);
end $$;

create or replace function rpc_verify_owner_pin(p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare r owner_pin;
begin
  select * into r from owner_pin where id = 1 for update;
  if r.id is null then return jsonb_build_object('ok', false, 'pesan', 'PIN Owner belum diatur'); end if;
  if r.terkunci_sampai is not null and r.terkunci_sampai > now() then
    return jsonb_build_object('ok', false, 'pesan', 'PIN terkunci sampai ' || to_char(r.terkunci_sampai at time zone 'Asia/Jakarta', 'HH24:MI') || ' WIB');
  end if;
  if p_pin ~ '^[0-9]{6}$' and extensions.crypt(p_pin, r.pin_hash) = r.pin_hash then
    update owner_pin set gagal = 0, terkunci_sampai = null where id = 1;
    return jsonb_build_object('ok', true);
  end if;
  update owner_pin set gagal = r.gagal + 1,
    terkunci_sampai = case when r.gagal + 1 >= 5 then now() + interval '10 minutes' else null end
  where id = 1;
  return jsonb_build_object('ok', false, 'pesan', case when r.gagal + 1 >= 5 then 'PIN salah 5x, terkunci 10 menit' else 'PIN salah (' || (r.gagal + 1) || '/5)' end);
end $$;

-- =====================================================================
-- RPC: STOK MASUK MASSAL (Unit: N baris no_stok berurutan; Qty: tambah kuantitas)
-- =====================================================================
create or replace function rpc_stok_masuk(p_actor uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uuid uuid := (p_data->>'transaction_uuid')::uuid;
  v_prev jsonb; u app_users; t record; s master_supplier; l master_lokasi;
  v_cabang uuid := (p_data->>'cabang_id')::uuid;
  v_jumlah int := coalesce((p_data->>'jumlah')::int, 1);
  v_hpp numeric := nullif(p_data->>'hpp_beli','')::numeric;
  v_tgl timestamptz := case
    when nullif(p_data->>'tgl_masuk','') is not null then ((p_data->>'tgl_masuk')::date + time '12:00:00') at time zone 'Asia/Jakarta'
    else now()
  end;
  v_prefix text; v_no int; v_nostok text; v_ids text[] := '{}'; v_id uuid; v_status text; i int;
  v_qty stok_qty;
begin
  v_prev := fn_idem_begin(v_uuid, 'stok_masuk'); if v_prev is not null then return v_prev; end if;
  u := fn_assert_actor(p_actor, v_cabang, array['Owner','Admin']);
  if v_jumlah < 1 or v_jumlah > 500 then raise exception 'Jumlah masuk harus 1-500'; end if;
  select mt.*, k.kode as kat_kode, m.nama_merk, m.kode_merk into t
    from master_tipe mt join master_kategori k on k.id = mt.kategori_id left join master_merk m on m.id = mt.merk_id
    where mt.id = (p_data->>'tipe_id')::uuid and mt.aktif;
  if t.id is null then raise exception 'Tipe barang tidak ditemukan/nonaktif'; end if;
  select * into l from master_lokasi where id = (p_data->>'lokasi_id')::uuid and aktif;
  if l.id is null then raise exception 'Lokasi tidak valid'; end if;
  if l.jenis = 'Toko' and l.cabang_id <> v_cabang then raise exception 'Lokasi Toko bukan milik cabang ini'; end if;

  if t.mode_pelacakan = 'Unit' then
    select * into s from master_supplier where id = (p_data->>'supplier_id')::uuid and aktif;
    if s.id is null then raise exception 'Supplier wajib dipilih'; end if;
    if v_hpp is null or v_hpp <= 0 then raise exception 'HPP beli wajib diisi untuk Mode Unit'; end if;
    v_prefix := t.kat_kode || '-' || coalesce(t.kode_merk, 'NA') || '-' || upper(regexp_replace(t.seri_barang, '[\s\-]+', '', 'g'));
    v_status := case when l.jenis = 'Toko' then 'Ready' else 'Di Gudang / Belum Siap Jual' end;
    for i in 1..v_jumlah loop
      insert into stok_counter(prefix, last_no) values (v_prefix, 1)
        on conflict (prefix) do update set last_no = stok_counter.last_no + 1 returning last_no into v_no;
      v_nostok := v_prefix || '-' || lpad(v_no::text, greatest(4, length(v_no::text)), '0') || '-' || s.kode_supplier;
      insert into stok_unit(no_stok, tipe_id, kategori_kode, merk_nama, kode_merk, seri_barang, keterangan_spek, warna,
        supplier_id, supplier_kode, cabang_id, lokasi_id, status_stok, hpp_beli, kode_modal_unit, harga_jual,
        is_display, tgl_masuk, batch_uuid, created_by)
      values (v_nostok, t.id, t.kat_kode, t.nama_merk, t.kode_merk, t.seri_barang, t.keterangan_spek, nullif(p_data->>'warna',''),
        s.id, s.kode_supplier, v_cabang, l.id, v_status, v_hpp, fn_kode_modal(v_hpp), nullif(p_data->>'harga_jual','')::numeric,
        coalesce((p_data->>'is_display')::boolean, false), v_tgl, v_uuid, p_actor)
      returning id into v_id;
      insert into inventory_ledger(waktu, cabang_id, lokasi_id, tipe_id, stok_unit_id, no_stok, qty_delta, jenis, keterangan, user_id)
        values (v_tgl, v_cabang, l.id, t.id, v_id, v_nostok, 1, 'STOK_MASUK', 'Stok masuk supplier ' || s.kode_supplier, p_actor);
      v_ids := v_ids || v_nostok;
    end loop;
  elsif t.mode_pelacakan = 'Qty' then
    insert into stok_qty(cabang_id, lokasi_id, tipe_id, satuan, qty_tersedia) values (v_cabang, l.id, t.id, t.satuan, 0)
      on conflict (cabang_id, lokasi_id, tipe_id, satuan) do nothing;
    select * into v_qty from stok_qty where cabang_id = v_cabang and lokasi_id = l.id and tipe_id = t.id and satuan = t.satuan for update;
    update stok_qty set qty_tersedia = qty_tersedia + v_jumlah, updated_at = now() where id = v_qty.id;
    if v_hpp is not null then update master_tipe set hpp_pl_terbaru = v_hpp where id = t.id; end if;
    insert into inventory_ledger(waktu, cabang_id, lokasi_id, tipe_id, qty_delta, jenis, keterangan, user_id)
      values (v_tgl, v_cabang, l.id, t.id, v_jumlah, 'STOK_MASUK', 'Stok masuk ' || v_jumlah || ' ' || t.satuan, p_actor);
  else
    raise exception 'Tipe Tidak Dilacak Stok tidak memerlukan stok masuk';
  end if;
  update master_tipe set punya_transaksi = true where id = t.id;
  return fn_idem_end(v_uuid, jsonb_build_object('ok', true, 'mode', t.mode_pelacakan, 'no_stok', to_jsonb(v_ids), 'jumlah', v_jumlah));
end $$;

-- =====================================================================
-- RPC: BUKA SEGEL ROLL (untuk eceran)
-- =====================================================================
create or replace function rpc_buka_segel(p_actor uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uuid uuid := (p_data->>'transaction_uuid')::uuid; v_prev jsonb; q stok_qty; v_n int := coalesce((p_data->>'jumlah')::int, 1);
begin
  v_prev := fn_idem_begin(v_uuid, 'buka_segel'); if v_prev is not null then return v_prev; end if;
  select * into q from stok_qty where id = (p_data->>'stok_qty_id')::uuid for update;
  if q.id is null then raise exception 'Stok Qty tidak ditemukan'; end if;
  perform fn_assert_actor(p_actor, q.cabang_id, null);
  if v_n < 1 or q.qty_tersedia - q.qty_dialokasikan < v_n then raise exception 'Qty bisa digunakan tidak cukup'; end if;
  update stok_qty set qty_tersedia = qty_tersedia - v_n, updated_at = now() where id = q.id;
  insert into inventory_ledger(cabang_id, lokasi_id, tipe_id, qty_delta, jenis, keterangan, user_id)
    values (q.cabang_id, q.lokasi_id, q.tipe_id, -v_n, 'BUKA_SEGEL', 'Dibuka segel untuk eceran', p_actor);
  return fn_idem_end(v_uuid, jsonb_build_object('ok', true, 'sisa', q.qty_tersedia - v_n));
end $$;

-- =====================================================================
-- RPC: SIMPAN PENJUALAN POS (atomik, FOR UPDATE, idempoten, cek HPP/diskon)
-- =====================================================================
create or replace function rpc_simpan_penjualan(p_actor uuid, p_data jsonb, p_pin_ok boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uuid uuid := (p_data->>'transaction_uuid')::uuid; v_prev jsonb; u app_users;
  v_cabang uuid := (p_data->>'cabang_id')::uuid; v_tgl date := fn_today_jkt();
  v_pid uuid := gen_random_uuid(); v_no text; it jsonb; pay jsonb; v_urut int := 0;
  su stok_unit; sq stok_qty; t record; j master_jasa; l master_lokasi; mb master_metode_bayar;
  v_qty numeric; v_deal numeric; v_acuan numeric; v_hpp numeric; v_nama text; v_spek text; v_kat text;
  v_total numeric := 0; v_bayar numeric := 0; v_tunai numeric := 0; v_viol text := null; v_override boolean;
  v_gudang boolean; v_maxdisk numeric; v_kembali numeric; v_has_tipe boolean;
begin
  v_prev := fn_idem_begin(v_uuid, 'penjualan'); if v_prev is not null then return v_prev; end if;
  u := fn_assert_actor(p_actor, v_cabang, null);
  perform fn_assert_buka(v_cabang, v_tgl);
  if jsonb_array_length(coalesce(p_data->'items','[]'::jsonb)) = 0 then raise exception 'Keranjang kosong'; end if;
  v_no := fn_next_doc('INV', v_cabang, true, 4);

  insert into penjualan(id, transaction_uuid, no_nota, cabang_id, tanggal, kasir_id, kasir_nama, pelanggan_id, nama_pembeli,
    hp_pembeli, alamat_pembeli, sales1, sales2, pengiriman, catatan, format_nota, perjanjian_retur, subtotal, total)
  values (v_pid, v_uuid, v_no, v_cabang, v_tgl, p_actor, u.nama, nullif(p_data->>'pelanggan_id','')::uuid,
    coalesce(nullif(trim(p_data->>'nama_pembeli'),''), 'Pembeli Umum'), nullif(p_data->>'hp_pembeli',''), nullif(p_data->>'alamat_pembeli',''),
    nullif(p_data->>'sales1',''), nullif(p_data->>'sales2',''), coalesce(nullif(p_data->>'pengiriman',''),'BS'), nullif(p_data->>'catatan',''),
    coalesce(nullif(p_data->>'format_nota',''),'Nota Kecil'), nullif(p_data->>'perjanjian_retur',''), 0, 0);

  for it in select * from jsonb_array_elements(p_data->'items') loop
    v_urut := v_urut + 1; v_override := false;
    v_qty := coalesce((it->>'qty')::numeric, 1);
    v_deal := (it->>'harga_deal')::numeric;
    v_gudang := coalesce((it->>'dari_gudang')::boolean, false);
    if v_deal is null or v_deal < 0 or v_qty <= 0 then raise exception 'Harga/qty tidak valid pada baris %', v_urut; end if;
    v_has_tipe := it->>'jenis_item' <> 'Jasa'; v_hpp := null; v_acuan := null;

    if it->>'jenis_item' = 'Unit' then
      v_qty := 1;
      select * into su from stok_unit where id = (it->>'stok_unit_id')::uuid for update;
      if su.id is null then raise exception 'Unit tidak ditemukan'; end if;
      select * into l from master_lokasi where id = su.lokasi_id;
      if su.cabang_id <> v_cabang then raise exception 'Unit % bukan milik cabang ini', su.no_stok; end if;
      if su.kunci_dokumen is not null then raise exception 'Unit % sedang terkunci: %', su.no_stok, su.kunci_dokumen; end if;
      if v_gudang then
        if l.jenis <> 'Gudang' or su.status_stok not in ('Ready','Di Gudang / Belum Siap Jual') then raise exception 'Unit % tidak bisa dijual langsung dari gudang (status %)', su.no_stok, su.status_stok; end if;
      else
        if l.jenis <> 'Toko' or su.status_stok <> 'Ready' then raise exception 'Unit % tidak Ready di Toko (status %)', su.no_stok, su.status_stok; end if;
      end if;
      select mt.*, k.kode as kat_kode, m.nama_merk into t from master_tipe mt join master_kategori k on k.id = mt.kategori_id left join master_merk m on m.id = mt.merk_id where mt.id = su.tipe_id;
      v_hpp := su.hpp_beli; v_acuan := coalesce(su.harga_jual, t.harga_jual_acuan);
      v_nama := trim(coalesce(su.merk_nama,'') || ' ' || su.seri_barang || coalesce(' ' || su.warna, ''));
      v_spek := su.keterangan_spek; v_kat := su.kategori_kode;
      update stok_unit set status_stok = 'Terjual', penjualan_id = v_pid,
        no_seri_garansi = coalesce(nullif(trim(it->>'no_seri_garansi'),''), no_seri_garansi),
        ns_terkunci = ns_terkunci or coalesce(nullif(trim(it->>'no_seri_garansi'),''), no_seri_garansi) is not null
        where id = su.id;
      insert into inventory_ledger(cabang_id, lokasi_id, tipe_id, stok_unit_id, no_stok, qty_delta, jenis, ref_dokumen, keterangan, user_id)
        values (v_cabang, su.lokasi_id, su.tipe_id, su.id, su.no_stok, -1, 'PENJUALAN', v_no, case when v_gudang then 'Jual langsung dari gudang ' || l.nama_lokasi else 'Penjualan toko' end, p_actor);
      insert into penjualan_item(penjualan_id, urut, jenis_item, tipe_id, stok_unit_id, nama_item, keterangan_spek, kategori_kode, no_stok, supplier_kode,
        no_seri_garansi, qty, satuan, harga_acuan, harga_deal, subtotal, hpp_snapshot, hpp_belum_diisi, kode_modal, dari_gudang)
      values (v_pid, v_urut, 'Unit', su.tipe_id, su.id, v_nama, v_spek, v_kat, su.no_stok, su.supplier_kode,
        nullif(trim(it->>'no_seri_garansi'),''), 1, 'Unit', v_acuan, v_deal, v_deal, v_hpp, false, su.kode_modal_unit, v_gudang);

    elsif it->>'jenis_item' = 'Qty' then
      if v_qty <> trunc(v_qty) then raise exception 'Qty barang Mode Qty harus bilangan bulat'; end if;
      select * into sq from stok_qty where id = (it->>'stok_qty_id')::uuid for update;
      if sq.id is null then raise exception 'Stok Qty tidak ditemukan'; end if;
      select * into l from master_lokasi where id = sq.lokasi_id;
      if sq.cabang_id <> v_cabang then raise exception 'Stok bukan milik cabang ini'; end if;
      if not v_gudang and l.jenis <> 'Toko' then raise exception 'Stok tidak berada di Toko'; end if;
      if sq.qty_tersedia - sq.qty_dialokasikan < v_qty then raise exception 'Stok tidak cukup (bisa digunakan %)', sq.qty_tersedia - sq.qty_dialokasikan; end if;
      select mt.*, k.kode as kat_kode, m.nama_merk into t from master_tipe mt join master_kategori k on k.id = mt.kategori_id left join master_merk m on m.id = mt.merk_id where mt.id = sq.tipe_id;
      update stok_qty set qty_tersedia = qty_tersedia - v_qty::int, updated_at = now() where id = sq.id;
      insert into inventory_ledger(cabang_id, lokasi_id, tipe_id, qty_delta, jenis, ref_dokumen, keterangan, user_id)
        values (v_cabang, sq.lokasi_id, sq.tipe_id, -v_qty, 'PENJUALAN', v_no, 'Penjualan ' || sq.satuan, p_actor);
      v_hpp := t.hpp_pl_terbaru; v_acuan := t.harga_jual_acuan;
      insert into penjualan_item(penjualan_id, urut, jenis_item, tipe_id, stok_qty_id, nama_item, keterangan_spek, kategori_kode, qty, satuan,
        harga_acuan, harga_deal, subtotal, hpp_snapshot, hpp_belum_diisi, kode_modal, dari_gudang)
      values (v_pid, v_urut, 'Qty', t.id, sq.id, trim(coalesce(t.nama_merk,'') || ' ' || t.seri_barang), t.keterangan_spek, t.kat_kode, v_qty, sq.satuan,
        v_acuan, v_deal, v_deal * v_qty, v_hpp, v_hpp is null, fn_kode_modal(v_hpp), v_gudang);

    elsif it->>'jenis_item' = 'Tidak Dilacak' then
      select mt.*, k.kode as kat_kode, m.nama_merk into t from master_tipe mt join master_kategori k on k.id = mt.kategori_id left join master_merk m on m.id = mt.merk_id
        where mt.id = (it->>'tipe_id')::uuid and mt.mode_pelacakan = 'Tidak Dilacak' and mt.aktif;
      if t.id is null then raise exception 'Item Tidak Dilacak tidak valid'; end if;
      v_hpp := t.hpp_pl_terbaru; v_acuan := t.harga_jual_acuan;
      insert into penjualan_item(penjualan_id, urut, jenis_item, tipe_id, nama_item, keterangan_spek, kategori_kode, qty, satuan,
        harga_acuan, harga_deal, subtotal, hpp_snapshot, hpp_belum_diisi, kode_modal)
      values (v_pid, v_urut, 'Tidak Dilacak', t.id, trim(coalesce(t.nama_merk,'') || ' ' || t.seri_barang), t.keterangan_spek, t.kat_kode, v_qty, t.satuan,
        v_acuan, v_deal, round(v_deal * v_qty), v_hpp, v_hpp is null, fn_kode_modal(v_hpp));

    elsif it->>'jenis_item' = 'Jasa' then
      select * into j from master_jasa where id = nullif(it->>'jasa_id','')::uuid;
      v_nama := coalesce(nullif(trim(it->>'nama_item'),''), j.nama_jasa);
      if v_nama is null then raise exception 'Nama jasa wajib diisi'; end if;
      insert into penjualan_item(penjualan_id, urut, jenis_item, jasa_id, nama_item, qty, satuan, harga_acuan, harga_deal, subtotal)
      values (v_pid, v_urut, 'Jasa', j.id, v_nama, v_qty, 'Jasa', j.harga_default, v_deal, round(v_deal * v_qty));
    else
      raise exception 'Jenis item tidak dikenal';
    end if;

    -- Aturan harga di server: di bawah HPP atau melewati batas diskon wajib PIN Owner
    if v_has_tipe then
      if v_hpp is not null and v_deal < v_hpp then v_viol := coalesce(v_viol || '; ', '') || 'Baris ' || v_urut || ': harga di bawah modal'; v_override := true; end if;
      if v_acuan is not null and v_deal < v_acuan then
        v_maxdisk := greatest(coalesce(t.diskon_maks_nominal, -1), coalesce(round(v_acuan * t.diskon_maks_persen / 100), -1));
        if v_maxdisk >= 0 and (v_acuan - v_deal) > v_maxdisk then
          v_viol := coalesce(v_viol || '; ', '') || 'Baris ' || v_urut || ': diskon melebihi batas'; v_override := true;
        end if;
      end if;
      update master_tipe set punya_transaksi = true where id = t.id and not punya_transaksi;
    end if;
    if v_override then update penjualan_item set override_pin = true where penjualan_id = v_pid and urut = v_urut; end if;
  end loop;

  if v_viol is not null and not coalesce(p_pin_ok, false) then
    raise exception 'BUTUH_PIN_OWNER: %', v_viol;
  end if;

  select coalesce(sum(subtotal),0) into v_total from penjualan_item where penjualan_id = v_pid;
  for pay in select * from jsonb_array_elements(coalesce(p_data->'payments','[]'::jsonb)) loop
    if coalesce((pay->>'nominal')::numeric,0) <= 0 then continue; end if;
    select * into mb from master_metode_bayar where id = (pay->>'metode_id')::uuid and aktif;
    if mb.id is null then raise exception 'Metode bayar tidak valid'; end if;
    insert into penjualan_bayar(penjualan_id, metode_id, metode_nama, jenis, nominal) values (v_pid, mb.id, mb.nama, mb.jenis, (pay->>'nominal')::numeric);
    v_bayar := v_bayar + (pay->>'nominal')::numeric;
    if mb.jenis = 'Tunai' then v_tunai := v_tunai + (pay->>'nominal')::numeric; end if;
  end loop;
  if v_bayar <> v_total then raise exception 'Total pembayaran (%) harus sama dengan total nota (%)', v_bayar, v_total; end if;
  v_kembali := case when nullif(p_data->>'tunai_diserahkan','') is not null then (p_data->>'tunai_diserahkan')::numeric - v_tunai else null end;
  if v_kembali is not null and v_kembali < 0 then raise exception 'Uang tunai diserahkan kurang dari porsi tunai'; end if;
  update penjualan set subtotal = v_total, total = v_total, tunai_diserahkan = nullif(p_data->>'tunai_diserahkan','')::numeric, kembalian = v_kembali where id = v_pid;
  if v_viol is not null then
    insert into audit_log(user_id, user_nama, aksi, entitas, entitas_id, detail) values (p_actor, u.nama, 'OVERRIDE_HARGA_PIN', 'penjualan', v_no, jsonb_build_object('alasan', v_viol));
  end if;
  return fn_idem_end(v_uuid, jsonb_build_object('ok', true, 'id', v_pid, 'no_nota', v_no, 'total', v_total, 'kembalian', v_kembali));
end $$;

-- =====================================================================
-- RPC: NO. SERI GARANSI SUSULAN (1x tanpa PIN, lalu terkunci permanen)
-- =====================================================================
create or replace function rpc_input_ns(p_actor uuid, p_item_id uuid, p_ns text, p_pin_ok boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pi penjualan_item; su stok_unit; p penjualan; u app_users;
begin
  select * into pi from penjualan_item where id = p_item_id for update;
  if pi.id is null or pi.jenis_item <> 'Unit' then raise exception 'Item unit tidak ditemukan'; end if;
  select * into p from penjualan where id = pi.penjualan_id;
  u := fn_assert_actor(p_actor, p.cabang_id, array['Owner','Admin','Kasir / Sales']);
  select * into su from stok_unit where id = pi.stok_unit_id for update;
  if nullif(trim(p_ns),'') is null then raise exception 'No. seri wajib diisi'; end if;
  if (su.ns_terkunci or pi.no_seri_garansi is not null) and not coalesce(p_pin_ok,false) then
    raise exception 'BUTUH_PIN_OWNER: No. seri sudah terkunci permanen';
  end if;
  update penjualan_item set no_seri_garansi = upper(trim(p_ns)) where id = pi.id;
  update stok_unit set no_seri_garansi = upper(trim(p_ns)), ns_terkunci = true where id = su.id;
  if su.ns_terkunci or pi.no_seri_garansi is not null then
    insert into audit_log(user_id, user_nama, aksi, entitas, entitas_id, detail)
    values (p_actor, u.nama, 'UBAH_NS_DENGAN_PIN', 'stok_unit', su.no_stok, jsonb_build_object('lama', coalesce(pi.no_seri_garansi, su.no_seri_garansi), 'baru', upper(trim(p_ns))));
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- =====================================================================
-- RPC: CETAK LABEL PERMANEN (1x; reprint wajib PIN + log_reprint)
-- =====================================================================
create or replace function rpc_cetak_label(p_actor uuid, p_ids uuid[], p_pin_ok boolean, p_alasan text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare su stok_unit; u app_users; v_out jsonb := '[]'::jsonb; v_pl_kode text;
begin
  for su in select * from stok_unit where id = any(p_ids) order by no_stok for update loop
    u := fn_assert_actor(p_actor, su.cabang_id, array['Owner','Admin']);
    if su.status_cetak <> 'Belum Dicetak' then
      if not coalesce(p_pin_ok,false) or nullif(trim(p_alasan),'') is null then
        raise exception 'BUTUH_PIN_OWNER: Reprint label % wajib alasan + PIN Owner', su.no_stok;
      end if;
      insert into log_reprint(stok_unit_id, no_stok, alasan, disetujui_pin, user_id) values (su.id, su.no_stok, p_alasan, true, p_actor);
      update stok_unit set status_cetak = 'Sudah Dicetak' where id = su.id;
    else
      select fn_kode_modal(mt.hpp_pl_terbaru) into v_pl_kode from master_tipe mt where mt.id = su.tipe_id;
      update stok_unit set status_cetak = 'Sudah Dicetak', kode_modal_pl_cetak = v_pl_kode where id = su.id;
    end if;
    v_out := v_out || jsonb_build_object('id', su.id, 'no_stok', su.no_stok);
  end loop;
  return jsonb_build_object('ok', true, 'labels', v_out);
end $$;

-- =====================================================================
-- RPC: DAFTAR AMBIL BARANG — Langkah 1 (Buat & Kunci)
-- =====================================================================
create or replace function rpc_ambil_buat(p_actor uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uuid uuid := (p_data->>'transaction_uuid')::uuid; v_prev jsonb; u app_users;
  v_cabang uuid := (p_data->>'cabang_id')::uuid; v_id uuid := gen_random_uuid(); v_no text;
  v_uid uuid; su stok_unit; sq stok_qty; l master_lokasi; it jsonb; v_n int := 0; v_qty int;
begin
  v_prev := fn_idem_begin(v_uuid, 'ambil_buat'); if v_prev is not null then return v_prev; end if;
  u := fn_assert_actor(p_actor, v_cabang, array['Owner','Admin']);
  v_no := fn_next_doc('AB', v_cabang, false, 5);
  insert into ambil_barang(id, transaction_uuid, no_dokumen, cabang_id, jenis, catatan, dibuat_oleh, dibuat_nama)
    values (v_id, v_uuid, v_no, v_cabang, coalesce(nullif(p_data->>'jenis',''),'Terjadwal'), nullif(p_data->>'catatan',''), p_actor, u.nama);
  for v_uid in select (x)::uuid from jsonb_array_elements_text(coalesce(p_data->'unit_ids','[]'::jsonb)) x loop
    select * into su from stok_unit where id = v_uid for update;
    select * into l from master_lokasi where id = su.lokasi_id;
    if su.id is null or su.cabang_id <> v_cabang then raise exception 'Unit bukan milik cabang ini'; end if;
    if l.jenis <> 'Gudang' then raise exception 'Unit % tidak berada di gudang', su.no_stok; end if;
    if su.kunci_dokumen is not null or su.status_stok not in ('Di Gudang / Belum Siap Jual','Ready','Booked / DP') then
      raise exception 'Unit % tidak tersedia (status %, kunci %)', su.no_stok, su.status_stok, coalesce(su.kunci_dokumen,'-');
    end if;
    update stok_unit set kunci_dokumen = 'Dalam Pengambilan', kunci_ref = v_id where id = su.id;
    insert into ambil_barang_item(ambil_id, stok_unit_id, tipe_id, nama_item, no_stok, gudang_lokasi_id, qty, booked)
      values (v_id, su.id, su.tipe_id, trim(coalesce(su.merk_nama,'') || ' ' || su.seri_barang), su.no_stok, su.lokasi_id, 1, su.status_stok = 'Booked / DP');
    v_n := v_n + 1;
  end loop;
  for it in select * from jsonb_array_elements(coalesce(p_data->'qtys','[]'::jsonb)) loop
    v_qty := (it->>'qty')::int;
    select * into sq from stok_qty where id = (it->>'stok_qty_id')::uuid for update;
    select * into l from master_lokasi where id = sq.lokasi_id;
    if sq.id is null or sq.cabang_id <> v_cabang or l.jenis <> 'Gudang' then raise exception 'Stok Qty tidak valid untuk diambil'; end if;
    if v_qty is null or v_qty < 1 or sq.qty_tersedia - sq.qty_dialokasikan < v_qty then raise exception 'Qty gudang tidak cukup'; end if;
    update stok_qty set qty_dialokasikan = qty_dialokasikan + v_qty, updated_at = now() where id = sq.id;
    insert into ambil_barang_item(ambil_id, stok_qty_id, tipe_id, nama_item, gudang_lokasi_id, qty)
      select v_id, sq.id, sq.tipe_id, trim(coalesce(m.nama_merk,'') || ' ' || mt.seri_barang), sq.lokasi_id, v_qty
      from master_tipe mt left join master_merk m on m.id = mt.merk_id where mt.id = sq.tipe_id;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'Pilih minimal 1 item'; end if;
  return fn_idem_end(v_uuid, jsonb_build_object('ok', true, 'id', v_id, 'no_dokumen', v_no));
end $$;

-- =====================================================================
-- RPC: DAFTAR AMBIL BARANG — Langkah 2 (Terima sebagian / Batalkan)
-- =====================================================================
create or replace function rpc_ambil_terima(p_actor uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a ambil_barang; u app_users; it ambil_barang_item; su stok_unit; sq stok_qty; v_toko uuid; v_tq uuid;
  v_terima uuid[] := array(select (x)::uuid from jsonb_array_elements_text(coalesce(p_data->'terima_ids','[]'::jsonb)) x);
  v_batal uuid[] := array(select (x)::uuid from jsonb_array_elements_text(coalesce(p_data->'batal_ids','[]'::jsonb)) x);
  v_sisa int; v_trm int; v_status text; v_labels jsonb := '[]'::jsonb;
begin
  select * into a from ambil_barang where id = (p_data->>'ambil_id')::uuid for update;
  if a.id is null then raise exception 'Dokumen tidak ditemukan'; end if;
  u := fn_assert_actor(p_actor, a.cabang_id, array['Owner','Admin']);
  select id into v_toko from master_lokasi where jenis = 'Toko' and cabang_id = a.cabang_id and aktif order by created_at limit 1;
  if v_toko is null then raise exception 'Lokasi Toko cabang belum diatur'; end if;
  for it in select * from ambil_barang_item where ambil_id = a.id and status = 'Dialokasikan' and (id = any(v_terima) or id = any(v_batal)) order by id for update loop
    if it.stok_unit_id is not null then
      select * into su from stok_unit where id = it.stok_unit_id for update;
      if it.id = any(v_terima) then
        update stok_unit set lokasi_id = v_toko, kunci_dokumen = null, kunci_ref = null,
          status_stok = case when status_stok = 'Booked / DP' then 'Booked / DP' else 'Ready' end where id = su.id;
        insert into inventory_ledger(cabang_id, lokasi_id, tipe_id, stok_unit_id, no_stok, qty_delta, jenis, ref_dokumen, keterangan, user_id) values
          (a.cabang_id, su.lokasi_id, su.tipe_id, su.id, su.no_stok, -1, 'AMBIL_GUDANG_KELUAR', a.no_dokumen, 'Diambil ke Toko', p_actor),
          (a.cabang_id, v_toko, su.tipe_id, su.id, su.no_stok, 1, 'AMBIL_GUDANG_MASUK', a.no_dokumen, 'Diterima di Toko', p_actor);
        v_labels := v_labels || jsonb_build_object('id', su.id, 'no_stok', su.no_stok, 'booked', su.status_stok = 'Booked / DP', 'booked_nama', su.booked_nama, 'status_cetak', su.status_cetak);
      else
        update stok_unit set kunci_dokumen = null, kunci_ref = null where id = su.id;
      end if;
    else
      select * into sq from stok_qty where id = it.stok_qty_id for update;
      if it.id = any(v_terima) then
        update stok_qty set qty_tersedia = qty_tersedia - it.qty, qty_dialokasikan = qty_dialokasikan - it.qty, updated_at = now() where id = sq.id;
        insert into stok_qty(cabang_id, lokasi_id, tipe_id, satuan, qty_tersedia) values (a.cabang_id, v_toko, sq.tipe_id, sq.satuan, 0)
          on conflict (cabang_id, lokasi_id, tipe_id, satuan) do nothing;
        select id into v_tq from stok_qty where cabang_id = a.cabang_id and lokasi_id = v_toko and tipe_id = sq.tipe_id and satuan = sq.satuan for update;
        update stok_qty set qty_tersedia = qty_tersedia + it.qty, updated_at = now() where id = v_tq;
        insert into inventory_ledger(cabang_id, lokasi_id, tipe_id, qty_delta, jenis, ref_dokumen, keterangan, user_id) values
          (a.cabang_id, sq.lokasi_id, sq.tipe_id, -it.qty, 'AMBIL_GUDANG_KELUAR', a.no_dokumen, 'Diambil ke Toko', p_actor),
          (a.cabang_id, v_toko, sq.tipe_id, it.qty, 'AMBIL_GUDANG_MASUK', a.no_dokumen, 'Diterima di Toko', p_actor);
      else
        update stok_qty set qty_dialokasikan = qty_dialokasikan - it.qty, updated_at = now() where id = sq.id;
      end if;
    end if;
    update ambil_barang_item set status = case when it.id = any(v_terima) then 'Diterima' else 'Dibatalkan' end, waktu_selesai = now() where id = it.id;
  end loop;
  select count(*) filter (where status = 'Dialokasikan'), count(*) filter (where status = 'Diterima') into v_sisa, v_trm from ambil_barang_item where ambil_id = a.id;
  v_status := case when v_sisa > 0 and v_trm > 0 then 'Diterima Sebagian' when v_sisa > 0 then 'Dialokasikan' when v_trm > 0 then 'Selesai' else 'Dibatalkan' end;
  update ambil_barang set status = v_status where id = a.id;
  return jsonb_build_object('ok', true, 'status', v_status, 'labels', v_labels);
end $$;

-- =====================================================================
-- RPC: RINGKASAN & SIMPAN TUTUP BUKU (rumus Palapa: RA, CI, PO)
-- =====================================================================
create or replace function rpc_ringkasan_tutup_buku(p_cabang uuid, p_tanggal date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_ra_awal numeric; v_ra_tgl date; v_total numeric; v_nontunai jsonb; v_total_nt numeric; v_po numeric; v_ci numeric;
  v_libur boolean; v_tb tutup_buku;
begin
  select ra_fisik, tanggal into v_ra_awal, v_ra_tgl from tutup_buku where cabang_id = p_cabang and tanggal < p_tanggal order by tanggal desc limit 1;
  select coalesce(sum(total),0) into v_total from penjualan where cabang_id = p_cabang and tanggal = p_tanggal and status = 'Lunas';
  select coalesce(jsonb_agg(jsonb_build_object('metode', metode_nama, 'nominal', n) order by metode_nama), '[]'::jsonb), coalesce(sum(n),0)
    into v_nontunai, v_total_nt
    from (select b.metode_nama, sum(b.nominal) n from penjualan_bayar b join penjualan p on p.id = b.penjualan_id
          where p.cabang_id = p_cabang and p.tanggal = p_tanggal and p.status = 'Lunas' and b.jenis = 'Non-Tunai' group by b.metode_nama) s;
  select coalesce(sum(nominal) filter (where jenis = 'PO'),0), coalesce(sum(nominal) filter (where jenis = 'CI'),0) into v_po, v_ci
    from kas_harian where cabang_id = p_cabang and tanggal = p_tanggal;
  v_libur := exists (select 1 from toko_libur where (cabang_id is null or cabang_id = p_cabang) and p_tanggal between tgl_mulai and tgl_selesai);
  select * into v_tb from tutup_buku where cabang_id = p_cabang and tanggal = p_tanggal;
  return jsonb_build_object(
    'tanggal', p_tanggal, 'toko_libur', v_libur, 'ra_awal', coalesce(v_ra_awal,0), 'ra_awal_dari', v_ra_tgl,
    'total_transaksi', v_total, 'non_tunai', v_nontunai, 'total_non_tunai', v_total_nt,
    'potongan_dp', 0, 'po', v_po, 'ci', v_ci, 'refund', 0,
    'ra_seharusnya', coalesce(v_ra_awal,0) + v_total - v_total_nt - 0 - v_po - v_ci - 0,
    'sudah_ditutup', v_tb.id is not null, 'ra_fisik', v_tb.ra_fisik, 'selisih', v_tb.selisih, 'status', v_tb.status);
end $$;

create or replace function rpc_simpan_tutup_buku(p_actor uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_cabang uuid := (p_data->>'cabang_id')::uuid; v_tgl date := coalesce(nullif(p_data->>'tanggal','')::date, fn_today_jkt());
  r jsonb; u app_users; v_fisik numeric := (p_data->>'ra_fisik')::numeric; v_sel numeric;
begin
  u := fn_assert_actor(p_actor, v_cabang, null);
  if v_tgl > fn_today_jkt() then raise exception 'Tidak bisa menutup buku tanggal mendatang'; end if;
  if v_fisik is null or v_fisik < 0 then raise exception 'RA fisik wajib diisi'; end if;
  perform pg_advisory_xact_lock(hashtext('tutup_buku' || v_cabang::text || v_tgl::text));
  r := rpc_ringkasan_tutup_buku(v_cabang, v_tgl);
  if (r->>'toko_libur')::boolean then raise exception 'TOKO LIBUR: tidak ada tutup buku pada tanggal ini'; end if;
  if (r->>'sudah_ditutup')::boolean then raise exception 'Buku tanggal ini sudah ditutup'; end if;
  v_sel := v_fisik - (r->>'ra_seharusnya')::numeric;
  insert into tutup_buku(cabang_id, tanggal, ra_awal, total_transaksi, non_tunai, total_non_tunai, potongan_dp, po, ci, refund,
    ra_seharusnya, ra_fisik, selisih, status, catatan, user_id, user_nama)
  values (v_cabang, v_tgl, (r->>'ra_awal')::numeric, (r->>'total_transaksi')::numeric, r->'non_tunai', (r->>'total_non_tunai')::numeric, 0,
    (r->>'po')::numeric, (r->>'ci')::numeric, 0, (r->>'ra_seharusnya')::numeric, v_fisik, v_sel, case when v_sel = 0 then 'PAS' else 'SELISIH' end,
    nullif(p_data->>'catatan',''), p_actor, u.nama);
  insert into audit_log(user_id, user_nama, aksi, entitas, entitas_id, detail) values (p_actor, u.nama, 'TUTUP_BUKU', 'tutup_buku', v_tgl::text, jsonb_build_object('selisih', v_sel));
  return jsonb_build_object('ok', true, 'selisih', v_sel, 'status', case when v_sel = 0 then 'PAS' else 'SELISIH' end);
end $$;

-- =====================================================================
-- RPC: MIGRASI MODE PELACAKAN (khusus Owner, tercatat audit_log)
-- =====================================================================
create or replace function rpc_migrasi_mode(p_actor uuid, p_tipe uuid, p_mode text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u app_users; t master_tipe;
begin
  u := fn_assert_actor(p_actor, null, array['Owner']);
  select * into t from master_tipe where id = p_tipe for update;
  perform set_config('app.migrasi_mode', 'on', true);
  update master_tipe set mode_pelacakan = p_mode where id = p_tipe;
  insert into audit_log(user_id, user_nama, aksi, entitas, entitas_id, detail)
    values (p_actor, u.nama, 'MIGRASI_MODE_PELACAKAN', 'master_tipe', p_tipe::text, jsonb_build_object('dari', t.mode_pelacakan, 'ke', p_mode));
  return jsonb_build_object('ok', true);
end $$;

-- =====================================================================
-- RPC: PINDAH ANTAR-GUDANG DALAM CABANG YANG SAMA (langsung, real-time)
-- =====================================================================
drop function if exists public.rpc_pindah_gudang(uuid, uuid[], uuid);

create or replace function public.rpc_pindah_gudang(
  p_actor uuid,
  p_ids uuid[],
  p_lokasi uuid,
  p_pin_ok boolean default false,
  p_alasan text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  su stok_unit;
  l master_lokasi;
  l_asal master_lokasi;
  v_n int := 0;
  v_alasan text := trim(coalesce(p_alasan, ''));
begin
  select * into l from master_lokasi where id = p_lokasi and aktif and jenis = 'Gudang';
  if l.id is null then raise exception 'Lokasi tujuan harus gudang aktif'; end if;

  for su in select * from stok_unit where id = any(p_ids) order by id for update loop
    perform fn_assert_actor(p_actor, su.cabang_id, array['Owner','Admin']);
    if l.cabang_id <> su.cabang_id then
      raise exception 'Gudang tujuan harus satu cabang dengan unit %', su.no_stok;
    end if;
    if su.kunci_dokumen is not null or su.status_stok in ('Terjual','Retur - Potong Nota') then
      raise exception 'Unit % tidak bisa dipindah (status %, kunci %)', su.no_stok, su.status_stok, coalesce(su.kunci_dokumen,'-');
    end if;

    select * into l_asal from master_lokasi where id = su.lokasi_id;
    if l_asal.id is null then
      raise exception 'Lokasi asal unit % tidak ditemukan', su.no_stok;
    end if;

    if l_asal.jenis = 'Toko' then
      if not coalesce(p_pin_ok, false) then
        raise exception 'BUTUH_PIN_OWNER: Pindah unit dari Toko ke Gudang memerlukan PIN Owner';
      end if;
      if v_alasan = '' then
        raise exception 'Alasan pindah dari Toko ke Gudang wajib diisi';
      end if;
      if su.status_stok <> 'Ready' then
        raise exception 'Unit % di Toko hanya bisa dipindah jika status Ready (status saat ini: %)', su.no_stok, su.status_stok;
      end if;
    elsif l_asal.jenis <> 'Gudang' then
      raise exception 'Unit % tidak berada di toko atau gudang', su.no_stok;
    end if;

    if su.lokasi_id = p_lokasi then continue; end if;

    if l_asal.jenis = 'Toko' then
      update stok_unit set lokasi_id = p_lokasi, status_stok = 'Di Gudang / Belum Siap Jual' where id = su.id;
      insert into inventory_ledger(cabang_id, lokasi_id, tipe_id, stok_unit_id, no_stok, qty_delta, jenis, keterangan, user_id) values
        (su.cabang_id, su.lokasi_id, su.tipe_id, su.id, su.no_stok, -1, 'PINDAH_GUDANG', 'Pindah Toko ke ' || l.nama_lokasi || ' - ' || v_alasan, p_actor),
        (su.cabang_id, p_lokasi, su.tipe_id, su.id, su.no_stok, 1, 'PINDAH_GUDANG', 'Pindahan dari Toko (' || l_asal.nama_lokasi || ') - ' || v_alasan, p_actor);
    else
      update stok_unit set lokasi_id = p_lokasi where id = su.id;
      insert into inventory_ledger(cabang_id, lokasi_id, tipe_id, stok_unit_id, no_stok, qty_delta, jenis, keterangan, user_id) values
        (su.cabang_id, su.lokasi_id, su.tipe_id, su.id, su.no_stok, -1, 'PINDAH_GUDANG', 'Pindah ke ' || l.nama_lokasi || case when v_alasan <> '' then ' - ' || v_alasan else '' end, p_actor),
        (su.cabang_id, p_lokasi, su.tipe_id, su.id, su.no_stok, 1, 'PINDAH_GUDANG', 'Pindahan antar-gudang' || case when v_alasan <> '' then ' - ' || v_alasan else '' end, p_actor);
    end if;

    v_n := v_n + 1;
  end loop;

  return jsonb_build_object('ok', true, 'dipindah', v_n);
end $$;

-- =====================================================================
-- HAK AKSES TABEL: service_role (backend) penuh; authenticated hanya SELECT (difilter RLS); anon tanpa akses
-- =====================================================================
grant usage on schema public to service_role, authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
revoke all on all tables in schema public from anon;
grant select on all tables in schema public to authenticated;
revoke select on owner_pin, idempotency, audit_log from authenticated;

-- =====================================================================
-- HAK EKSEKUSI: hanya service_role (backend) yang boleh memanggil RPC
-- =====================================================================
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname like 'rpc\_%' or p.proname like 'fn\_%') loop
    execute format('revoke all on function %s from public', f.sig);
    begin execute format('revoke all on function %s from anon, authenticated', f.sig); exception when undefined_object then null; end;
    begin execute format('grant execute on function %s to service_role', f.sig); exception when undefined_object then null; end;
  end loop;
end $$;

-- =====================================================================
-- ROW LEVEL SECURITY
-- =====================================================================
create or replace function fn_rls_user() returns app_users
language sql stable security definer set search_path = public as $$
  select * from app_users where auth_uid = auth.uid() and aktif limit 1
$$;
create or replace function fn_rls_cabang_ok(p_cabang uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_users u where u.auth_uid = auth.uid() and u.aktif
    and (u.role = 'Owner' or p_cabang = any(u.akses_cabang) or p_cabang = u.cabang_asal_id))
$$;

do $$
declare t text;
begin
  -- aktifkan RLS di seluruh tabel
  foreach t in array array['master_cabang','master_kategori','master_merk','master_supplier','master_lokasi','master_metode_bayar',
    'master_jasa','master_karyawan','master_pelanggan','master_tipe','pengaturan_kode_modal','pengaturan_cetak','app_settings',
    'app_users','owner_pin','audit_log','idempotency','doc_counter','stok_counter','stok_unit','stok_qty','inventory_ledger',
    'log_reprint','penjualan','penjualan_item','penjualan_bayar','ambil_barang','ambil_barang_item','kas_harian','toko_libur','tutup_buku'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
  -- master umum: hanya-baca untuk user aktif terautentikasi
  foreach t in array array['master_cabang','master_kategori','master_merk','master_supplier','master_lokasi','master_metode_bayar',
    'master_jasa','master_karyawan','master_pelanggan','master_tipe','pengaturan_cetak','toko_libur'] loop
    execute format('drop policy if exists rls_read on %I', t);
    begin
      execute format('create policy rls_read on %I for select to authenticated using ((select fn_rls_user()).id is not null)', t);
    exception when undefined_object then null; end;
  end loop;
  -- tabel operasional: baca dibatasi akses cabang (tulis hanya lewat RPC backend)
  foreach t in array array['stok_qty','penjualan','ambil_barang','kas_harian','tutup_buku'] loop
    execute format('drop policy if exists rls_cabang on %I', t);
    begin
      execute format('create policy rls_cabang on %I for select to authenticated using (fn_rls_cabang_ok(cabang_id))', t);
    exception when undefined_object then null; end;
  end loop;
  -- stok_unit memuat hpp_beli: hanya user dengan can_view_hpp yang boleh membaca langsung
  drop policy if exists rls_cabang_hpp on stok_unit;
  begin
    create policy rls_cabang_hpp on stok_unit for select to authenticated
      using (fn_rls_cabang_ok(cabang_id) and coalesce((select (fn_rls_user()).can_view_hpp), false));
  exception when undefined_object then null; end;
  drop policy if exists rls_self on app_users;
  begin
    create policy rls_self on app_users for select to authenticated using (auth_uid = auth.uid());
  exception when undefined_object then null; end;
  -- owner_pin, audit_log, idempotency, counter, ledger, item/bayar: tanpa policy = tertutup untuk klien
end $$;

-- =====================================================================
-- DATA AWAL (hanya master, tanpa transaksi dummy)
-- =====================================================================
insert into master_cabang(kode_cabang, nama_cabang, alamat_cabang, wa_cabang) values
  ('TL', 'Toko Lama', 'Jl. Jend. Sudirman No. 60, Salatiga', '0813-9308-0511'),
  ('TB', 'Toko Baru', 'Salatiga', null)
on conflict (kode_cabang) do nothing;

insert into master_kategori(kode, nama, is_nota_besar) values
  ('TV','Televisi',true), ('KL','Kulkas/Freezer/Showcase',true), ('MC','Mesin Cuci',true), ('AC','Air Conditioner',true),
  ('MGC','Magic Com/Slow Cooker',false), ('KPS','Kipas Angin',false), ('KMP','Kompor',false), ('ST','Setrika',false),
  ('AKS','Aksesoris/Remote/Kabel',false)
on conflict (kode) do nothing;

insert into master_merk(nama_merk, kode_merk) values
  ('Cosmos','CSM'), ('Miyako','MYKO'), ('Yongma','YMA'), ('Sharp','SHP'), ('Polytron','PLY'), ('Panasonic','PNS'),
  ('Maspion','MSP'), ('Aqua','AQU'), ('Turbo','TRB')
on conflict (nama_merk) do nothing;

insert into master_supplier(kode_supplier, nama_supplier) values ('FBP', 'FBP')
on conflict (kode_supplier) do nothing;

insert into master_lokasi(nama_lokasi, jenis, cabang_id)
select 'Toko', 'Toko', c.id from master_cabang c where c.kode_cabang in ('TL','TB')
  and not exists (select 1 from master_lokasi l where l.jenis = 'Toko' and l.cabang_id = c.id);
insert into master_lokasi(nama_lokasi, jenis)
select g, 'Gudang' from unnest(array['Gudang Kaloka','Gudang B2','Gudang Pendopo','Gudang Rumah']) g
where not exists (select 1 from master_lokasi l where l.nama_lokasi = g and l.jenis = 'Gudang');

insert into master_metode_bayar(nama, jenis, urutan) values
  ('Cash','Tunai',1), ('Transfer BCA (Saya)','Non-Tunai',10), ('Transfer BCA (Papa)','Non-Tunai',11), ('Transfer BCA (Mama)','Non-Tunai',12),
  ('Transfer BCA (Cicik)','Non-Tunai',13), ('Transfer BRI','Non-Tunai',14), ('Transfer Mandiri','Non-Tunai',15), ('Transfer BNI','Non-Tunai',16),
  ('Debit BCA','Non-Tunai',20), ('Debit BRI','Non-Tunai',21), ('Debit BNI','Non-Tunai',22), ('Debit Mandiri','Non-Tunai',23),
  ('ShopeePayLater','Non-Tunai',30), ('Shopee','Non-Tunai',31)
on conflict (nama) do nothing;

insert into master_jasa(nama_jasa) values ('Ongkos Kirim'), ('Ongkos Pasang Bracket'), ('Ongkos Pasang AC'), ('Ongkos Pipa')
on conflict (nama_jasa) do nothing;

insert into master_karyawan(kode_karyawan, nama) values ('JUL','JUL'), ('KH','KH'), ('Hdr','Hdr')
on conflict (kode_karyawan) do nothing;

insert into pengaturan_kode_modal(id, huruf) values (1, 'ABCDEFGHIJ') on conflict (id) do nothing;

insert into pengaturan_cetak(id, perhatian_nota_besar, perhatian_nota_kecil, catatan_invoice, klausul_dp, rekening) values (1,
  'PERHATIAN: Barang yang sudah dibeli tidak dapat ditukar/dikembalikan kecuali ada perjanjian. Garansi mengikuti ketentuan pabrik, simpan nota & kartu garansi.',
  'Terima kasih. Barang yang sudah dibeli tidak dapat dikembalikan kecuali ada perjanjian.',
  E'Pembayaran harap dilakukan sebelum Tanggal Jatuh Tempo\nHarap info ke admin via WhatsApp jika sudah melakukan pembayaran dengan mengirimkan bukti transfer beserta no invoice\nInvoice ini bukan dokumen bukti pembayaran yang sah\nInvoice ini bukan dokumen yang sah untuk klaim garansi produk',
  'DP yang sudah dibayarkan tidak dapat dikembalikan apabila pembelian dibatalkan sepihak oleh pembeli.',
  '[{"bank":"BCA","nama":"Palapa Elektronik","nomor":"-"}]'::jsonb)
on conflict (id) do nothing;

-- Akun Owner TIDAK dibuat di sini: buka halaman /setup aplikasi dengan token setup sekali pakai.
-- Selesai.

-- Low stock threshold per branch & email notification settings
create table if not exists public.stok_minimum_cabang (
  id uuid primary key default gen_random_uuid(),
  cabang_id uuid not null references public.master_cabang(id),
  tipe_id uuid not null references public.master_tipe(id),
  batas_minimum numeric(12,2) not null check (batas_minimum >= 0),
  last_alert_level int not null default 0 check (last_alert_level in (0, 1, 2)),
  last_alert_at timestamptz,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  unique (cabang_id, tipe_id)
);
create index if not exists ix_stok_min_cabang on public.stok_minimum_cabang (cabang_id);
alter table public.stok_minimum_cabang enable row level security;

create table if not exists public.pengaturan_notifikasi (
  id int primary key default 1 check (id = 1),
  notif_stok_aktif boolean not null default false,
  email_penerima text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.pengaturan_notifikasi enable row level security;

grant select, insert, update, delete on table public.stok_minimum_cabang to service_role;
grant select, insert, update, delete on table public.pengaturan_notifikasi to service_role;

-- ==========================================================
-- MODUL MUTASI CABANG + SURAT JALAN (MODE UNIT)
-- ==========================================================
create table if not exists public.mutasi_cabang (
  id uuid primary key default gen_random_uuid(),
  no_dokumen text not null unique,
  no_request text,
  cabang_asal_id uuid not null references public.master_cabang(id),
  cabang_tujuan_id uuid not null references public.master_cabang(id),
  status text not null check (status in ('DIMINTA', 'DALAM PERJALANAN', 'SEBAGIAN', 'DITERIMA', 'BATAL', 'DITOLAK')),
  nama_supir text,
  catatan text,
  alasan_batal text,
  request_items jsonb not null default '[]'::jsonb,
  diminta_by uuid,
  diminta_by_nama text,
  diminta_at timestamptz,
  dikirim_by uuid,
  dikirim_by_nama text,
  dikirim_at timestamptz,
  diterima_by uuid,
  diterima_by_nama text,
  diterima_at timestamptz,
  dibatalkan_by uuid,
  dibatalkan_by_nama text,
  dibatalkan_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (cabang_asal_id <> cabang_tujuan_id)
);
create index if not exists ix_mutasi_cabang_asal on public.mutasi_cabang (cabang_asal_id, created_at desc);
create index if not exists ix_mutasi_cabang_tujuan on public.mutasi_cabang (cabang_tujuan_id, created_at desc);
create index if not exists ix_mutasi_cabang_status on public.mutasi_cabang (status);

create table if not exists public.mutasi_item (
  id uuid primary key default gen_random_uuid(),
  mutasi_id uuid not null references public.mutasi_cabang(id) on delete cascade,
  stok_unit_id uuid not null references public.stok_unit(id),
  no_stok text not null,
  tipe_id uuid not null references public.master_tipe(id),
  merk_nama text,
  seri_barang text not null,
  keterangan_spek text,
  warna text,
  supplier_id uuid references public.master_supplier(id),
  supplier_kode text,
  supplier_nama text,
  lokasi_asal_id uuid references public.master_lokasi(id),
  lokasi_asal_nama text,
  lokasi_asal_jenis text,
  status_stok_asal text,
  status_cetak_asal text,
  status_item text not null default 'Dalam Perjalanan' check (status_item in ('Dalam Perjalanan', 'Diterima', 'Dibatalkan')),
  alasan_batal text,
  diganti_dari_no_stok text,
  alasan_ganti text,
  diterima_at timestamptz,
  diterima_by uuid,
  unique (mutasi_id, stok_unit_id)
);
create index if not exists ix_mutasi_item_mutasi on public.mutasi_item (mutasi_id);
create index if not exists ix_mutasi_item_unit on public.mutasi_item (stok_unit_id);

alter table public.mutasi_cabang enable row level security;
alter table public.mutasi_item enable row level security;
grant select, insert, update, delete on table public.mutasi_cabang to service_role;
grant select, insert, update, delete on table public.mutasi_item to service_role;
