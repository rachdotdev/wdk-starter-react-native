// Runs the article's snippets exactly as published. Each snippet in ./snippets
// is copied verbatim from the article; files named glue-* are the only code
// added, to join snippets that the article shows in sequence.
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const flows = {
  accounts: ['03-create-accounts', 'glue-dispose'],
  wdk: ['03b-wdk-instance'],
  balance: ['03-create-accounts', '04-balance', 'glue-dispose'],
  deposit: ['03-create-accounts', '04-balance', '05-deposit', 'glue-dispose'],
  native: ['03-create-accounts', '05b-native-deposit', 'glue-native-log'],
  transfer: ['03-create-accounts', '04-balance', '06-transfer', 'glue-dispose'],
  withdraw: ['03-create-accounts', '04-balance', 'glue-designer', '07-withdraw'],
  all: ['03-create-accounts', '04-balance', '05-deposit', '06-transfer', '07-withdraw']
}

const args = process.argv.slice(2)
const emitOnly = args[0] === '--emit-only'
const names = emitOnly ? args.slice(1) : args

for (const name of names) {
  const parts = flows[name]
  if (!parts) throw new Error(`Unknown flow '${name}'. Use one of: ${Object.keys(flows).join(', ')}`)
  const source = parts
    .map(p => `// ---- ${p} ----\n` + readFileSync(new URL(`./snippets/${p}.js`, import.meta.url), 'utf8'))
    .join('\n')
  const file = new URL(`./.run-${name}.mjs`, import.meta.url)
  writeFileSync(file, source)
  if (!emitOnly) {
    console.log(`\n=== ${name}: ${parts.join(' + ')} ===`)
    await import(pathToFileURL(file.pathname).href)
  }
}
