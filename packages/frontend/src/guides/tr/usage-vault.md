# Kimlik bilgisi kasası

## Genel bakış

Sağlayıcı API anahtarları hiçbir zaman düz yapılandırma dosyalarında veya ortam değişkenlerinde tutulmaz. Bunlar **kimlik bilgisi kasasında** yaşar — herhangi bir çeviri veya yapay zekâ incelemesinin bir kimlik bilgisini kullanabilmesi için önce kilidinin açılması gereken şifrelenmiş bir depo. Kilidi tarayıcı oturumu başına bir kez açarsınız; kimlik bilgileri yalnızca bellekte çözülür.

<!-- local-only -->
## Parola kasası (kendi barındırdığınız kurulum)

Kendi barındırdığınız bir kurulumda kasa, şifrelenmiş bir yerel dosyadır. İlk kilit açma onu oluşturur: seçtiğiniz parola kasa parolası olur ve kaydettiğiniz her kimlik bilgisi dosyayı yeniden şifreler. Parola en az 12 karakter olmalı; bir büyük harf, bir küçük harf, bir rakam ve bir özel karakter içermelidir. Parolanın kendisi hiçbir zaman saklanmaz — parola olmadan dosyanın kilidi çözülemez. **Genel yapılandırmadan** ya da herhangi bir *Kasa kilitli* kartından kilidini açın.
<!-- /local-only -->

## Cihaza bağlı kasa (bulut)

Bulut sürümünde kasa **sunucuda şifrelenmiş** olarak saklanır ve kilidini açmak iki etken gerektirir:

- **Parolanız** — sunucuda veya cihazda hiçbir yerde saklanmaz.
- **İkinci bir anahtar** — kasayı bir tarayıcıda kurduğunuzda o tarayıcıda oluşturulur ve yalnızca orada tutulur.

Kilidini açtığınızda her iki etken de şifreli bağlantı üzerinden gider ve şifre çözme anahtarını **yalnızca bellekte, yalnızca oturumunuz için** türetmek üzere sunucu tarafında birleştirilir. Ne etkenlerden biri ne de türetilen anahtar hiçbir zaman sunucu depolamasına yazılmaz — saklanan tek şey şifrelenmiş kasanın kendisidir. Bu yüzden yalnızca sunucuda saklanan veriler kimlik bilgilerinizi ortaya çıkaramaz ve sızdırılmış bir parola tek başına da yeterli değildir: kilidi açmak, ikinci anahtarın bulunduğu tarayıcıyı da gerektirir.

NARN bir parola istemi yerine bir **Kasa sayfasına git** düğmesi gösteriyorsa cihaza bağlı kasadasınız demektir. Kasa sayfasında kasayı kurar ve kilidini açar, anahtar ekler, değiştirir ve kaldırır, kasa parolasını da değiştirirsiniz.

## Basit ve Gelişmiş

Anahtarlarınızın iki görünümü vardır. Kasa, NARN'da kullandığınız modda açılır. Kasada istediğiniz zaman **Basit** ile **Gelişmiş** arasında geçiş yapabilirsiniz.

- **Basit**, sağlayıcı başına bir anahtar gösterir. Gemini ve Groq için yalnızca [NARN Freeway](guide:usage-freeway)'in kullandığı ücretsiz bir anahtar da ekleyebilirsiniz. Çoğu kişi için bu yeterlidir.
- **Gelişmiş**, her sağlayıcının bütün anahtarlarını adları ve işaretleriyle, ayrıca onları hangi örneklerin kullandığını gösterir. Bir sağlayıcı için birden fazla anahtar istiyorsanız, örneğin hesap başına bir tane, buna ihtiyacınız olur.

<!-- local-only -->

GitHub Copilot ve Generic AI yalnızca **Gelişmiş** görünümünde yer alır.

<!-- /local-only -->

İstediğiniz kadar anahtar ekleyin, değiştirin veya kaldırın. Ardından **kasa parolanızı** girin ve **Kaydet** düğmesine tıklayın. Bundan önce hiçbir şey kaydedilmez.

## Bir örneğin kullandığı anahtar

**Default**, başka bir anahtar seçmediğiniz sürece bir sağlayıcının bütün örneklerinin kullandığı anahtardır. Siz ona başka bir ad verene kadar adı **Default** olarak kalır. Bir sağlayıcı için tek anahtarınız varsa hiçbir şey seçmeniz gerekmez.

Bir örneğin anahtarını **Genel yapılandırma** bölümünde, **Anahtar** alanında seçersiniz. Bu alan, **Örnek ekle** düğmesine tıkladığınızda açılan formda, daha sonra da örneğin ayarlarında bulunur. Anahtar henüz kasanızda değilse **Yeni anahtar ekle** seçeneğini seçin. Bunun için kasanın kilidi açık olmalıdır.

