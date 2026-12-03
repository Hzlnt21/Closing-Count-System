# Closing Count Demo untuk Android

Varian `recruiterDemo` memakai package `com.closingcount.app.recruiterdemo`, membuka halaman login tim, dan mengarah ke `https://demo-closing.exvelabs.com`. APK memakai kunci tanda tangan Demo yang terpisah. Rute HTTPS ini merupakan target untuk kandidat dan perlu disiapkan pada VPS sebelum APK dibagikan.

## Alur yang dicoba

Gunakan empat akun latihan dari pengelola dalam satu outlet fiktif. Siapkan satu sesi per kelompok undangan agar setiap kelompok memulai dari data awal yang sama.

1. Admin membuka **Akun → Katalog & resep**. Tambahkan bahan, tambahkan menu dengan bahan tersebut, lalu terbitkan draf. Pembaruan berlaku untuk closing yang dibuat setelah penerbitan.
2. Dua staf masuk dengan akun masing-masing, pilih tanggal bisnis yang sama, lalu isi hitungan pada menu yang berbeda. Masukkan jumlah total per menu untuk outlet. Jika keduanya mengubah menu yang sama, bandingkan nilai terbaru dengan draf sebelum memilih tindakan.
3. Staf menyinkronkan draf, lalu memilih **Kirim untuk review**. Penyelia dapat memilih **Kembalikan ke draft** dengan alasan atau **Kunci closing** setelah peninjauan.
4. Buka laporan terkunci melalui **Riwayat** dan simpan Excel. Cocokkan tanggal, jumlah porsi, penggunaan bahan, serta generasi dan revisinya dengan laporan di aplikasi.

Apabila koneksi terputus, draf yang sudah disimpan dapat disinkronkan setelah koneksi kembali. Masuk kembali dengan akun latihan yang sama agar antrean tetap terkait dengan outlet dan pengguna asal.

## Build APK

Dengan JDK dan Android SDK terkonfigurasi, isi `CLOSING_COUNT_DEMO_KEYSTORE_PATH`, `CLOSING_COUNT_DEMO_KEYSTORE_PASSWORD`, `CLOSING_COUNT_DEMO_KEY_ALIAS` dan `CLOSING_COUNT_DEMO_KEY_PASSWORD` pada sesi lokal. Simpan kunci dan kata sandinya di penyimpanan privat pengelola. Gunakan kunci Demo yang sama untuk update APK Demo.

```powershell
.\gradlew.bat :app:assembleRecruiterDemo :app:testDebugUnitTest
```

Periksa tanda tangan, package, versi, URL HTTPS dan status tanpa debugging pada output APK. Paket release operasional dan APK USB memiliki identitas dan konfigurasi sendiri.

## Kandidat pemasangan pada VPS

1. Siapkan satu runtime Closing Count Demo yang berdiri sendiri dengan Node 24 dan PostgreSQL 16 untuk dataset latihan. Gunakan folder state privat baru dan [runtime operator](DEMO_LOCAL.md) untuk init sekali, start, serta membaca kredensial latihan. Simpan state, database dan backup untuk pemulihan.
2. Pasang [konfigurasi Nginx](../demo/recruiter-nginx.conf) pada konteks `http` yang bisa mencapai API loopback `127.0.0.1:4372`. Validasi dengan `nginx -t`. Rute tunnel untuk `demo-closing.exvelabs.com` menunjuk ke `http://127.0.0.1:4487` dengan header Host yang sama. PostgreSQL, API dan Nginx tetap terikat ke loopback. Gunakan Cloudflare Tunnel sebagai satu-satunya jalur publik untuk listener ini. Nginx memakai alamat pengunjung dari `CF-Connecting-IP` untuk meneruskan kuota login per IP. Batas per akun tetap berlaku. [Dokumentasi header Cloudflare](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip)
3. Setelah rute dan sertifikat aktif, uji APK dari instalasi baru pada perangkat yang disetujui melalui jaringan luar VPS. Coba akun Admin, Staf dan Penyelia sampai Excel tersimpan, lalu uji ulang setelah layanan demo dimulai kembali.
4. Bagikan APK dan panduan ini setelah penerimaan. Kirim kredensial latihan secara privat kepada kelompok yang dituju. Untuk menyiapkan kelompok berikutnya, selesaikan sesi aktif dan ambil backup sebelum operator merotasi generasi demo. Rotasi mencabut akses akun sebelumnya dan mempertahankan laporan, audit serta riwayatnya.

Web Closing Count di Exve tetap dapat dipakai sebagai simulasi singkat. Pilot operasional memakai outlet, kredensial, database dan profil layanan tersendiri.
