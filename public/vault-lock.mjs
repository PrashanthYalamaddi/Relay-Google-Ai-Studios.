// Animated precision mechanical vault lock dial and local access key badge.
// Reacts physically to keystrokes, password strength, invite code progress,
// submission verification, and successful unlock.

const reducedMedia = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function shortFingerprint(input = '') {
  let h = 2166136261
  const s = String(input || 'RELAY-LOCAL-VAULT')
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  const hex = (h >>> 0).toString(16).toUpperCase().padStart(8, '0')
  return `${hex.slice(0, 4)}-${hex.slice(4)}`
}

export function initVaultLock() {
  const dial = document.getElementById('vault-lock-dial')
  const stateEl = document.getElementById('vault-lock-state')
  const keyIdEl = document.getElementById('vault-key-id')
  const keyMetaEl = document.getElementById('vault-key-meta')
  if (!dial) {
    return {
      tick: () => {},
      setStrength: () => {},
      setInviteProgress: () => {},
      setMode: () => {},
      setBusy: () => {},
      setError: () => {},
      unlock: () => Promise.resolve(),
      reset: () => {},
      updateFingerprint: () => {}
    }
  }

  const outerRing = dial.querySelector('.vl-ring-outer')
  const midRing = dial.querySelector('.vl-ring-mid')
  const innerRing = dial.querySelector('.vl-ring-inner')
  const ticksGroup = dial.querySelector('.vl-ticks')
  const pins = [...dial.querySelectorAll('.vl-pin')]

  // Populate 36 calibrated degree ticks once
  if (ticksGroup && !ticksGroup.childElementCount) {
    const ns = 'http://www.w3.org/2000/svg'
    for (let i = 0; i < 36; i++) {
      const angle = (i * 10 * Math.PI) / 180
      const major = i % 3 === 0
      const r1 = major ? 76 : 80
      const r2 = 88
      const line = document.createElementNS(ns, 'line')
      line.setAttribute('x1', (100 + Math.cos(angle) * r1).toFixed(2))
      line.setAttribute('y1', (100 + Math.sin(angle) * r1).toFixed(2))
      line.setAttribute('x2', (100 + Math.cos(angle) * r2).toFixed(2))
      line.setAttribute('y2', (100 + Math.sin(angle) * r2).toFixed(2))
      line.setAttribute('class', major ? 'vl-tick major' : 'vl-tick')
      ticksGroup.append(line)
    }
  }

  let angleOuter = 0
  let angleMid = 0
  let angleInner = 0

  function applyAngles() {
    if (reducedMedia()) return
    if (outerRing) outerRing.style.transform = `rotate(${angleOuter}deg)`
    if (midRing) midRing.style.transform = `rotate(${angleMid}deg)`
    if (innerRing) innerRing.style.transform = `rotate(${angleInner}deg)`
  }

  function setPins(count) {
    const clamped = Math.max(0, Math.min(pins.length, count))
    pins.forEach((pin, idx) => {
      pin.classList.toggle('is-lit', idx < clamped)
    })
  }

  function setLabel(text) {
    if (stateEl) stateEl.textContent = text
  }

  function updateFingerprint(seed, meta = 'SCRYPT-32K / SHA-256 SESSION') {
    if (keyIdEl) keyIdEl.textContent = `KEY-${shortFingerprint(seed)}`
    if (keyMetaEl) keyMetaEl.textContent = meta
  }

  return {
    tick(dir = 1) {
      angleOuter += 14 * dir
      angleMid -= 22 * dir
      angleInner += 30 * dir
      dial.dataset.status = 'keying'
      applyAngles()
      dial.classList.remove('is-pulsing')
      void dial.offsetWidth
      dial.classList.add('is-pulsing')
    },
    setStrength(level) {
      setPins(level)
      const labels = ['LOCKED / ENTER CREDENTIALS', 'PIN 1 OF 4 / ADD LENGTH', 'PIN 2 OF 4 / MODERATE', 'PIN 3 OF 4 / STRONG KEY', 'PIN 4 OF 4 / SEALED KEY']
      setLabel(labels[Math.max(0, Math.min(4, level))] || labels[0])
    },
    setInviteProgress(chars) {
      const lit = Math.min(4, Math.ceil(chars / 2))
      setPins(lit)
      setLabel(chars >= 8 ? 'INVITE CODE COMPLETE' : `INVITE ${chars} OF 8 CHARACTERS`)
    },
    setMode(mode) {
      dial.dataset.mode = mode
      dial.dataset.status = 'locked'
      angleOuter += 30
      angleMid -= 45
      applyAngles()
      if (mode === 'signin') {
        setPins(1)
        setLabel('LOCKED / SCRYPT + SHA-256')
        updateFingerprint('SIGNIN-VAULT', 'LOCAL HTTPONLY SESSION')
      } else if (mode === 'register') {
        setPins(0)
        setLabel('READY / FORGE NEW KEY')
        updateFingerprint('NEW-KEY-PENDING', 'SALTED SCRYPT N=32768')
      } else {
        setPins(0)
        setLabel('READY / TEAM INVITE CODE')
        updateFingerprint('INVITE-LINK', 'SHARED PROJECT ACCESS')
      }
    },
    setBusy(busy) {
      dial.dataset.status = busy ? 'verifying' : 'locked'
      if (busy) setLabel('VERIFYING KEY HASH')
    },
    setError() {
      dial.dataset.status = 'error'
      setLabel('KEY REJECTED / TRY AGAIN')
      if (!reducedMedia()) {
        dial.classList.remove('is-shake')
        void dial.offsetWidth
        dial.classList.add('is-shake')
      }
    },
    unlock() {
      dial.dataset.status = 'unlocked'
      setPins(4)
      setLabel('VAULT UNLOCKED / ACCESS GRANTED')
      if (reducedMedia()) return Promise.resolve()
      angleOuter = Math.round(angleOuter / 360) * 360 + 180
      angleMid = Math.round(angleMid / 360) * 360
      angleInner = Math.round(angleInner / 360) * 360 + 90
      applyAngles()
      return new Promise(resolve => setTimeout(resolve, 360))
    },
    reset() {
      dial.dataset.status = 'locked'
      dial.classList.remove('is-shake', 'is-pulsing')
      setPins(1)
      setLabel('LOCKED / SCRYPT + SHA-256')
      updateFingerprint('RELAY-LOCAL-VAULT', 'LOCAL HTTPONLY SESSION')
    },
    updateFingerprint
  }
}
