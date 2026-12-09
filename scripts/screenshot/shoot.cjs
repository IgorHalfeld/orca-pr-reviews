// Draws the README screenshots in headless Chromium: src/panel.tsx runs on scripts/screenshot/
// orca-shim.ts (a stand-in for the `orca` module), fed the made-up data from src/test/demo.ts, and
// its component tree is drawn as HTML in Orca's dark theme with the sizes Orca's components use
// (12/14/16px text, a 4/8/12/16px gap scale, Orca's line tab bar).
// `orca plugin shot` needs Orca's window minimized, so this stands in for Orca's renderer. It is an
// approximation of Orca's look, not Orca itself; it fails if the first tab's label does not line
// up with the heading below it, the page scrolls sideways, or a PR row is out of line (see
// rowProblems), in either tab, at 800px, 360px, 560px and 1400px.
// Its packages live outside the plugin folder (Orca refuses to install a folder with symlinks, and
// node_modules/.bin has them): scripts/screenshot/setup.sh installs them in ~/.cache/pr-reviews-shot.
//   scripts/screenshot/setup.sh                      # once
//   node scripts/screenshot/shoot.cjs                # docs/screenshot.png and docs/screenshot-review.png
//   node scripts/screenshot/shoot.cjs --mine mine.json --review review.json --out-dir /tmp/live
// --mine/--review draw real data instead: dumps of `orca plugin dev request . prs.list --data
// '{"filters":{...},"kind":"mine"|"review"}' --json`.
const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs')
const { createRequire } = require('node:module')

const deps = process.env.PR_SHOT_DEPS || path.join(os.homedir(), '.cache', 'pr-reviews-shot')
const need = createRequire(path.join(deps, 'package.json'))
let esbuild, chromium
try {
  esbuild = need('esbuild')
  chromium = need('playwright').chromium
} catch {
  console.error(`esbuild and playwright are not in ${deps}: run scripts/screenshot/setup.sh first.`)
  process.exit(1)
}

const root = path.resolve(__dirname, '../..')
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : fallback
}
const width = Number(arg('width', '800'))
const outDir = path.resolve(root, arg('out-dir', 'docs'))
const liveMine = arg('mine', null)
const liveReview = arg('review', null)

const shim = path.join(__dirname, 'orca-shim.ts')
const orcaToShim = {
  name: 'orca-shim',
  setup(build) {
    build.onResolve({ filter: /^orca(\/.*)?$/ }, () => ({ path: shim }))
  }
}

async function bundle(contents, format) {
  const r = await esbuild.build({
    stdin: { contents, resolveDir: root, loader: 'tsx', sourcefile: 'shot-entry.tsx' },
    bundle: true,
    write: false,
    format,
    jsx: 'automatic',
    jsxImportSource: 'orca',
    platform: format === 'cjs' ? 'node' : 'browser',
    plugins: [orcaToShim],
    logLevel: 'warning'
  })
  return r.outputFiles[0].text
}

async function load(code) {
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', await bundle(code, 'cjs'))(mod, mod.exports, require)
  return mod.exports
}

const liveSnapshot = (file) => {
  const raw = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'))
  return raw.result?.result?.snapshot ?? raw.result?.snapshot ?? raw.snapshot ?? raw
}

