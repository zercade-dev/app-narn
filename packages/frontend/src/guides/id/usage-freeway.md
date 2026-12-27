# NARN Freeway

## Ikhtisar

**NARN Freeway** adalah kumpulan bersama model AI tingkat gratis yang aplikasi salurkan pekerjaannya secara otomatis — tanpa perlu kartu kredit. Kunci penyedia tetap Anda yang menyediakan; yang ditambahkan Freeway adalah pembukuannya. Ia melacak sisa kuota gratis tiap penyedia, memilih model untuk setiap batch, dan berpindah ke yang lain ketika sebuah model terkena batas laju atau habis untuk hari itu.

Arahkan penyaluran ke Freeway dan Anda tidak perlu memilih model lagi: pekerjaan Freeway tidak punya setelan model maupun upaya penalaran, sebab pilihannya dibuat per batch, per bahasa, dari apa pun yang bisa dilayani kumpulan itu saat itu juga.

## Cara mengaktifkan

Proyek yang benar-benar baru dan belum punya aturan penyaluran menampilkan tombol **Serahkan semuanya ke NARN Freeway** di tab [Penyaluran](guide:usage-routing) — satu klik membuat aturan menyeluruh yang menunjuk ke kumpulan gratis itu. Tanpa klik itu pun, proyek tanpa aturan sama sekali diterjemahkan lewat Freeway sampai Anda memilih penyedia.

Selain itu, pilih **NARN Freeway** seperti penyedia lainnya: di pemilih sederhana tab Penyaluran untuk mengirim seluruh proyek ke sana, atau sebagai modul pada satu aturan di **Lanjutan** untuk memakainya pada sebagian bahasa dan penyedia berbayar pada sisanya.

Dua hal harus siap lebih dulu: setidaknya satu penyedia gratis punya kunci tersimpan di [brankas kredensial](guide:usage-vault), dan brankasnya terbuka — selama terkunci, setiap penyedia Freeway tampak seperti tidak punya kunci.

## Penyedia mana yang dipakai

Freeway memanfaatkan tingkat gratis penyedia yang sudah Anda konfigurasikan sebagai modul. Saat ini ia tahu cara memakai:

* **Gemini** — jatah gratis terbesar, dan sumber sebagian besar model terkuat di kumpulan ini.
* **Groq** — cepat, dengan jumlah permintaan harian yang longgar.
* **OpenRouter** — model-model gratis yang ditampungnya.
* **DeepL** — jatah karakter bulanan paket gratisnya, untuk terjemahan mesin klasik.

<!-- local-only -->

* **GitHub Copilot** — kalau Anda punya langganan Copilot.

<!-- /local-only -->

Penyedia yang belum Anda beri kunci cukup dilewati. Menambah satu kunci lagi memperluas kumpulan dan memperkecil kemungkinan sebuah proses harus menunggu.

## Menghindari biaya

Freeway menggunakan paket gratis dari penyedia, tetapi kunci yang dipakai menentukan apakah permintaan dikenai biaya. Kunci Gemini dari proyek Google Cloud dengan penagihan aktif, atau kunci Groq dari akun dengan paket berbayar, dikenai biaya untuk permintaan Freeway.

Untuk menggunakan kunci paket gratis dengan Freeway, buka penyedia di **Konfigurasi Global** dan pilih **Tambah instans**. Tambahkan kunci paket gratis ke instans kedua itu, lalu pilih instans tersebut di menu tarik-turun penyedia pada panel **NARN Freeway**. Instans tanpa kunci sendiri juga dapat mewarisi kunci dasar penyedia, yang bisa dikenai biaya.

Jika instans yang dipilih tidak dapat digunakan, misalnya karena dinonaktifkan di proyek atau kuncinya tidak ada atau ditolak, Freeway dapat menggunakan instans lain dari penyedia yang sama dan instans itu bisa dikenai biaya. Panel menampilkan status ruang kerja, tetapi saat beralih ke instans lain, menu dapat tetap menampilkan pilihan seperti biasa tanpa menyebutkan instans yang digunakan. Pengaturan proyek juga dapat mengubah instans yang digunakan, jadi periksa apakah instans pilihan aktif di proyek Anda. Agar Freeway dipastikan tidak menggunakan kunci berbayar untuk penyedia ini, jangan tambahkan kunci berbayar ke penyedia dasar maupun instansnya.

## Memantau kumpulan

Panel **NARN Freeway** di layar konfigurasi menampilkan seluruh kumpulan sekilas: status kunci tiap penyedia, dan untuk tiap model **Status**-nya, **Sisa** kuota, **Reset berikutnya**, serta tiga skor 0–100 — kualitas **Terjemahan**, **Kecepatan**, dan **Keseluruhan** — diikuti **Tingkat lulus** terkini per bahasa. Model yang terlalu lambat untuk pekerjaan batch menampilkan **Terlalu lambat** sebagai ganti skor kecepatan, dan **Belum diukur** berarti NARN belum punya data untuknya.

Dua pengaturan berada di atas daftar penyedia. **Prioritaskan** memilih bagaimana kumpulan menyeimbangkan kualitas dan kecepatan: **Kualitas** mengutamakan kualitas terjemahan dan memakai kecepatan hanya sebagai penentu saat seri, **Seimbang** (bawaan) menghindari model lambat bila ada model lebih cepat yang bagus, dan **Kecepatan** mengutamakan model yang lebih cepat sambil tetap menjaga kualitas terjemahan. **Selalu lanjutkan dengan model berkualitas lebih rendah** mengatur apa yang terjadi saat hanya tersisa model yang lebih lemah — lihat di bawah.

