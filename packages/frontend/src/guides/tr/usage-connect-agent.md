# Yapay zekâ aracısı bağlama

## Genel bakış

Claude Code veya Codex gibi bir yapay zekâ aracısıyla çalışıyorsanız onu NARN'a bağlayabilirsiniz. Aracınız sizin için metinleri çevirir, sözlükçenizle ilgilenir ve projeler oluşturur; siz de yaptığı işi her zamanki gibi burada incelersiniz.

Aracınız kendi yapay zekâ modeliyle çalışır. [Kasanızdaki](guide:usage-vault) sağlayıcı anahtarları kullanılmaz, bu yüzden kasa kilitli kalabilir.

## Yapay zekâ aracınızı bağlama

1. Kenar çubuğunda **Yapay zekâ aracısı bağlama** sayfasını açın ve **Anahtar oluştur** düğmesine tıklayın.
2. Anahtara bir ad verin; aracının neler yapabileceğini, hangi projelerde çalışabileceğini ve anahtarın ne kadar süre geçerli olacağını seçin.
3. **Anahtar oluştur** düğmesine tıklayın. NARN, anahtarı yalnızca bu kez gösterir.
4. Programınızı seçin ve adımlarını izleyin. Anahtarınız bu adımlarda zaten yazılıdır.
5. Aracınızdan NARN projelerinizi göstermesini isteyin. İlk istek ulaşır ulaşmaz pencerede **Bağlandı** yazar.

Her program için ayrı bir anahtar oluşturun; böylece her birini ayrı ayrı silebilirsiniz.

## Yapay zekâ aracınızdan isteyebilecekleriniz

Kendi sözcüklerinizi kullanın, örneğin:

* “Bana NARN projelerimi ve nelerin henüz çevrilmediğini göster.”
* “Island Quest projemdeki eksik Fransızca çevirileri tamamla.”
* “Island Quest projesindeki Almanca çevirileri kontrol et ve hataları düzelt.”
* “Karakterlerimin adlarını Island Quest projesinin sözlükçesine ekle.”

Aracınız her metinle birlikte, not ettiğiniz bağlamı ve etkin [sözlükçelerdeki](guide:usage-glossary) eşleşen terimleri alır. Buralara ne kadar çok bilgi girdiyseniz çevirileri o kadar iyi olur.

## Yapay zekâ aracısının yapabilecekleri

Aracınız her zaman okuyabilir. Gerisine, anahtarı oluştururken siz karar verirsiniz:

* **Metinleri çevirme** — çeviri yazma ve düzeltme.
* **Sözlükçeyi ve çevirmen bağlamını düzenleme** — terim ekleme ve bir metin hakkında bilinmesi gerekenleri not etme.
* **Proje oluşturma ve metin içe aktarma** — bir projenin ayarlarını değiştirme de buna dahildir.
* **Çevirileri onaylama** — başkalarının çevirilerini incelendi olarak işaretleme. Bir aracının yazdığı metinler her zaman bir insanın incelemesini bekler.

Sizinle paylaşılan bir projede aracınız, sizin yapabildiğinizden fazlasını yapamaz.

## Yaptığı işi kontrol etme

* **Etkinlik** sekmesi, her aracının neler kaydettiğini anahtarının adıyla birlikte listeler. **Geri döndür** düğmesi önceki metinleri geri getirir; birinin sonradan değiştirdiği veya onayladığı metinlere dokunmaz.
* Aracınızın yazdığı her şey **Elle inceleme** sekmesinde sizi bekler.
* [Yedekleme](guide:usage-backup) sekmesinde, aracınız metin içe aktarmadan ya da sözlükçeyi, çevirmen bağlamını veya ayarları değiştirmeden önce alınmış bir proje kopyası bulunur.

## Anahtarın süresini uzatma ve anahtarı silme

Bir anahtar, süresi dolduğunda çalışmayı bırakır. **Süreyi uzat** düğmesi ona daha fazla süre verir ve aracınız aynı anahtarla çalışmaya devam eder. **Sil** düğmesi ise onu hemen durdurur.

## Yapay zekâ aracınızın gördükleri

Aracınız, anahtarının eriştiği tüm projelerin metinlerini okur ve bunları, modelini çalıştıran şirkete gönderir. Paylaşılan projelerde başkalarının yazdığı metinler de buna dahildir.

<!-- local-only -->

## Kendi bilgisayarınızda

Yerel sürüme yalnızca aynı bilgisayardaki programlar ulaşabilir, bu yüzden aracınızın da orada çalışması gerekir. Anahtar burada hiçbir şeyi korumaz, çünkü bu bilgisayardaki her program NARN'ı anahtar olmadan da kullanabilir.

<!-- /local-only -->
