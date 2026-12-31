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
* **perlu AI** (biru): terjemahannya memerlukan AI, karena susunan katanya berubah atau sekadar mengganti angka bisa keliru, misalnya karena angkanya ditulis dengan huruf atau angka baru memerlukan bentuk jamak yang berbeda. **Buat dengan AI** membuat drafnya; tanpa draf, saat diterima terjemahan lama dibawa apa adanya dan ditandai perlu ditinjau. Selama draf dibuat, baris menampilkan indikator pemuatan, dan jika gagal, ikon info menjelaskan sebabnya.
* **draf AI** (biru): AI sudah membuat draf terjemahan yang diperbarui, ditandai terhadap yang lama seperti baris lainnya. Arahkan penunjuk ke lencananya untuk melihat modul dan model yang menulisnya. Saat diterima, draf disimpan sebagai terjemahan AI dan, selama **Kirim draf AI yang diterima ke tinjauan manual** tidak dimatikan, dikirim ke **Tinjauan Manual**; draf yang menulis ulang jauh lebih banyak daripada yang diperlukan perubahan sumber diberi peringatan dan tetap dikirim ke sana meskipun pengaturan itu dimatikan. Jika Anda mengubahnya dengan pensil, draf disimpan sebagai terjemahan manual Anda. Baris yang Anda centang menampilkan drafnya apa pun warnanya; tombol panah di samping pensil menyingkirkan draf dan kembali ke usulan baris itu sendiri.
* **dibawa apa adanya** (abu-abu): terjemahannya dipindahkan tanpa perubahan.
* **dipertahankan dari impor** (bergaris tepi): entri tujuan sudah punya terjemahannya sendiri yang berbeda, dan itulah yang dipakai. Arahkan penunjuk ke teksnya untuk melihat bahwa teks itu berasal dari impor. Tombol jam di samping pensil mengubah baris itu agar memakai terjemahan entri yatim, diperbarui dengan angka baru seperti baris lainnya, atau dibiarkan untuk draf AI jika hasilnya bisa salah.
* **perlu ditinjau** (kuning): AI tidak dapat dijalankan untuk bahasa ini (tidak ada modul AI yang aktif, atau entrinya ditandai tidak perlu diterjemahkan), jadi terjemahan entri yatim dibawa apa adanya dan ditandai perlu ditinjau. Jika hanya bentuk jamaknya yang diragukan, angka baru sudah ditulis, jadi Anda cukup membetulkan kata-kata di sekitarnya. Ikon info di samping lencana menjelaskan mengapa sebuah baris perlu dicek.
* **sudah diperbarui di impor** (bergaris tepi): entri tujuan sudah memiliki terjemahan yang diperbarui.
* **diedit**: Anda mengubah teksnya sendiri.

Gunakan ikon pensil di baris mana pun untuk mengubah teksnya sebelum menerima, termasuk terjemahan yang dipertahankan dari impor; `Escape` membatalkan pengeditan, dan hasil edit Anda dihitung sebagai terjemahan manual. Teks yang diganti angkanya atau dibawa apa adanya tetap memakai label penulisnya: terjemahan manual tetap manual, terjemahan AI tetap AI, dan terjemahan yang sudah ditinjau tetap berstatus ditinjau. Pengalih di samping **Terjemahan** menampilkan setiap perubahan dalam satu baris atau menaruh terjemahan lama di barisnya sendiri di atas yang baru; browser ini mengingat pilihan Anda. Jika tidak ada modul AI yang aktif, sebuah catatan di atas terjemahan memberi tahu hal itu dan menautkan ke **Konfigurasi Global**.

