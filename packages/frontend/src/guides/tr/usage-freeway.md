# NARN Freeway

## Genel bakış

**NARN Freeway**, uygulamanın işi otomatik olarak yönlendirdiği, ücretsiz katmandaki yapay zekâ modellerinden oluşan ortak bir havuzdur — kredi kartı gerekmez. Sağlayıcı anahtarlarını yine siz getirirsiniz; Freeway'in eklediği şey muhasebedir. Her sağlayıcıda ne kadar ücretsiz kota kaldığını izler, her yığın için bir model seçer ve bir model hız sınırına takıldığında ya da günlük hakkı bittiğinde bir diğerine geçer.

Yönlendirmeyi Freeway'e çevirdiğinizde bir daha model seçmezsiniz: Freeway işinin model ya da akıl yürütme çabası ayarı yoktur, çünkü seçim her yığın ve her dil için, havuzun o an sunabildikleri arasından yapılır.

## Açmak

Henüz yönlendirme kuralı olmayan yepyeni bir proje, [Yönlendirme](guide:usage-routing) sekmesinde **Her şeyi NARN Freeway'e bırak** düğmesini sunar — tek tıklamayla ücretsiz havuza işaret eden kapsayıcı bir kural oluşur. Bu tıklama olmadan da, hiç kuralı olmayan bir proje siz bir sağlayıcı seçene kadar Freeway üzerinden çevrilir.

Bunun dışında **NARN Freeway**'i başka herhangi bir sağlayıcı gibi seçin: bütün projeyi ona göndermek için Yönlendirme sekmesinin basit seçicisinden, ya da bazı dillerde onu bazılarında ücretli bir sağlayıcıyı kullanmak için **Gelişmiş**'te tek bir kuralın modülü olarak.

Önce iki şey yerinde olmalı: en az bir ücretsiz sağlayıcının [kimlik bilgisi kasası](guide:usage-vault)nda Freeway'in kullanabileceği bir anahtarı olmalı ve kasa açık olmalı — kasa kilitliyken her Freeway sağlayıcısı anahtarsız görünür.

## Hangi sağlayıcıları kullanır

Freeway, hâlihazırda modül olarak yapılandırdığınız sağlayıcıların ücretsiz katmanlarından yararlanır. Bugün kullanmayı bildikleri:

* **Gemini** — en geniş ücretsiz hak ve havuzdaki en güçlü modellerin çoğunun kaynağı.
* **Groq** — hızlı, cömert bir günlük istek sayısıyla.
* **OpenRouter** — barındırdığı ücretsiz modeller.
* **DeepL** — klasik makine çevirisi için ücretsiz planının aylık karakter hakkı.

<!-- local-only -->

* **GitHub Copilot** — Copilot aboneliğiniz varsa.

<!-- /local-only -->

Anahtar vermediğiniz bir sağlayıcı yalnızca atlanır. Bir anahtar daha eklemek havuzu genişletir ve bir çalıştırmanın beklemek zorunda kalma olasılığını düşürür.

## Ücretlerden kaçınmak

Freeway sağlayıcıların ücretsiz katmanlarını kullanır, ancak ödeme yapıp yapmayacağınızı anahtarınız belirler. Faturalandırması açık bir Google Cloud projesinin Gemini anahtarı ücretlendirilir, ücretli plandaki bir hesabın Groq anahtarı da öyle. DeepL'de yalnızca “:fx” ile biten anahtarlar ücretsizdir.

En güvenli yol, yalnızca Freeway'in kullandığı ücretsiz bir anahtardır. Gemini ve Groq için birer tane ekleyebilirsiniz:

1. [Kimlik bilgisi kasasını](guide:usage-vault) açın ve **Basit** görünümünü seçin.
2. **NARN Freeway için anahtar** altında **Ücretsiz anahtar ekle** düğmesine tıklayın.
3. Anahtarı yapıştırın ve **Ekle** düğmesine tıklayın. Ardından **kasa parolanızı** girin ve **Kaydet** düğmesine tıklayın.

Freeway bundan sonra bu sağlayıcı için yalnızca bu anahtarı kullanır. Anahtarın gerçekten ücretsiz olduğundan emin olun: NARN onu her zaman **Ücretsiz katman** olarak işaretler ve bunu denetleyemez.

