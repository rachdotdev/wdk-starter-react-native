// Turns the three simulator recordings into one 16:9 demo video, then makes a contact sheet.
//
//   node compose.mjs [timeline.json]   (default: .state/rec/timeline.json, written by record.mjs)
//
// What it does:
// 1. Lines the three recordings up on one clock (each started at a slightly different moment).
// 2. Finds stretches where nothing moves on any phone (waiting for Maestro or the chain) and shortens each
//    to HOLD seconds, so every key state still pauses on screen for about 1.5 s.
// 3. Lays the phones side by side (Parent 1, Child, Parent 2), keeps the phone in use bright with a pink
//    label, dims the other two, fades between them in 0.5 s, and adds a caption for each step.
// 4. Writes out/sprout-family-demo.mp4 (1920×1080, 30 fps) and out/sprout-family-demo-contact-sheet.png.
//
// Needs an ffmpeg with drawtext. Homebrew's plain ffmpeg has none: `brew install ffmpeg-full`.

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const FULL = '/opt/homebrew/opt/ffmpeg-full/bin/'
const FFMPEG = process.env.DEMO_FFMPEG || (existsSync(FULL + 'ffmpeg') ? FULL + 'ffmpeg' : 'ffmpeg')

const here = dirname(fileURLToPath(import.meta.url))
const timelinePath = resolve(process.argv[2] || join(here, '.state/rec/timeline.json'))
const recDir = dirname(timelinePath)
const outDir = join(here, 'out')
const work = join(recDir, 'work')
mkdirSync(outDir, { recursive: true })
mkdirSync(work, { recursive: true })

const W = 1920
const H = 1080
const FPS = 30
const HOLD = Number(process.env.DEMO_HOLD || 1.5)
const MIN_STEP = Number(process.env.DEMO_MIN_STEP || 5)
const LEAD = 3
const FADE = 0.5
const PHONE_H = 800
const PHONE_TOP = 150
const BEZEL = 12
const ORDER = ['parent1', 'child', 'parent2']
const CENTERS = { parent1: 480, child: 960, parent2: 1440 }
const LABELS = { parent1: 'Parent 1', child: 'Child', parent2: 'Parent 2' }

const fontDir = join(here, '..', 'node_modules', '@expo-google-fonts')
const FONT_DISPLAY = process.env.DEMO_FONT_DISPLAY || join(fontDir, 'fredoka', '600SemiBold', 'Fredoka_600SemiBold.ttf')
const FONT_BODY = process.env.DEMO_FONT_BODY || join(fontDir, 'manrope', '700Bold', 'Manrope_700Bold.ttf')
// Captions say "USD₮": Fredoka has no ₮, Manrope does.
const FONT_CAPTION = process.env.DEMO_FONT_CAPTION || join(fontDir, 'manrope', '800ExtraBold', 'Manrope_800ExtraBold.ttf')
for (const f of [FONT_DISPLAY, FONT_BODY, FONT_CAPTION]) if (!existsSync(f)) throw new Error(`Font not found: ${f} (run npm install in the repo root)`)

const timeline = JSON.parse(readFileSync(timelinePath, 'utf8'))

function ff (args, { quiet = true } = {}) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-y', ...args], { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.status !== 0) {
    console.error(r.stderr.slice(-4000))
    throw new Error('ffmpeg failed')
  }
  if (!quiet) process.stderr.write(r.stderr)
  return r.stderr
}

const probe = (file) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8' }))

// ── 1. One clock ─────────────────────────────────────────────────────────
const common = Math.max(...ORDER.map((r) => timeline.recordings[r].startedAt))
const rel = (ms) => (ms - common) / 1000

const first = probe(join(recDir, timeline.recordings[ORDER[0]].file)).streams.find((s) => s.codec_type === 'video')
const PHONE_W = Math.round((PHONE_H * first.width) / first.height / 2) * 2

