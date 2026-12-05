import { BrowserProvider, Contract, ZeroAddress, formatEther, getAddress, keccak256, parseEther, parseUnits } from 'ethers';
import { abi } from './abi.js';
import { DEFAULT_CONTRACT, MONAD_TESTNET } from './config.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const wallet = window.ethereum;
const states = ['Teslim bekliyor', 'İncelemede', 'İtiraz edildi', 'Ödeme açıldı', 'Çözüldü', 'İade edildi'];
let session;
let selected;
let balance = 0n;
let busy = false;
let dashboardRun = 0;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function notice(message, error = false) {
  $('notice').textContent = message;
  $('notice').dataset.error = error;
}

function errorMessage(error) {
  const rpcError = error.error ?? error.info?.error;
  const detail = rpcError?.data?.originalError ?? rpcError?.data ?? rpcError;
  const code = detail?.code ?? rpcError?.code ?? error.code;
  const reason = error.reason || detail?.message || rpcError?.message || error.shortMessage || error.message;
  if (error.code === 'ACTION_REJECTED' || code === 4001) return 'Cüzdan isteği iptal edildi.';
  if (error.code === 'INSUFFICIENT_FUNDS' || /insufficient funds/i.test(reason)) {
    return `Cüzdanda işlem tutarını ve ağ ücretini karşılayacak kadar MON yok. Testnet MON için ${MONAD_TESTNET.faucet} adresini kullanabilirsin.`;
  }
  if (code === 4900 || code === 4901) return 'Cüzdanın ağ bağlantısı kesildi. Cüzdanda doğru ağı seçip yeniden bağlan.';
  if (reason === 'could not coalesce error') {
    return `Cüzdan veya RPC isteği başarısız oldu${code ? ` (${code})` : ''}. Cüzdanın ağ ayarlarını kontrol et.`;
  }
  return reason;
}

function updateControls() {
  const ready = !busy && Boolean(session?.contract) && session.correct;
  $('create-fields').disabled = !ready;
  $('lookup-fields').disabled = !ready;
  $('wallet').disabled = busy;
  $('connect-contract').querySelector('button').disabled = busy || !session?.correct;
  $('withdraw').disabled = !ready || balance === 0n;
  $('refresh-dashboard').disabled = !ready;
  $('switch').hidden = !(session && !session.correct);
  $('switch').disabled = busy;
  $('deal').inert = busy;
  $('dashboard').inert = busy;
}

async function run(work) {
  if (busy) return;
  busy = true;
  updateControls();
  notice('');
  try {
    await work();
  } catch (error) {
    notice(errorMessage(error), true);
  } finally {
    busy = false;
    updateControls();
  }
}

function resetContract() {
  selected = undefined;
  balance = 0n;
  dashboardRun++;
  $('deal').replaceChildren();
  $('dashboard').replaceChildren();
  $('dashboard-status').textContent = 'Cüzdanını bağlayınca dahil olduğun anlaşmalar burada listelenir.';
  $('balance').textContent = '—';
  $('deal-count').textContent = 'Sözleşmeye bağlanarak anlaşmaları görüntüle.';
}

function renderNetwork() {
  if (!session) {
    $('network').textContent = 'Cüzdan bağlı değil';
  } else if (session.correct) {
    $('network').textContent = `Monad Testnet ✓ (ağ kimliği ${session.chain})`;
  } else {
    $('network').textContent = `Yanlış ağ (ağ kimliği ${session.chain}). Bu uygulama yalnızca Monad Testnet (${MONAD_TESTNET.chainId}) ile çalışır.`;
  }
}

async function switchNetwork() {
  if (!wallet) throw new Error('MetaMask gibi bir tarayıcı cüzdanı gerekli.');
  try {
    await wallet.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: MONAD_TESTNET.chainIdHex }] });
  } catch (error) {
    const code = error.code ?? error.error?.code;
    const inner = error.data?.originalError?.code ?? error.error?.data?.originalError?.code;
    // 4902: ağ cüzdanda tanımlı değil -> ekle (cüzdan ayrıca geçiş de önerir)
    if (code === 4902 || inner === 4902) {
      await wallet.request({ method: 'wallet_addEthereumChain', params: [MONAD_TESTNET.params] });
    } else {
      throw error;
    }
  }
}

async function assertMonadTestnet() {
  const hex = await wallet.request({ method: 'eth_chainId' });
  if (BigInt(hex) !== MONAD_TESTNET.chainId) {
    throw new Error('Cüzdan Monad Testnet ağında değil. İşlem gönderilmedi; ağı değiştirip yeniden dene.');
  }
}

