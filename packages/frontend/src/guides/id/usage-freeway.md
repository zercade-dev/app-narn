# NARN Freeway

## Ikhtisar

**NARN Freeway** adalah kumpulan bersama model AI paket gratis yang aplikasi salurkan pekerjaannya secara otomatis — tanpa perlu kartu kredit. Kunci penyedia tetap Anda yang menyediakan; yang ditambahkan Freeway adalah pembukuannya. Ia melacak sisa kuota gratis tiap penyedia, memilih model untuk setiap batch, dan berpindah ke yang lain ketika sebuah model terkena batas laju atau habis untuk hari itu.

Arahkan penyaluran ke Freeway dan Anda tidak perlu memilih model lagi: pekerjaan Freeway tidak punya setelan model maupun upaya penalaran, sebab pilihannya dibuat per batch, per bahasa, dari apa pun yang bisa dilayani kumpulan itu saat itu juga.

## Cara mengaktifkan

Proyek yang benar-benar baru dan belum punya aturan penyaluran menampilkan tombol **Serahkan semuanya ke NARN Freeway** di tab [Penyaluran](guide:usage-routing) — satu klik membuat aturan menyeluruh yang menunjuk ke kumpulan gratis itu. Tanpa klik itu pun, proyek tanpa aturan sama sekali diterjemahkan lewat Freeway sampai Anda memilih penyedia.

Selain itu, pilih **NARN Freeway** seperti penyedia lainnya: di pemilih sederhana tab Penyaluran untuk mengirim seluruh proyek ke sana, atau sebagai modul pada satu aturan di **Lanjutan** untuk memakainya pada sebagian bahasa dan penyedia berbayar pada sisanya.

Dua hal harus siap lebih dulu: setidaknya satu penyedia gratis punya kunci di [brankas kredensial](guide:usage-vault) yang boleh dipakai Freeway, dan brankasnya terbuka — selama terkunci, setiap penyedia Freeway tampak seperti tidak punya kunci.

## Penyedia mana yang dipakai

Freeway memanfaatkan paket gratis penyedia yang sudah Anda konfigurasikan sebagai modul. Saat ini ia tahu cara memakai:

* **Gemini** — jatah gratis terbesar, dan sumber sebagian besar model terkuat di kumpulan ini.
* **Groq** — cepat, dengan jumlah permintaan harian yang longgar.
* **OpenRouter** — model-model gratis yang ditampungnya.
* **DeepL** — jatah karakter bulanan paket gratisnya, untuk terjemahan mesin klasik.

<!-- local-only -->

* **GitHub Copilot** — kalau Anda punya langganan Copilot.

<!-- /local-only -->

Penyedia yang belum Anda beri kunci cukup dilewati. Menambah satu kunci lagi memperluas kumpulan dan memperkecil kemungkinan sebuah putaran harus menunggu.

## Menghindari biaya

Freeway memakai paket gratis dari penyedia, tetapi kunci Anda yang menentukan apakah Anda membayar. Kunci Gemini dari proyek Google Cloud dengan penagihan aktif dikenai biaya, begitu juga kunci Groq dari akun dengan paket berbayar. Di DeepL, hanya kunci yang berakhiran “:fx” yang gratis.

Cara paling aman adalah kunci gratis yang hanya dipakai Freeway. Anda bisa menambahkan satu untuk Gemini dan satu untuk Groq:

1. Buka [brankas kredensial](guide:usage-vault) lalu pilih **Sederhana**.
2. Di bawah **Kunci untuk NARN Freeway**, klik **Tambahkan kunci gratis**.
3. Tempelkan kuncinya lalu klik **Tambahkan**. Setelah itu, masukkan **kata sandi brankas** Anda dan klik **Simpan**.

Freeway lalu hanya memakai kunci ini untuk penyedia itu. Pastikan kuncinya memang gratis: NARN selalu menandainya sebagai **Paket gratis** dan tidak bisa memeriksanya.

* Jika Anda memilih sebuah instans untuk penyedia itu di panel **NARN Freeway**, Freeway tetap memakai instans tersebut. Pilih **Otomatis** di sana sebelum menambahkan kunci. Sampai kunci baru disimpan, Freeway bisa memakai kunci **Default** Anda. Jika kunci itu berbayar, tandai dulu sebagai **Berbayar**. Jika tidak, Anda membayar.
* Jika NARN mengatakan bahwa Freeway belum memakai kunci itu, klik **Coba lagi**. Jika pesannya sudah hilang, pilih instans **NARN Freeway** untuk penyedia itu di panel **NARN Freeway**. Jika tidak ada di sana, tambahkan kuncinya lagi. Sampai ini berhasil, Freeway mungkin memakai kunci Anda yang lain, dan jika kunci itu berbayar tetapi tidak bertanda, Anda membayar.
* Tandai juga kunci Anda yang lain sebagai **Paket gratis** atau **Berbayar**. Freeway tidak menyentuh kunci berbayar, tetapi bisa memakai kunci tanpa tanda. OpenRouter adalah pengecualian, karena Freeway hanya memakai model gratisnya, yang tidak dikenai biaya dengan kunci apa pun.

