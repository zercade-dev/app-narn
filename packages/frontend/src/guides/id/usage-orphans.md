# Tab Entri Yatim

## Ringkasan

Di tab **Entri Yatim**, Anda meninjau entri yang terlepas dari impor terakhir Anda. Entri ini biasanya muncul setelah impor ulang saat sebuah baris dihapus atau teks sumbernya berubah: teks yang berubah masuk sebagai entri baru, dan entri lama menunggu di sini bersama terjemahannya, agar tidak ada hasil kerja yang hilang.

Setiap entri yatim dipasangkan dengan entri yang kemungkinan besar menggantikannya, dan antrean di sebelah kiri mengelompokkannya menurut apa yang berubah:

* **Hanya angka**: hanya angka yang berubah, dan barisnya menunjukkan perubahannya, misalnya **25 → 30**. Teks yang hanya berbeda pada tanda baca, spasi, atau huruf besar-kecil juga masuk di sini.
* **Teks berubah**: susunan katanya berubah. Entri yatim dipasangkan dengan entri yang paling mirip, dan barisnya menunjukkan seberapa mirip.
* **Tidak ada kecocokan**: tidak ada entri yang cukup mirip.
* **Belum dipasangkan**: hanya muncul jika sebagian entri yatim tidak bisa dipasangkan, karena jumlahnya terlalu banyak untuk sekali proses atau kemiripan teks tidak tersedia di basis data ini. Pilih entrinya secara manual, atau kembali setelah yang lain selesai.

Teks skrip klien dipasangkan lebih dulu lewat Text Mapping ID-nya, dan baris tersebut diberi lencana **kunci sama**.

Impor itu sendiri tidak mengubah apa pun di sini: setiap pasangan dan setiap usulan terjemahan menunggu sampai Anda menerimanya.

## Yang bisa Anda lakukan

Pilih sebuah entri yatim untuk melihat pasangannya: perubahan teks sumber, entri tujuan (gunakan **ganti** untuk memilih entri lain), dan satu baris per bahasa. Setiap baris menunjukkan teks yang akan dimiliki bahasa itu setelah Anda menerima, ditandai terhadap terjemahan entri yatim seperti perubahan teks sumber. Warna lencana bahasa menunjukkan apa yang akan terjadi pada terjemahannya; arahkan penunjuk ke lencana untuk membacanya, beserta alasannya jika ada:

* **angka diganti** (hijau): angka baru dituliskan ke terjemahan yang ada, dengan gaya penulisan angka yang sudah dipakai terjemahan itu.
* **lintasan AI** (biru): AI memperbarui terjemahannya saat Anda menerima. Ini terjadi jika susunan katanya berubah, dan jika sekadar mengganti angka bisa keliru, misalnya karena angkanya ditulis dengan huruf atau angka baru memerlukan bentuk jamak yang berbeda.
* **dibawa apa adanya** (abu-abu): terjemahannya dipindahkan tanpa perubahan.
* **dipertahankan dari impor** (bergaris tepi): entri tujuan sudah punya terjemahannya sendiri yang berbeda, dan itulah yang dipakai. Arahkan penunjuk ke teksnya untuk melihat bahwa teks itu berasal dari impor. Tombol jam di samping pensil mengubah baris itu agar memakai terjemahan entri yatim, diperbarui dengan angka baru seperti baris lainnya, atau dikirim ke AI jika hasilnya bisa salah.
* **perlu ditinjau** (kuning): AI tidak dapat dijalankan untuk bahasa ini (tidak ada modul AI yang aktif, atau entrinya ditandai tidak perlu diterjemahkan), jadi terjemahan entri yatim dibawa apa adanya dan ditandai perlu ditinjau. Jika hanya bentuk jamaknya yang diragukan, angka baru sudah ditulis, jadi Anda cukup membetulkan kata-kata di sekitarnya. Ikon info di samping lencana menjelaskan mengapa sebuah baris perlu dicek.
* **sudah diperbarui di impor** (bergaris tepi): entri tujuan sudah memiliki terjemahan yang diperbarui.
* **diedit**: Anda mengubah teksnya sendiri.

