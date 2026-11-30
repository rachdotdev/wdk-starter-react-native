// Wraps the article's stuck-funds snippet (snippets/stuck.js, verbatim) in the
// same wallet setup and main() as send.js, because the CommonJS bundle has no
// top-level await. Only the header and footer below are added.
import { readFileSync, writeFileSync } from 'node:fs'

const snippet = readFileSync(new URL('./snippets/stuck.js', import.meta.url), 'utf8')
writeFileSync(new URL('./.run-stuck.js', import.meta.url), `import WalletManagerEvmHinkal from '@hinkal/wdk-wallet-evm-hinkal'

async function main () {
  const wallet = new WalletManagerEvmHinkal(process.env.SEED_PHRASE, { provider: process.env.RPC_URL })
  const account = await wallet.getAccount(0)
  try {
// ---- article snippet ----
${snippet}
// ---- end ----
    console.log('Stuck balances:', stuck)
  } finally {
    wallet.dispose()
  }
}

main()
`)
