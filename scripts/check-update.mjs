// Why does Photon not offer an update? Run: node scripts/check-update.mjs [installed version]
/* global process, console, fetch */
const REPO = 'CVAKI/photon'
const installed = process.argv[2] ?? '0.1.0'
const base = `https://github.com/${REPO}/releases`
let failed = false

const pass = (text) => console.log(`PASS  ${text}`)
const fail = (text, fix) => {
  failed = true
  console.log(`FAIL  ${text}\n      Fix: ${fix}`)
}
const newer = (a, b) => a.localeCompare(b, undefined, { numeric: true }) > 0

async function main() {
  // the same question the installed app asks: which release is "latest"? Pre-releases and drafts never are.
  const latest = await fetch(`${base}/latest`, { redirect: 'manual' })
  const tag = /\/releases\/tag\/([^/]+)$/.exec(latest.headers.get('location') ?? '')?.[1]
  if (!tag)
    return fail(
      'there is no "latest" release (it is a draft or a pre-release, or nothing is published)',
      `open ${base}, edit the release, untick "Set as a pre-release", tick "Set as the latest release", save`
    )
  pass(`latest release is ${tag}`)

  const yml = await fetch(`${base}/download/${tag}/latest.yml`)
  if (!yml.ok) return fail(`${tag} has no latest.yml`, 'upload dist\\latest.yml to that release')
  const text = await yml.text()
  const version = /^version:\s*(\S+)/m.exec(text)?.[1]
  const file = /^path:\s*(\S+)/m.exec(text)?.[1]
  const size = Number(/^\s+size:\s*(\d+)/m.exec(text)?.[1])
  if (!version || !file) return fail('latest.yml cannot be read', 'upload the one from dist again')
  pass(`latest.yml says version ${version}`)

  if (newer(version, installed)) pass(`${version} is newer than the installed ${installed}`)
  else
    fail(
      `${version} is not newer than the installed ${installed}`,
      'publish a release with a higher version'
    )

  for (const name of [file, `${file}.blockmap`]) {
    const res = await fetch(`${base}/download/${tag}/${name}`, { method: 'HEAD' })
    const length = Number(res.headers.get('content-length'))
    if (!res.ok) fail(`${name} is missing`, `upload dist\\${name} to the release`)
    else if (name === file && size && length !== size)
      fail(`${name} does not match latest.yml`, 'upload all three files from the same build')
    else pass(`${name} is there`)
  }
}

await main().catch((e) => fail(`could not reach GitHub: ${e.message}`, 'check the connection'))
console.log(
  failed ? '\nUpdate check FAILED' : '\nUpdate check OK: the installed app should offer it'
)
process.exitCode = failed ? 1 : 0