async function connectWallet(request) {
  if (!wallet) throw new Error('MetaMask gibi bir tarayıcı cüzdanı gerekli.');
  const accounts = await wallet.request({ method: request ? 'eth_requestAccounts' : 'eth_accounts' });
  if (!accounts.length) return;
  const provider = new BrowserProvider(wallet, undefined, { cacheTimeout: -1 });
  const [signer, network] = await Promise.all([provider.getSigner(accounts[0]), provider.getNetwork()]);
  const account = await signer.getAddress();
  const correct = network.chainId === MONAD_TESTNET.chainId;
  session = { provider, signer, account, chain: network.chainId, correct };
  $('wallet').textContent = `${account.slice(0, 6)}…${account.slice(-4)}`;
  $('wallet').title = account;
  renderNetwork();
  if (!correct) {
    resetContract();
    $('wallet-funds').textContent = '';
    $('contract-info').textContent = 'Sözleşme: Monad Testnet’e geçince bağlanır';
    notice('Cüzdanın yanlış ağda. “Monad Testnet’e geç” düğmesini kullan.', true);
    updateControls();
    return;
  }
  await refreshWalletFunds();
  await connectContract(DEFAULT_CONTRACT);
}

async function connectContract(value) {
  if (!session) await connectWallet(true);
  if (!session) throw new Error('Önce cüzdanı bağla.');
  if (!session.correct) throw new Error('Önce cüzdanı Monad Testnet ağına geçir.');
  const address = getAddress(value.trim());
  if (await session.provider.getCode(address) === '0x') throw new Error('Monad Testnet’te bu adreste dağıtılmış bir sözleşme bulunamadı.');
  const contract = new Contract(address, abi, session.signer);
  const [max, deposit, timeout] = await Promise.all([
    contract.MAX_MILESTONES(), contract.DISPUTE_DEPOSIT_BPS(), contract.ARBITER_TIMEOUT(),
  ]);
  resetContract();
  Object.assign(session, { contract, max, deposit, timeout });
  $('address').value = address;
  renderContractInfo(address);
  renumber();
  await refreshSummary();
  await loadDashboard();
  notice('Sözleşme bağlandı.');
}

function renderContractInfo(address) {
  const info = $('contract-info');
  const link = element('a', `${address.slice(0, 8)}…${address.slice(-6)}`);
  link.href = `${MONAD_TESTNET.explorer}/address/${address}`;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  info.replaceChildren('Sözleşme: ', link, address === getAddress(DEFAULT_CONTRACT) ? ' (varsayılan)' : ' (özel)');
}

const coins = (amount) => `${formatEther(amount)} MON`;
const date = (seconds) => new Date(Number(seconds) * 1000).toLocaleString('tr-TR');

async function refreshWalletFunds() {
  const { provider, account } = session;
  const funds = await provider.getBalance(account);
  $('wallet-funds').textContent = `Cüzdan bakiyesi · ${coins(funds)}`;
}

async function refreshSummary() {
  const { contract, account } = session;
  const [count, available] = await Promise.all([contract.dealCount(), contract.balances(account)]);
  balance = available;
  $('balance').textContent = coins(balance);
  $('deal-count').textContent = count === 0n ? 'Henüz anlaşma yok.' : `${count} anlaşma · Son anlaşma #${count - 1n}`;
}

function amountValue(input) {
  return parseEther(input.value.trim().replace(',', '.'));
}

function renumber() {
  const rows = [...$('rows').children];
  for (const [index, row] of rows.entries()) {
    row.querySelector('strong').textContent = `Aşama ${index + 1}`;
    row.querySelector('.remove').disabled = rows.length === 1;
  }
  $('add').disabled = BigInt(rows.length) >= (session?.max ?? 20n);
  $('total').textContent = coins(rows.reduce((sum, row) => {
    try {
      const amount = amountValue(row.querySelector('.amount'));
      return amount > 0n ? sum + amount : sum;
    } catch {
      return sum;
    }
  }, 0n));
}

function addRow() {
  const row = $('row-template').content.firstElementChild.cloneNode(true);
  row.querySelector('.remove').onclick = () => { row.remove(); renumber(); };
  row.querySelector('.amount').addEventListener('input', renumber);
  $('rows').append(row);
  renumber();
}

async function transact(method, args = [], value) {
  const contract = session.contract;
  await assertMonadTestnet();
  notice('İşlemi cüzdanında onayla.');
  const transaction = await contract[method](...args, ...(value === undefined ? [] : [{ value }]));
  notice(`İşlem gönderildi · ${transaction.hash}`);
  const receipt = await transaction.wait();
  notice(`İşlem onaylandı · ${receipt.hash}`);
  return receipt;
}