Tiap penyedia juga punya menu tarik-turun di sampingnya yang mengatur cara Freeway memakainya: **Otomatis** membiarkan kumpulan itu memilih seperti biasa, memilih instans bernama akan memprioritaskan akun tersebut, dan **Dinonaktifkan** mengeluarkan penyedia itu sepenuhnya dari kumpulan — tanpa mematikan modulnya di tempat lain mana pun. Menu tarik-turun itu hanya mengarahkan pilihan otomatis kumpulan itu dan merupakan setelan akun Anda sendiri: aturan penyaluran yang menyebut penyedia itu secara langsung tetap memakainya, dan orang lain yang mengerjakan proyek Anda dengan penyalurannya sendiri akan mengikuti setelan Freeway miliknya sendiri. Terjemahan yang sedang berjalan akan berpindah dari penyedia yang baru dinonaktifkan pada batch berikutnya; putaran lain yang sudah dimulai mungkin akan selesai dengan model yang dipakainya sejak awal. Mengembalikan penyedia yang dinonaktifkan ke Otomatis (atau ke instans bernama) akan melanjutkan persis dari titik ia berhenti.

Status sebuah model adalah salah satu dari:

* **Siap** — bisa dipakai sekarang.
* **Mendingin** — sebentar terkena batas laju; ia pulih sendiri.
* **Habis untuk hari ini** — jatah harian sudah terpakai, dan panel menunjukkan kapan ia direset.
* **Modul dinonaktifkan** — kuncinya tersimpan tetapi modulnya dimatikan. Panel menawarkan untuk mengaktifkannya.
* **Dinonaktifkan untuk Freeway** — Anda menonaktifkan penyedia ini untuk kumpulan lewat menu tarik-turunnya; bagian modul yang lain tidak terpengaruh.
* **Tidak ada kunci** — belum ada apa pun di brankas untuk penyedia ini.
* **Kredensial tidak valid** — kuncinya ditolak. Tulis kunci yang berfungsi ke brankas untuk menghapus tandanya.

## Ketika kuota gratis habis

Proses yang menghabiskan kumpulan itu tidak gagal. Ia berpindah ke **Menunggu kuota gratis**, menyimpan pasangan yang belum dikerjakan, dan melanjut sendiri begitu jatah salah satu penyedia direset — Anda bisa meninggalkannya lalu kembali nanti.

Kalau Anda tidak mau menunggu, buka prosesnya di tab [Aktivitas](guide:usage-activity) lalu gunakan **Lanjutkan sekarang dengan…** untuk menyelesaikan sisa pasangan dengan penyedia berbayar, atau **Coba ulang kumpulan gratis** untuk mencoba kumpulan itu lagi seketika.

## Ketika hanya model yang lebih lemah yang tersisa

Sebagian teks membutuhkan model yang lebih kuat daripada yang masih gratis. Ketika model yang tersisa berada di bawah kualitas yang dibutuhkan sebuah proses, proses itu **dijeda** dan kartunya di tab [Aktivitas](guide:usage-activity) menyatakannya, dengan menyebut model terbaik yang tersisa dan, bila bisa diketahui, kira-kira kapan model yang lebih baik kembali tersedia. Anda bisa terus menunggu, **Batalkan proses**, atau memilih **Lanjutkan…** untuk menyelesaikannya dengan model berkualitas lebih rendah; pilihan itu berlaku untuk sisa proses tersebut, dan string yang dihasilkannya diberi tanda agar bisa Anda temukan dan tinjau nanti. Aktifkan **Selalu lanjutkan dengan model berkualitas lebih rendah** di panel Freeway untuk melewati jeda — proses lalu selesai tanpa bertanya, dan string itu tetap diberi tanda.

## Tingkat kualitas, dan menaikkan hanya yang perlu

Model gratis tidak sama baiknya, jadi masing-masing membawa **tingkat kualitas** dari 1 sampai 4 — 4 yang terkuat. Setiap terjemahan mencatat tingkat model yang menghasilkannya, sehingga “terjemahkan semuanya gratis” menjadi langkah pertama yang berguna:

1. Mulai terjemahan Freeway dengan kunci paket gratis yang dipilih.
2. Di tab **Terjemahan**, saring dengan **Di bawah tingkat** untuk melihat apa yang ditangani model yang lebih lemah.
3. Pilih entri-entri itu lalu gunakan **Terjemahkan ulang di bawah tingkat** untuk mengulang hanya bagian itu dengan penyedia yang lebih baik.

Dengan begitu, terjemahan ulang berbayar terbatas pada entri yang membutuhkannya.

## Di mana lagi Freeway bekerja

Freeway bukan hanya untuk terjemahan. Ia juga tersedia sebagai modul untuk **tinjauan AI**, **tinjauan sumber**, serta pembuatan **glosarium** dan **kategori** — pada tiap kasus ia memilih model gratis terbaik untuk tugas itu dan menyembunyikan setelan model dan upaya penalaran, sebab tidak ada yang perlu dipilih. Lihat [Tinjauan AI](guide:usage-ai-review), [Glosarium](guide:usage-glossary), dan [Kategori](guide:usage-category).
