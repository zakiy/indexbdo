# Setup login karyawan dengan nomor HP + PIN

## Yang sudah disiapkan di repository
- `karyawan.html`: portal login karyawan, riwayat absensi, dan pengajuan izin.
- `kelola-login-karyawan.html`: halaman admin untuk mengisi nomor HP dan menetapkan PIN login.
- `supabase/functions/employee-login/index.ts`: verifikasi nomor HP + PIN dengan bcrypt dan batas 5 percobaan per 15 menit.
- `supabase/functions/admin-set-employee/index.ts`: endpoint khusus admin untuk membuat akun Auth dan menyimpan hash PIN.
- `supabase/migrations/20261230_employee_phone_login.sql`: kolom hash PIN, pembatasan percobaan, indeks nomor HP unik, dan RLS data milik sendiri.
- Sinkronisasi aplikasi utama mempertahankan kolom akun Auth dan hash PIN ketika data karyawan diedit.

## Urutan aktivasi
1. Terapkan SQL dari file `supabase/migrations/20261230_employee_phone_login.sql` satu kali di Supabase SQL Editor.
2. Deploy Edge Function `employee-login` dari `supabase/functions/employee-login/index.ts`; nonaktifkan verifikasi JWT untuk fungsi ini karena fungsi memeriksa PIN sendiri.
3. Deploy Edge Function `admin-set-employee` dari `supabase/functions/admin-set-employee/index.ts`; verifikasi JWT harus tetap aktif.
4. Pastikan Edge Functions dapat membaca environment bawaan Supabase `SUPABASE_URL`, `SUPABASE_ANON_KEY`, dan `SUPABASE_SERVICE_ROLE_KEY`. Jangan pernah menaruh service-role key di HTML, JavaScript browser, atau GitHub.
5. Login admin di aplikasi utama, buka Atur → Kelola login karyawan.
6. Isi nomor HP unik dan PIN 4–6 angka untuk setiap karyawan. Nomor lokal Indonesia seperti `08...` akan dinormalisasi menjadi `+628...`.
7. Bagikan `https://indexbdo.vercel.app/karyawan.html` kepada karyawan untuk login.

## Batasan tahap ini
Portal ini menampilkan riwayat absensi dan memungkinkan pengajuan izin. Check-in/check-out dari portal pribadi, termasuk validasi GPS dan selfie, perlu tahap integrasi terpisah agar tetap mengikuti pengaturan kantor yang berlaku. Aplikasi admin/kiosk yang sekarang tetap dipertahankan.
