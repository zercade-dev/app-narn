# Generic AI Modülü

## Genel bakış

**Generic AI** modülü, OpenAI ile uyumlu herhangi bir API'ye bağlanır — barındırılan bir sağlayıcı veya yerelde çalışan bir sunucu (ör. Ollama, LM Studio, vLLM). Anahtarı kimlik bilgisi kasasında saklanır.

**API anahtarı isteğe bağlıdır.** Yalnızca kimlik doğrulama gerektiren uç noktalar için önemlidir (çoğu ücretli bulut sağlayıcısı). Ollama veya LM Studio gibi yerel bir sunucunun anahtara ihtiyacı yoktur.

## Anahtarınızı kimlik bilgisi kasasına ekleme

Sağlayıcı kimlik bilgileri düz yapılandırmada değil, şifrelenmiş bir **kimlik bilgisi kasasında** saklanır. Kasanın kilidini oturum başına bir kez parolayla açarsınız.

1. Kenar çubuğundan **Genel yapılandırmayı** açın.
2. Kasayı henüz kurmadıysanız oluşturun: bir kasa parolası seçin (her oturumda yeniden kullanacaksınız) ve kilidini açın.
3. **Bir modül etkinleştir** altında **Generic AI** seçeneğini seçin. Gerekli bir anahtar eksikse kasa düzenleyicisi otomatik olarak ilgili anahtarla açılır — aksi hâlde kasanızın yanındaki **Yönet** düğmesine tıklayın. Anahtara ihtiyacınız yoksa düzenleyiciyi kapatmanız yeterlidir.
4. Uç noktanız bir anahtar gerektiriyorsa onu kasaya ekleyin: **Gelişmiş** görünümünü seçin, açık bir alan yoksa **Anahtar ekle** düğmesine tıklayın, anahtarınızı yapıştırın, **Ekle** düğmesine tıklayın, **kasa parolanızı** girin ve **Kaydet** düğmesine tıklayın.

## Örneklerle birden fazla uç nokta çalıştırma

Generic AI, **adlandırılmış örnekleri** destekler; böylece birkaç uç noktayı (örneğin bir bulut sağlayıcısı ve bir yerel sunucu) yan yana kaydedebilirsiniz. Generic AI kurulduktan sonra Genel yapılandırmadaki **Bir modül etkinleştir** listesinden onu yeniden seçin (*bir tane daha ekle* işaretli) ya da kartındaki **Örnek ekle** (+) düğmesine tıklayın. Bir örneğin hangi anahtarı kullanacağını **Anahtar** alanında seçersiniz. Bir uç nokta ilkinden farklı bir anahtar gerektiriyorsa orada **Yeni anahtar ekle** seçeneğini seçin. Aksi hâlde örnek, **Default** anahtarınızı kullanır.

## Uç nokta ve model seçimi

Modülün (veya her örneğin) temel URL'sini ve modelini kendi Genel yapılandırma ayarlarında belirleyin, ardından modeli proje başına **Yapılandırma** sekmesinde seçin. Yönlendirme sekmesindeki **yönlendirme kuralları**, hangi modülün veya örneğin hangi dili işleyeceğine karar verir.

## Kimlik bilgileri edinme

**Yerel bir sunucu** (Ollama, LM Studio, vLLM) için hesap veya anahtar gerekmez — yalnızca temel URL (ör. `http://localhost:11434/v1`) yeterlidir.

NARN **Docker** içinde çalışıyorsa `localhost` bilgisayarınız değil, kapsayıcının kendisidir. Bunun yerine `http://host.docker.internal:11434/v1` adresini kullanın ve **Allow insecure HTTP** ayarını açın. Linux dahil ayrıntılar için [Docker](guide:usage-docker) sayfasına bakın.

**Ücretli bir sağlayıcı** için adımlar sağlayıcıya göre değişir: bir hesap oluşturun, API temel URL'sini ve anahtarını edinin, ardından anahtarı kasaya girmeden önce uç noktanın OpenAI sohbet tamamlama (chat-completions) biçimini konuştuğunu doğrulayın.
