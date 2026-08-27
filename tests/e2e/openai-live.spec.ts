/**
 * LIVE test: proves the OpenAI provider actually returns a schema-valid
 * description. Costs a real API call, so it is opt-in — it only runs with
 * SBR_LIVE=1 and an OPENAI_API_KEY in the environment.
 *
 *   SBR_LIVE=1 npx playwright test tests/e2e/openai-live.spec.ts
 *
 * Uses a real photographic-ish frame (an ffmpeg testsrc pattern) rather than a
 * flat color field, so the model has actual framing to describe.
 */

import { _electron as electron, test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync } from 'fs'
import { execFileSync } from 'child_process'
import { tmpdir } from 'os'
import { join } from 'path'

declare global {
  interface Window {
    sbr: any
    __sbr: { store: any }
  }
}

const LIVE = process.env.SBR_LIVE === '1' && !!process.env.OPENAI_API_KEY

let app: ElectronApplication
let page: Page
let liveDir: string
let clipPath: string

test.skip(!LIVE, 'live OpenAI test — set SBR_LIVE=1 and OPENAI_API_KEY to run')

test.beforeAll(async () => {
  liveDir = mkdtempSync(join(tmpdir(), 'sbr-live-'))
  clipPath = join(liveDir, 'clip.mp4')
  execFileSync('ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=24:duration=2',
    '-pix_fmt', 'yuv420p', clipPath
  ])
  app = await electron.launch({
    args: ['out/main/index.js'],
    // Force the OpenAI branch even if Anthropic creds also exist.
    env: { ...process.env, SBR_SMOKE_DIR: liveDir, SBR_PROVIDER: 'openai' }
  })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  await app?.close()
})

test('OpenAI provider returns a schema-valid description', async () => {
  const res = await page.evaluate(async ({ clip, dir }: { clip: string; dir: string }) => {
    const still = `${dir}/frame.png`
    await window.sbr.extractFrame(clip, 0.5, still)
    return await window.sbr.describeFrame(still, 'midjourney', 'Test frame.')
  }, { clip: clipPath, dir: liveDir })

  if (!res.ok) throw new Error(`describe failed: ${res.error}`)

  const d = res.description
  for (const key of [
    'shotSize', 'cameraAngle', 'lensFeel', 'subjects', 'blocking',
    'environment', 'lighting', 'colorMood', 'promptText'
  ]) {
    expect(typeof d[key], `${key} should be a string`).toBe('string')
    expect(d[key].length, `${key} should be non-empty`).toBeGreaterThan(0)
  }
  expect(Array.isArray(d.styleKeywords)).toBe(true)
  expect(d.styleKeywords.length).toBeGreaterThan(0)

  console.log('\n--- OpenAI promptText ---\n' + d.promptText + '\n')
})
