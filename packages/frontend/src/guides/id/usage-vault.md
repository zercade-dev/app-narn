# Brankas Kredensial

## Ringkasan

Kunci API penyedia tidak pernah disimpan dalam file konfigurasi biasa
atau variabel lingkungan. Kunci itu berada di **brankas kredensial** —
simpanan terenkripsi yang harus dibuka kuncinya sebelum penerjemahan atau
tinjauan AI apa pun bisa memakai sebuah kredensial. Anda membuka kuncinya
sekali per sesi browser; kredensial hanya didekripsi dalam memori.

<!-- local-only -->
## Brankas kata sandi (mandiri)

Pada instalasi mandiri, brankasnya adalah file lokal terenkripsi. Pembukaan kunci pertama membuatnya: kata sandi yang Anda pilih menjadi kata sandi brankas, dan setiap kredensial yang Anda simpan mengenkripsi ulang filenya. Kata sandi harus terdiri dari minimal 12 karakter dan mencakup huruf besar, huruf kecil, angka, dan karakter khusus. Kata sandinya sendiri tidak pernah disimpan — tanpanya, file itu tidak bisa didekripsi. Buka kuncinya dari **Konfigurasi Global**, atau dari kartu *Brankas terkunci* mana pun.
<!-- /local-only -->

## Brankas terikat perangkat (cloud)

Pada versi cloud, brankasnya disimpan **terenkripsi di server**, dan
mendekripsinya memerlukan dua faktor:

- **Kata sandi** Anda — tidak pernah disimpan di mana pun, baik di server
  maupun di perangkat.
- **Kunci per perangkat** — dibuat di browser Anda saat Anda mendaftarkan
  sebuah perangkat dan hanya disimpan di perangkat itu.

Saat Anda membuka kunci, kedua faktor itu dikirim lewat koneksi
terenkripsi dan digabungkan di sisi server untuk menurunkan kunci
dekripsinya **dalam memori, hanya untuk sesi Anda**. Baik faktor itu
maupun kunci turunannya tidak pernah ditulis ke penyimpanan server — yang
tersimpan hanya brankas terenkripsinya sendiri. Jadi data server yang
tersimpan saja tidak bisa mengungkap kredensial Anda, dan kata sandi yang
bocor sendirian pun tidak cukup: membuka kunci juga memerlukan salah satu
perangkat terdaftar Anda.

Jika Konfigurasi Global menampilkan tombol **Buka halaman brankas**
alih-alih permintaan kata sandi, berarti Anda memakai brankas terikat
perangkat — halaman Brankas menangani penyiapan, pendaftaran perangkat,
pembukaan kunci, pengeditan kredensial, dan perubahan kata sandi. Halaman
itu menampilkan kunci mana yang dipakai setiap instans, dan Anda bisa
langsung menambahkan, mengganti nama, dan menghapus kunci di sana.

## Nama dan tanda

Anda bisa memberi nama pada setiap kunci, misalnya untuk membedakan dua kunci dari penyedia yang sama. Tandanya menunjukkan apakah kunci itu **Paket gratis** atau **Berbayar**. NARN menanyakannya saat Anda menambahkan kunci. Nama dan tandanya bisa Anda ubah nanti tanpa memasukkan kunci lagi. Kunci DeepL tidak memerlukan tanda: kunci yang gratis berakhiran “:fx”, dan itulah yang menjadi patokan NARN.

[NARN Freeway](guide:usage-freeway) tidak menyentuh kunci yang ditandai **Berbayar**. OpenRouter adalah pengecualian, karena Freeway hanya memakai model gratisnya, yang tidak dikenai biaya dengan kunci apa pun. Tanda itu hanya menghentikan Freeway: jika Anda memilih penyedianya langsung, kuncinya dipakai, dan jika kunci itu berbayar, Anda membayar.

## Yang perlu diketahui

- Perangkat yang belum pernah Anda pakai harus **didaftarkan** dulu di
  halaman Brankas sebelum bisa membuka kuncinya.
- Jika Anda kehilangan kata sandi (atau, pada cloud, semua perangkat terdaftar), isi brankasnya tidak bisa dipulihkan — Anda harus menyiapkan brankasnya lagi dan memasukkan ulang kunci penyedia Anda. Di cloud, Anda juga bisa memulai dari awal hanya di perangkat yang sedang Anda pakai. Perangkat Anda yang lain tetap menyimpan kuncinya.
- Apa pun yang dicatat aplikasi melewati penyamaran, jadi nilai kredensial
  tidak pernah muncul di log.