async function updateAfterWrite() {
  try {
    await Promise.all([refreshSummary(), refreshWalletFunds(), loadDashboard()]);
    if (selected !== undefined) await loadDeal(selected);
  } catch {
    notice('İşlem onaylandı. Güncel verileri okumak için anlaşmayı yeniden görüntüle.', true);
  }
}

function action(box, label, method, args, value) {
  const button = element('button', label, 'outline');
  button.type = 'button';
  button.onclick = () => run(async () => {
    await transact(method, args, value);
    await updateAfterWrite();
  });
  box.append(button);
}

function actionForm(box, label, buttonText, placeholder, submit) {
  const form = element('form');
  const field = element('label', label);
  const input = element('input');
  input.required = true;
  input.placeholder = placeholder;
  input.autocomplete = 'off';
  field.append(input);
  form.append(field, element('button', buttonText, 'wide'));
  form.onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
      await submit(input.value.trim());
      await updateAfterWrite();
    });
  };
  box.append(form);
}

const MAX_FILE_BYTES = 100 * 1024 * 1024;

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// Dosyanın baytlarının keccak256 özeti = zincire yazılan bytes32 teslim hash'i.
async function hashFile(file) {
  if (file.size === 0) throw new Error('Seçilen dosya boş.');
  if (file.size > MAX_FILE_BYTES) throw new Error('Dosya 100 MB’tan büyük olamaz.');
  return keccak256(new Uint8Array(await file.arrayBuffer()));
}

function submitForm(box, args) {
  const form = element('form');
  const field = element('label', 'Teslim dosyası');
  const input = element('input');
  input.type = 'file';
  input.required = true;
  field.append(input);
  const idle = 'Dosya seçildiğinde hash’i otomatik hesaplanır. Dosya cihazından çıkmaz; zincire yalnızca hash’i yazılır.';
  const info = element('p', idle, 'file-info');
  const button = element('button', 'Teslim et', 'wide');
  button.disabled = true;
  let hash;
  let token = 0;
  input.onchange = async () => {
    const mine = ++token;
    hash = undefined;
    button.disabled = true;
    const file = input.files[0];
    if (!file) { info.textContent = idle; return; }
    info.textContent = 'Hash hesaplanıyor…';
    try {
      const result = await hashFile(file);
      if (mine !== token) return;
      hash = result;
      info.textContent = `${file.name} · ${formatSize(file.size)} · keccak256: ${hash}`;
      button.disabled = false;
    } catch (error) {
      if (mine === token) info.textContent = errorMessage(error);
    }
  };
  form.append(field, info, button);
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!hash) return;
    run(async () => {
      await transact('submit', [...args, hash]);
      await updateAfterWrite();
    });
  };
  box.append(form);
}

function verifyBox(card, expected) {
  const wrap = element('div', undefined, 'verify');
  const field = element('label', 'Teslimi doğrula: dosyayı seç, hash’i zincirdekiyle karşılaştırılsın');
  const input = element('input');
  input.type = 'file';
  field.append(input);
  const result = element('p', undefined, 'verify-result');
  input.onchange = async () => {
    const file = input.files[0];
    delete wrap.dataset.ok;
    result.textContent = '';
    if (!file) return;
    result.textContent = 'Hash hesaplanıyor…';
    try {
      const hash = await hashFile(file);
      const same = hash.toLowerCase() === expected.toLowerCase();
      wrap.dataset.ok = same;
      result.textContent = same ? '✓ Dosya, teslim edilen hash ile eşleşiyor.' : '✗ Bu dosya teslim edilen hash ile eşleşmiyor.';
    } catch (error) {
      result.textContent = errorMessage(error);
    }
  };
  wrap.append(field, result);
  card.append(wrap);
}

