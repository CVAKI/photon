import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dir = join(__dirname, '../../resources/splash')

describe('opening screen files', () => {
  it('has everything the splash window loads, and the page loads nothing else', () => {
    for (const f of ['index.html', 'splash.css', 'splash.js', 'logo-mask.png', 'splash.mp4'])
      expect(existsSync(join(dir, f)), f).toBe(true)
    const html = readFileSync(join(dir, 'index.html'), 'utf8')
    expect(html).toContain("default-src 'none'")
    expect(html).not.toMatch(/https?:\/\//)
    expect(html).toContain('Phot(γ)n')
    expect(statSync(join(dir, 'splash.mp4')).size).toBeLessThan(8 * 1024 * 1024)
  })

  it('is copied into the installer', () => {
    expect(readFileSync(join(__dirname, '../../electron-builder.yml'), 'utf8')).toMatch(
      /extraResources:\s*\n\s*- from: resources\/splash\s*\n\s*to: splash/
    )
  })

  it('can be skipped by click or key, and always ends', () => {
    const js = readFileSync(join(dir, 'splash.js'), 'utf8')
    expect(js).toContain("addEventListener('pointerdown', skip)")
    expect(js).toContain("addEventListener('keydown', skip)")
    expect(js).toContain('WAIT_FOR_VIDEO')
  })
})
