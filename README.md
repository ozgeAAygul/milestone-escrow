# Milestone Escrow

Freelancerlar için aşama (milestone) bazlı escrow. Müşteri tüm aşamaların tutarını kilitler, her aşama için **teslim → onay / itiraz / sessizlik** akışı çalışır. Müşteri süre içinde yanıt vermezse ödeme otomatik olarak freelancer'a açılır. **Monad Testnet** üzerinde çalışır, para birimi MON'dur.

> Hackathon projesidir ve denetlenmemiştir. Yalnızca testnet'te kullanın.

- **Sözleşme (Monad Testnet):** [`0x540A20b5dB2075b0f34B69c8E370bEdBA10D048C`](https://testnet.monadvision.com/address/0x540A20b5dB2075b0f34B69c8E370bEdBA10D048C)

## Neden Monad?

Her anlaşma kendi state'ine yazdığı için çok sayıda eşzamanlı anlaşma birbirini engellemez. Yarım saniyenin altındaki blok süresi ve hızlı finality, teslim ve onay adımlarını anında görünür kılar.

## Nasıl çalışır?

1. Müşteri `createDeal` ile aşama tutarlarını ve teslim tarihlerini verir, toplamı yatırır.
2. Freelancer sırayla `submit` yapar. Teslim edilen dosyanın hash'i ve zamanı zincire yazılır.
3. Müşteri `approve` eder, depozitoyla `dispute` açar ya da sessiz kalır. Sessizlikte `claimAfterTimeout` ile ödeme freelancer'a açılır.
4. İtirazda hakem `resolve(freelancerShareBps)` ile ödemeyi böler. Hakem 14 gün sessiz kalırsa ödeme 50/50 bölünür.
5. Freelancer süre içinde teslim etmezse müşteri `reclaimAfterDeadline` ile o aşamanın parasını geri alır. Geri alınan aşamadan sonra sonraki aşama teslim edilebilir.
6. Paralar `withdraw` ile çekilir.

Sözleşme işin kalitesini ölçmez, yalnızca kimin karar vereceğini ve kimse karar vermezse ne olacağını kurala bağlar. Hakem tek bir adrestir, bu bilinen bir sınırlamadır.

## Klasör yapısı

```
src/        Solidity sözleşmesi (MilestoneEscrow.sol)
test/       Foundry testleri
script/     Dağıtım scriptleri
frontend/   Vite + ethers.js web arayüzü
```

## Sözleşme testleri

[Foundry](https://book.getfoundry.sh/) gerekir.

```sh
git clone --recurse-submodules <repo-adresi>
cd milestone-escrow
forge build
forge test -vvv
```

## Arayüz

Node.js gerekir. Cüzdanda Monad Testnet seçili olmalıdır (arayüz ağı değiştirmeyi önerir). Test MON için: https://faucet.monad.xyz

```sh
cd frontend
npm ci
npm run dev
```

Ayrıntılar için [`frontend/README.md`](frontend/README.md) dosyasına bakın.

## Dağıtım

```sh
forge create src/MilestoneEscrow.sol:MilestoneEscrow \
  --rpc-url https://testnet-rpc.monad.xyz \
  --private-key "$PRIVATE_KEY" --broadcast
```

Özel anahtarınızı asla repoya eklemeyin, ortam değişkeni olarak verin. Yeni bir dağıtımdan sonra `frontend/config.js` içindeki sözleşme adresini güncelleyin.