Bir örneğin kullandığı anahtarı kaldırırsanız, siz anahtarını yeniden ekleyene veya başka bir anahtar seçene kadar o örneğin anahtarı olmaz. Örnek kendiliğinden asla **Default** anahtarına geçmez.

Önceki sürümlerden kalan örnekler, sahip oldukları anahtarı korur. Bir örneğin kendi anahtarı varsa, zaten seçili olsa bile o anahtarı **Anahtar** alanında bir kez seçin. O andan itibaren örnek yalnızca bu anahtarı kullanır. Bunu yapmazsanız örnek, kendi anahtarının kayıtlı olmadığı yerde, örneğin başka bir cihazda, **Default** anahtarını kullanabilir. **Default** ücretliyse bunun için ödeme yaparsınız.

## Adlar ve işaretler

Her anahtara bir ad verebilirsiniz, örneğin aynı sağlayıcının iki anahtarını ayırt etmek için. İşareti, anahtarın **Ücretsiz katman** mı **Ücretli** mi olduğunu söyler. Bunu anahtar eklerken seçersiniz. Bir sağlayıcının ücretsiz katmanı yoksa **Ücretli** zaten seçilidir. Adı ve işareti daha sonra, anahtarı yeniden girmeden değiştirebilirsiniz. DeepL anahtarları için işaret gerekmez: ücretsiz olanlar “:fx” ile biter ve NARN buna bakar.

[NARN Freeway](guide:usage-freeway), **Ücretli** olarak işaretlenmiş anahtarlara dokunmaz. OpenRouter istisnadır, çünkü Freeway onun yalnızca ücretsiz modellerini kullanır ve bunların hiçbir anahtarla maliyeti olmaz. İşaret yalnızca Freeway'i durdurur: sağlayıcının kendisini seçerseniz onun anahtarı kullanılır ve anahtar ücretliyse ödeme yaparsınız.

Önceki sürümlerden kalan anahtarların işareti olmayabilir. Freeway bunları da kullanabilir ve böyle bir anahtar ücretliyse ödeme yaparsınız. Bu yüzden her anahtarı işaretleyin.

## Birden fazla cihaz (bulut)

Bulut sürümünde her tarayıcının ve her cihazın kendi parolası olan ayrı bir kasası vardır. Bir anahtar yalnızca eklediğiniz cihazda kayıtlıdır. Yeni bir cihazda boş bir kasayla başlar ve anahtarlarınızı orada yeniden eklersiniz. Örnekleriniz ve NARN Freeway için yaptığınız seçimler bütün cihazlarda aynıdır.

Bu yüzden bir örneğin anahtarı bir cihazda bulunup başka bir cihazda bulunmayabilir. O zaman **Anahtar** alanında **Bu cihazda yok** veya **Henüz eklenmedi** görürsünüz. **Gelişmiş** görünümünde kasa sayfası, kendi anahtarı eksik olan örnekleri adıyla belirtir. **Anahtar ekle** düğmesine tıklayın ve anahtarı orada girin.

Bir örneğin kendi anahtarını bir cihazda kaldırırsanız, anahtar orada kayıtlı olmadığı sürece örneğin diğer cihazlarınızda da anahtarı olmaz. Daha önce kullanmış olsa bile orada artık **Default** anahtarını kullanmaz.

NARN Freeway'in anahtarı eksikse Freeway bu cihazda sağlayıcıyı atlar. Kasa sayfası bunu size söyler ve **Ücretsiz anahtar ekle** düğmesini gösterir. **Otomatik** ayarında, varsayılan örnek için bir anahtar seçtiyseniz ve o anahtar bu cihazda eksikse Freeway sağlayıcıyı yine atlar.

Bir cihazın parolasını unuttuysanız veya tarayıcısı ikinci anahtarı kaybettiyse o cihazda baştan başlayabilirsiniz:

- O cihaz için kaydedilen bütün anahtarlar silinir ve yeni bir kasa parolası belirlersiniz.
- Diğer cihazlarınızdaki anahtarlar ve parolalar yerinde kalır.
- Projeleriniz ve örnekleriniz kalır.
- Önceki sürümlerden kalan ve kendi anahtarı olan örnekler bundan sonra **Default** anahtarını kullanabilir. Çeviri yapmadan önce **Anahtar** alanlarını kontrol edin. **Default** ücretliyse bunun için ödeme yaparsınız.

Kasa sayfasındaki **Tüm anahtarları sil** düğmesi farklıdır: anahtarlarınızı bütün cihazlarınız için siler.

## Bilmekte fayda var

- Kaybolan bir kasa parolasını kimse kurtaramaz. Kasayı yeniden kurmanız ve anahtarlarınızı yeniden eklemeniz gerekir. Bulut sürümünde bu yalnızca parolasını kaybettiğiniz cihaz için geçerlidir.
- Uygulamanın günlüğe kaydettiği her şey karartmadan geçer, bu yüzden kimlik bilgisi değerleri hiçbir zaman günlüklerde görünmez.