// Orca's dark theme, and its tones.
const CSS = `
:root{--bg:#262626;--fg:#e8e3d9;--card:#2b2926;--muted:#3a3835;--mfg:#a39e93;--border:#4a4743;--input:#34322f;
--accent:#f2a93b;--warning:#e5a03a;--success:#5cc48a;--danger:#c9534c;color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
.panel{padding:12px 10px}
.flex{display:flex;min-width:0}.col{flex-direction:column}.row{flex-direction:row}.wrap{flex-wrap:wrap}
.txt{min-width:0;overflow-wrap:break-word}.txt.block{display:block}
.t-xs{font-size:12px}.t-sm{font-size:14px}.t-md{font-size:16px}
.muted{color:var(--mfg)}.tone-success{color:var(--success)}.tone-warning{color:var(--warning)}.tone-danger{color:var(--danger)}.tone-accent{color:var(--accent)}
.w-medium{font-weight:500}.w-semibold{font-weight:600}
h1,h2,h3{margin:0;font-weight:600}h1{font-size:16px}h2{font-size:14px}h3{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--mfg)}
.tabs{display:flex;flex-direction:column;gap:8px}
.tablist{display:inline-flex;width:fit-content;gap:4px;padding:3px;height:36px;align-items:center}
.tab{position:relative;border:1px solid transparent;padding:4px 8px;font:500 14px/1.4 inherit;font-family:inherit;color:var(--mfg);background:none;border-radius:6px}
.tab.active{color:var(--fg)}.tab.active::after{content:"";position:absolute;left:0;right:0;bottom:-5px;height:2px;background:var(--fg)}
.tabpanel{display:flex;flex-direction:column;gap:12px;min-width:0}
.btn{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border:1px solid var(--border);border-radius:6px;background:var(--input);color:var(--fg);font:500 14px inherit;font-family:inherit;white-space:nowrap}
.btn[disabled]{opacity:.5}.btn .ic{font-size:13px}
.icbtn{width:24px;height:24px;border:0;background:none;color:var(--mfg);font-size:13px;padding:0;flex-shrink:0}
.badge{display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:1px 8px;font-size:12px;font-weight:500;white-space:nowrap}
.badge.b-neutral{padding:1px 4px}.badge.b-line{border:1px solid var(--border)}
.badge .dot{width:6px;height:6px;border-radius:50%}
.badge.b-accent{background:var(--accent);color:#2a2116}.badge.b-danger{background:var(--danger);color:#fff}
button.lnk{font:inherit;color:var(--accent);background:none;border:0;padding:0;margin:0;cursor:pointer}
.field{display:flex;flex-direction:column;gap:6px;min-width:0}.field label{font-size:14px;font-weight:500}
.control{display:flex;align-items:center;justify-content:space-between;gap:6px;height:32px;padding:0 10px;border:1px solid var(--border);border-radius:6px;background:var(--input);font-size:14px;white-space:nowrap;overflow:hidden}
.control .chev{color:var(--mfg);font-size:11px}.control .ph{color:var(--mfg)}
.callout{border:1px solid var(--danger);border-radius:8px;padding:10px 12px}
.empty{display:flex;flex-direction:column;align-items:center;gap:8px;padding:32px 16px;text-align:center}
`

