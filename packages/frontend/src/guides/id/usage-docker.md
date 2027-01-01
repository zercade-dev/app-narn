# Pemakaian Docker

## Ringkasan

Aplikasi ini dikirim sebagai image Docker ditambah `docker-compose.yml` yang menjalankan **dua layanan**: `app` (yang melayani API dan UI yang sudah dibangun pada satu port yang sama) dan database `postgres` yang **diwajibkan**. Penyimpanan bersifat Postgres-di-mana-mana, sehingga server tidak akan bisa dijalankan tanpanya. Secara bawaan `docker compose up` menarik image `:main` yang dipublikasikan (`ghcr.io/zercade-dev/narn:main`) dari GHCR dan menjalankan Postgres 17 resmi bersamanya.

Anda memakai agen AI, seperti Claude Code atau Codex? Agen itu bisa memasang NARN untuk Anda. Panduan [Menghubungkan Agen](guide:usage-connect-agent) menjelaskan apa yang harus Anda katakan kepadanya.

## Prasyarat

* **Docker** dan **Docker Compose** terpasang.
* Image aplikasi ini dibangun khusus untuk **amd64**. Di Apple Silicon tetap bisa berjalan — Docker menjalankannya melalui emulasi.
* Image ini bersifat publik, jadi Anda tidak perlu login. Jika unduhan ditolak dengan pesan “denied”, penyebabnya adalah login lama: jalankan `docker logout ghcr.io`, lalu coba lagi.

## Menjalankan

Dari folder yang berisi `docker-compose.yml` — [salinan hasil unduhan](https://github.com/zercade-dev/app-narn/blob/main/docker-compose.yml) dari satu file itu saja sudah cukup, atau tingkat teratas sumber NARN:

```
docker compose up
```

Compose menjalankan Postgres lebih dulu, menunggu pemeriksaan kesehatannya, lalu menjalankan aplikasinya. Setelah aplikasi sehat, buka di `http://localhost:3001`.

Stack ini memakai dua volume bernama sehingga data Anda tetap ada setelah dimulai ulang:

* **`translator-db`** — direktori data Postgres, tempat **proyek** dan **memori terjemahan** Anda berada.
* **`translator-data`** — file brankas lokal ditambah cadangan dan snapshot otomatis per proyek.

Postgres tidak mempublikasikan port host apa pun dan berada di jaringan Docker internal, sehingga hanya bisa dijangkau oleh kontainer aplikasi.

## Memperbarui

Dari folder yang sama:

```
docker compose pull
docker compose up
```

Perintah pertama mengunduh versi terbaru, perintah kedua menjalankannya. Proyek Anda tetap ada.

## Mengubah port host

Kontainernya selalu mendengarkan pada port **3001** di dalam Docker. File compose memetakannya ke port yang sama di komputer Anda:

```
ports:
  - "127.0.0.1:3001:3001"
```

Jika port 3001 sudah dipakai, ubah **sisi kiri (host)** pemetaannya — bagian sebelum titik dua kedua. Misalnya, untuk melayani pada port 8000:

```
ports:
  - "127.0.0.1:8000:3001"
```

Aplikasinya kemudian bisa dijangkau di `http://localhost:8000`.

**Jangan** ubah variabel lingkungan `HOST` atau `PORT` — keduanya bersifat internal-kontainer (servernya terikat ke `0.0.0.0:3001` di dalam kontainer agar Docker bisa meneruskannya). Hanya sisi host dari pemetaan `ports` yang mengatur alamat di komputer Anda.

Awalan `127.0.0.1:` menjaga aplikasi tetap terikat ke loopback, mempertahankan sifat lokal-saja dan satu-pengguna. Biarkan tetap seperti itu kecuali Anda punya alasan yang disengaja untuk mengekspos aplikasinya.

## Memakai model AI di komputer Anda

Di dalam Docker, `localhost` adalah kontainernya, bukan komputer Anda. Untuk memakai model yang berjalan di komputer Anda (misalnya dengan Ollama), ubah dua pengaturan modul **Generic AI**:

* Isi **Base URL** dengan `http://host.docker.internal:11434/v1` (LM Studio biasanya memakai port 1234, bukan 11434).
* Aktifkan **Allow insecure HTTP**.

Di **Linux**, ada dua hal lagi yang diperlukan:

* `docker-compose.yml` Anda memuat dua baris ini di layanan `app`, di antara `networks` dan `environment`. Jika salinan Anda lebih lama, tambahkan kedua baris itu lalu jalankan `docker compose up -d`:

```
    extra_hosts:
      - 'host.docker.internal:host-gateway'
```

* Server AI Anda menerima koneksi dari Docker, tidak hanya dari `localhost`. Untuk Ollama, atur `OLLAMA_HOST=0.0.0.0` di layanan sistemnya, lalu mulai ulang layanan itu ([Ollama menjelaskan caranya](https://docs.ollama.com/faq)). Untuk LM Studio, aktifkan **Serve on Local Network**.

Jika ada firewall yang berjalan di komputer Anda, firewall itu harus mengizinkan koneksi dari Docker ke port server AI. Tanpa firewall, perangkat lain di jaringan Anda juga bisa mengakses server AI.
