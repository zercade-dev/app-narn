# Modul Generic AI

## Ringkasan

Modul **Generic AI** terhubung ke API apa pun yang kompatibel dengan OpenAI —
penyedia yang dihosting atau server yang berjalan lokal (mis. Ollama, LM
Studio, vLLM). Kuncinya disimpan dalam brankas kredensial.

**Kunci API bersifat opsional.** Kunci ini hanya berarti untuk endpoint yang memerlukan autentikasi (kebanyakan penyedia cloud berbayar). Server lokal seperti Ollama atau LM Studio tidak memerlukan kunci.

## Menambahkan kunci ke brankas kredensial

Kredensial penyedia disimpan dalam **brankas kredensial** terenkripsi, bukan
dalam konfigurasi biasa. Anda membuka kuncinya sekali per sesi dengan kata
sandi.

1. Buka **Konfigurasi Global** dari bilah sisi.
2. Jika Anda belum menyiapkan brankasnya, buat dulu: pilih kata sandi brankas (yang akan Anda pakai lagi setiap sesi) lalu buka kuncinya.
3. Di bagian **Aktifkan sebuah modul**, pilih **Generic AI**. Jika kunci yang diperlukan belum ada, editor brankas otomatis terbuka pada kunci yang tepat — jika tidak, klik **Kelola** di sebelah brankas Anda. Jika Anda tidak memerlukan kunci, tutup saja.
4. Jika endpoint Anda memerlukan kunci, tambahkan di brankas: pilih **Lanjutan**, klik **Tambahkan kunci** jika belum ada kolom yang terbuka, tempelkan kunci Anda, klik **Tambahkan**, masukkan **kata sandi brankas** Anda, lalu klik **Simpan**.

## Menjalankan lebih dari satu endpoint dengan instans

Generic AI mendukung **instans bernama**, jadi Anda bisa mendaftarkan beberapa endpoint (misalnya satu penyedia cloud dan satu server lokal) berdampingan. Setelah Generic AI disiapkan, pilih lagi di daftar **Aktifkan sebuah modul** pada Konfigurasi Global (bertanda *tambah lagi*), atau klik **Tambah instans** (+) pada kartunya. Di kolom **Kunci**, Anda memilih kunci mana yang dipakai sebuah instans. Jika sebuah endpoint memerlukan kunci yang berbeda dari yang pertama, pilih **Tambahkan kunci baru** di sana. Jika tidak, instans memakai kunci **Default** Anda.

## Memilih endpoint dan model

Atur base URL dan model untuk modul (atau tiap instans) di pengaturan
Konfigurasi Global-nya, lalu pilih model per proyek di tab **Konfigurasi**.
**Aturan penyaluran** di tab Penyaluran menentukan modul atau instans mana
yang menangani tiap bahasa.

## Mendapatkan kredensial

Untuk **server lokal** (Ollama, LM Studio, vLLM), tidak perlu akun atau kunci — cukup base URL-nya (mis. `http://localhost:11434/v1`).

Jika NARN berjalan di **Docker**, `localhost` adalah kontainernya, bukan komputer Anda. Gunakan `http://host.docker.internal:11434/v1` sebagai gantinya dan aktifkan **Allow insecure HTTP**. Lihat [Pemakaian Docker](guide:usage-docker) untuk detailnya, termasuk untuk Linux.

Untuk **penyedia berbayar**, langkahnya bergantung pada penyedianya: buat
akun, dapatkan base URL API dan kuncinya, lalu pastikan endpoint tersebut
memakai format chat-completions OpenAI sebelum memasukkan kuncinya ke
brankas.
