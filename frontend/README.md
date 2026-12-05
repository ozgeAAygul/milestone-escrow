# Milestone Escrow

`MilestoneEscrow.sol` için Türkçe web arayüzü. İşlemler tarayıcı cüzdanı üzerinden imzalanır ve yalnızca **Monad Testnet** (zincir kimliği 10143, para birimi MON) üzerinde çalışır.

## Çalıştırma

```sh
npm ci
npm run dev
```

Terminalin gösterdiği adresi aç ve cüzdanını bağla. Cüzdan başka bir ağdaysa arayüz işlem yapmayı engeller; **Monad Testnet’e geç** düğmesi ağı cüzdana ekler/geçirir. Sözleşme otomatik bağlanır (`config.js` içindeki `DEFAULT_CONTRACT`). Farklı bir sözleşme denemek için “Gelişmiş” bölümünü kullan.

Testnet MON için: https://faucet.monad.xyz

## Özellikler

- **Ağ kontrolü:** Monad Testnet dışında bağlantı ve işlem engellenir; işlem öncesinde ağ tekrar doğrulanır.
- **Anlaşmalarım:** Bağlı cüzdanın müşteri, freelancer veya hakem olduğu anlaşmalar listelenir; bekleyen işlem varsa etiketle gösterilir.
- **Dosya ile teslim:** Freelancer dosyayı seçer, tarayıcı dosyanın baytlarının `keccak256` özetini hesaplar ve zincire yazar. Dosya cihazdan çıkmaz. Müşteri/hakem aynı dosyayı seçerek teslimi doğrulayabilir.
- **Kontrat uyumu:** Son teslim tarihi geçen aşama teslim edilemez; önceki aşama `Reclaimed` (iade edildi) ise sonraki aşama ilerleyebilir.

## Sözleşme

Sözleşme kökteki ../src/MilestoneEscrow.sol dosyasındadır, testleri ../test/ altındadır.
