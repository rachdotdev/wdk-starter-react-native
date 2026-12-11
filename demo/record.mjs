// Records the Sprout family demo on the three simulators that sims.mjs prepared, driving every tap with
// Maestro so each take is the same. Writes the three recordings and a timeline (which phone did what, and
// when) to .state/rec/, then runs compose.mjs to make the final video.
//
//   node record.mjs                 the main flow
//   node record.mjs --with-decline  also show Parent 1 declining a second request
//
// Run `bash up.sh` right before each take: it starts a fresh chain and board, so every take starts from
// the same balances and history.

import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const state = join(here, '.state')
const recDir = join(state, 'rec')
rmSync(recDir, { recursive: true, force: true })
mkdirSync(recDir, { recursive: true })

const { appId, sims } = JSON.parse(readFileSync(join(state, 'sims.json'), 'utf8'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Each step: which phone acts, the caption shown while it does, the Maestro flow, and how long to stay on
// the result afterwards (compose.mjs shortens any longer still stretch to 1.5 s).
const STEPS = [
  { role: 'child', flow: 'child_ask', caption: 'Child asks for 20 USD₮ for a school trip', hold: 1500 },
  { role: 'parent1', flow: 'parent1_open', caption: 'Parent 1 gets the request', hold: 800 },
  { role: 'parent1', flow: 'parent1_sign', caption: 'Parent 1 signs: 1 of 2', hold: 1500 },
  { role: 'parent2', flow: 'parent2_open', caption: 'Parent 2 is asked for the second signature', hold: 800 },
  { role: 'parent2', flow: 'parent2_sign', caption: 'Parent 2 signs: 2 of 2, and the Family Safe pays', hold: 1500 },
  { role: 'child', flow: 'child_receive', caption: 'Child receives 20 USD₮', hold: 1500 },
  { role: 'parent1', flow: 'parent_history', caption: 'Both parents see the payment in their history', hold: 1000 },
  { role: 'parent2', flow: 'parent_history', caption: 'Both parents see the payment in their history', hold: 1500 }
]
if (process.argv.includes('--with-decline')) {
  STEPS.push(
    { role: 'child', flow: 'child_ask_again', caption: 'Child asks for 50 USD₮ for new sneakers', hold: 1000 },
    { role: 'parent1', flow: 'parent1_decline', caption: 'Parent 1 declines: nothing leaves the Safe', hold: 1500 },
    { role: 'child', flow: 'child_declined', caption: 'One “no” is enough to stop a payment', hold: 2000 }
  )
}

// Fresh app start on every phone, so each opens on its home screen with the seeded state.
for (const role of Object.keys(sims)) {
  spawnSync('xcrun', ['simctl', 'terminate', sims[role].udid, appId])
  spawnSync('xcrun', ['simctl', 'launch', sims[role].udid, appId])
}
await sleep(8000)

// Start all three recordings and note when each really started.
const recordings = {}
const recorders = []
for (const role of Object.keys(sims)) {
  const file = `${role}.mov`
  const proc = spawn('xcrun', ['simctl', 'io', sims[role].udid, 'recordVideo', '--codec=h264', '--force', join(recDir, file)])
  recorders.push(proc)
  recordings[role] = { file, startedAt: null }
  const started = new Promise((resolve) => {
    proc.stderr.on('data', (chunk) => {
      if (!recordings[role].startedAt && /Recording started/i.test(String(chunk))) {
        recordings[role].startedAt = Date.now()
        resolve()
      }
    })
    setTimeout(() => { recordings[role].startedAt ??= Date.now(); resolve() }, 5000)
  })
  await started
}
await sleep(2500)

const timeline = { recordings, steps: [] }
try {
  for (const step of STEPS) {
    const start = Date.now()
    console.log(`▶ ${step.role}: ${step.caption}`)
    const r = spawnSync('maestro', ['--device', sims[step.role].udid, 'test', '--no-reinstall-driver', '-e', `APP_ID=${appId}`, join(here, 'maestro', `${step.flow}.yaml`)], { stdio: 'inherit' })
    if (r.status !== 0) throw new Error(`Maestro flow ${step.flow} failed on ${step.role}`)
    await sleep(step.hold)
    timeline.steps.push({ ...step, start, end: Date.now() })
  }
  await sleep(1500)
} finally {
  for (const proc of recorders) proc.kill('SIGINT')
  await Promise.all(recorders.map((proc) => new Promise((resolve) => proc.on('exit', resolve))))
  writeFileSync(join(recDir, 'timeline.json'), JSON.stringify(timeline, null, 2))
}

console.log('Recorded. Composing…')
spawnSync('node', [join(here, 'compose.mjs'), join(recDir, 'timeline.json')], { stdio: 'inherit' })
