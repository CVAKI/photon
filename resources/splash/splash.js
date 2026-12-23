// Timings in milliseconds. The app calls __phase1() and __phase2() (see src/main/splash.ts).
const APPEAR = 3800 // the logo fades in and turns upright while it grows a little
const ZOOM = 1100 // the logo spins and shrinks away and the app takes its place
const WAIT_FOR_VIDEO = 2000 // never wait longer than this for the video

const stage = document.getElementById('stage')
const dim = document.getElementById('dim')
const ui = document.getElementById('ui')
const bar = document.querySelector('#bar i')
const clip = document.getElementById('clip')
const running = []
let skipped = false

const run = (frames, options, el = stage) => {
  const a = el.animate(frames, { fill: 'forwards', ...options })
  running.push(a)
  return a.finished.catch(() => undefined)
}

// click or any key: jump to the end
const skip = () => {
  skipped = true
  for (const a of running) a.finish()
}
addEventListener('pointerdown', skip)
addEventListener('keydown', skip)

window.__phase1 = async () => {
  await Promise.race([
    new Promise((r) => clip.addEventListener('canplay', r, { once: true })),
    new Promise((r) => clip.addEventListener('error', r, { once: true })),
    new Promise((r) => setTimeout(r, WAIT_FOR_VIDEO))
  ])
  if (skipped) return
  clip.play().catch(() => undefined)
  run([{ opacity: 0 }, { opacity: 1 }], { duration: 700 }, dim)
  run([{ opacity: 0 }, { opacity: 1 }], { duration: 700, delay: 500 }, ui)
  run(
    [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
    { duration: APPEAR, easing: 'ease-in-out' },
    bar
  )
  await run(
    [
      { opacity: 0, transform: 'rotate(-75deg) scale(0.7)', easing: 'ease-out' },
      {
        opacity: 1,
        offset: 0.15,
        transform: 'rotate(-62deg) scale(0.76)',
        easing: 'cubic-bezier(.45,0,.2,1)'
      },
      { opacity: 1, transform: 'rotate(0deg) scale(1.02)' }
    ],
    { duration: APPEAR }
  )
}

window.__phase2 = async () => {
  if (skipped) return
  // it spins fast, shrinks into the middle and fades, so the app shows where the logo was
  run([{ opacity: 1 }, { opacity: 0 }], { duration: ZOOM * 0.45 }, ui)
  run([{ opacity: 1 }, { opacity: 0 }], { duration: ZOOM }, dim)
  await run(
    [
      { opacity: 1, transform: 'rotate(0deg) scale(1.02)', easing: 'cubic-bezier(.5,0,.8,.5)' },
      { opacity: 0.6, offset: 0.55, transform: 'rotate(200deg) scale(0.45)', easing: 'ease-in' },
      { opacity: 0, transform: 'rotate(330deg) scale(0.03)' }
    ],
    { duration: ZOOM }
  )
}