// Draws the shim's component tree as HTML. Runs in the page.
const RENDERER = String.raw`
const GAP = { none: 0, xs: 4, sm: 8, md: 12, lg: 16 }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const ICON = { refresh: '↻', play: '▷', agent: '⚙', expand: '⌄', collapse: '⌃', check: '✓', error: '!', branch: '⎇' }
const ALIGN = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', baseline: 'baseline' }
const JUSTIFY = { start: 'flex-start', center: 'center', end: 'flex-end', between: 'space-between' }
const len = (v) => (typeof v === 'number' ? v + 'px' : v)
function ago(at) {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000))
  return s < 60 ? s + 's ago' : s < 3600 ? Math.round(s / 60) + 'm ago' : s < 86400 ? Math.round(s / 3600) + 'h ago' : Math.round(s / 86400) + 'd ago'
}
function textClass(p) {
  return ['t-' + (p.size || 'sm'), p.muted ? 'muted' : '', p.tone && p.tone !== 'neutral' ? 'tone-' + p.tone : '', p.weight ? 'w-' + p.weight : ''].join(' ')
}
function flex(p, dir, defaultAlign) {
  const st = ['gap:' + GAP[p.gap || 'none'] + 'px']
  const align = p.align || defaultAlign
  if (align && ALIGN[align]) st.push('align-items:' + ALIGN[align])
  if (p.justify) st.push('justify-content:' + JUSTIFY[p.justify])
  return { cls: 'flex ' + dir + (p.wrap ? ' wrap' : ''), st }
}
// inline: inside a Text or Heading, where Orca draws a Text inline instead of as a block.
function render(node, inline = false) {
  if (node === null || node === undefined || node === false || node === true) return ''
  if (Array.isArray(node)) return node.map((n) => render(n, inline)).join('')
  if (typeof node !== 'object') return esc(node)
  const { type, props } = node
  if (typeof type === 'function') return render(type(props), inline)
  const p = props || {}
  const kids = () => render(p.children, inline || type === 'Text' || type === 'Heading')
  switch (type) {
    case 'Fragment': return kids()
    case 'Tabs': {
      const tabs = [].concat(p.children).filter(Boolean)
      const sel = tabs.find((t) => t.props.value === p.value) || tabs[0]
      return '<div class="tabs"><div class="tablist" role="tablist" aria-label="' + esc(p.label) + '">' +
        tabs.map((t) => '<button class="tab' + (t === sel ? ' active' : '') + '" role="tab">' + esc(t.props.label) + '</button>').join('') +
        '</div><div class="tabpanel">' + render(sel.props.children) + '</div></div>'
    }
    case 'Stack': { const f = flex(p, 'col'); return '<div class="' + f.cls + '" style="' + f.st.join(';') + '">' + kids() + '</div>' }
    case 'Row': { const f = flex(p, 'row', 'center'); return '<div class="' + f.cls + '" style="' + f.st.join(';') + '">' + kids() + '</div>' }
    case 'Box': {
      const dir = p.direction === 'row' ? 'row' : 'col'
      const f = flex(p, dir, dir === 'row' ? 'center' : undefined)
      const px = GAP[p.paddingX || p.padding || 'none'], py = GAP[p.paddingY || p.padding || 'none']
      f.st.push('padding:' + py + 'px ' + px + 'px')
      for (const k of ['width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight']) if (p[k] !== undefined) f.st.push(k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()) + ':' + len(p[k]))
      if (p.grow) f.st.push('flex-grow:1')
      if (p.shrink === false) f.st.push('flex-shrink:0')
      if (p.border) f.st.push('border:1px solid ' + (typeof p.border === 'string' ? 'var(--' + p.border + ')' : 'var(--border)'))
      if (p.radius) f.st.push('border-radius:' + { none: 0, sm: 4, md: 8, lg: 12, full: 999 }[p.radius] + 'px')
      if (p.background === 'card') f.st.push('background:var(--card)')
      if (p.background === 'muted') f.st.push('background:var(--muted)')
      return '<div class="' + f.cls + '" style="' + f.st.join(';') + '">' + kids() + '</div>'
    }
    case 'Text': return '<span class="txt ' + (inline ? '' : 'block ') + textClass(p) + '">' + kids() + '</span>'
    case 'Heading': { const h = 'h' + Math.min(3, p.level || 2); return '<' + h + '>' + kids() + '</' + h + '>' }
    case 'Button': return '<button class="btn"' + (p.disabled ? ' disabled' : '') + '>' + (p.icon ? '<span class="ic">' + (ICON[p.icon] || '') + '</span>' : '') + kids() + '</button>'
    case 'IconButton': return '<button class="icbtn" aria-label="' + esc(p.label) + '">' + (ICON[p.icon] || '') + '</button>'
    case 'Badge': {
      const tone = p.tone || 'neutral'
      if (tone === 'neutral') return '<span class="badge b-neutral">' + kids() + '</span>'
      if (tone === 'accent' || tone === 'danger') return '<span class="badge b-' + tone + '">' + kids() + '</span>'
      return '<span class="badge b-line"><span class="dot" style="background:var(--' + tone + ')"></span>' + kids() + '</span>'
    }
    // Orca draws a pressable Link as a button, which centres its text as buttons do.
    case 'Link': return '<button type="button" role="link" class="lnk">' + kids() + '</button>'
    case 'Select': {
      const opt = (p.options || []).find((o) => o.value === p.value)
      return '<div class="field">' + (p.labelHidden ? '' : '<label>' + esc(p.label) + '</label>') +
        '<div class="control" aria-label="' + esc(p.label) + '"><span>' + esc(opt ? opt.label : p.value) + '</span><span class="chev">⌄</span></div></div>'
    }
    case 'Input': return '<div class="field">' + (p.labelHidden ? '' : '<label>' + esc(p.label) + '</label>') + '<div class="control" aria-label="' + esc(p.label) + '">' + (p.value ? esc(p.value) : '<span class="ph">' + esc(p.placeholder || '') + '</span>') + '</div></div>'
    case 'Callout': return '<div class="callout"><div class="w-semibold">' + esc(p.title || '') + '</div>' + kids() + '</div>'
    case 'EmptyState': return '<div class="empty"><div class="w-semibold">' + esc(p.title) + '</div><div class="muted t-sm">' + esc(p.description || '') + '</div></div>'
    case 'Spinner': return '<div class="muted t-sm">' + esc(p.label || 'Loading…') + '</div>'
    case 'RelativeTime': return '<span>' + ago(p.at) + '</span>'
    default: throw new Error('The shot renderer does not draw ' + type)
  }
}
window.__RENDER__ = () => { document.getElementById('panel').innerHTML = render({ type: window.__PANEL__.default, props: {} }) }
`