* **NARN Freeway** panelinde bu sağlayıcı için bir örnek seçtiyseniz Freeway o örneği kullanmayı sürdürür. Anahtarı eklemeden önce orada **Otomatik** seçeneğini seçin. Yeni anahtar kaydedilene kadar Freeway **Default** anahtarınızı kullanabilir. O anahtar ücretliyse önce onu **Ücretli** olarak işaretleyin, yoksa ödeme yaparsınız.
* NARN, Freeway'in anahtarı henüz kullanmadığını söylüyorsa **Yeniden dene** düğmesine tıklayın. İleti artık görünmüyorsa **NARN Freeway** panelinde sağlayıcı için **NARN Freeway** örneğini seçin. Orada yoksa anahtarı yeniden ekleyin. Bu başarılı olana kadar Freeway başka bir anahtarınızı kullanabilir; o anahtar ücretli olduğu hâlde işareti yoksa ödeme yaparsınız.
* Diğer anahtarlarınızı da **Ücretsiz katman** veya **Ücretli** olarak işaretleyin. Freeway ücretli anahtarlara dokunmaz, ancak işareti olmayan bir anahtarı kullanabilir. OpenRouter istisnadır, çünkü Freeway onun yalnızca ücretsiz modellerini kullanır ve bunların hiçbir anahtarla maliyeti olmaz.

**Gelişmiş** modda Freeway için bir örnek de seçebilirsiniz. **Genel yapılandırma** bölümünde sağlayıcının **Örnek ekle** düğmesine tıklayın, **Anahtar** alanında ücretsiz anahtarı seçin ve bu örneği **NARN Freeway** panelinde sağlayıcının açılır menüsünden seçin. Freeway bundan sonra yalnızca bu örneği kullanır. O örneğin anahtarı eksikse veya reddedilirse Freeway sağlayıcıyı atlar ve panel size nedenini söyler.

NARN Freeway'in anahtarını kaldırırsanız sağlayıcı bütün cihazlarınızda **Otomatik** ayarına döner. Freeway bundan sonra **Ücretli** olarak işaretlenmemiş başka bir anahtarınızı, genellikle **Default** anahtarını kullanabilir. O anahtar ücretli olduğu hâlde işareti yoksa ödeme yaparsınız, bu yüzden önce anahtarlarınızı işaretleyin. Freeway sağlayıcıyı hiç kullanmasın istiyorsanız panelde **Devre dışı** seçeneğini seçin.

## Havuzu izlemek

Yapılandırma ekranındaki **NARN Freeway** paneli bütün havuzu tek bakışta gösterir: her sağlayıcının anahtarı ve her modelin **Durum**u, **Kalan** kotası, **Sonraki sıfırlama**sı ve 0–100 arası üç puanı — **Çeviri** kalitesi, **Hız** ve **Genel** — ardından dil bazında son **Geçme oranı**. Toplu iş için fazla yavaş olan bir model, hız puanı yerine **Çok yavaş** gösterir; **Ölçülmedi** ise NARN'ın henüz o model için verisi olmadığı anlamına gelir.

Sağlayıcı listesinin üstünde iki ayar bulunur. **Önceliklendir**, havuzun kalite ile hızı nasıl dengeleyeceğini seçer: **Kalite** çeviri kalitesini öne alır ve hızı yalnızca eşitlik bozmak için kullanır, **Dengeli** (varsayılan) daha hızlı ve iyi bir model varken yavaş modellerden kaçınır, **Hız** ise çeviri kalitesini korumaya devam ederek daha hızlı modelleri öne alır. **Her zaman daha düşük kaliteli modellerle devam et** ise yalnızca daha zayıf modeller kaldığında ne olacağını belirler — aşağıya bakın.

Her sağlayıcının satırı, Freeway'in kullandığı anahtarın adını gösterir ve **Ücretsiz katman** mı **Ücretli** mi olduğunu belirtir. **Default**, başka anahtarı olmayan bütün örneklerin anahtarıdır. Freeway, işareti olmayan anahtarları da kullanır, bu yüzden satır size anahtarın hangi türden olduğunu sorar. **Kasayı aç** sizi o anahtara götürür.

Her sağlayıcının yanında, Freeway'in onu nasıl kullanacağını denetleyen bir açılır menü de vardır. Bir örnek seçerseniz Freeway onu kullanır, başka hiçbirini kullanmaz. **Otomatik** önce sağlayıcının varsayılan örneğini, sonra **Default** anahtarını kullanan örnekleri kullanır; kendi anahtarı olan başka bir örneği asla kullanmaz. Varsayılan örnek için bir anahtar seçtiyseniz ve o anahtar eksikse, siz onu ekleyene kadar Freeway sağlayıcıyı atlar. Yalnızca Freeway için bir anahtar eklediyseniz burada **NARN Freeway** örneği seçilidir. **Devre dışı** ise sağlayıcıyı havuzdan tamamen çıkarır — modülü başka hiçbir yerde kapatmadan. Bu açılır menü yalnızca havuzun otomatik seçimlerini etkiler ve kendi hesabınızın bir ayarıdır: sağlayıcıyı doğrudan adıyla belirten bir yönlendirme kuralı onu kullanmayı sürdürür, projelerinizde kendi yönlendirmeleriyle çalışan başkaları da kendi Freeway ayarlarına uyar. Sürmekte olan bir çeviri veya yapay zekâ incelemesi, yeni devre dışı bırakılan bir sağlayıcıdan bir sonraki yığında ayrılır; zaten başlamış olan diğer çalıştırmalar ise başladıkları modelle tamamlanabilir. Devre dışı bir sağlayıcıyı yeniden Otomatik'e (ya da adlandırılmış bir örneğe) çevirmek, kaldığı yerden devam eder.

