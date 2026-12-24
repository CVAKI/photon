import { describe, expect, it } from 'vitest'
import { DISTRO, LinuxShell, type Exec } from '../../src/main/linux/linux-shell'

const fake = (distros: string, version = 0) => {
  const calls: string[] = []
  const exec: Exec = async (file, args) => {
    calls.push([file, ...args].join(' '))
    if (args[0] === '-l') return { code: 0, out: distros }
    return { code: args[0] === '--version' ? version : 0, out: 'ok' }
  }
  return { shell: new LinuxShell(exec), calls }
}

describe('linux shell', () => {
  it('runs nothing until its own distro exists', async () => {
    const f = fake('Ubuntu')
    expect((await f.shell.run('id')).ok).toBe(false)
    expect(f.calls).toHaveLength(1)
  })

  it('installs its own distro and closes off Windows', async () => {
    const f = fake('')
    expect((await f.shell.setup()).ok).toBe(true)
    expect(f.calls.join()).toContain(`--name ${DISTRO} --no-launch`)
    expect(f.calls.join()).toContain('enabled=false')
  })

  it('asks for a restart after turning WSL on', async () => {
    const f = fake('', 1)
    expect((await f.shell.setup()).message).toContain('Restart')
    expect(f.calls.join()).not.toContain('--name')
  })
})

it('keeps a log of the setup steps', async () => {
  const f = fake('')
  await f.shell.setup()
  expect(f.shell.log()).toContain('Download and install Ubuntu: done')
})

it('shows the command on the live screen and stops when it ends', async () => {
  const f = fake(DISTRO)
  await f.shell.run('whoami')
  expect(f.shell.screen().text).toContain('# whoami')
  expect(f.shell.screen().running).toBe(false)
})
