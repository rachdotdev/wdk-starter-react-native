// Adds a voice-over to out/sprout-family-demo.mp4 and writes out/sprout-family-demo-voice.mp4. The picture is
// copied as it is, and the original video stays untouched.
//
//   node narrate.mjs               reads ELEVENLABS_API_KEY from the environment or demo/.env (git-ignored)
//   node narrate.mjs --scratch     macOS's built-in voice, to check the timing without a key
//
// Each line is tied to one or more steps of the video (window numbers in out/edit.json) and has to end before
// they do. Clips are kept in .state/voice/, so only lines that changed are generated again.

import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const scratch = process.argv.includes('--scratch')
const outDir = join(here, 'out')
const clips = join(here, '.state', 'voice')
mkdirSync(clips, { recursive: true })

const LINES = [
  { id: 'ask', windows: [0, 0], text: 'This is Sprout, a family wallet built with Tether’s WDK. Maya needs twenty USDT for a school trip, and asks both parents for it.' },
  { id: 'parent1-open', windows: [1, 1], text: 'Parent one gets the request right away,' },
  { id: 'parent1-sign', windows: [2, 2], text: 'and approves it. That’s one of two signatures.' },
  { id: 'parent2-open', windows: [3, 3], text: 'Now parent two is asked for the second signature.' },
  { id: 'parent2-sign', windows: [4, 4], text: 'With both signatures, the family Safe pays.' },
  { id: 'receive', windows: [5, 5], text: 'Maya gets the twenty USDT.' },
  { id: 'history', windows: [6, 7], text: 'Both parents now see the payment in their history, signed by the two of them.' },
  { id: 'ask-again', windows: [8, 8], text: 'Next, Maya asks for fifty USDT for new sneakers.' },
  { id: 'decline', windows: [9, 9], text: 'This time parent one says no, so nothing leaves the Safe.' },
  { id: 'end', windows: [10, 10], text: 'One no is enough to stop a payment.' }
]
const LEAD = 0.3 // after the step starts
const TAIL = 0.15 // before the next one
const MAX_TEMPO = 1.1

// The Homebrew build that compose.mjs uses, if it is there.
const FULL = '/opt/homebrew/opt/ffmpeg-full/bin/'
const bin = (name) => existsSync(FULL + name) ? FULL + name : name
const seconds = (file) => Number(execFileSync(bin('ffprobe'), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }))

const envFile = join(here, '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)
const key = process.env.ELEVENLABS_API_KEY
// The voice and settings of the WDK Starter demo video.
const voiceId = process.env.ELEVENLABS_VOICE_ID || 'QngvLQR8bsLR5bzoa6Vv'
const model = process.env.ELEVENLABS_MODEL || 'eleven_v4'
const settings = { stability: 0.5, similarity_boost: 0.5, style: 0.75, speed: 1.15, use_speaker_boost: true }
if (!scratch && !key) throw new Error('Set ELEVENLABS_API_KEY, in the environment or in demo/.env')

// Spelled the way it should sound.
const spoken = (text) => text?.replaceAll('WDK', 'W D K')

async function speak (i) {
  const { id, text } = LINES[i]
  const hash = createHash('sha1').update(JSON.stringify(scratch ? ['say', text] : [voiceId, model, settings, text])).digest('hex').slice(0, 8)
  const file = join(clips, `${id}-${hash}.${scratch ? 'aiff' : 'mp3'}`)
  if (existsSync(file)) return file
  if (scratch) {
    execFileSync('say', ['-o', file, text])
    return file
  }
  const send = (body) => fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ text: spoken(text), model_id: model, seed: 7, voice_settings: settings, ...body })
  })
  // The lines around it keep the intonation going from one clip to the next. Some models don't accept them.
  let response = await send({ previous_text: spoken(LINES[i - 1]?.text), next_text: spoken(LINES[i + 1]?.text) })
  if ([400, 422].includes(response.status)) response = await send({})
  if (!response.ok) throw new Error(`ElevenLabs ${response.status} for "${id}": ${(await response.text()).slice(0, 200)}`)
  writeFileSync(file, Buffer.from(await response.arrayBuffer()))
  return file
}

const video = join(outDir, 'sprout-family-demo.mp4')
const total = seconds(video)
const { windows } = JSON.parse(readFileSync(join(outDir, 'edit.json'), 'utf8'))

const placed = []
for (const [i, line] of LINES.entries()) {
  const file = await speak(i)
  const start = (line.windows[0] === 0 ? 0 : windows[line.windows[0]].from) + LEAD
  const room = Math.min(windows[line.windows[1]].to, total) - TAIL - start
  const length = seconds(file)
  const tempo = Math.max(1, length / room)
  console.log(`${line.id.padEnd(13)} ${start.toFixed(1)}s  ${length.toFixed(1)}s of ${room.toFixed(1)}s${tempo > 1 ? `  sped up ${tempo.toFixed(2)}×` : ''}`)
  if (tempo > MAX_TEMPO) throw new Error(`"${line.id}" is too long for its step: shorten it`)
  placed.push({ ...line, file, start, tempo, seconds: length / tempo })
}

const filter = placed.map((p, i) => `[${i + 1}:a]aresample=48000,aformat=channel_layouts=stereo,atempo=${p.tempo.toFixed(4)},adelay=${Math.round(p.start * 1000)}:all=1[a${i}]`)
filter.push(`${placed.map((_, i) => `[a${i}]`).join('')}amix=inputs=${placed.length}:normalize=0:duration=longest,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,apad[a]`)
const target = join(scratch ? clips : outDir, 'sprout-family-demo-voice.mp4')
const r = spawnSync(bin('ffmpeg'), ['-v', 'error', '-y', '-i', video, ...placed.flatMap((p) => ['-i', p.file]), '-filter_complex', filter.join(';'),
  '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', String(total), '-movflags', '+faststart', target], { encoding: 'utf8' })
if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr.slice(-1500)}`)

writeFileSync(join(scratch ? clips : outDir, 'narration.json'), JSON.stringify(placed.map(({ id, text, start, seconds }) => ({ id, text, start, seconds })), null, 2))
console.log(`Done: ${target} (${seconds(target).toFixed(1)} s)`)