// In the page: x of the first tab's label text and of the tab's h1 text, and the page's scroll width.
function measure() {
  const textX = (el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return range.getBoundingClientRect().left
  }
  // Every PR row: its title (a Text holding the "#N" link) and the lines beside it.
  const lines = (el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    // One entry per line box, [top, left]: the link's box and the text after it share a line.
    const out = []
    for (const r of [...range.getClientRects()].filter((r) => r.width).sort((a, b) => a.top - b.top)) {
      const last = out[out.length - 1]
      if (last && r.top - last[0] < 6) last[1] = Math.min(last[1], r.left)
      else out.push([r.top, r.left])
    }
    return out
  }
  const mid = (el) => { const r = el.getBoundingClientRect(); return (r.top + r.bottom) / 2 }
  const rows = []
  for (const link of document.querySelectorAll('button.lnk')) {
    const number = /^#\d+/.exec(link.textContent)
    const title = link.parentElement
    if (!number || title.firstChild !== link || !title.classList.contains('block')) continue
    const body = title.parentElement
    const prev = body.previousElementSibling
    const position = prev && prev.tagName === 'DIV' ? prev : null
    const dot = (position ? body.parentElement.previousElementSibling : prev)?.querySelector('span') ?? prev
    const titleLines = lines(title)
    const card = body.closest('[style*="border:1px"]')
    rows.push({
      name: number[0],
      card: [...document.querySelectorAll('[style*="border:1px"]')].indexOf(card),
      chain: Boolean(position),
      titleLeft: titleLines.map((l) => l[1]),
      titleWraps: titleLines.length > 1,
      siblingsLeft: [...body.children].slice(1).map((c) => c.getBoundingClientRect().left),
      bodyLeft: body.getBoundingClientRect().left,
      bodyRight: body.getBoundingClientRect().right,
      cardRight: card ? card.getBoundingClientRect().right : Infinity,
      firstLineMid: (() => { const r = document.createRange(); r.selectNodeContents(title); const f = r.getClientRects()[0]; return (f.top + f.bottom) / 2 })(),
      dotMid: dot ? mid(dot) : null,
      dotRight: dot ? dot.getBoundingClientRect().right : null,
      dotWidth: dot ? dot.getBoundingClientRect().width : null,
      dotX: dot ? (dot.getBoundingClientRect().left + dot.getBoundingClientRect().right) / 2 : null,
      positionMid: position ? mid(position.firstElementChild) : null
    })
  }
  return {
    rows,
    tabX: textX(document.querySelector('.tab')),
    headingX: textX(document.querySelector('.tabpanel h1')),
    scroll: document.documentElement.scrollWidth,
    inner: window.innerWidth
  }
}

// Every PR row reads from the same left edge: each line of its title (a centred title that wraps
// starts its lines further right), the lines below the title, the same column as the other rows
// of its card; its dot and position level with the title's first line; nothing past the card.
function rowProblems(rows) {
  const out = []
  const near = (a, b, tol = 0.5) => Math.abs(a - b) <= tol
  for (const r of rows) {
    if (!r.titleLeft.every((x) => near(x, r.bodyLeft))) out.push(`${r.name}: title lines start at x=${r.titleLeft.join(', ')}, not at the row's left edge x=${r.bodyLeft}`)
    if (!r.siblingsLeft.every((x) => near(x, r.bodyLeft))) out.push(`${r.name}: lines below the title start at x=${r.siblingsLeft.join(', ')}, not x=${r.bodyLeft}`)
    if (r.bodyRight > r.cardRight + 0.5) out.push(`${r.name}: row reaches x=${r.bodyRight}, past its card at x=${r.cardRight}`)
    if (r.dotMid !== null && !near(r.dotMid, r.firstLineMid, 2)) out.push(`${r.name}: dot centred at y=${r.dotMid}, title's first line at y=${r.firstLineMid}`)
    if (r.dotWidth !== null && (r.dotWidth < 6 || r.dotRight > r.bodyLeft - 4)) out.push(`${r.name}: dot is ${r.dotWidth}px wide and ends at x=${r.dotRight}, against the title at x=${r.bodyLeft}`)
    if (r.positionMid !== null && !near(r.positionMid, r.firstLineMid, 2)) out.push(`${r.name}: position centred at y=${r.positionMid}, title's first line at y=${r.firstLineMid}`)
  }
  const cards = new Map()
  for (const r of rows.filter((r) => r.chain)) cards.set(r.card, [...(cards.get(r.card) || []), r])
  for (const group of cards.values()) {
    const [a] = group
    for (const r of group) {
      if (!near(r.bodyLeft, a.bodyLeft)) out.push(`${r.name}: title at x=${r.bodyLeft}, ${a.name} in the same stack at x=${a.bodyLeft}`)
      if (!near(r.dotX, a.dotX)) out.push(`${r.name}: dot centred at x=${r.dotX}, ${a.name} in the same stack at x=${a.dotX}`)
    }
  }
  return out
}

