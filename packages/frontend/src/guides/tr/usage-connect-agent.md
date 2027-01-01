# Yapay zekâ aracısı bağlama

## Genel bakış

Claude Code veya Codex gibi bir yapay zekâ aracısıyla çalışıyorsanız onu NARN'a bağlayabilirsiniz. Aracınız sizin için metinleri içe aktarır ve çevirir, sözlükçenizle ilgilenir ve projeler oluşturur; siz de yaptığı işi her zamanki gibi incelersiniz.

Aracınız kendi yapay zekâ modeliyle çalışır. [Kasanızdaki](guide:usage-vault) sağlayıcı anahtarları kullanılmaz, bu yüzden kasa kilitli kalabilir.

Çeviriyi kimin yapacağına siz karar verirsiniz. Ya aracınız çevirir ya da siz NARN'da çevirirsiniz ve aracınız yalnızca kaynak metinleri güncel tutar. İki yol da doğrudur; aşağıdaki **Çeviri yapmanın iki yolu** bölümüne bakın.

Aracınız, NARN'ın kendi bilgisayarınızdaki yerel sürümünde çalışır. Projeleriniz web sürümündeyse yerel sürüm onların kopyalarını tutar ve ikisini eşitler; böylece herkes web sürümünde çalışmaya devam edebilir.

## Yapay zekâ aracınızı bağlama

Bunların çoğunu aracınız sizin yerinize yapabilir. Ona şunu söyleyin:

“https://raw.githubusercontent.com/zercade-dev/app-narn/main/AGENT-SETUP.md dosyasını oku ve NARN'ı benim için adım adım kur.”

Aracınız NARN'ı kurar, ona bağlanır ve sizin yapmanız gerekenleri söyler. Kendiniz yapmak isterseniz:

1. NARN'ı, aracınızın çalıştığı bilgisayara kurun. [Docker](guide:usage-docker) kılavuzu bunun nasıl yapıldığını anlatır.
2. NARN'ı açın ve kenar çubuğunda **Yapay zekâ aracısı bağlama** sayfasını seçin.
3. **Yapay zekâ aracınızı ayarlama** bölümünde programınızı seçin ve adımlarını izleyin. Bunun için anahtara gerek yoktur.
4. Aracınızdan NARN projelerinizi göstermesini isteyin.

## Web sürümündeki projeler

1. Web sürümünde **Yapay zekâ aracısı bağlama** sayfasını açın ve **Anahtar oluştur** düğmesine tıklayın.
2. Anahtara bir ad verin; anahtarın neye izin vereceğini, hangi projelerde ve ne kadar süreyle geçerli olacağını seçin.
3. **Anahtar oluştur** düğmesine tıklayın ve bağlantıyı kopyalayın. NARN bağlantıyı yalnızca bu kez gösterir.
4. Bilgisayarınızdaki NARN'da **Yapay zekâ aracısı bağlama** sayfasını açın, bağlantıyı **Web sürümündeki projeler** bölümüne yapıştırın ve **Bağlan** düğmesine tıklayın.

Aracınız artık bu projeleri de bulur ve üzerinde çalışmaya başladığı projenin bir kopyasını kendiliğinden getirir. **Getir** düğmesiyle kopyayı kendiniz de getirebilirsiniz.

Her bilgisayar için ayrı bir anahtar oluşturun; böylece her birini ayrı ayrı silebilirsiniz.

## Anahtarla yapılabilecekler

Anahtar okumaya her zaman izin verir. Gerisine, anahtarı oluştururken siz karar verirsiniz:

* **Metinleri çevirme**: çeviri yazma ve düzeltme.
* **Sözlükçeyi ve çevirmen bağlamını düzenleme**: terim ekleme ve bir metin hakkında bilinmesi gerekenleri not etme.
* **Proje oluşturma ve metin içe aktarma**: bir projenin ayarlarını değiştirme de buna dahildir.
* **Çevirileri onaylama**: bilgisayarınızda incelediğiniz metinler için. NARN'ın araçlarıyla hiçbir yapay zekâ aracısı, bir aracının yazdıklarını onaylayamaz.

Sizinle paylaşılan bir projede anahtar, sizin orada yapabildiklerinizden fazlasına izin vermez.

Bir anahtar, süresi dolduğunda çalışmayı bırakır. **Süreyi uzat** düğmesi ona daha fazla süre verir ve bilgisayarınızda hiçbir şey değişmez. **Sil** düğmesi ise anahtarı hemen geçersiz kılar.

## Eşitleme

* Bilgisayarınızdaki çeviriler birkaç saniye sonra web sürümünde de görünür. NARN, başkalarının orada yaptığı değişiklikleri de getirir.
* Kopyada çevirileri değiştirebilirsiniz. Sözlükçe, çevirmen bağlamı ve ayarlar ise yalnızca web sürümünde değiştirilebilir. Anahtar izin veriyorsa bunu aracınız sizin için yapabilir.
* İnternet bağlantısı olmadan da çalışmaya devam edebilirsiniz. NARN, ilk fırsatta her şeyi gönderir.
* **Eşitlemeyi durdur** düğmesiyle kopyayı silebilir veya bağımsız bir proje olarak tutabilirsiniz.

## Başka biri aynı metni değiştirdiğinde

Siz veya aracınız bilgisayarınızda bir çeviriyi değiştirirken başka biri aynı çeviriyi web sürümünde değiştirebilir. Hiçbir metin kaybolmaz: şimdilik web sürümündeki metin geçerli olur, sizinki de çakışma olarak onun yanında saklanır.

* Projenin üstündeki satır kaç çakışma olduğunu gösterir. Sayıya tıkladığınızda her iki metni, ayrıca web sürümündeki metni kimin ne zaman değiştirdiğini görürsünüz. Ardından hangisinin kalacağını seçin.
* Bunu aracınızla birlikte de yapabilirsiniz. Aracınız size çakışmaları gösterir ve kararınızı uygular.

