/* Wiki nuova · comportamento comune: icone, tema, schermate, copia, passi, barra laterale. */
(() => {
  const ICONS = {
    search: '<circle cx="11" cy="11" r="7.5"/><path d="m20.5 20.5-4.2-4.2"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    plus: '<path d="M5 12h14M12 5v14"/>',
    chevL: '<path d="m15 18-6-6 6-6"/>', chevR: '<path d="m9 18 6-6-6-6"/>', chevD: '<path d="m6 9 6 6 6-6"/>',
    book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v5h6M8 13h8M8 17h5"/>',
    star: '<path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12"/><circle cx="12" cy="12" r="3"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    clock: '<circle cx="12" cy="12" r="9.5"/><path d="M12 7v5l3 2"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l4 2"/>',
    clip: '<path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    pencil: '<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    server: '<rect x="2" y="3" width="20" height="7" rx="2"/><rect x="2" y="14" width="20" height="7" rx="2"/><path d="M6 6.5h.01M6 17.5h.01"/>',
    pulse: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    building: '<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M3 21h18M8 7h4M8 11h4M8 15h4"/>',
    pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    alert: '<circle cx="12" cy="12" r="9.5"/><path d="M12 8v4.5M12 16h.01"/>',
    warn: '<path d="m21.7 18-8-14a2 2 0 0 0-3.5 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3"/><path d="M12 9v4M12 17h.01"/>',
    terminal: '<path d="m4 17 6-6-6-6M12 19h8"/>',
    db: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    tag: '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r=".6"/>',
    dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
    issue: '<circle cx="12" cy="12" r="9.5"/><path d="M12 8v4.5M12 16h.01"/>',
    task: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="m9 12 2 2 4-4"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>',
    cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9Z"/>',
    sql: '<path d="M4 6h16M4 12h10M4 18h7M17 15l3 3-3 3"/>',
    stats: '<path d="M3 3v18h18M7 16V9M12 16V5M17 16v-4"/>',
    arrowR: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    ext: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    filter: '<path d="M22 3H2l8 9.5V19l4 2v-8.5z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>',
    route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    bold: '<path d="M6 12h9a4 4 0 0 1 0 8H6V4h8a4 4 0 0 1 0 8"/>',
    h: '<path d="M4 12h8M4 18V6M12 18V6M17 10l3-2v10"/>',
    quote: '<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"/>',
  }
  const sprite = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${Object.entries(ICONS).map(([k, d]) => `<symbol id="${k}" viewBox="0 0 24 24">${d}</symbol>`).join('')}</defs></svg>`
  document.body.insertAdjacentHTML('afterbegin', sprite)
  const ic = (n, cls = '') => `<svg class="i ${cls}"><use href="#${n}"/></svg>`

  // Barra laterale come nell'app (sezione Conoscenza aperta sulla Wiki)
  const side = document.querySelector('[data-side]')
  if (side) {
    const on = side.dataset.side
    const a = (k, label, icon) => `<a href="#" class="${on === k ? 'on' : ''}">${ic(icon)}${label}</a>`
    side.innerHTML = `<div class="brand"><img src="../shared/img/archie-logo.svg" alt="archie"></div><nav class="nav" aria-label="Navigazione principale">
      <div class="nav-g">Operatività</div>${a('dash', 'Dashboard', 'dashboard')}${a('iss', 'Issue', 'issue')}${a('tsk', 'Task di area', 'task')}${a('man', 'Manutenzione', 'wrench')}
      <div class="nav-g">Anagrafiche</div>${a('rep', 'Site Repository', 'server')}${a('cli', 'Clienti', 'building')}${a('sit', 'Siti', 'pin')}
      <div class="nav-g">Conoscenza</div>${a('wiki', 'Wiki', 'book')}${side.dataset.sub ? `<div class="sub">${side.dataset.sub.split('|').map((s) => { const [k, l] = s.split(':'); return `<a href="#" data-go-screen="${k}" class="${side.dataset.subOn === k ? 'on' : ''}">${l}</a>` }).join('')}</div>` : ''}${a('drv', 'Drive', 'folder')}${a('sql', 'Generatore SQL', 'sql')}
    </nav>`
  }
  window.WK = { ic, startHash: location.hash.slice(1).split(',') }

  // Tema: chiaro/scuro dall'indirizzo (#dark) o dal sistema
  const root = document.documentElement
  const press = (sel, attr, val) => document.querySelectorAll(`${sel} button`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[attr] === val)))
  const setTheme = (t) => { root.dataset.theme = t; press('[data-theme-seg]', 'theme', t) }
  document.querySelector('[data-theme-seg]')?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTheme(b.dataset.theme) })

  // Schermate: un solo HTML per proposta, la barra in alto passa dall'una all'altra
  const screens = [...document.querySelectorAll('section.screen')]
  const notes = Object.fromEntries(screens.map((s) => [s.id, s.dataset.note || '']))
  const setScreen = (id) => {
    if (!screens.some((s) => s.id === id)) return
    screens.forEach((s) => s.classList.toggle('on', s.id === id))
    press('[data-screen-seg]', 'screen', id)
    document.querySelectorAll('[data-go-screen]').forEach((a) => a.classList.toggle('on', a.dataset.goScreen === id))
    const n = document.querySelector('.pv .note'); if (n) n.textContent = notes[id]
    const t = document.querySelector('[data-title]'); const s = screens.find((x) => x.id === id)
    if (t && s.dataset.title) t.textContent = s.dataset.title
    document.querySelectorAll('.scroll').forEach((x) => { x.scrollTop = 0 })
    const h = location.hash.slice(1).split(',').filter((x) => x === 'dark' || x === 'light')
    history.replaceState(null, '', `#${[id, ...h].join(',')}`)
    document.dispatchEvent(new CustomEvent('wk:screen', { detail: id }))
  }
  document.querySelector('[data-screen-seg]')?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setScreen(b.dataset.screen) })
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-go-screen]')
    if (g) { e.preventDefault(); setScreen(g.dataset.goScreen) }
  })
  window.WK.setScreen = setScreen

  // Copia: feedback sul pulsante e messaggio in basso
  const toast = document.createElement('div'); toast.className = 'toast'; toast.setAttribute('role', 'status')
  document.body.appendChild(toast)
  let tt
  const say = (msg) => { toast.innerHTML = `${ic('check')}${msg}`; toast.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => toast.classList.remove('on'), 2200) }
  window.WK.say = say
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-copy]')
    if (!c) return
    e.preventDefault(); e.stopPropagation()
    const txt = c.dataset.copy || c.closest('.code')?.querySelector('pre')?.innerText || ''
    navigator.clipboard?.writeText(txt).catch(() => {})
    const old = c.innerHTML
    c.classList.add('done'); c.innerHTML = `${ic('check', 'sm')}Copiato`
    setTimeout(() => { c.classList.remove('done'); c.innerHTML = old }, 1400)
    say(c.dataset.say || 'Copiato negli appunti')
  })
  // Passi da spuntare (restano solo per chi legge)
  document.addEventListener('click', (e) => { const k = e.target.closest('.steps .ck'); if (k) k.closest('li').classList.toggle('done') })

  const h = location.hash.slice(1).split(',')
  setTheme(h.includes('dark') ? 'dark' : h.includes('light') ? 'light' : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  setScreen(h.find((x) => screens.some((s) => s.id === x)) || screens[0]?.id)
})()