**Basit modda** panel yoktur. Orada **Yapılandırma** sekmesindeki **Çeviri sağlayıcısı** kartı, Freeway'in hangi sağlayıcıları kullandığını ve bir anahtarı neden kullanamadığını gösterir.

Bir modelin durumu şunlardan biridir:

* **Hazır** — şimdi kullanılabilir.
* **Soğuyor** — kısa süreliğine hız sınırında; kendiliğinden geri döner.
* **Bugünlük tükendi** — günlük hak harcandı ve panel ne zaman sıfırlanacağını gösterir.
* **Modül devre dışı** — anahtar saklı ama modül kapalı. Panel açmayı önerir.
* **Freeway için devre dışı** — bu sağlayıcıyı açılır menüsünden havuz için devre dışı bıraktınız; modülün geri kalanı etkilenmez.
* **Anahtar yok** — burada Freeway'in kullanabileceği bir anahtar yok.
* **Kimlik bilgileri hatalı** — anahtar reddedildi. Anahtarı değiştirin veya **Yeniden dene** düğmesine tıklayın.
* **Atlandı** — Freeway bu sağlayıcının anahtarını kullanamıyor. Nedeni sağlayıcının satırında yazar.

## Ücretsiz kota bittiğinde

Havuzu tüketen bir çalıştırma başarısız olmaz. **Ücretsiz kota bekleniyor** durumuna geçer, henüz yapmadığı eşleşmeleri saklar ve bir sağlayıcının hakkı sıfırlanır sıfırlanmaz kendiliğinden devam eder — bırakıp sonra dönebilirsiniz.

Beklemek istemiyorsanız çalıştırmayı [Etkinlik](guide:usage-activity) sekmesinde açın ve kalan eşleşmeleri ücretli bir sağlayıcıyla bitirmek için **Şimdi başka modülle sürdür…**'ü, havuzu hemen yeniden denemek için **Ücretsiz havuzu yeniden dene**'yi kullanın.

## Yalnızca daha zayıf modeller kaldığında

Bazı metinler hâlâ ücretsiz olan modellerden daha güçlü bir model ister. Kalan modeller bir çalıştırmanın ihtiyaç duyduğu kalitenin altında kaldığında çalıştırma **duraklar** ve [Etkinlik](guide:usage-activity) sekmesindeki kartı bunu söyler; kalan en iyi modeli ve bilebiliyorsa daha iyilerinin yaklaşık ne zaman boşalacağını belirtir. Beklemeye devam edebilir, **Çalıştırmayı iptal et** diyebilir ya da düşük kaliteli modellerle bitirmek için **Devam et…** seçebilirsiniz; seçim o çalıştırmanın geri kalanı için geçerlidir ve ürettiği dizeler daha sonra bulup gözden geçirebilmeniz için işaretlenir. Duraklamayı atlamak için Freeway panelinde **Her zaman daha düşük kaliteli modellerle devam et** seçeneğini açın — çalıştırmalar o zaman sormadan biter ve bu dizeler yine işaretlenir.

## Kalite kademeleri ve yalnızca gerekeni yükseltmek

Ücretsiz modeller eşit derecede iyi değildir, bu yüzden her biri 1'den 4'e bir **kalite kademesi** taşır; 4 en güçlüsüdür. Her çeviri, onu üreten modelin kademesini kaydeder ve bu, “hepsini ücretsiz çevir”i işe yarar bir ilk geçişe dönüştürür:

1. Ücretsiz katman anahtarlarını seçerek bir Freeway çevirisi başlatın.
2. **Çeviriler** sekmesinde **Kademenin altında** filtresiyle daha zayıf bir modelin neleri üstlendiğini görün.
3. O girdileri seçip **Kademenin altında yeniden çevir** ile yalnızca onları daha iyi bir sağlayıcıyla yineleyin.

Böylece ücretli yeniden çeviriyi yalnızca gereken girdilerle sınırlarsınız.

## Freeway başka nerede çalışır

Freeway yalnızca çeviri için değildir. **Yapay zekâ incelemesi**, **kaynak incelemesi** ve **sözlükçe** ile **kategori üretimi** için de modül olarak kullanılabilir — her durumda iş için en iyi ücretsiz modeli kendi seçer, seçilecek bir şey kalmadığından model ve akıl yürütme çabası ayarlarını gizler. Freeway bunun için gereken anahtarı atlarsa iletişim penceresi size nedenini söyler. Bkz. [Yapay zekâ incelemesi](guide:usage-ai-review), [Sözlükçe](guide:usage-glossary) ve [Kategori](guide:usage-category).
