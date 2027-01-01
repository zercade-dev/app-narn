# Menghubungkan Agen

## Ringkasan

Jika Anda bekerja dengan agen AI, seperti Claude Code atau Codex, Anda bisa menghubungkannya ke NARN. Agen itu lalu mengimpor dan menerjemahkan teks, mengurus glosarium, dan membuat proyek untuk Anda, sedangkan Anda meninjau hasil kerjanya seperti biasa.

Agen bekerja dengan model AI-nya sendiri. Kunci penyedia di [brankas](guide:usage-vault) Anda tidak dipakai, jadi brankasnya boleh tetap terkunci.

Anda yang menentukan siapa yang menerjemahkan. Agen Anda bisa melakukannya, atau Anda menerjemahkan di NARN dan agen Anda hanya memperbarui teks sumbernya. Kedua cara ini benar, lihat bagian **Dua cara menerjemahkan** di bawah.

Agen Anda bekerja di versi lokal NARN, di komputer Anda sendiri. Jika proyek Anda ada di versi web, versi lokal menyimpan salinannya dan menyinkronkan keduanya, jadi semua orang tetap bisa bekerja di versi web.

## Menghubungkan agen Anda

Sebagian besar langkah berikut bisa dikerjakan agen Anda. Katakan kepadanya:

“Baca https://raw.githubusercontent.com/zercade-dev/app-narn/main/AGENT-SETUP.md dan siapkan NARN untuk saya langkah demi langkah.”

Agen itu memasang NARN, menghubungkan dirinya, dan memberi tahu apa saja yang harus Anda lakukan sendiri. Jika Anda lebih suka mengerjakan semuanya sendiri, ikuti langkah-langkah berikut:

1. Pasang NARN di komputer tempat agen Anda berjalan. Caranya ada di panduan [Pemakaian Docker](guide:usage-docker).
2. Buka NARN itu, lalu pilih **Hubungkan Agen** di bilah sisi.
3. Di bagian **Penyiapan agen Anda**, pilih program Anda dan ikuti langkah-langkahnya. Kunci tidak diperlukan.
4. Minta agen Anda menampilkan proyek NARN Anda.

## Proyek dari versi web

1. Di versi web, buka **Hubungkan Agen**, lalu klik **Buat kunci**.
2. Beri nama pada kuncinya, lalu pilih apa yang diizinkannya, di proyek mana saja, dan berapa lama kuncinya berlaku.
3. Klik **Buat kunci**, lalu salin tautannya. NARN hanya menampilkannya sekali ini.
4. Pada NARN di komputer Anda, buka **Hubungkan Agen**, tempelkan tautannya di bagian **Proyek dari versi web**, lalu klik **Hubungkan**.

Sekarang agen Anda juga menemukan proyek-proyek ini, dan mendapat salinannya begitu mulai mengerjakannya. Dengan **Ambil salinan**, Anda bisa mengambilnya sendiri.

Buat satu kunci untuk setiap komputer, agar masing-masing bisa dihapus secara terpisah.

## Yang diizinkan oleh kunci

Membaca selalu diizinkan. Selebihnya Anda tentukan saat membuat kunci:

* **Menerjemahkan teks**: menulis dan memperbaiki terjemahan.
* **Mengedit glosarium dan konteks**: menambahkan istilah dan mencatat hal yang perlu diketahui tentang sebuah teks.
* **Membuat proyek dan mengimpor teks**: juga mengubah pengaturan proyek.
* **Menyetujui terjemahan**: untuk teks yang Anda tinjau di komputer Anda. Alat-alat NARN tidak pernah mengizinkan agen menyetujui teks yang ditulis oleh agen.

Di proyek yang dibagikan seseorang kepada Anda, kunci tidak mengizinkan lebih dari yang bisa Anda lakukan sendiri di sana.

Kunci berhenti berfungsi saat masa berlakunya habis. **Perpanjang** memberinya waktu tambahan, dan di komputer Anda tidak ada yang perlu diubah. **Hapus** langsung menghentikannya.

## Tetap sinkron

* Terjemahan dari komputer Anda sudah ada di versi web beberapa detik kemudian. NARN juga mengambil apa yang diubah orang lain di sana.
* Di salinan, Anda bisa mengubah terjemahan. Glosarium, konteks, dan pengaturan hanya bisa diubah di versi web. Agen Anda bisa melakukannya untuk Anda jika kuncinya mengizinkan.
* Tanpa koneksi internet pun Anda bisa terus bekerja. NARN akan mengirim semuanya begitu memungkinkan.
* Dengan **Hentikan sinkronisasi**, Anda bisa menghapus salinannya atau mempertahankannya sebagai proyek tersendiri.

## Jika orang lain mengubah teks yang sama

Bisa saja seseorang mengubah terjemahan di versi web pada saat Anda atau agen Anda mengubahnya di komputer Anda. Tidak ada teks yang hilang: untuk sementara, teks di versi web yang berlaku, dan teks Anda disimpan di sampingnya sebagai konflik.

* Baris di atas proyek menunjukkan berapa banyak konflik yang ada. Klik jumlahnya untuk melihat kedua teks, siapa yang mengubah teks di versi web, dan kapan. Lalu pilih mana yang dipertahankan.
* Agen Anda juga bisa membantu. Agen menunjukkan konfliknya kepada Anda dan melakukan apa yang Anda putuskan.