* **Terima** (`Enter`) menerapkan usulan dan menghapus entri yatim. Kategori, nada, dan detail lain dari entri yatim disalin ke entri tujuan jika entri itu belum memilikinya, dan teks lama tetap tersimpan di riwayat entri tersebut, tempat Anda bisa memulihkannya.
* **Buat dengan AI** (`R`) mengubah baris menjadi daftar centang, dengan baris yang memerlukan AI sudah dicentang. Centang baris lain yang punya terjemahan lama agar AI juga membuatnya ulang, meski angkanya sudah diganti atau sudah diedit, lalu tekan **Buat** (`R`) untuk membuat draf baris yang dicentang, atau **Batal** (`Escape`). **Terima** menunggu sampai Anda selesai. Tidak ada yang disimpan sampai Anda menerima, dan draf dibuang saat entri yatim atau teks asal draf itu berubah.
* **Lewati** (`S`) menyisihkan entri yatim untuk nanti. `J` dan `K`, atau tombol panah, memindahkan Anda di sepanjang antrean.
* **Hapus entri yatim** (`Delete`) menghapus entri yatim beserta terjemahannya secara permanen, setelah konfirmasi.
* **Terima semua perubahan angka** menerima seluruh kelompok “Hanya angka” sekaligus. Tooltip-nya menunjukkan berapa terjemahan yang akan diganti angkanya, berapa draf AI yang akan disimpan, dan berapa bahasa yang dibawa apa adanya untuk ditinjau.
* **Buat draf AI** membuat draf untuk baris yang memerlukan AI dan belum punya draf, di semua entri yatim atau hanya yang dicentang.
* **Hapus semua yang tidak cocok** menghapus kelompok “Tidak ada kecocokan” setelah konfirmasi. Entri yatim yang belum dipasangkan tidak pernah ikut terhapus.
* Centang entri yatim untuk memakai **Hapus yang dipilih**, atau **Segarkan** antreannya. Tombol di bagian atas hanya menampilkan ikon: arahkan penunjuk ke salah satunya untuk melihat namanya.
* **Opsi AI** menetapkan modul, model, dan upaya penalaran untuk draf AI dan tinjauan AI yang dimulai di sini. Tombol ini menampilkan modul dan model yang dipakai, dan pilihan Anda disimpan untuk proyek. Selama Anda belum memilih, modul AI termurah yang dipakai; NARN Freeway ditawarkan saat model gratis siap, lalu memilih model untuk setiap putaran. Tombol roda gigi berisi tiga pengaturan: **Tinjauan AI atas terjemahan yang angkanya diganti** membuat AI meninjau terjemahan yang angkanya diganti setiap kali Anda menerima, **Teks entri yatim diutamakan secara default** membuat setiap baris yang dipertahankan dari impor dimulai dengan terjemahan entri yatim, dan **Kirim draf AI yang diterima ke tinjauan manual** mengirim draf AI yang Anda terima ke **Tinjauan Manual**. Pengaturan ini aktif secara default dan disimpan per proyek di browser ini.

AI mempertahankan susunan kata dan nada terjemahan yang ada, dan hanya mengubah apa yang dituntut teks sumber baru. Draf berjalan di latar belakang, tampil di tab **Aktivitas**, dan muncul di barisnya saat siap. Draf disimpan bersama entri yatim, jadi tetap ada setelah halaman dimuat ulang, dan tidak ada yang sampai ke entri tujuan sebelum Anda menerima. **Hentikan draf** menghentikan draf entri yatim yang sedang dibuka dan entri yatim lain yang dibuat bersamanya (tombol lalu menunjukkan jumlahnya), dan mengembalikan barisnya; jika draf gagal, sebuah pesan menjelaskan alasannya.

## Alur kerja

1. Impor ulang CSV sumber Anda dari tab **Data**. Hasil impor menyebutkan berapa entri yang menjadi yatim, beserta rincian singkat, dan **Tinjau entri yatim** membuka tab ini. Selama masih ada entri yatim yang menunggu, tab Entri Yatim di bilah samping menampilkan jumlahnya.
2. Mulailah dari **Hanya angka**: periksa satu atau dua pasangan, lalu gunakan **Terima semua perubahan angka**.
3. Telusuri **Teks berubah**: pastikan setiap entri yatim dipasangkan dengan entri yang tepat, gunakan **ganti** jika belum, lalu **Buat dengan AI**, periksa drafnya, dan **Terima**.
4. Di **Tidak ada kecocokan**, pilih entri dengan **ganti** jika teksnya masih ada dalam bentuk lain, lalu hapus sisanya dengan **Hapus semua yang tidak cocok**.
5. Periksa draf AI yang diterima dan terjemahan yang dibawa yang ditandai perlu ditinjau di **Tinjauan Manual** pada **Dari entri yatim**.

Ketika antreannya kosong, setiap entri yang diimpor cocok dengan proyek saat ini — tidak ada yang menjadi yatim.