function milestoneCard(m, index, all, id, deal, now) {
  const state = Number(m.state);
  const { account, timeout, deposit } = session;
  const card = element('article', undefined, 'milestone');
  const title = element('div', undefined, 'section-head');
  const badge = element('span', states[state], 'badge');
  badge.dataset.state = state;
  title.append(element('h3', `Aşama ${index + 1} · ${coins(m.amount)}`), badge);
  card.append(title, element('p', `Son teslim · ${date(m.deadline)}`));
  const reviewEnd = m.submittedAt + deal.reviewPeriod;
  const arbiterEnd = m.disputedAt + timeout;
  if (state !== 0 && state !== 5) card.append(element('p', `Teslim hash’i · ${m.deliveryHash}`));
  if (state === 1) card.append(element('p', `İnceleme sonu · ${date(reviewEnd)}`));
  if (state === 2) card.append(element('p', `Hakem süresi · ${date(arbiterEnd)} · Depozito ${coins(m.deposit)}`));
  if (state >= 1 && state <= 4) verifyBox(card, m.deliveryHash);
  const box = element('div', undefined, 'actions');
  const args = [id, index];
  const previous = all[index - 1]?.state;

  if (state === 0 && account === deal.freelancer) {
    const settled = index === 0 || previous === 3n || previous === 4n || previous === 5n; // Released, Resolved, Reclaimed
    if (!settled) {
      card.append(element('p', 'Teslim için önceki aşamanın ödenmiş, çözümlenmiş veya iade edilmiş olması gerekir.'));
    } else if (now > m.deadline) {
      card.append(element('p', 'Son teslim tarihi geçti; bu aşama artık teslim edilemez. Müşteri tutarı geri alabilir.'));
    } else {
      submitForm(box, args);
    }
  }
  if (state === 0 && account === deal.client && now > m.deadline) {
    action(box, 'Tutarı geri al', 'reclaimAfterDeadline', args);
  }
  if (state === 1 && account === deal.client) {
    action(box, 'Onayla', 'approve', args);
    if (now <= reviewEnd) {
      const value = m.amount * deposit / 10000n;
      action(box, `İtiraz et · ${coins(value)} depozito`, 'dispute', args, value);
    }
  }
  if (state === 1 && now > reviewEnd) action(box, 'Ödemeyi serbest bırak', 'claimAfterTimeout', args);
  if (state === 2 && account === deal.arbiter) {
    actionForm(box, 'Freelancer payı (%)', 'İtirazı çöz', 'Örn. 50', (percent) => {
      const share = parseUnits(percent.replace(',', '.'), 2);
      if (share < 0n || share > 10000n) throw new Error('Pay 0 ile 100 arasında olmalı.');
      return transact('resolve', [...args, share]);
    });
  }
  if (state === 2 && now > arbiterEnd) action(box, 'Ödemeyi %50 / %50 böl', 'resolveAfterArbiterTimeout', args);
  if (box.childElementCount) card.append(box);
  return card;
}

function attention(roles, milestones, deal, now) {
  for (const [i, m] of milestones.entries()) {
    const state = Number(m.state);
    const reviewEnd = m.submittedAt + deal.reviewPeriod;
    const previous = milestones[i - 1]?.state;
    const open = i === 0 || previous === 3n || previous === 4n || previous === 5n;
    if (roles.includes('Müşteri')) {
      if (state === 1) return now <= reviewEnd ? 'Onayını bekliyor' : 'İnceleme süresi doldu';
      if (state === 0 && now > m.deadline) return 'Süresi doldu · iade alabilirsin';
    }
    if (roles.includes('Freelancer')) {
      if (state === 0 && open && now <= m.deadline) return 'Teslim bekleniyor';
      if (state === 1 && now > reviewEnd) return 'Ödeme açılabilir';
    }
    if (roles.includes('Hakem') && state === 2) return 'Kararını bekliyor';
  }
  return '';
}

