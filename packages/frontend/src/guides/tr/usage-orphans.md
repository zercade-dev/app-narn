# Yetimler sekmesi

## Genel bakış

**Yetimler** sekmesi, son içe aktarmanızın dışında kalan girdileri incelediğiniz yerdir. Bunlar genellikle bir satırın kaldırıldığı ya da kaynak metninin değiştiği bir yeniden içe aktarmadan sonra ortaya çıkar: değişen metin yeni bir girdi olarak gelir, eskisi de çevirileriyle birlikte burada bekler, böylece emeğiniz kaybolmaz.

Her yetim, büyük olasılıkla dönüştüğü girdiyle eşlenir ve soldaki kuyruk yetimleri neyin değiştiğine göre gruplar:

* **Yalnızca sayılar**: yalnızca sayılar değişmiştir ve satır değişikliği gösterir, örneğin **25 → 30**. Yalnızca noktalama, boşluk ya da büyük/küçük harf farkı olan metinler de burada listelenir.
* **Metin değişti**: ifade değişmiştir. Yetim en çok benzeyen girdiyle eşlenir ve satır ne kadar benzediğini gösterir.
* **Eşleşme yok**: yeterince benzeyen bir girdi yoktur.
* **Henüz eşlenmedi**: yalnızca bazı yetimler eşlenemediğinde görünür; bunun nedeni tek seferde işlenemeyecek kadar çok yetim olması ya da bu veritabanında metin benzerliğinin kullanılamamasıdır. Girdilerini elle seçin ya da diğerlerini bitirdikten sonra geri dönün.

İstemci betiği metni önce Text Mapping ID üzerinden eşlenir ve bu satırlarda **aynı anahtar** rozeti bulunur.

İçe aktarmanın kendisi burada hiçbir şeyi değiştirmez: her eşleme ve önerilen her çeviri, siz kabul edene kadar bekler.

## Yapabilecekleriniz

Eşlemesini görmek için bir yetim seçin: kaynak metindeki değişiklik, başka birini seçmek için **değiştir** bağlantısıyla birlikte dönüştüğü girdi ve her dil için bir satır. Her satır, kabul ettikten sonra dilin sahip olacağı metni, kaynak metindeki değişiklik gibi yetimin çevirisine göre işaretlenmiş olarak gösterir. Dil rozetinin rengi çeviriye ne olacağını söyler; açıklamayı ve varsa nedenini okumak için işaretçiyi rozetin üzerine getirin:

* **sayılar değiştirildi** (yeşil): yeni sayı, mevcut çeviriye o çevirinin zaten kullandığı biçimde yazılır.
* **yapay zekâ gerekli** (mavi): ifade değiştiği ya da basit bir sayı değişimi yanlış olabileceği için çevirinin yapay zekâya ihtiyacı vardır; örneğin sayı yazıyla yazılmışsa ya da yeni sayı farklı bir çoğul biçimi gerektiriyorsa. **Yapay zekâ ile oluştur** bunun için bir taslak hazırlar; taslak yoksa kabul edince eski çeviri olduğu gibi aktarılıp inceleme gerekli olarak işaretlenir. Taslak hazırlanırken satırda bir yükleniyor göstergesi görünür; başarısız olursa bilgi simgesi nedenini söyler.
* **yapay zekâ taslağı** (mavi): yapay zekâ güncellenmiş çevirinin taslağını hazırlamıştır; diğer satırlar gibi eskisine göre işaretlenir. Hangi modülün ve modelin yazdığını görmek için işaretçiyi rozetin üzerine getirin. Kabul edince yapay zekâ çevirisi olarak kaydedilir ve **Kabul edilen yapay zekâ taslaklarını elle incelemeye gönder** kapatılmadıkça **Elle inceleme** sekmesine gönderilir; kaynaktaki değişikliğin gerektirdiğinden çok daha fazlasını yeniden yazan bir taslak uyarı taşır ve bu ayar kapalı olsa bile oraya gider. Kalemle değiştirirseniz bunun yerine elle çeviriniz olarak kaydedilir. İşaretlediğiniz bir satır, rengi ne olursa olsun taslağını gösterir; kalemin yanındaki ok düğmesi taslağı bir kenara koyar ve satırın kendi önerisine döner.
* **olduğu gibi aktarıldı** (gri): çeviri değişmeden taşınır.
* **içe aktarmadan korundu** (çerçeveli): dönüştüğü girdinin zaten kendine ait, farklı bir çevirisi vardır ve o çeviri kalır. Metnin içe aktarmadan geldiğini görmek için işaretçiyi metnin üzerine getirin. Kalemin yanındaki saat düğmesi satırı yetimin çevirisine geçirir; bu çeviri diğer satırlar gibi yeni sayılarla güncellenir ya da yanlış olabileceği durumda bir yapay zekâ taslağına bırakılır.
* **inceleme gerekli** (sarı): bu dil için yapay zekâ çalıştırılamaz (etkin bir yapay zekâ modülü yoktur ya da girdi çeviri gerektirmiyor olarak işaretlenmiştir), bu yüzden yetimin çevirisi olduğu gibi aktarılır ve inceleme için işaretlenir. Yalnızca çoğul biçimi şüpheliyse yeni sayı zaten yazılmıştır, siz yalnızca çevresindeki sözcükleri düzeltirsiniz. Rozetin yanındaki bilgi simgesi, satırın neden kontrol edilmesi gerektiğini söyler.
* **içe aktarmada zaten güncel** (çerçeveli): dönüştüğü girdide güncellenmiş çeviri zaten vardır.
* **düzenlendi**: metni kendiniz değiştirdiniz.

