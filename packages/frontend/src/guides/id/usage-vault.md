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

- **Kata sandi** Anda — tidak pernah disimpan di mana pun, baik di server maupun di perangkat.
- **Kunci kedua** — dibuat di browser Anda saat Anda menyiapkan brankas di sana dan hanya disimpan di browser itu.

Saat Anda membuka kunci, kedua faktor itu dikirim lewat koneksi terenkripsi dan digabungkan di sisi server untuk menurunkan kunci dekripsinya **dalam memori, hanya untuk sesi Anda**. Baik faktor itu maupun kunci turunannya tidak pernah ditulis ke penyimpanan server — yang tersimpan hanya brankas terenkripsinya sendiri. Jadi data server yang tersimpan saja tidak bisa mengungkap kredensial Anda, dan kata sandi yang bocor sendirian pun tidak cukup: membuka kunci juga memerlukan browser yang menyimpan kunci kedua.

Jika NARN menampilkan tombol **Buka halaman brankas** alih-alih permintaan kata sandi, berarti Anda memakai brankas terikat perangkat. Di halaman brankas, Anda menyiapkan brankas dan membuka kuncinya, menambahkan, mengubah, dan menghapus kunci, serta mengubah kata sandi brankas.

## Sederhana dan Lanjutan

Ada dua tampilan untuk kunci Anda. Brankas terbuka dalam mode yang Anda pakai di NARN. Di brankas, Anda bisa beralih antara **Sederhana** dan **Lanjutan** kapan saja.

- **Sederhana** menampilkan satu kunci per penyedia. Untuk Gemini dan Groq, Anda juga bisa menambahkan kunci gratis yang hanya dipakai [NARN Freeway](guide:usage-freeway). Ini cukup untuk kebanyakan orang.
- **Lanjutan** menampilkan semua kunci dari setiap penyedia, dengan nama dan tandanya, serta instans mana yang memakainya. Anda memerlukannya jika ingin memakai beberapa kunci untuk satu penyedia, misalnya satu per akun.

<!-- local-only -->

GitHub Copilot dan Generic AI hanya ditampilkan di **Lanjutan**.

<!-- /local-only -->

Tambahkan, ubah, atau hapus kunci sebanyak yang Anda mau. Lalu masukkan **kata sandi brankas** Anda dan klik **Simpan**. Sebelum itu, tidak ada yang disimpan.

## Kunci yang dipakai sebuah instans

**Default** adalah kunci yang dipakai semua instans dari sebuah penyedia, kecuali jika Anda memilih kunci lain untuknya. Namanya **Default** sampai Anda memberinya nama lain. Jika Anda hanya punya satu kunci untuk sebuah penyedia, Anda tidak perlu memilih apa pun.

Kunci sebuah instans dipilih di **Konfigurasi Global**, di kolom **Kunci**. Kolom ini ada di formulir yang terbuka saat Anda mengeklik **Tambah instans**, dan kemudian di pengaturan instans itu. Jika kuncinya belum ada di brankas Anda, pilih **Tambahkan kunci baru**. Untuk ini, brankas harus terbuka.

Jika Anda menghapus kunci yang dipakai sebuah instans, instans itu tidak punya kunci sampai Anda menambahkan kuncinya lagi atau memilih kunci lain. Instans itu tidak pernah beralih ke **Default** dengan sendirinya.

Instans dari versi sebelumnya tetap memakai kunci yang dimilikinya. Jika sebuah instans punya kunci sendiri, pilih kunci itu sekali di kolom **Kunci**, meskipun sudah terpilih. Sejak saat itu, instans hanya memakai kunci tersebut. Tanpa ini, instans bisa memakai **Default** di tempat yang tidak menyimpan kuncinya sendiri, misalnya di perangkat lain. Jika **Default** berbayar, Anda membayar untuk itu.

## Nama dan tanda