## Çeviri yapmanın iki yolu

İki yol da doğrudur. Size uygun olanı seçin veya ikisini de kullanın, örneğin farklı diller için.

### Aracınız çevirir

Çevirileri ondan isteyin. Kendi yapay zekâ modelini, not ettiğiniz bağlamı ve sözlükçelerinizi kullanır; siz de sonucu incelersiniz.

### Siz NARN'da çevirirsiniz

Aracınız yalnızca kaynak metinleri güncel tutar. Yeni ve değişen metinlerinizi içe aktarmasını isteyin, sonra bunları kendiniz çevirin:

* **Ayarladığınız bir sağlayıcıyla**: **Çeviriler** sekmesini açın, metinleri seçin ve **Seçilenleri çevir** düğmesine tıklayın. Yeni bir projede çeviriyi, ücretsiz katman anahtarlarınızla NARN Freeway yapar. Başka bir sağlayıcı kullanmak isterseniz açılan pencerede **Değiştir** düğmesine tıklayın. **Gelişmiş** modunda sağlayıcıyı [Yönlendirme](guide:usage-routing) sekmesinde seçersiniz. Aracınız bu sağlayıcıları kullanamaz, bu yüzden çeviriyi siz başlatırsınız.
* **Başkalarıyla birlikte**: web sürümünde [projeyi paylaşın](guide:usage-share-project) ve her kişinin düzenleyebileceği dilleri seçin.
* **Elle**: **Çeviriler** sekmesini açın, bir hücreye tıklayın, metni yazın ve kaydedin.

Bitirdiğinizde aracınıza haber verin. Aracınız çevirileri alır, isterseniz kontrol eder ve oyun için bir dosyaya kaydeder.

Proje web sürümündeyse orada da çeviri yapabilirsiniz. İçe aktarma için aracınızın anahtarının **Proje oluşturma ve metin içe aktarma** iznine sahip olması gerekir.

## Yapay zekâ aracınızdan isteyebilecekleriniz

Kendi sözcüklerinizi kullanın, örneğin:

* “Bana NARN projelerimi ve nelerin henüz çevrilmediğini göster.”
* “Island Quest projemdeki eksik Fransızca çevirileri tamamla.”
* “texts.csv dosyasını Island Quest projesine aktar. Yeni metinleri ben çevireceğim.”
* “Island Quest projesindeki Almanca çevirileri kontrol et ve hataları düzelt.”
* “Karakterlerimin adlarını Island Quest projesinin sözlükçesine ekle.”
* “Island Quest projesinde çakışma var mı? Bana her iki metni de göster.”

Aracınız her metinle birlikte, not ettiğiniz bağlamı ve etkin [sözlükçelerdeki](guide:usage-glossary) eşleşen terimleri alır. Buralara ne kadar çok bilgi girdiyseniz çevirileri o kadar iyi olur.

## Yaptığı işi kontrol etme

* **Etkinlik** sekmesi, her aracının neler yaptığını listeler. **Geri döndür** düğmesi önceki metinleri geri getirir ve aracının verdiği onayları geri alır; birinin sonradan değiştirdiği veya onayladığı metinlere dokunmaz.
* Aracınızın yazdığı her şey, hem bilgisayarınızda hem de web sürümünde **Elle inceleme** sekmesinde sizi bekler. Bu sekmeyi görmüyorsanız önce **Gelişmiş** moduna geçin.
* Web sürümünde zil simgesi, aracınız bir projeyi eşitlediğinde ve biri anahtarınızla bir projenin kopyasını aldığında size haber verir.
* Bir aracı metin içe aktarmadan ya da sözlükçeyi, çevirmen bağlamını veya ayarları değiştirmeden önce NARN bir [yedek](guide:usage-backup) oluşturur. Web sürümündeki bir projenin yedekleri web sürümünde bulunur.

## Yalnızca bilgisayarınızda bulunan bir projeyi paylaşma

Başkaları yalnızca web sürümündeki projeleri açabilir. Bu yüzden projenizi önce oraya aktarmanız gerekir:

1. Bilgisayarınızdaki NARN'da projenin **Yedekleme** sekmesini açın, **Yedek oluştur** düğmesine tıklayın ve yedeği indirin. NARN, [kasanızın](guide:usage-vault) parolasını sorar. Henüz parolanız yoksa bir parola belirleyin.
2. Web sürümünde **Yedekleme** sekmesini açın, **Yedekten geri yükleme** bölümünde dosyayı seçin ve **Geri yükle** düğmesine tıklayın. Bu bölümü görmüyorsanız önce **Gelişmiş** moduna geçin. Projeyi orada [paylaşabilirsiniz](guide:usage-share-project).
3. Bilgisayarınızdaki NARN'da **Getir** düğmesiyle projenin bir kopyasını alın. Bu düğmeyi **Yapay zekâ aracısı bağlama** sayfasında bulursunuz.

Bundan sonra kopyada çalışın. Kopyanın adının yanında küçük bir bulut görünür. Eski projeniz de aynı adla durmaya devam eder. Artık gerek duymuyorsanız onu silin.

## Yapay zekâ aracınızın gördükleri

Aracınız, bilgisayarınızdaki NARN'da bulunan tüm projelerin ve anahtarınızın web sürümünde açabildiği projelerin metinlerini okuyabilir. Okuduklarını, modelini çalıştıran şirkete gönderir. Paylaşılan projelerde başkalarının yazdığı metinler de buna dahildir. Bir metinde çakışma varsa onu web sürümünde kimin, ne zaman değiştirdiğini de öğrenir.
