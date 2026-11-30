import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { slots } from '../server/presentation.mjs'
import { dialogue } from '../src/beats.ts'

const base = process.env.PREVIEW_URL || 'http://127.0.0.1:4399'
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
  args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : []
})
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => {
    const trace = window.movieTrace = { ends: {}, captions: {}, sounds: [], errors: [], titleMusic: false }
    const seen = new WeakSet()
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function() {
      const film = this.closest('.pavo-film')
      if (film && this.tagName === 'VIDEO' && !seen.has(this)) {
        seen.add(this)
        const key = film.dataset.slot
        trace.captions[key] = []
        this.addEventListener('ended', () => {
          trace.ends[key] = { path: new URL(this.currentSrc).pathname, time: this.currentTime,
            duration: this.duration, decodedAudio: this.webkitAudioDecodedByteCount,
            ended: this.ended, muted: this.muted, width: this.videoWidth, height: this.videoHeight }
        }, { once: true })
        this.addEventListener('timeupdate', () => {
          const cap = film.querySelector('.film-dialogue:not([hidden]) span')?.textContent
          if (cap && !trace.captions[key].includes(cap)) trace.captions[key].push(cap)
        })
      }
      if (this.tagName === 'AUDIO') {
        const path = new URL(this.src, location.href).pathname
        if (document.body.classList.contains('pavo-playing') && /\/audio\/(voice|music)\//.test(path)) trace.sounds.push(path)
        if (path.includes('bgm_explore')) this.addEventListener('playing', () => {
          if (!document.querySelector('.title-screen')?.hidden && !this.muted) trace.titleMusic = true
        }, { once: true })
      }
      return play.call(this)
    }
  })
  await page.goto(base)
  await page.waitForFunction(() => {
    const v = document.querySelector('.title-screen.has-loop video')
    return v && v.loop && !v.paused && v.readyState >= 2 && v.currentTime > .25 && v.src.includes('00-title-loop.mp4')
  })
  assert.deepEqual(await page.locator('.title-menu button span').allTextContents(), ['踏入山门','自由演武','断刃宗卷','音画键位'])
  await page.mouse.click(28, 240)
  await page.waitForFunction(() => window.movieTrace.titleMusic)
  await page.getByRole('button', { name: '点击踏入山门' }).click()
  for (const [slot, phase, stage] of [['intro'], ['brothers','bridgeIntro',2], ['draw','draw',3], ['gate','ending',3]]) {
    if (phase) await page.evaluate(([stage, phase]) => {
      const d = window.__ZHANYUAN_DEBUG__
      d.reset({ stage, initialState: { phase } }); d.resume()
    }, [stage, phase])
    await page.waitForFunction(key => {
      const v = document.querySelector('.pavo-film[data-slot="' + key + '"][data-track="video"]:not([hidden]) video')
      return v && v.readyState >= 2 && !v.paused && !v.muted && v.currentTime > .25
    }, slot)
    if (slot === 'intro') {
      await page.keyboard.press('KeyM')
      assert.equal(await page.locator('.pavo-film video').evaluate(el => el.muted), true)
      await page.keyboard.press('KeyM')
      assert.equal(await page.locator('.pavo-film video').evaluate(el => el.muted), false)
    }
    await page.waitForFunction(key => window.movieTrace.ends[key], slot, { timeout: 20000 })
    await page.waitForFunction(() => !window.__ZHANYUAN_DEBUG__.getState().cinematicVideo, undefined, { timeout: 1500 })
  }
  const t = await page.evaluate(() => window.movieTrace)
  assert.deepEqual([...errors, ...t.sounds], [])
  for (const [slot, name] of Object.entries(slots)) {
    const e = t.ends[slot]
    assert.equal(e.path, '/assets/cutscenes/' + name + '.mp4')
    assert.ok(e.ended && !e.muted && e.decodedAudio > 0 && Math.abs(e.time - e.duration) < .04)
    assert.deepEqual([e.width, e.height], [1920, 1080])
  }
  assert.deepEqual(t.captions, { intro: [dialogue.m_intro_1, dialogue.m_intro_2],
    brothers: [dialogue.b1_intro, dialogue.b2_intro], draw: dialogue.m_phase1_start.match(/[^。]+。/g),
    gate: [dialogue.m_defeat_2] })
  // Reject only the first unmuted film attempt, as a browser autoplay policy can do.
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function() {
      if (this.closest('.pavo-film') && this.tagName === 'VIDEO' && !this.muted && !window.deniedFilm) {
        window.deniedFilm = true
        return Promise.reject(new DOMException('gesture required', 'NotAllowedError'))
      }
      return play.call(this)
    }
  })
  await page.reload()
  await page.getByRole('button', { name: '点击踏入山门' }).click()
  await page.waitForFunction(() => {
    const v = document.querySelector('.pavo-film video'), cap = document.querySelector('.pavo-film .film-dialogue:not([hidden])')
    return window.deniedFilm && v?.muted && !v.paused && v.currentTime > .3 && cap?.dataset.line === 'm_intro_1' &&
      window.movieTrace.sounds.some(path => path.endsWith('/m_intro_1.mp3'))
  })
  await page.keyboard.press('Space')
  await page.waitForFunction(() => !window.__ZHANYUAN_DEBUG__.getState().cinematicVideo)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ native: t.ends, captions: t.captions, simultaneousExternalTracks: t.sounds, titleMusic: t.titleMusic, blockedAutoplayRecovered: true }))
} finally {
  await browser.close()
}