;(async () => {
  let shots
  if (liveMine || liveReview) {
    const mine = liveMine ? liveSnapshot(liveMine) : null
    const review = liveReview ? liveSnapshot(liveReview) : null
    const filters = { ...(mine || review).filters, state: mine ? mine.filters.state : 'open' }
    const data = { mine, review, filters, accounts: { login: (mine || review).login, orgs: [] }, bots: [] }
    shots = [
      { tab: 'mine', out: 'live-mine.png', data },
      { tab: 'review', out: 'live-review.png', data }
    ]
  } else {
    const demo = await load(
      `import { DEMO_ACCOUNTS, DEMO_BOTS, DEMO_FILTERS, demoReviewSnapshot, demoSnapshot } from './src/test/demo'
       module.exports = { mine: demoSnapshot(), review: demoReviewSnapshot(), filters: DEMO_FILTERS, accounts: DEMO_ACCOUNTS, bots: DEMO_BOTS }`
    )
    shots = [
      { tab: 'mine', out: 'screenshot.png', data: demo },
      { tab: 'review', out: 'screenshot-review.png', data: demo, storage: { reviewTarget: 'bot:Review Bot' } }
    ]
  }
  const panel = await bundle(`import * as panel from './src/panel'; (window as any).__PANEL__ = panel`, 'iife')

  const browser = await chromium.launch()
  const problems = []
  for (const shot of shots) {
    for (const w of [width, 360, 560, 1400]) {
      const page = await browser.newPage({ viewport: { width: w, height: 900 }, deviceScaleFactor: w === width ? 2 : 1, colorScheme: 'dark' })
      page.on('pageerror', (e) => problems.push(`${shot.tab} ${w}px: ${e.message}`))
      const { data } = shot
      await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body><div class="panel" id="panel"></div></body></html>`)
      await page.addScriptTag({
        content: `window.__DATA__ = ${JSON.stringify(data)};
          window.__SHOT__ = {
            storage: { snapshot: __DATA__.mine, reviewSnapshot: __DATA__.review, filters: __DATA__.filters, accounts: __DATA__.accounts, bots: __DATA__.bots,
                       tab: ${JSON.stringify(shot.tab)}, agentModels: { claude: 'claude-opus-5-5', codex: '' }, ...${JSON.stringify(shot.storage || {})} },
            answer: (name, input) => name === 'prs.list' ? { snapshot: input.kind === 'review' ? __DATA__.review : __DATA__.mine, error: null }
              : name === 'prs.bots' ? { bots: __DATA__.bots, error: null } : name === 'prs.accounts' ? { accounts: __DATA__.accounts, error: null } : { message: 'ok' }
          };`
      })
      await page.addScriptTag({ content: panel })
      await page.addScriptTag({ content: RENDERER })
      await page.evaluate(async () => {
        window.__PANEL__.setup({ signal: new AbortController().signal })
        for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 20))
        window.__RENDER__()
      })
      const m = await page.evaluate(measure)
      if (Math.abs(m.tabX - m.headingX) > 0.5) problems.push(`${shot.tab} ${w}px: first tab label at x=${m.tabX}, heading at x=${m.headingX}`)
      if (m.scroll > m.inner) problems.push(`${shot.tab} ${w}px: page is ${m.scroll}px wide, wider than ${m.inner}px`)
      problems.push(...rowProblems(m.rows).map((p) => `${shot.tab} ${w}px: ${p}`))
      const wraps = m.rows.filter((r) => r.titleWraps).length
      console.log(`  ${m.rows.length} PR rows (${wraps} with a wrapping title) checked for alignment`)
      if (w === width) {
        const file = path.join(outDir, shot.out)
        await page.screenshot({ path: file, fullPage: true })
        console.log(`wrote ${path.relative(root, file)} (${shot.tab}, ${w}px): tab label x=${m.tabX}, heading x=${m.headingX}`)
      } else console.log(`checked ${shot.tab} at ${w}px: tab label x=${m.tabX}, heading x=${m.headingX}`)
      await page.close()
    }
  }
  await browser.close()
  if (problems.length) {
    console.error(problems.join('\n'))
    process.exit(1)
  }
  console.log('0 problems')
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