Anda bisa memberi nama pada setiap kunci, misalnya untuk membedakan dua kunci dari penyedia yang sama. Tandanya menunjukkan apakah kunci itu **Paket gratis** atau **Berbayar**. Anda memilihnya saat menambahkan kunci. Jika sebuah penyedia tidak punya paket gratis, **Berbayar** sudah terpilih. Nama dan tandanya bisa Anda ubah nanti tanpa memasukkan kunci lagi. Kunci DeepL tidak memerlukan tanda: kunci yang gratis berakhiran “:fx”, dan itulah yang menjadi patokan NARN.

[NARN Freeway](guide:usage-freeway) tidak menyentuh kunci yang ditandai **Berbayar**. OpenRouter adalah pengecualian, karena Freeway hanya memakai model gratisnya, yang tidak dikenai biaya dengan kunci apa pun. Tanda itu hanya menghentikan Freeway: jika Anda memilih penyedianya langsung, kuncinya dipakai, dan jika kunci itu berbayar, Anda membayar.

Kunci dari versi sebelumnya mungkin tidak bertanda. Freeway bisa memakainya juga, dan jika kunci seperti itu berbayar, Anda membayar. Jadi, beri tanda pada setiap kunci.

## Beberapa perangkat (cloud)

Pada versi cloud, setiap browser dan setiap perangkat punya brankasnya sendiri, dengan kata sandinya sendiri. Sebuah kunci hanya disimpan di perangkat tempat Anda menambahkannya. Di perangkat baru, Anda mulai dengan brankas kosong dan menambahkan kunci Anda lagi di sana. Instans Anda dan pilihan Anda untuk NARN Freeway sama di semua perangkat.

Jadi, kunci sebuah instans bisa ada di satu perangkat, tetapi tidak di perangkat lain. Di kolom **Kunci**, Anda lalu melihat **Tidak ada di perangkat ini** atau **Belum ditambahkan**. Di **Lanjutan**, halaman brankas menyebutkan instans yang kuncinya sendiri tidak ada. Klik **Tambahkan kunci** dan masukkan kuncinya di sana.

Jika Anda menghapus kunci milik sebuah instans di satu perangkat, instans itu juga tidak punya kunci di perangkat Anda yang lain, kecuali jika kuncinya disimpan di sana. Instans itu tidak lagi memakai **Default** di sana, meskipun sebelumnya memakainya.

Jika kunci NARN Freeway tidak ada, Freeway melewati penyedia itu di perangkat ini. Halaman brankas memberi tahu Anda dan menampilkan **Tambahkan kunci gratis**. Pada **Otomatis**, Freeway juga melewati penyedia itu jika Anda memilih kunci untuk instans bawaan dan kunci itu tidak ada di perangkat ini.

Jika Anda lupa kata sandi sebuah perangkat, atau browsernya kehilangan kunci kedua, Anda bisa memulai dari awal di perangkat itu:

- Semua kunci yang disimpan untuk perangkat itu dihapus, dan Anda memilih kata sandi brankas baru.
- Perangkat Anda yang lain tetap menyimpan kunci dan kata sandinya.
- Proyek dan instans Anda tetap ada.
- Instans dari versi sebelumnya yang punya kunci sendiri mungkin memakai **Default** setelah itu. Periksa kolom **Kunci**-nya sebelum menerjemahkan. Jika **Default** berbayar, Anda membayar untuk itu.

Tombol **Hapus semua kunci** di halaman brankas berbeda: tombol itu menghapus kunci Anda untuk semua perangkat Anda.

## Yang perlu diketahui

- Tidak ada yang bisa memulihkan kata sandi brankas yang hilang. Anda harus menyiapkan brankasnya lagi dan menambahkan kunci Anda lagi. Pada versi cloud, ini hanya berlaku untuk perangkat yang kata sandinya hilang.
- Apa pun yang dicatat aplikasi melewati penyamaran, jadi nilai kredensial tidak pernah muncul di log.
