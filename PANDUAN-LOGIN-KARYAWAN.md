# Setup login karyawan dengan nomor HP + PIN

## Yang sudah disiapkan di repository
- `karyawan.html`: portal login karyawan, riwayat absensi, dan pengajuan izin.
- `kelola-login-karyawan.html`: halaman admin untuk mengisi nomor HP dan menetapkan PIN login.
- `supabase/functions/employee-login/index.ts`: verifikasi nomor HP + PIN dengan bcrypt dan batas 5 percobaan per 15 menit.
- `supabase/functions/admin-set-employee/index.ts`: endpoint khusus admin untuk membuat akun Auth dan menyimpan hash PIN.
- `supabase/migrations/20261230_employee_phone_login.sql`: kolom hash PIN, pembatasan percobaan, indeks nomor HP unik, dan RLS data milik sendiri.
- Sinkronisasi aplikasi utama mempertahankan kolom akun Auth dan hash PIN ketika data karyawan diedit.

## Status aktivasi per 30 Desember 2026
- SQL sudah diterapkan pada project Supabase.
- Edge Function `employee-login` sudah aktif dengan verifikasi JWT gateway nonaktif; fungsi memverifikasi PIN sendiri.
- Edge Function `admin-set-employee` sudah aktif dengan verifikasi JWT tetap aktif dan pemeriksaan role admin.
- Kolom `pin_hash`, pembatasan percobaan login, indeks nomor HP unik, dan kebijakan RLS portal sudah tersedia.
- Tidak perlu menjalankan ulang migrasi SQL atau mengimpor ulang data.

## Langkah admin yang masih diperlukan
1. Login admin di aplikasi utama, lalu buka **Kelola login karyawan**.
2. Pilih karyawan satu per satu, isi nomor HP unik dan PIN 4–6 angka, lalu simpan. Nomor lokal Indonesia seperti `08...` dinormalisasi menjadi `+628...`.
3. Ulangi sampai 9 karyawan memiliki nomor HP dan akun. Nomor HP dan PIN diisikan langsung di halaman admin, bukan dikirim melalui chat.
4. Bagikan `https://indexbdo.vercel.app/karyawan.html` kepada karyawan untuk login.

## Batasan tahap ini
Portal ini menampilkan riwayat absensi dan memungkinkan pengajuan izin. Check-in/check-out dari portal pribadi, termasuk validasi GPS dan selfie, perlu tahap integrasi terpisah agar tetap mengikuti pengaturan kantor yang berlaku. Aplikasi admin/kiosk yang sekarang tetap dipertahankan.