Gunakan ikon pensil di baris mana pun untuk mengubah teksnya sebelum menerima, termasuk terjemahan yang dipertahankan dari impor; `Escape` membatalkan suntingan, dan suntingan Anda dihitung sebagai terjemahan manual. Teks yang diganti angkanya atau dibawa apa adanya tetap memakai label penulisnya: terjemahan manual tetap manual, terjemahan AI tetap AI, dan terjemahan yang sudah ditinjau tetap berstatus ditinjau. Pengalih di samping **Terjemahan** menampilkan setiap perubahan dalam satu baris atau menaruh terjemahan lama di barisnya sendiri di atas yang baru; browser ini mengingat pilihan Anda. Jika tidak ada modul AI yang aktif, sebuah catatan di atas terjemahan memberi tahu hal itu dan menautkan ke **Konfigurasi Global**.

* **Terima** (`Enter`) menerapkan usulan dan menghapus entri yatim. Kategori, nada, dan detail lain dari entri yatim disalin ke entri tujuan jika entri itu belum memilikinya, dan teks lama tetap tersimpan di riwayat entri tersebut, tempat Anda bisa memulihkannya.
* **Terjemahkan ulang semua dengan AI** (`R`) mengirim semua bahasa ke AI sebagai gantinya.
* **Lewati** (`S`) menyisihkan entri yatim untuk nanti. `J` dan `K`, atau tombol panah, memindahkan Anda di sepanjang antrean.
* **Hapus entri yatim** (`Delete`) menghapus entri yatim beserta terjemahannya secara permanen, setelah konfirmasi.
* **Terima semua perubahan angka** menerima seluruh kelompok “Hanya angka” sekaligus. Tooltip-nya menunjukkan berapa terjemahan yang akan diganti angkanya dan berapa yang dikirim ke AI.
* **Hapus semua yang tidak cocok** menghapus kelompok “Tidak ada kecocokan” setelah konfirmasi. Entri yatim yang belum dipasangkan tidak pernah ikut terhapus.
* Centang entri yatim untuk memakai **Hapus yang dipilih**, atau **Segarkan** antreannya. Tombol di bagian atas hanya menampilkan ikon: arahkan penunjuk ke salah satunya untuk melihat namanya.
* **Opsi AI** menetapkan modul, model, dan upaya penalaran untuk setiap lintasan AI yang dimulai di sini. Tombol roda gigi berisi dua pengaturan: **Tinjauan AI atas terjemahan yang angkanya diganti** membuat AI meninjau terjemahan yang angkanya diganti setiap kali Anda menerima, dan **Teks entri yatim diutamakan secara default** membuat setiap baris yang dipertahankan dari impor dimulai dengan terjemahan entri yatim.

AI mempertahankan susunan kata dan nada terjemahan yang ada, dan hanya mengubah apa yang dituntut teks sumber baru. AI berjalan di latar belakang dan tampil di tab **Aktivitas**. Hasilnya ditandai perlu ditinjau, dan hasil yang menulis ulang jauh lebih banyak dari yang diperlukan juga diberi peringatan.

## Alur kerja

1. Impor ulang CSV sumber Anda dari tab **Data**. Hasil impor menyebutkan berapa entri yang menjadi yatim, beserta rincian singkat, dan **Tinjau entri yatim** membuka tab ini. Selama masih ada entri yatim yang menunggu, tab Entri Yatim di bilah samping menampilkan jumlahnya.
2. Mulailah dari **Hanya angka**: periksa satu atau dua pasangan, lalu gunakan **Terima semua perubahan angka**.
3. Telusuri **Teks berubah**: pastikan setiap entri yatim dipasangkan dengan entri yang tepat, gunakan **ganti** jika belum, lalu **Terima**.
4. Di **Tidak ada kecocokan**, pilih entri dengan **ganti** jika teksnya masih ada dalam bentuk lain, lalu hapus sisanya dengan **Hapus semua yang tidak cocok**.
5. Setelah lintasan AI selesai, saring tab **Terjemahan** dengan **Perlu ditinjau** untuk memeriksa apa yang diubahnya.

Ketika antreannya kosong, setiap entri yang diimpor cocok dengan proyek saat ini — tidak ada yang menjadi yatim.
