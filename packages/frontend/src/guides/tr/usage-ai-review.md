# Yapay zekâ incelemesi

## Genel bakış

Otomatik LQA denetimlerinin ötesinde, uygulama içeriğinizi incelemek için bir yapay zekâ modeli kullanabilir. İki yapay zekâ incelemesi sekmesi ve bir de elle inceleme kuyruğu vardır. Her türlü yapay zekâ incelemesi, kilidi açık bir kimlik bilgisi kasası ve inceleme yapabilen bir yapay zekâ sağlayıcısı gerektirir (DeepL yapamaz). Sağlayıcı, **Basit modda** siz onu kurduğunuzda, **Gelişmiş modda** ise **Genel yapılandırmada** etkinleştirilir.

## Çeviri yapay zekâ incelemesi

**Çeviri yapay zekâ incelemesi** sekmesinde bir yapay zekâ değerlendiricisi, tamamlanmış çevirileri **doğruluk, akıcılık, terminoloji ve ton** açısından puanlar.

* En son tamamlanan çeviri çalıştırmasını değerlendirmek için **Son çalıştırmayı incele** düğmesine tıklayın (ya da **Etkinlik** sekmesinde belirli bir çalıştırmadan bir inceleme başlatın).
* İşaretlenen sonuçlar arasında adım adım ilerleyin; her verdikt kaynağı, çeviriyi, bir **puanı** ve çoğunlukla bir **öneriyi** gösterir.
* Çeviriyi değiştirmek için **Öneriyi uygula** düğmesine tıklayın, ya da hepsini tek seferde uygulamak için **Tüm önerileri uygula** seçeneğine tıklayın. Bir öneri etiketleri, yer tutucuları veya satır sonlarını düşürecekse bir uyarı görünür.

## Uyarıları yapay zekâ ile denetleme

Doğru bir çeviri de uyarı alabilir, örneğin bir sayıyı yazıyla yazdığında. Bir çevirinin uyarılarının altındaki **Yapay zekâ ile denetle** düğmesiyle bir yapay zekâ, uyarıların doğru olup olmadığını söyler.

* **Yalnızca bu metin** tek bir metni denetler. **Çevirinin tamamı** her çeviriyi inceler ve bütün uyarılarını da denetler.
* Modülü seçin, kendi yapay zekâ sağlayıcınızı kullanıyorsanız modeli de seçin. Ardından **Denetle** düğmesine tıklayın. Bundan önce hiçbir şey gönderilmez. Kendi yapay zekâ sağlayıcınız veya NARN Freeway kullanılır ve denetim, her yapay zekâ incelemesi gibi onun sınırlarına sayılır.
* Yanıt, **Çeviri yapay zekâ incelemesi** sekmesinde gerekçesiyle birlikte görünür: **Yanlış alarm** veya **Doğru uyarı**. Yapay zekâ bir hata bulursa düzeltme önerir. Hata olmasa bile uyarı vermeyen bir sürüm sunabilir.
* Yapay zekâ yalnızca görüşünü bildirir. Hiçbir uyarıyı kendiliğinden yok saymaz, hiçbir metni kendiliğinden değiştirmez; bunu siz **Yok say** veya **Öneriyi uygula** ile yaparsınız.
* Bir yanıt yalnızca yapay zekânın gördüğü metin için geçerlidir. Metni değiştirirseniz eski yanıtı yine okuyabilirsiniz.

Düğmeyi yalnızca proje sahibi görür, telefonda ise görünmez. Çeviriyi engelleyen hatalarda ve Pseudo Test için bulunmaz. Metinde kaydedilmemiş değişiklikler varsa önce kaydedin.

## Kaynak yapay zekâ incelemesi

**Kaynak yapay zekâ incelemesi** sekmesi **kaynak metnin kendisini** denetler — yalnızca rapor amaçlıdır ve çevirileri asla değiştirmez.

1. Çalıştırılacak denetimleri seçin: **yazım hatası**, **dil bilgisi**, **terminoloji**, **anlaşılırlık** ve **sakıncalı** içerik.
2. **Modülü** ve **modeli** seçin, isteğe bağlı olarak bulgular için **yanıt dilini** de seçin.
3. **İncelemeyi başlat** düğmesine tıklayın. Arka planda çalışır — ilerlemeyi **Etkinlik** sekmesinden izleyin.
4. Her bulguyu inceleyip **Onayla** veya **Yok say** düğmesine tıklayın; önerilen bir kaynak yeniden yazımı kopyalanabilir.

## Elle inceleme

**Elle inceleme** sekmesi, insan gözüyle yapılan bir inceleme kuyruğudur. **İnceleme gerekli** (veya **Ayrılanlar**) olarak işaretlenen çeviriler burada görünür; burada **Onayla**, **Düzenle**, **Ayır**, **Yeniden çevir** düğmelerini kullanabilir ya da referans olarak kaynağa bir **geri çeviri** isteyebilirsiniz. Klavye kısayolları işi hızlandırır: gezinmek için `↑`/`↓`, onaylamak için `a`, düzenlemek için `e`. Kuyruk üç görünüm arasında geçiş yapar: **İnceleme gerekli**, **Yetimlerden** (**Yetimler** sekmesinden gelen çeviriler; bunlar **İnceleme gerekli** altında da listelenir) ve **Ayrılanlar**.
