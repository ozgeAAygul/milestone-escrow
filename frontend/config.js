// Dağıtılmış sözleşme (Monad Testnet) ve ağ ayarları.
export const DEFAULT_CONTRACT = '0x540A20b5dB2075b0f34B69c8E370bEdBA10D048C';

export const MONAD_TESTNET = {
  chainId: 10143n,
  chainIdHex: '0x279f',
  explorer: 'https://testnet.monadvision.com',
  faucet: 'https://faucet.monad.xyz',
  params: {
    chainId: '0x279f',
    chainName: 'Monad Testnet',
    rpcUrls: ['https://testnet-rpc.monad.xyz'],
    nativeCurrency: { name: 'Monad', symbol: 'MON', decimals: 18 },
    blockExplorerUrls: ['https://testnet.monadvision.com'],
  },
};
