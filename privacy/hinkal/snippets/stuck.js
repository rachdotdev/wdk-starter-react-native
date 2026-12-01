const stuck = await account.stuckUtxoBalances()
// [ { token: '0x…', balance: 1000000n } ]

for (const { token, balance } of stuck) {
  if (balance > 0n) {
    const { hashes } = await account.withdrawStuckUtxos({ token })
    console.log('Recovered', token, 'in', hashes)
  }
}