const norm = {}
for (const role of ORDER) {
  const rec = timeline.recordings[role]
  norm[role] = join(work, `${role}.mp4`)
  const offset = (common - rec.startedAt) / 1000
  console.log(`Normalising ${role} (offset ${offset.toFixed(2)} s)…`)
  ff(['-ss', offset.toFixed(3), '-i', join(recDir, rec.file), '-vf', `fps=${FPS},scale=${PHONE_W}:${PHONE_H}:flags=lanczos,format=yuv420p`, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', norm[role]])
}
const duration = Math.min(...ORDER.map((r) => Number(probe(norm[r]).format.duration)))

// ── 2. Shorten still stretches ──────────────────────────────────────────
// Maestro needs several seconds to start each step, so hand over LEAD seconds in: the last result stays up longer.
const steps = timeline.steps.map((s, i) => ({ ...s, start: rel(s.start) + (i ? LEAD : 0), end: rel(s.end) }))
const begin = Math.max(0, steps[0].start - 2)
const end = Math.min(duration, steps[steps.length - 1].end + 2.5)

console.log('Finding still stretches…')
const fd = ff(['-i', norm.parent1, '-i', norm.child, '-i', norm.parent2, '-filter_complex',
  '[0]scale=160:-2[a];[1]scale=160:-2[b];[2]scale=160:-2[c];[a][b][c]hstack=inputs=3,freezedetect=n=-55dB:d=' + HOLD, '-f', 'null', '-'])
const freezes = []
let open = null
for (const line of fd.split('\n')) {
  const s = line.match(/freeze_start: ([\d.]+)/)
  const e = line.match(/freeze_end: ([\d.]+)/)
  if (s) open = Number(s[1])
  if (e && open !== null) { freezes.push([open, Number(e[1])]); open = null }
}
if (open !== null) freezes.push([open, duration])

// A hand-over to another step inside a still stretch starts a new one, so both sides get their pause.
const starts = steps.map((s) => s.start)
const stills = freezes.flatMap(([fs, fe]) => {
  const at = [fs, ...starts.filter((t) => t > fs && t < fe), fe]
  return at.slice(1).map((t, i) => [at[i], t])
})
// What to cut: the rest of each still stretch after its pause.
let cuts = stills.map(([fs, fe]) => [Math.max(begin, fs + HOLD), Math.min(end, fe)]).filter(([a, b]) => b - a >= 0.2)
// Every step stays on screen for at least MIN_STEP seconds, so its caption can be read: cut less where needed.
steps.forEach((s, i) => {
  const from = i === 0 ? begin : s.start
  const to = i + 1 < steps.length ? steps[i + 1].start : end
  const inside = cuts.filter(([a, b]) => a >= from && b <= to)
  let missing = MIN_STEP - (to - from - inside.reduce((sum, [a, b]) => sum + (b - a), 0))
  // Share the extra time out, the shortest stretch first, so the start and the result both get some.
  inside.sort((x, y) => (x[1] - x[0]) - (y[1] - y[0])).forEach((cut, k) => {
    const give = Math.max(0, Math.min(missing / (inside.length - k), cut[1] - cut[0]))
    cut[0] += give
    missing -= give
  })
})
let keep = [[begin, end]]
for (const [from, to] of cuts) {
  if (to - from <= 0) continue
  keep = keep.flatMap(([a, b]) => {
    if (to <= a || from >= b) return [[a, b]]
    const parts = []
    if (from > a) parts.push([a, from])
    if (to < b) parts.push([to, b])
    return parts
  })
}
keep = keep.filter(([a, b]) => b - a > 1 / FPS)
const total = keep.reduce((sum, [a, b]) => sum + (b - a), 0)
const map = (t) => {
  let acc = 0
  for (const [a, b] of keep) {
    if (t < a) return acc
    if (t <= b) return acc + (t - a)
    acc += b - a
  }
  return acc
}
console.log(`Kept ${keep.length} pieces: ${(end - begin).toFixed(1)} s → ${total.toFixed(1)} s`)

// ── 3. Layout, highlight, captions ──────────────────────────────────────
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, '\u2019').replace(/:/g, '\\:').replace(/%/g, '\\%').replace(/,/g, '\\,')
const n = (x) => x.toFixed(3)

// Which phone is in use: each step's phone, from that step's start until the next step starts.
const windows = steps.map((s, i) => ({ role: s.role, from: map(s.start), to: i + 1 < steps.length ? map(steps[i + 1].start) : total + 1, caption: s.caption }))
const merged = []
for (const w of windows) {
  const last = merged[merged.length - 1]
  if (last && last.role === w.role) last.to = w.to
  else merged.push({ ...w })
}
// Activity of a phone at time t, 0 (dimmed) to 1 (in use), with FADE-second ramps at each hand-over.
function activity (role) {
  const parts = merged.filter((w) => w.role === role).map((w) => {
    const a = Math.max(0, w.from - FADE / 2)
    const b = w.to + FADE / 2
    return `clip(min((t-${n(a)})/${FADE}\\,(${n(b)}-t)/${FADE})\\,0\\,1)`
  })
  if (merged[0].role === role) parts.push(`lt(t\\,${n(merged[0].from)})`)
  return parts.length ? `min(1\\,${parts.join('+')})` : '0'
}

// Rounded phone screen mask and bezel, drawn once.
const R = 46
const mask = join(work, 'mask.png')
const bezel = join(work, 'bezel.png')
const rr = (w, h, r) => `255*lte(pow(max(0\\,max(${r}-X\\,X-(${w}-1-${r})))\\,2)+pow(max(0\\,max(${r}-Y\\,Y-(${h}-1-${r})))\\,2)\\,${r * r})`
ff(['-f', 'lavfi', '-i', `color=black:s=${PHONE_W}x${PHONE_H}`, '-vf', `format=gray,geq=lum='${rr(PHONE_W, PHONE_H, R)}'`, '-frames:v', '1', mask])
const BW = PHONE_W + BEZEL * 2
const BH = PHONE_H + BEZEL * 2
ff(['-f', 'lavfi', '-i', `color=0x2A0A1E:s=${BW}x${BH}`, '-vf', `format=rgba,geq=r='42':g='10':b='30':a='${rr(BW, BH, R + BEZEL)}'`, '-frames:v', '1', bezel])

const select = keep.map(([a, b]) => `between(t\\,${n(a)}\\,${n(b)})`).join('+')
const filters = []
filters.push(`color=0xFFF5FA:s=${W}x${H}:r=${FPS}:d=${n(total)}[bg0]`)
filters.push('[3:v]format=gray,split=3[mk0][mk1][mk2]')
filters.push('[4:v]format=rgba,split=3[bz0][bz1][bz2]')
let bg = 'bg0'
ORDER.forEach((role, i) => {
  const a = activity(role)
  const x = CENTERS[role] - PHONE_W / 2
  filters.push(`[${i}:v]select='${select}',setpts=N/${FPS}/TB,` +
    `eq=eval=frame:brightness='-0.10*(1-(${a}))':saturation='1-0.65*(1-(${a}))':contrast='1-0.30*(1-(${a}))',format=rgba[v${i}]`)
  filters.push(`[v${i}][mk${i}]alphamerge[m${i}]`)
  filters.push(`[${bg}][bz${i}]overlay=${x - BEZEL}:${PHONE_TOP - BEZEL}:shortest=1[b${i}]`)
  filters.push(`[b${i}][m${i}]overlay=${x}:${PHONE_TOP}:shortest=1[p${i}]`)
  // Label: pink pill while the phone is in use, muted text otherwise.
  const label = esc(LABELS[role])
  filters.push(`[p${i}]drawtext=fontfile='${FONT_DISPLAY}':text='${label}':fontsize=34:fontcolor=0x7A4A64:x=${CENTERS[role]}-tw/2:y=${PHONE_TOP - 70}:alpha='1-(${a})',` +
    `drawtext=fontfile='${FONT_DISPLAY}':text='${label}':fontsize=34:fontcolor=white:box=1:boxcolor=0xE0218A:boxborderw=14|26:x=${CENTERS[role]}-tw/2:y=${PHONE_TOP - 70}:alpha='${a}'[l${i}]`)
  bg = `l${i}`
})
filters.push(`[${bg}]drawtext=fontfile='${FONT_BODY}':text='${esc('Sprout · family Safe on Arbitrum One · both parents sign every payment · built with WDK')}':fontsize=22:fontcolor=0x7A4A64:x=(w-tw)/2:y=26[hdr]`)
let last = 'hdr'
windows.forEach((w, i) => {
  if (!w.caption) return
  const from = n(w.from)
  const to = n(Math.min(w.to, total))
  const alpha = `min(1\\,min((t-${from})/0.25\\,(${to}-t)/0.25))`
  filters.push(`[${last}]drawtext=fontfile='${FONT_CAPTION}':text='${esc(w.caption)}':fontsize=38:fontcolor=0x2A0A1E:box=1:boxcolor=white@0.92:boxborderw=18|34:x=(w-tw)/2:y=${H - 88}:enable='between(t\\,${from}\\,${to})':alpha='${alpha}'[c${i}]`)
  last = `c${i}`
})
filters.push(`[${last}]format=yuv420p[out]`)

const script = join(work, 'filter.txt')
writeFileSync(script, filters.join(';\n'))
const final = join(outDir, 'sprout-family-demo.mp4')
console.log(`Composing ${final} (${total.toFixed(1)} s)…`)
const still = ['-loop', '1', '-framerate', String(FPS), '-t', n(total + 1)]
ff(['-i', norm.parent1, '-i', norm.child, '-i', norm.parent2, ...still, '-i', mask, ...still, '-i', bezel,
  '-/filter_complex', script, '-map', '[out]', '-r', String(FPS), '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', final])

// ── 4. Contact sheet ────────────────────────────────────────────────────
const finalDur = Number(probe(final).format.duration)
const frames = 16
const every = finalDur / frames
const sheet = join(outDir, 'sprout-family-demo-contact-sheet.png')
ff(['-i', final, '-vf',
  `fps=1/${n(every)},scale=480:270,drawtext=fontfile='${FONT_BODY}':text='%{pts\\:hms}':fontsize=16:fontcolor=white:box=1:boxcolor=0x2A0A1E@0.8:boxborderw=6:x=8:y=h-th-8,tile=4x4:padding=6:margin=6:color=0xFFF5FA`,
  '-frames:v', '1', sheet])

writeFileSync(join(outDir, 'edit.json'), JSON.stringify({ seconds: finalDur, keep, windows }, null, 2))
console.log(`Done: ${final} (${finalDur.toFixed(1)} s) and ${sheet}`)
if (finalDur < 60 || finalDur > 90) console.warn(`Note: the video is ${finalDur.toFixed(1)} s; the brief asks for 60–90 s. Adjust DEMO_HOLD or the step holds in record.mjs.`)
