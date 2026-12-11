// Prepares three identical iOS simulators for the Sprout demo: "Sprout Parent 1", "Sprout Parent 2" and
// "Sprout Child". Same device model, light mode, status bar fixed at 9:41. Builds the app once (Release, so
// no dev menus or warnings show up in the recording), installs it on all three and sets each one up as its
// family member through the demo's "Who's using this phone?" screen.
//
//   node sims.mjs              everything
//   node sims.mjs --no-build   reuse the last build (after changing only the backend)
//
// Run `bash up.sh` first: the build reads .env.local, which seed.mjs writes.
// Needs Xcode, CocoaPods and Maestro (https://maestro.mobile.dev).

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const state = join(here, '.state')
mkdirSync(state, { recursive: true })

const ROLES = [
  { role: 'parent1', name: 'Sprout Parent 1' },
  { role: 'parent2', name: 'Sprout Parent 2' },
  { role: 'child', name: 'Sprout Child' }
]

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts })
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`)
}
const out = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' })
const simctl = (...args) => out('xcrun', ['simctl', ...args])

// ── Device model and runtime ────────────────────────────────────────────
const { devicetypes } = JSON.parse(simctl('list', 'devicetypes', '-j'))
const { runtimes } = JSON.parse(simctl('list', 'runtimes', '-j'))
const ios = runtimes.filter((r) => r.platform === 'iOS' && r.isAvailable).sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }))
const wanted = process.env.DEMO_DEVICE
const isWanted = (name) => wanted ? name === wanted : /^iPhone \d+ Pro$/.test(name)
const supports = (r) => devicetypes.filter((d) => isWanted(d.name) && (!r.supportedDeviceTypes || r.supportedDeviceTypes.some((s) => s.identifier === d.identifier)))
// Newest runtime that can run the model (some only support one special device). iOS 27 closes apps that don't
// use the UIScene life cycle, which React Native's template doesn't yet, so stay below it.
const runtime = ios.filter((r) => parseInt(r.version, 10) < 27 && supports(r).length).pop()
if (!runtime) throw new Error(`No iOS simulator runtime for ${wanted ?? 'an iPhone Pro'} (Xcode > Settings > Components)`)
const deviceType = supports(runtime).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).pop()
if (!deviceType) throw new Error(`Device type not found${wanted ? `: ${wanted}` : ''}. Set DEMO_DEVICE to one of: ${devicetypes.map((d) => d.name).filter((n) => n.startsWith('iPhone')).join(', ')}`)
console.log(`Simulators: ${deviceType.name}, ${runtime.name}`)

// ── Create (or reuse) and boot ──────────────────────────────────────────
const existing = Object.values(JSON.parse(simctl('list', 'devices', '-j')).devices).flat()
const sims = {}
for (const { role, name } of ROLES) {
  let device = existing.find((d) => d.name === name && d.isAvailable && d.deviceTypeIdentifier === deviceType.identifier)
  const udid = device ? device.udid : simctl('create', name, deviceType.identifier, runtime.identifier).trim()
  sims[role] = { udid, name }
  spawnSync('xcrun', ['simctl', 'boot', udid])
  run('xcrun', ['simctl', 'bootstatus', udid, '-b'])
  // US English, so the status bar says 9:41 and not 09:41. Takes a restart to apply.
  const read = spawnSync('xcrun', ['simctl', 'spawn', udid, 'defaults', 'read', '-g', 'AppleLocale'], { encoding: 'utf8' })
  if (read.stdout?.trim() !== 'en_US') {
    run('xcrun', ['simctl', 'spawn', udid, 'defaults', 'write', '-g', 'AppleLocale', 'en_US'])
    run('xcrun', ['simctl', 'spawn', udid, 'defaults', 'write', '-g', 'AppleLanguages', '-array', 'en-US'])
    run('xcrun', ['simctl', 'shutdown', udid])
    run('xcrun', ['simctl', 'boot', udid])
    run('xcrun', ['simctl', 'bootstatus', udid, '-b'])
  }
  run('xcrun', ['simctl', 'ui', udid, 'appearance', 'light'])
  run('xcrun', ['simctl', 'status_bar', udid, 'override', '--time', '9:41', '--dataNetwork', 'wifi', '--wifiMode', 'active', '--wifiBars', '3',
    '--cellularMode', 'active', '--cellularBars', '4', '--operatorName', '', '--batteryState', 'charged', '--batteryLevel', '100'])
  // Fresh keychain: WDK keeps the wallet there, and it survives an app reinstall.
  run('xcrun', ['simctl', 'keychain', udid, 'reset'])
}
// Show the phones: Xcode 27 replaced Simulator.app with Device Hub.
const hub = join(out('xcode-select', ['-p']).trim(), '..', 'Applications', 'DeviceHub.app')
spawnSync('open', existsSync(hub) ? [hub] : ['-a', 'Simulator'])

// ── Build once, install everywhere ──────────────────────────────────────
const derived = join(state, 'build')
if (!process.argv.includes('--no-build')) {
  if (!existsSync(join(root, '.env.local'))) throw new Error('No .env.local yet: run `bash demo/up.sh` first')
  if (!existsSync(join(root, 'ios'))) run('npx', ['expo', 'prebuild', '--platform', 'ios'], { cwd: root })
  const workspace = readdirSync(join(root, 'ios')).find((f) => f.endsWith('.xcworkspace'))
  const scheme = workspace.replace('.xcworkspace', '')
  run('xcodebuild', ['-workspace', join('ios', workspace), '-scheme', scheme, '-configuration', 'Release', '-sdk', 'iphonesimulator',
    '-destination', 'generic/platform=iOS Simulator', '-derivedDataPath', derived, 'build'], { cwd: root })
}
const products = join(derived, 'Build', 'Products', 'Release-iphonesimulator')
const app = readdirSync(products).find((f) => f.endsWith('.app'))
if (!app) throw new Error(`No .app in ${products}`)
const appPath = join(products, app)
const appId = out('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleIdentifier', join(appPath, 'Info.plist')]).trim()

for (const { role } of ROLES) {
  const { udid } = sims[role]
  spawnSync('xcrun', ['simctl', 'uninstall', udid, appId])
  run('xcrun', ['simctl', 'install', udid, appPath])
  // Skip the "allow notifications?" style prompts the app might raise.
  spawnSync('xcrun', ['simctl', 'privacy', udid, 'grant', 'all', appId])
}

writeFileSync(join(state, 'sims.json'), JSON.stringify({ appId, appPath, device: deviceType.name, runtime: runtime.name, sims }, null, 2))

// ── Set each phone up as its family member ──────────────────────────────
for (const { role } of ROLES) {
  console.log(`Setting up ${sims[role].name} as ${role}…`)
  run('maestro', ['--device', sims[role].udid, 'test', '-e', `APP_ID=${appId}`, '-e', `ROLE=${role}`, join(here, 'maestro', 'setup.yaml')])
}
console.log('Simulators ready. Next: node record.mjs')
