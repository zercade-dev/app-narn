# Tab Kualitas

## Ringkasan

Tab **Kualitas** adalah dasbor yang mengagregasi hasil LQA (Linguistic
Quality Assurance) yang dihasilkan setiap kali entri diterjemahkan.
Dasbor ini menampilkan tingkat lulus keseluruhan Anda dan di mana isu
berkumpul, sehingga Anda bisa menemukan area bermasalah dengan cepat.
Dasbor ini terisi seiring Anda menerjemahkan — jika kosong, jalankan
penerjemahan terlebih dahulu.

## Yang ditampilkannya

* **Tingkat lulus keseluruhan** di seluruh hasil LQA dan entri yang
  dicakupnya.
* **Tingkat lulus per bahasa** — kualitas per bahasa target.
* **Isu per sumber** — jumlah per jenis isu, dikelompokkan menurut label
  asal sumber.
* **Kualitas per modul** — tingkat lulus dan isu dikelompokkan menurut
  modul yang menghasilkan tiap terjemahan.

## Menelusuri lebih dalam

Klik sel mana pun untuk melompat ke entri yang cocok — dasbor menyaring
tabel **Terjemahan** hingga hanya entri yang terdampak, sehingga Anda bisa
memperbaikinya.

## Dari mana pemeriksaannya berasal

Setiap terjemahan melewati gerbang LQA, yang menjalankan pemeriksaan yang
Anda aktifkan di panel *Pemeriksaan LQA* pada tab **Konfigurasi**
(kesetaraan tag, batas panjang, luapan, kepatuhan glosarium, istilah
terlarang, asersi regex, dan lainnya). Pemeriksaan **Memblokir** menggagalkan
gerbang dan bisa memicu satu percobaan ulang otomatis; pemeriksaan
**Peringatan** dilaporkan di sini tanpa memblokir. Sesuaikan pemeriksaan
mana yang berjalan, dan tingkat keparahannya, di Konfigurasi. Jika sebuah
peringatan tidak penting untuk satu terjemahan, buka terjemahan itu di tab
**Terjemahan** dan klik **Abaikan** di samping peringatannya; peringatan itu
lalu tidak lagi dihitung di sini, dan **Jangan abaikan** mengembalikannya.
Ragu apakah sebuah peringatan tepat? Tanyakan kepada AI
dengan **Periksa dengan AI**, lihat [Tinjauan AI](guide:usage-ai-review).