Di **Lanjutan**, Anda juga bisa memilih sebuah instans untuk Freeway. Di **Konfigurasi Global**, klik **Tambah instans** pada penyedia itu, pilih kunci gratis di kolom **Kunci**, lalu pilih instans ini di menu tarik-turun penyedia pada panel **NARN Freeway**. Freeway lalu hanya memakai instans ini. Jika kuncinya tidak ada atau ditolak, Freeway melewati penyedia itu, dan panel memberi tahu Anda alasannya.

Jika Anda menghapus kunci NARN Freeway, penyedia itu kembali ke **Otomatis** di semua perangkat Anda. Freeway lalu bisa memakai kunci Anda yang lain yang tidak ditandai **Berbayar**, biasanya **Default**. Jika kunci itu tidak bertanda tetapi berbayar, Anda membayar, jadi tandai dulu kunci Anda. Jika Freeway sama sekali tidak boleh memakai penyedia itu, pilih **Dinonaktifkan** di panel.

## Memantau kumpulan

Panel **NARN Freeway** di layar konfigurasi menampilkan seluruh kumpulan sekilas: kunci tiap penyedia, dan untuk tiap model **Status**-nya, **Sisa** kuota, **Reset berikutnya**, serta tiga skor 0–100 — kualitas **Terjemahan**, **Kecepatan**, dan **Keseluruhan** — diikuti **Tingkat lulus** terkini per bahasa. Model yang terlalu lambat untuk pekerjaan batch menampilkan **Terlalu lambat** sebagai ganti skor kecepatan, dan **Belum diukur** berarti NARN belum punya data untuknya.

Dua pengaturan berada di atas daftar penyedia. **Prioritaskan** memilih bagaimana kumpulan menyeimbangkan kualitas dan kecepatan: **Kualitas** mengutamakan kualitas terjemahan dan memakai kecepatan hanya sebagai penentu saat seri, **Seimbang** (bawaan) menghindari model lambat bila ada model lebih cepat yang bagus, dan **Kecepatan** mengutamakan model yang lebih cepat sambil tetap menjaga kualitas terjemahan. **Selalu lanjutkan dengan model berkualitas lebih rendah** mengatur apa yang terjadi saat hanya tersisa model yang lebih lemah — lihat di bawah.

Baris tiap penyedia menampilkan nama kunci yang dipakai Freeway, dan apakah kunci itu **Paket gratis** atau **Berbayar**. **Default** adalah kunci semua instans yang tidak punya kunci lain. Freeway juga memakai kunci tanpa tanda, jadi baris itu menanyakan kepada Anda jenis kuncinya. **Buka brankas** membawa Anda ke kunci itu.

Tiap penyedia juga punya menu tarik-turun di sampingnya yang mengatur cara Freeway memakainya. Jika Anda memilih sebuah instans, Freeway memakai instans itu dan tidak memakai yang lain. **Otomatis** lebih dulu memakai instans bawaan penyedia, lalu instans yang memakai kunci **Default**, dan tidak pernah instans lain yang punya kunci sendiri. Jika Anda memilih kunci untuk instans bawaan dan kunci itu tidak ada, Freeway melewati penyedia itu sampai Anda menambahkannya. Jika Anda menambahkan kunci khusus untuk Freeway, instans **NARN Freeway** terpilih di sini. **Dinonaktifkan** mengeluarkan penyedia itu sepenuhnya dari kumpulan — tanpa mematikan modulnya di tempat lain mana pun. Menu tarik-turun itu hanya mengarahkan pilihan otomatis kumpulan itu dan merupakan setelan akun Anda sendiri: aturan penyaluran yang menyebut penyedia itu secara langsung tetap memakainya, dan orang lain yang mengerjakan proyek Anda dengan penyalurannya sendiri akan mengikuti setelan Freeway miliknya sendiri. Terjemahan atau tinjauan AI yang sedang berjalan akan berpindah dari penyedia yang baru dinonaktifkan pada batch berikutnya; putaran lain yang sudah dimulai mungkin akan selesai dengan model yang dipakainya sejak awal. Mengembalikan penyedia yang dinonaktifkan ke Otomatis (atau ke instans bernama) akan melanjutkan persis dari titik ia berhenti.

