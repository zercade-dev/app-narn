# Menghubungkan Agen

## Ringkasan

Jika Anda bekerja dengan agen AI, seperti Claude Code atau Codex, Anda bisa menghubungkannya ke NARN. Agen itu lalu menerjemahkan teks, mengurus glosarium, dan membuat proyek untuk Anda, sedangkan Anda meninjau hasil kerjanya di sini seperti biasa.

Agen bekerja dengan model AI-nya sendiri. Kunci penyedia di [brankas](guide:usage-vault) Anda tidak dipakai, jadi brankasnya boleh tetap terkunci.

## Menghubungkan agen Anda

1. Buka **Hubungkan Agen** di bilah sisi, lalu klik **Buat kunci**.
2. Beri nama pada kuncinya, lalu pilih apa yang boleh dilakukan agen, di proyek mana saja, dan berapa lama kuncinya berlaku.
3. Klik **Buat kunci**. NARN hanya menampilkan kuncinya sekali ini.
4. Pilih program Anda dan ikuti langkah-langkahnya. Kuncinya sudah terisi.
5. Minta agen Anda menampilkan proyek NARN Anda. Begitu permintaan pertama masuk, jendelanya menampilkan **Terhubung**.

Buat satu kunci untuk setiap program, agar masing-masing bisa dihapus secara terpisah.

## Apa yang bisa Anda minta

Pakai kata-kata Anda sendiri, misalnya:

* “Tampilkan proyek NARN saya dan apa saja yang masih harus diterjemahkan.”
* “Terjemahkan semua teks yang belum diterjemahkan ke bahasa Prancis di proyek Island Quest saya.”
* “Periksa terjemahan bahasa Jerman di Island Quest dan perbaiki kesalahannya.”
* “Tambahkan nama-nama karakter saya ke glosarium Island Quest.”

Untuk setiap teks, agen Anda menerima konteks yang Anda catat dan istilah yang cocok dari [glosarium](guide:usage-glossary) yang aktif. Makin banyak yang Anda isi di sana, makin baik terjemahannya.

## Yang boleh dilakukan agen

Membaca selalu diizinkan. Selebihnya Anda tentukan saat membuat kunci:

* **Menerjemahkan teks** — menulis dan memperbaiki terjemahan.
* **Menyunting glosarium dan konteks** — menambahkan istilah dan mencatat hal yang perlu diketahui tentang sebuah teks.
* **Membuat proyek dan mengimpor teks** — juga mengubah pengaturan proyek.
* **Menyetujui terjemahan** — menandai terjemahan orang lain sebagai sudah ditinjau. Teks yang ditulis agen selalu menunggu tinjauan manusia.

Di proyek yang dibagikan seseorang kepada Anda, agen Anda tidak bisa berbuat lebih banyak daripada Anda sendiri.

## Memeriksa hasil kerjanya

* **Aktivitas** mencantumkan apa yang disimpan tiap agen, beserta nama kuncinya. Dengan **Kembalikan**, teksnya kembali ke isi sebelumnya, kecuali yang sudah diubah atau disetujui seseorang setelah disimpan agen.
* Semua yang ditulisnya menunggu Anda di **Tinjauan Manual**.
* Tab [Cadangan](guide:usage-backup) punya salinan proyek dari sebelum agen mengimpor teks atau mengubah glosarium, konteks, atau pengaturan.

## Memperpanjang dan menghapus kunci

Kunci berhenti berfungsi saat masa berlaku yang Anda pilih habis. **Perpanjang** memberinya waktu tambahan, dan agen Anda tetap memakai kunci yang sama. **Hapus** langsung menghentikannya.

## Apa yang dilihat agen Anda

Agen Anda membaca teks dari semua proyek yang bisa dijangkau kuncinya dan mengirimkannya ke perusahaan yang menjalankan modelnya. Itu termasuk teks yang ditulis orang lain di proyek yang dibagikan.

<!-- local-only -->

## Di komputer Anda sendiri

Versi lokal hanya bisa dijangkau oleh program di komputer yang sama, jadi agen Anda juga harus berjalan di sana. Di sini kunci tidak melindungi apa pun, karena setiap program di komputer ini bisa memakai NARN tanpa kunci.

<!-- /local-only -->
