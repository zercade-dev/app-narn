# DeepSeek Modülü

## Genel bakış

**DeepSeek** modülü, DeepSeek API'siyle çeviri yapar. Bir DeepSeek API anahtarına ihtiyaç duyar; bu anahtar kimlik bilgisi kasasında saklanır.

## Anahtarınızı kimlik bilgisi kasasına ekleme

Sağlayıcı kimlik bilgileri düz yapılandırmada değil, şifrelenmiş bir **kimlik bilgisi kasasında** saklanır. Kasanın kilidini oturum başına bir kez parolayla açarsınız.

1. Kenar çubuğundan **Genel yapılandırmayı** açın.
2. Kasayı henüz kurmadıysanız oluşturun: bir kasa parolası seçin (her oturumda yeniden kullanacaksınız) ve kilidini açın.
3. **Bir modül etkinleştir** altında **DeepSeek** seçeneğini seçin. Gerekli bir anahtar eksikse kasa düzenleyicisi otomatik olarak ilgili anahtarla açılır — aksi hâlde kasanızın yanındaki **Yönet** düğmesine tıklayın.
4. Anahtarınızı kasaya ekleyin: açık bir alan yoksa **Anahtar ekle** düğmesine tıklayın, anahtarınızı yapıştırın, **Ekle** düğmesine tıklayın, **kasa parolanızı** girin ve **Kaydet** düğmesine tıklayın.

Bir kart daha sonra *Kasa kilitli* gösterirse çeviri yapmadan önce **Kasanın kilidini aç** düğmesine tıklayın.

## Model seçimi

Bir projenin **Yapılandırma** sekmesinde bir DeepSeek modeli (ve isteğe bağlı bir akıl yürütme çabası) seçin, ya da genel varsayılanı devralmasına izin verin. Yönlendirme sekmesindeki **yönlendirme kuralları**, hangi modülün hangi dili işleyeceğine karar verir.

## Bir DeepSeek API anahtarı alma

1. [platform.deepseek.com](https://platform.deepseek.com) adresini ziyaret edin.
2. Kaydolun veya oturum açın.
3. **API keys** bölümünüzü açın.
4. Yeni bir API anahtarı oluşturun ve kopyalayın.
5. Yukarıda anlatıldığı gibi kasaya yapıştırın.
