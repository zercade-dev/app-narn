# Tinjauan AI

## Ringkasan

Selain pemeriksaan LQA otomatis, aplikasi ini bisa memakai model AI untuk
meninjau konten Anda. Ada dua tab tinjauan AI ditambah satu antrean tinjauan
manual. Semua tinjauan AI memerlukan brankas kredensial yang sudah terbuka
kuncinya dan penyedia AI yang bisa meninjau (DeepL tidak bisa).
Di **mode Sederhana** penyedia itu diaktifkan saat Anda menyiapkannya,
di **mode Lanjutan** melalui **Konfigurasi Global**.

## Tinjauan AI Terjemahan

Tab **Tinjauan AI Terjemahan** memakai AI penilai untuk menilai terjemahan
yang sudah selesai dari sisi **ketepatan, kelancaran, terminologi, dan
nada**.

* Klik **Tinjau putaran terakhir** untuk menilai putaran penerjemahan
  selesai yang paling baru (atau mulai tinjauan dari putaran tertentu di
  tab **Aktivitas**).
* Telusuri hasil yang ditandai satu per satu; setiap putusan menampilkan
  sumber, terjemahan, sebuah **skor**, dan sering kali sebuah **saran**.
* **Terapkan** sebuah saran untuk mengganti terjemahannya, atau
  **Terapkan semua saran** untuk menerapkan semuanya sekaligus. Sebuah
  peringatan muncul jika sebuah saran akan menghilangkan tag, placeholder,
  atau pemisah baris.

## Pemeriksaan peringatan dengan AI

Terjemahan yang benar pun bisa mendapat peringatan, misalnya saat angka ditulis dengan huruf. Dengan **Periksa dengan AI** di bawah peringatan sebuah terjemahan, AI memberi tahu apakah peringatannya tepat.

* **Hanya teks ini** memeriksa satu teks. **Seluruh terjemahan** meninjau setiap terjemahan dan sekaligus memeriksa semua peringatannya.
* Pilih modul, dan juga modelnya jika Anda memakai penyedia AI sendiri. Lalu klik **Periksa**. Sebelum itu tidak ada yang dikirim. Pemeriksaan ini memakai penyedia AI Anda sendiri atau NARN Freeway dan dihitung dalam batasnya, seperti tinjauan AI lainnya.
* Jawabannya ada di tab **Tinjauan AI Terjemahan**: **Alarm palsu** atau **Peringatan tepat**, beserta alasannya. Jika AI menemukan kesalahan, AI menyarankan perbaikan. Tanpa kesalahan pun, AI bisa menawarkan versi yang tidak memunculkan peringatan.
* AI hanya memberi pendapat. AI tidak pernah mengabaikan peringatan atau mengubah teks dengan sendirinya. Anda yang melakukannya dengan **Abaikan** atau **Terapkan saran**.
* Jawaban hanya berlaku untuk teks yang dilihat AI. Jika teksnya diubah, jawaban lama tetap bisa dibaca.

Hanya pemilik proyek yang melihat tombol ini, dan tidak di ponsel. Tombol ini tidak ada untuk kesalahan yang memblokir terjemahan dan untuk Pseudo Test. Jika teksnya punya perubahan yang belum disimpan, simpan dulu.

## Tinjauan AI Sumber

Tab **Tinjauan AI Sumber** memeriksa **teks sumber itu sendiri** — hasilnya
hanya laporan dan tidak pernah mengubah terjemahan.

1. Pilih pemeriksaan yang akan dijalankan: **salah ketik**, **tata bahasa**,
   **terminologi**, **kejelasan**, dan konten **tidak aman**.
2. Pilih **modul** dan **model**, dan opsional **bahasa balasan** untuk
   temuannya.
3. Klik **Mulai tinjauan**. Ini berjalan di latar belakang — pantau
   kemajuannya di tab **Aktivitas**.
4. Tinjau setiap temuan dan **Setujui** atau **Abaikan**; usulan penulisan
   ulang sumber bisa disalin.

## Tinjauan Manual

Tab **Tinjauan Manual** adalah antrean tinjauan oleh manusia. Terjemahan
yang ditandai **Perlu ditinjau** (atau **Disisihkan**) muncul di sini,
tempat Anda bisa **Setujui**, **Sunting**, **Sisihkan**,
**Terjemahkan ulang**, atau meminta **terjemahan balik** ke sumber sebagai
rujukan. Pintasan papan tik mempercepatnya: `↑`/`↓` untuk berpindah, `a`
untuk menyetujui, `e` untuk menyunting. Tiga tampilan mengganti antrean: **Perlu ditinjau**, **Dari entri yatim** (terjemahan yang berasal dari tab **Entri Yatim**; terjemahan itu juga tercantum di **Perlu ditinjau**) dan **Disisihkan**.