function dashboardItem(entry, milestones, now, active) {
  const { id, deal, roles } = entry;
  const settled = milestones.filter((m) => [3, 4, 5].includes(Number(m.state))).length;
  const total = milestones.reduce((sum, m) => sum + m.amount, 0n);
  const button = element('button', undefined, 'deal-item');
  button.type = 'button';
  button.dataset.id = id.toString();
  if (active) button.setAttribute('aria-current', 'true');
  const top = element('div', undefined, 'top-line');
  const left = element('span');
  left.append(element('strong', `#${id}`));
  for (const role of roles) left.append(element('span', role, 'role'));
  top.append(left);
  const note = attention(roles, milestones, deal, now);
  if (note) top.append(element('span', note, 'attn'));
  button.append(top, element('small', `${settled}/${milestones.length} aşama sonuçlandı · Toplam ${coins(total)}`));
  button.onclick = () => {
    run(() => loadDeal(id));
    $('tracking').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  return button;
}

async function loadDashboard() {
  const { contract, provider, account } = session;
  const mine = ++dashboardRun;
  const count = await contract.dealCount();
  const entries = [];
  // Kontratta kullanıcıya göre indeks yok (hakem alanı indekslenmemiş); anlaşmaları gruplar halinde tarıyoruz.
  for (let start = 0n; start < count; start += 10n) {
    const ids = [];
    for (let id = start; id < count && id < start + 10n; id++) ids.push(id);
    const deals = await Promise.all(ids.map((id) => contract.deals(id)));
    deals.forEach((deal, i) => {
      const roles = [];
      if (deal.client === account) roles.push('Müşteri');
      if (deal.freelancer === account) roles.push('Freelancer');
      if (deal.arbiter === account) roles.push('Hakem');
      if (roles.length) entries.push({ id: ids[i], deal, roles });
    });
  }
  const [block, lists] = await Promise.all([
    provider.getBlock('latest'),
    Promise.all(entries.map((entry) => contract.getMilestones(entry.id))),
  ]);
  if (mine !== dashboardRun) return;
  const now = BigInt(block.timestamp);
  $('dashboard-status').textContent = entries.length
    ? `${entries.length} anlaşmada yer alıyorsun. Ayrıntı için birini seç.`
    : 'Bu cüzdanın dahil olduğu bir anlaşma yok. Soldaki formdan yeni anlaşma oluşturabilirsin.';
  $('dashboard').replaceChildren(...entries.map((entry, i) => dashboardItem(entry, lists[i], now, entry.id === selected)).reverse());
}

async function loadDeal(id) {
  const { contract, provider } = session;
  const count = await contract.dealCount();
  if (id < 0n || id >= count) throw new Error('Bu numarada bir anlaşma bulunamadı.');
  const [deal, milestones, block] = await Promise.all([
    contract.deals(id), contract.getMilestones(id), provider.getBlock('latest'),
  ]);
  const facts = element('dl', undefined, 'facts');
  for (const [key, value] of [['Müşteri', deal.client], ['Freelancer', deal.freelancer], ['Hakem', deal.arbiter]]) {
    const row = element('div');
    row.append(element('dt', key), element('dd', value));
    facts.append(row);
  }
  const heading = element('div', undefined, 'section-head');
  const refresh = element('button', 'Yenile', 'outline small');
  refresh.type = 'button';
  refresh.onclick = () => run(() => Promise.all([loadDeal(id), refreshSummary(), loadDashboard()]));
  heading.append(element('h3', `Anlaşma #${id}`), refresh);
  $('deal').replaceChildren(heading, facts, ...milestones.map((m, index) =>
    milestoneCard(m, index, milestones, id, deal, BigInt(block.timestamp))));
  selected = id;
  $('deal-id').value = id.toString();
  for (const item of $('dashboard').children) item.setAttribute('aria-current', String(item.dataset.id === id.toString()));
}

$('create').onsubmit = (event) => {
  event.preventDefault();
  run(async () => {
    const fields = event.currentTarget.elements;
    const freelancer = getAddress(fields.freelancer.value.trim());
    const arbiter = getAddress(fields.arbiter.value.trim());
    if (new Set([freelancer, arbiter, session.account, ZeroAddress]).size !== 4) {
      throw new Error('Müşteri, freelancer ve hakem için farklı ve geçerli adresler gir.');
    }
    const hours = BigInt(fields.hours.value);
    const block = await session.provider.getBlock('latest');
    const amounts = [];
    const deadlines = [];
    for (const row of $('rows').children) {
      const amount = amountValue(row.querySelector('.amount'));
      const deadline = new Date(row.querySelector('.deadline').value).getTime() / 1000;
      if (amount <= 0n || !Number.isInteger(deadline) || deadline <= block.timestamp) {
        throw new Error('Her aşama için pozitif tutar ve gelecekte bir teslim tarihi gir.');
      }
      amounts.push(amount);
      deadlines.push(BigInt(deadline));
    }
    const total = amounts.reduce((sum, amount) => sum + amount, 0n);
    const receipt = await transact('createDeal', [freelancer, arbiter, hours * 3600n, amounts, deadlines], total);
    for (const log of receipt.logs) {
      if (log.address !== session.contract.target) continue;
      const parsed = session.contract.interface.parseLog(log);
      if (parsed?.name === 'DealCreated') selected = parsed.args.id;
    }
    await updateAfterWrite();
  });
};

$('lookup').onsubmit = (event) => {
  event.preventDefault();
  run(() => loadDeal(BigInt($('deal-id').value)));
};
$('connect-contract').onsubmit = (event) => {
  event.preventDefault();
  run(() => connectContract($('address').value));
};
$('wallet').onclick = () => run(() => connectWallet(true));
$('withdraw').onclick = () => run(async () => {
  await transact('withdraw');
  await updateAfterWrite();
});
$('add').onclick = addRow;
$('switch').onclick = () => run(switchNetwork);
$('refresh-dashboard').onclick = () => run(loadDashboard);
wallet?.on?.('accountsChanged', () => location.reload());
wallet?.on?.('chainChanged', () => location.reload());
addRow();
if (wallet) run(() => connectWallet(false));