## Dua cara menerjemahkan

Kedua cara ini benar. Pilih yang cocok untuk Anda, atau pakai keduanya, misalnya untuk bahasa yang berbeda.

### Agen Anda menerjemahkan

Minta agen menerjemahkan. Agen memakai model AI-nya sendiri, konteks yang Anda catat, dan glosarium Anda, lalu Anda meninjau hasilnya.

### Anda menerjemahkan di NARN

Agen Anda hanya memperbarui teks sumbernya. Minta agen mengimpor teks yang baru dan yang berubah, lalu terjemahkan sendiri:

* **Dengan penyedia yang Anda siapkan**: buka **Terjemahan**, pilih teksnya, lalu klik **Terjemahkan yang dipilih**. Di proyek baru, NARN Freeway yang menerjemahkan dengan kunci paket gratis Anda. Untuk memakai penyedia lain, klik **Ubah** di jendela yang terbuka. Di mode **Lanjutan**, Anda memilihnya di tab [Penyaluran](guide:usage-routing). Agen Anda tidak bisa memakai penyedia ini, jadi Anda sendiri yang memulai terjemahannya.
* **Bersama orang lain**: [bagikan proyeknya](guide:usage-share-project) di versi web dan pilih bahasa yang bisa diedit masing-masing orang.
* **Secara manual**: buka **Terjemahan**, klik sebuah sel, tulis teksnya, lalu simpan.

Setelah selesai, beri tahu agen Anda. Agen mengambil terjemahannya, memeriksanya jika Anda mau, dan menyimpannya sebagai file untuk game.

Jika proyeknya ada di versi web, Anda juga bisa menerjemahkan di sana. Untuk mengimpor, kunci agen harus mengizinkan **Membuat proyek dan mengimpor teks**.

## Apa yang bisa Anda minta

Pakai kata-kata Anda sendiri, misalnya:

* “Tampilkan proyek NARN saya dan apa saja yang masih harus diterjemahkan.”
* “Terjemahkan semua teks yang belum diterjemahkan ke bahasa Prancis di proyek Island Quest saya.”
* “Impor texts.csv ke Island Quest. Teks yang baru akan saya terjemahkan sendiri.”
* “Periksa terjemahan bahasa Jerman di Island Quest dan perbaiki kesalahannya.”
* “Tambahkan nama-nama karakter saya ke glosarium Island Quest.”
* “Apakah ada konflik di Island Quest? Tunjukkan kedua teksnya.”

Untuk setiap teks, agen Anda menerima konteks yang Anda catat dan istilah yang cocok dari [glosarium](guide:usage-glossary) yang aktif. Makin banyak yang Anda isi di sana, makin baik terjemahannya.

## Memeriksa hasil kerjanya

* **Aktivitas** mencantumkan apa yang dikerjakan tiap agen. Dengan **Kembalikan**, teksnya kembali ke isi sebelumnya dan persetujuan oleh agen dicabut, kecuali pada teks yang sudah diubah atau disetujui seseorang setelah itu.
* Semua yang ditulisnya menunggu Anda di **Tinjauan Manual**, di komputer Anda dan di versi web. Jika tab itu tidak ada, beralihlah dulu ke **Lanjutan**.
* Di versi web, ikon lonceng memberi tahu Anda saat agen Anda menyinkronkan proyek dan saat seseorang memakai kunci Anda untuk mengambil salinan proyek.
* Sebelum agen mengimpor teks atau mengubah glosarium, konteks, atau pengaturan, NARN membuat [cadangan](guide:usage-backup). Cadangan proyek dari versi web tersimpan di versi web itu sendiri.

## Membagikan proyek yang hanya ada di komputer Anda

Orang lain hanya bisa membuka proyek di versi web. Jadi, proyek Anda harus ada di sana dulu:

1. Di komputer Anda, buka tab **Cadangan** di proyek itu, klik **Buat cadangan**, lalu unduh filenya. NARN akan meminta kata sandi [brankas](guide:usage-vault) Anda. Jika belum punya, buat dulu kata sandinya.
2. Di versi web, buka tab **Cadangan**, pilih file itu di bagian **Pemulihan dari cadangan**, lalu klik **Pulihkan**. Jika bagian itu tidak ada, beralihlah dulu ke **Lanjutan**. Di sana Anda bisa [membagikan proyeknya](guide:usage-share-project).
3. Di komputer Anda, klik **Ambil salinan** untuk proyek itu di halaman **Hubungkan Agen**.

Setelah itu, bekerjalah di salinannya. Di samping namanya ada ikon awan kecil. Proyek lama Anda masih ada di komputer dengan nama yang sama. Hapus saja jika sudah tidak diperlukan.

## Apa yang dilihat agen Anda

Agen Anda bisa membaca teks dari semua proyek pada NARN di komputer Anda dan dari proyek di versi web yang bisa dibuka dengan kunci Anda. Agen mengirimkan apa yang dibacanya ke perusahaan yang menjalankan modelnya. Itu termasuk teks yang ditulis orang lain di proyek yang dibagikan. Jika sebuah teks mengalami konflik, agen juga tahu siapa yang mengubahnya di versi web dan kapan.