Kabul etmeden önce herhangi bir satırın metnini kalem simgesiyle değiştirebilirsiniz, içe aktarmadan korunan bir çeviriyi bile; `Escape` düzenlemeyi iptal eder ve düzenlemeniz elle yapılmış bir çeviri sayılır. Sayıları değiştirilen ve olduğu gibi aktarılan metin, onu yazanın etiketini korur: elle yapılan çeviri elle yapılmış, yapay zekâ çevirisi yapay zekâ çevirisi, incelenmiş bir çeviri de incelenmiş olarak kalır. **Çeviriler** başlığının yanındaki geçiş düğmesi her değişikliği satır içinde gösterir ya da eski çeviriyi yenisinin üstünde ayrı bir satıra koyar; bu tarayıcı seçiminizi hatırlar. Etkin bir yapay zekâ modülü yoksa çevirilerin üstündeki bir not bunu söyler ve **Genel yapılandırma** sayfasına bağlantı verir.

* **Kabul et** (`Enter`) önerileri uygular ve yetimi kaldırır. Yetimin kategorileri, tonu ve diğer ayrıntıları, dönüştüğü girdide karşılığı olmayan her yere kopyalanır; eski metin o girdinin sürüm geçmişinde kalır ve oradan geri yükleyebilirsiniz.
* **Yapay zekâ ile oluştur** (`R`) satırları bir seçim listesine çevirir; yapay zekâ gerektiren satırlar önceden işaretlidir. Eski çevirisi olan başka bir satırı da, sayıları değiştirilmiş ya da düzenlenmiş olsa bile, yapay zekânın yeniden hazırlaması için işaretleyin; sonra işaretli satırların taslağını hazırlamak için **Oluştur** (`R`) ya da **İptal** (`Escape`) düğmesine basın. O zamana kadar **Kabul et** bekler. Kabul edene kadar hiçbir şey kaydedilmez; yetim ya da taslağın hazırlandığı metinler değişince taslak atılır.
* **Atla** (`S`) yetimi sonraya bırakır. `J` ve `K` ya da ok tuşları kuyrukta gezinir.
* **Yetimi sil** (`Delete`) bir onaydan sonra yetimi ve çevirilerini kalıcı olarak kaldırır.
* **Tüm sayı değişikliklerini kabul et**, Yalnızca sayılar grubunun tamamını tek seferde kabul eder. İpucu, kaç çevirideki sayıların değiştirileceğini, kaç yapay zekâ taslağının kaydedileceğini ve kaç dilin inceleme için olduğu gibi aktarılacağını söyler.
* **Yapay zekâ taslakları oluştur**, yapay zekâ gerektiren ve henüz taslağı olmayan satırlar için tüm yetimlerde ya da yalnızca işaretlenenlerde taslak hazırlar.
* **Eşleşmeyenlerin tümünü sil**, bir onaydan sonra Eşleşme yok grubunu siler. Henüz eşlenmemiş yetimler hiçbir zaman dahil edilmez.
* **Seçilenleri sil** düğmesini kullanmak için yetimleri işaretleyin ya da **Yenile** ile kuyruğu güncelleyin. Üstteki düğmeler yalnızca simge gösterir; adını görmek için işaretçiyi birinin üzerine getirin.
* **Yapay zekâ seçenekleri**, burada başlatılan yapay zekâ taslakları ve yapay zekâ incelemeleri için modülü, modeli ve akıl yürütme çabasını belirler. Düğme kullanılan modülü ve modeli gösterir; seçiminiz proje için saklanır. Bir seçim yapana kadar en ucuz yapay zekâ modülü kullanılır; NARN Freeway, ücretsiz bir model hazır olduğunda sunulur ve seçilirse her çalıştırma için kendisi bir model seçer. Dişli düğmesinde üç ayar vardır: **Sayıları değiştirilen çevirileri yapay zekâyla incele**, her kabul ettiğinizde sayıları değiştirilen çevirileri yapay zekâya inceletir; **Varsayılan olarak yetimin metni geçerli olsun** içe aktarmadan korunan her satırı yetimin çevirisiyle başlatır; **Kabul edilen yapay zekâ taslaklarını elle incelemeye gönder** ise kabul ettiğiniz yapay zekâ taslaklarını **Elle inceleme** sekmesine gönderir. Varsayılan olarak açıktır ve bu tarayıcıda proje başına saklanır.

