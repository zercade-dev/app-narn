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
* **yapay zekâ geçişi** (mavi): kabul ettiğinizde çeviriyi yapay zekâ günceller. Bu, ifade değiştiğinde ve basit bir sayı değişiminin yanlış olabileceği durumlarda olur; örneğin sayı yazıyla yazılmışsa ya da yeni sayı farklı bir çoğul biçimi gerektiriyorsa.
* **olduğu gibi aktarıldı** (gri): çeviri değişmeden taşınır.
* **içe aktarmadan korundu** (çerçeveli): dönüştüğü girdinin zaten kendine ait, farklı bir çevirisi vardır ve o çeviri kalır. Metnin içe aktarmadan geldiğini görmek için işaretçiyi metnin üzerine getirin. Kalemin yanındaki saat düğmesi satırı yetimin çevirisine geçirir; bu çeviri diğer satırlar gibi yeni sayılarla güncellenir ya da yanlış olabileceği durumda yapay zekâya gönderilir.
* **inceleme gerekli** (sarı): bu dil için yapay zekâ çalıştırılamaz (etkin bir yapay zekâ modülü yoktur ya da girdi çeviri gerektirmiyor olarak işaretlenmiştir), bu yüzden yetimin çevirisi olduğu gibi aktarılır ve inceleme için işaretlenir. Yalnızca çoğul biçimi şüpheliyse yeni sayı zaten yazılmıştır, siz yalnızca çevresindeki sözcükleri düzeltirsiniz. Rozetin yanındaki bilgi simgesi, satırın neden kontrol edilmesi gerektiğini söyler.
* **içe aktarmada zaten güncel** (çerçeveli): dönüştüğü girdide güncellenmiş çeviri zaten vardır.
* **düzenlendi**: metni kendiniz değiştirdiniz.

Kabul etmeden önce herhangi bir satırın metnini kalem simgesiyle değiştirebilirsiniz, içe aktarmadan korunan bir çeviriyi bile; `Escape` düzenlemeyi iptal eder ve düzenlemeniz elle yapılmış bir çeviri sayılır. Sayıları değiştirilen ve olduğu gibi aktarılan metin, onu yazanın etiketini korur: elle yapılan çeviri elle yapılmış, yapay zekâ çevirisi yapay zekâ çevirisi, incelenmiş bir çeviri de incelenmiş olarak kalır. **Çeviriler** başlığının yanındaki geçiş düğmesi her değişikliği satır içinde gösterir ya da eski çeviriyi yenisinin üstünde ayrı bir satıra koyar; bu tarayıcı seçiminizi hatırlar. Etkin bir yapay zekâ modülü yoksa çevirilerin üstündeki bir not bunu söyler ve **Genel yapılandırma** sayfasına bağlantı verir.

* **Kabul et** (`Enter`) önerileri uygular ve yetimi kaldırır. Yetimin kategorileri, tonu ve diğer ayrıntıları, dönüştüğü girdide karşılığı olmayan her yere kopyalanır; eski metin o girdinin sürüm geçmişinde kalır ve oradan geri yükleyebilirsiniz.
* **Tümünü yapay zekâ ile yeniden çevir** (`R`) bunun yerine her dili yapay zekâya gönderir.
* **Atla** (`S`) yetimi sonraya bırakır. `J` ve `K` ya da ok tuşları kuyrukta gezinir.
* **Yetimi sil** (`Delete`) bir onaydan sonra yetimi ve çevirilerini kalıcı olarak kaldırır.
* **Tüm sayı değişikliklerini kabul et**, Yalnızca sayılar grubunun tamamını tek seferde kabul eder. İpucu, kaç çevirideki sayıların değiştirileceğini ve kaçının yapay zekâya gideceğini söyler.
* **Eşleşmeyenlerin tümünü sil**, bir onaydan sonra Eşleşme yok grubunu siler. Henüz eşlenmemiş yetimler hiçbir zaman dahil edilmez.
* **Seçilenleri sil** düğmesini kullanmak için yetimleri işaretleyin ya da **Yenile** ile kuyruğu güncelleyin. Üstteki düğmeler yalnızca simge gösterir; adını görmek için işaretçiyi birinin üzerine getirin.
* **Yapay zekâ seçenekleri**, burada başlatılan her yapay zekâ geçişi için modülü, modeli ve akıl yürütme çabasını belirler. Dişli düğmesinde iki ayar vardır: **Sayıları değiştirilen çevirileri yapay zekâyla incele**, her kabul ettiğinizde sayıları değiştirilen çevirileri yapay zekâya inceletir; **Varsayılan olarak yetimin metni geçerli olsun** ise içe aktarmadan korunan her satırı yetimin çevirisiyle başlatır.

Yapay zekâ, mevcut çevirinin ifadesini ve tonunu korur ve yalnızca yeni kaynak metnin gerektirdiği yeri değiştirir. Arka planda çalışır ve **Etkinlik** sekmesinde görünür. Sonuçları inceleme için işaretlenir; gerekenden çok daha fazlasını yeniden yazan bir sonuç ayrıca bir uyarı taşır.

## İş akışı

1. Kaynak CSV dosyanızı **Veri** sekmesinden yeniden içe aktarın. İçe aktarma sonucu kaç girdinin yetim kaldığını kısa bir dökümle birlikte söyler ve **Yetimleri incele** bu sekmeyi açar. Bekleyen yetimler olduğu sürece Yetimler sekmesi kenar çubuğunda bunların sayısını gösterir.
2. **Yalnızca sayılar** ile başlayın: bir iki eşlemeyi kontrol edin, ardından **Tüm sayı değişikliklerini kabul et** düğmesini kullanın.
3. **Metin değişti** grubunu gözden geçirin: her yetimin doğru girdiyle eşlendiğini kontrol edin, değilse **değiştir** bağlantısını kullanın, ardından **Kabul et** düğmesine basın.
4. **Eşleşme yok** grubunda, metin başka bir biçimde hâlâ varsa **değiştir** ile bir girdi seçin, kalanları da **Eşleşmeyenlerin tümünü sil** ile kaldırın.
5. Yapay zekâ geçişi bittiğinde, neyi değiştirdiğini kontrol etmek için **Çeviriler** sekmesini **İnceleme gerekli** ile filtreleyin.

Kuyruk boş olduğunda, içe aktarılan her girdi geçerli projeyle eşleşir — hiçbir şey yetim değildir.
