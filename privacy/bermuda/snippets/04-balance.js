// USD₮0 on Plasma testnet (6 decimals)
const USDT0 = '0x502012b361AebCE43b26Ec812B74D9a51dB4D412'

const publicBalance = await publicAccount.getTokenBalance(USDT0)
const shieldedBalance = await shielded.getTokenBalance(USDT0)

console.log('Public USD₮0:', publicBalance) // bigint, base units
console.log('Shielded USD₮0:', shieldedBalance) // 0n until you shield