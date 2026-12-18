// Pure Web Audio API procedural mechanical foley (muted by default, 0 KB media assets).
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

class RelayAudio {
  constructor() {
    this.ctx = null
    this.enabled = false
  }

  get isEnabled() {
    return this.enabled && !reducedMotion()
  }

  toggle() {
    if (reducedMotion()) {
      this.enabled = false
      return false
    }
    this.enabled = !this.enabled
    if (this.enabled) {
      this.ensureContext()
      this.playClick()
    }
    try {
      sessionStorage.setItem('relay-audio', this.enabled ? '1' : '0')
    } catch {
      // Ignore unavailable storage
    }
    return this.enabled
  }

  ensureContext() {
    if (typeof AudioContext === 'undefined' && typeof webkitAudioContext === 'undefined') return null
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext
      this.ctx = new Ctx()
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {})
    }
    return this.ctx
  }

  playTick(pitch = 720) {
    if (!this.isEnabled) return
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(pitch, now)
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.42, now + 0.024)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(0.028, now + 0.003)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028)
    osc.connect(gain).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.032)
  }

  playClick() {
    if (!this.isEnabled) return
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(260, now)
    osc.frequency.exponentialRampToValueAtTime(98, now + 0.055)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(0.065, now + 0.004)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06)
    osc.connect(gain).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.065)
  }

  playThock(phase = 0) {
    if (!this.isEnabled) return
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const base = phase === 2 ? 320 : phase === 1 ? 230 : 170
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(base, now)
    osc.frequency.exponentialRampToValueAtTime(base * 0.45, now + 0.065)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(0.08, now + 0.005)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.072)
    osc.connect(gain).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.078)

    if (phase === 2) {
      const bell = ctx.createOscillator()
      const bg = ctx.createGain()
      bell.type = 'triangle'
      bell.frequency.setValueAtTime(523.25, now + 0.018)
      bell.frequency.setValueAtTime(783.99, now + 0.062)
      bg.gain.setValueAtTime(0.0001, now + 0.018)
      bg.gain.linearRampToValueAtTime(0.032, now + 0.026)
      bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.19)
      bell.connect(bg).connect(ctx.destination)
      bell.start(now + 0.018)
      bell.stop(now + 0.2)
    }
  }

  playUnlock() {
    if (!this.isEnabled) return
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const notes = [330, 440, 659.25]
    notes.forEach((freq, i) => {
      const t = now + i * 0.055
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(freq, t)
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.linearRampToValueAtTime(0.03, t + 0.008)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2)
      osc.connect(gain).connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 0.22)
    })
  }

  dispose() {
    if (this.ctx) {
      this.ctx.close().catch(() => {})
      this.ctx = null
    }
  }
}

export const relayAudio = new RelayAudio()