Di **mode Sederhana** tidak ada panel. Di sana, kartu **Penyedia terjemahan** di tab **Konfigurasi** menunjukkan penyedia mana yang dipakai Freeway, dan mengapa Freeway tidak bisa memakai sebuah kunci.

Status sebuah model adalah salah satu dari:

* **Siap** — bisa dipakai sekarang.
* **Mendingin** — sebentar terkena batas laju; ia pulih sendiri.
* **Habis untuk hari ini** — jatah harian sudah terpakai, dan panel menunjukkan kapan ia direset.
* **Modul dinonaktifkan** — kuncinya tersimpan tetapi modulnya dimatikan. Panel menawarkan untuk mengaktifkannya.
* **Dinonaktifkan untuk Freeway** — Anda menonaktifkan penyedia ini untuk kumpulan lewat menu tarik-turunnya; bagian modul yang lain tidak terpengaruh.
* **Tidak ada kunci** — di sini tidak ada kunci yang bisa dipakai Freeway.
* **Kredensial tidak valid** — kuncinya ditolak. Ganti kuncinya, atau klik **Coba lagi**.
* **Dilewati** — Freeway tidak bisa memakai kunci penyedia ini. Alasannya ada di baris penyedia itu.

## Ketika kuota gratis habis

Putaran yang menghabiskan kumpulan itu tidak gagal. Ia berpindah ke **Menunggu kuota gratis**, menyimpan pasangan yang belum dikerjakan, dan melanjut sendiri begitu jatah salah satu penyedia direset — Anda bisa meninggalkannya lalu kembali nanti.

Kalau Anda tidak mau menunggu, buka putarannya di tab [Aktivitas](guide:usage-activity) lalu gunakan **Lanjutkan sekarang dengan…** untuk menyelesaikan sisa pasangan dengan penyedia berbayar, atau **Coba ulang kumpulan gratis** untuk mencoba kumpulan itu lagi seketika.

## Ketika hanya model yang lebih lemah yang tersisa

Sebagian teks membutuhkan model yang lebih kuat daripada yang masih gratis. Ketika model yang tersisa berada di bawah kualitas yang dibutuhkan sebuah putaran, putaran itu **dijeda** dan kartunya di tab [Aktivitas](guide:usage-activity) menyatakannya, dengan menyebut model terbaik yang tersisa dan, bila bisa diketahui, kira-kira kapan model yang lebih baik kembali tersedia. Anda bisa terus menunggu, **Batalkan putaran**, atau memilih **Lanjutkan…** untuk menyelesaikannya dengan model berkualitas lebih rendah; pilihan itu berlaku untuk sisa putaran tersebut, dan string yang dihasilkannya diberi tanda agar bisa Anda temukan dan tinjau nanti. Aktifkan **Selalu lanjutkan dengan model berkualitas lebih rendah** di panel Freeway untuk melewati jeda — putaran lalu selesai tanpa bertanya, dan string itu tetap diberi tanda.

## Tingkat kualitas, dan menaikkan hanya yang perlu

Model gratis tidak sama baiknya, jadi masing-masing membawa **tingkat kualitas** dari 1 sampai 4 — 4 yang terkuat. Setiap terjemahan mencatat tingkat model yang menghasilkannya, sehingga “terjemahkan semuanya gratis” menjadi langkah pertama yang berguna:

1. Mulai terjemahan Freeway dengan kunci paket gratis yang dipilih.
2. Di tab **Terjemahan**, saring dengan **Di bawah tingkat** untuk melihat apa yang ditangani model yang lebih lemah.
3. Pilih entri-entri itu lalu gunakan **Terjemahkan ulang di bawah tingkat** untuk mengulang hanya bagian itu dengan penyedia yang lebih baik.

Dengan begitu, terjemahan ulang berbayar terbatas pada entri yang membutuhkannya.

## Di mana lagi Freeway bekerja

Freeway bukan hanya untuk terjemahan. Ia juga tersedia sebagai modul untuk **tinjauan AI**, **tinjauan sumber**, serta pembuatan **glosarium** dan **kategori** — pada tiap kasus ia memilih model gratis terbaik untuk tugas itu dan menyembunyikan setelan model dan upaya penalaran, sebab tidak ada yang perlu dipilih. Jika Freeway melewati kunci yang diperlukannya untuk itu, dialognya memberi tahu Anda alasannya. Lihat [Tinjauan AI](guide:usage-ai-review), [Glosarium](guide:usage-glossary), dan [Kategori](guide:usage-category).
