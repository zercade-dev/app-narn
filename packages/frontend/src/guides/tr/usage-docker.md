# Docker

## Genel bakış

Uygulama, bir Docker imajı ve **iki hizmeti** ayağa kaldıran bir `docker-compose.yml` dosyası olarak dağıtılır: `app` (hem API'yi hem de derlenmiş arayüzü tek bir bağlantı noktasından sunar) ve **zorunlu** bir `postgres` veritabanı. Depolama her yerde Postgres kullanır, bu yüzden sunucu onsuz açılmaz. Varsayılan olarak `docker compose up`, GHCR'den yayımlanan `:main` imajını (`ghcr.io/zercade-dev/narn:main`) çeker ve onun yanında resmî bir Postgres 17 başlatır.

Claude Code veya Codex gibi bir yapay zekâ aracısı kullanıyor musunuz? NARN'ı sizin için o kurabilir. Ona ne söyleyeceğinizi [Yapay zekâ aracısı bağlama](guide:usage-connect-agent) kılavuzu anlatır.

## Ön koşullar

* **Docker** ve **Docker Compose** kurulu olmalıdır.
* Uygulama imajı yalnızca **amd64** için derlenmiştir. Apple Silicon'da yine de çalışır — Docker onu emülasyon yoluyla yürütür.
* İmaj herkese açıktır, bu yüzden oturum açmanız gerekmez. İndirme “denied” hatasıyla reddedilirse eski bir oturum engel oluyordur: `docker logout ghcr.io` çalıştırıp yeniden deneyin.

## Çalıştırma

`docker-compose.yml` dosyasını içeren klasörden — o tek dosyanın [indirilmiş bir kopyası](https://github.com/zercade-dev/app-narn/blob/main/docker-compose.yml) yeterlidir, ya da NARN kaynağının en üst düzeyi:

```
docker compose up
```

Compose önce Postgres'i başlatır, sağlık kontrolünü bekler, ardından uygulamayı başlatır. Uygulama sağlıklı hâle geldiğinde `http://localhost:3001` adresinden açın.

Yığın, verilerinizin yeniden başlatmalarda kalıcı olması için iki adlandırılmış birim kullanır:

* **`translator-db`** — **projelerinizin** ve **çeviri belleğinizin** yaşadığı Postgres veri dizini.
* **`translator-data`** — yerel kasa dosyası artı proje başına yedekler ve otomatik anlık görüntüler.

Postgres hiçbir ana makine bağlantı noktası yayımlamaz ve dahili bir Docker ağında bulunur, bu yüzden yalnızca uygulama kapsayıcısı tarafından erişilebilir.

## Güncelleme

Aynı klasörden:

```
docker compose pull
docker compose up
```

İlk komut en yeni sürümü indirir, ikincisi onu başlatır. Projeleriniz olduğu gibi kalır.

## Ana makine bağlantı noktasını değiştirme

Kapsayıcı, Docker içinde her zaman **3001** bağlantı noktasını dinler. Compose dosyası bunu makinenizde aynı bağlantı noktasına eşler:

```
ports:
  - "127.0.0.1:3001:3001"
```

3001 bağlantı noktası zaten kullanımdaysa eşlemenin **sol (ana makine) tarafını** — ikinci iki noktadan önceki kısmı — değiştirin. Örneğin, 8000 bağlantı noktasından sunmak için:

```
ports:
  - "127.0.0.1:8000:3001"
```

Ardından uygulamaya `http://localhost:8000` adresinden erişilebilir.

`HOST` veya `PORT` ortam değişkenlerini **değiştirmeyin** — bunlar kapsayıcı içi değişkenlerdir (sunucu, Docker'ın ona yönlendirme yapabilmesi için kapsayıcı içinde `0.0.0.0:3001` adresine bağlanır). Yalnızca `ports` eşlemesinin ana makine tarafı, makinenizdeki adresi denetler.

`127.0.0.1:` öneki, uygulamayı loopback'e bağlı tutarak tek kullanıcılı, yalnızca yerel duruşu korur. Uygulamayı dışa açmak için kasıtlı bir nedeniniz olmadıkça bunu olduğu gibi bırakın.

## Bilgisayarınızdaki bir yapay zekâ modelini kullanma

Docker içinde `localhost` bilgisayarınız değil, kapsayıcının kendisidir. Bilgisayarınızda çalışan bir modeli (örneğin Ollama ile) kullanmak için **Generic AI** modülünün iki ayarını değiştirin:

* **Base URL** alanına `http://host.docker.internal:11434/v1` yazın (LM Studio normalde 11434 yerine 1234 numaralı bağlantı noktasını kullanır).
* **Allow insecure HTTP** ayarını açın.

**Linux** için iki şey daha gerekir:

* `docker-compose.yml` dosyanızda, `app` hizmetinde `networks` ile `environment` arasında şu iki satır bulunmalıdır. Kopyanız daha eskiyse bu satırları ekleyin ve `docker compose up -d` komutunu çalıştırın:

```
    extra_hosts:
      - 'host.docker.internal:host-gateway'
```

* Yapay zekâ sunucunuz yalnızca `localhost` üzerinden değil, Docker'dan gelen bağlantıları da kabul etmelidir. Ollama için sistem hizmetinde `OLLAMA_HOST=0.0.0.0` ayarını yapın ve hizmeti yeniden başlatın ([Ollama nasıl yapılacağını açıklıyor](https://docs.ollama.com/faq)). LM Studio için **Serve on Local Network** ayarını açın.

Bilgisayarınızda bir güvenlik duvarı çalışıyorsa Docker'dan yapay zekâ sunucusunun bağlantı noktasına gelen bağlantılara izin vermelidir. Güvenlik duvarı yoksa ağınızdaki diğer cihazlar da yapay zekâ sunucusuna erişebilir.