Yapay zekâ, mevcut çevirinin ifadesini ve tonunu korur ve yalnızca yeni kaynak metnin gerektirdiği yeri değiştirir. Taslaklar arka planda hazırlanır, **Etkinlik** sekmesinde görünür ve hazır olunca kendi satırlarında belirir. Yetimle birlikte kaydedildikleri için sayfa yenilense de kalırlar ve kabul edene kadar dönüştüğü girdiye hiçbir şey yazılmaz. **Taslakları durdur**, açık olan yetimin ve onunla birlikte hazırlanan yetimlerin taslaklarını durdurur (düğme o zaman kaç tane olduğunu gösterir) ve satırlarını eski hâline getirir; taslaklar başarısız olursa bir mesaj nedenini söyler.

## İş akışı

1. Kaynak CSV dosyanızı **Veri** sekmesinden yeniden içe aktarın. İçe aktarma sonucu kaç girdinin yetim kaldığını kısa bir dökümle birlikte söyler ve **Yetimleri incele** bu sekmeyi açar. Bekleyen yetimler olduğu sürece Yetimler sekmesi kenar çubuğunda bunların sayısını gösterir.
2. **Yalnızca sayılar** ile başlayın: bir iki eşlemeyi kontrol edin, ardından **Tüm sayı değişikliklerini kabul et** düğmesini kullanın.
3. **Metin değişti** grubunu gözden geçirin: her yetimin doğru girdiyle eşlendiğini kontrol edin, değilse **değiştir** bağlantısını kullanın, ardından **Yapay zekâ ile oluştur** düğmesine basın, taslakları kontrol edin ve **Kabul et** düğmesine basın.
4. **Eşleşme yok** grubunda, metin başka bir biçimde hâlâ varsa **değiştir** ile bir girdi seçin, kalanları da **Eşleşmeyenlerin tümünü sil** ile kaldırın.
5. Kabul edilen yapay zekâ taslaklarını ve inceleme gerekli olarak işaretlenip aktarılan çevirileri **Elle inceleme** sekmesinde **Yetimlerden** altında kontrol edin.

Kuyruk boş olduğunda, içe aktarılan her girdi geçerli projeyle eşleşir — hiçbir şey yetim değildir.
