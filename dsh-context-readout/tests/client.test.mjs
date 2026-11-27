import assert from 'node:assert/strict'
import { test } from 'node:test'

const hookSlots = []
let cursor = 0

const React = {
  createElement(type, props, ...children) {
    return { type, props: { ...props, ...(children.length > 0 ? { children: children.length === 1 ? children[0] : children } : {}) } }
  },
  useState(initial) {
    const slot = hookSlots[cursor++] ?? { value: initial }
    hookSlots[cursor - 1] = slot
    return [slot.value, next => { slot.value = next }]
  },
  useRef(initial) {
    const slot = hookSlots[cursor++] ?? { value: { current: initial } }
    hookSlots[cursor - 1] = slot
    return slot.value
  },
  useEffect() { cursor += 0 },
  useId() { return ':r1:' },
}

const reactDom = { createPortal: element => ({ type: 'portal', element }) }

let plugin
globalThis.window = { __ModuleLoader__: { load: registration => { plugin = registration.factory(spec => spec === 'react' ? React : reactDom) } } }
globalThis.document = { body: {} }

await import('../client.js')

function resolve(element) {
  if (element === null || typeof element !== 'object') return element
  if (typeof element.type === 'function') return resolve(element.type(element.props))
  return element
}

function render(useProjection, options = {}) {
  hookSlots.length = 0
  cursor = 0
  return resolve(options.component({ useProjection }))
}

function setup() {
  const registered = []
  const dictionaries = []
  const injected = []
  const ctx = {
    effect: callback => { callback(); return () => {} },
    locale: {
      register(ns, locale, dict) {
        dictionaries.push({ ns, locale, dict })
        return () => {}
      },
      bind(ns) {
        return (key, vars = {}) => {
          const dict = dictionaries.find(entry => entry.ns === ns && entry.locale === 'en')?.dict ?? {}
          return (dict[key] ?? key).replace('{percent}', vars.percent ?? '')
        }
      },
    },
    slots: {
      inject(key, callback) { injected.push(key); callback(); return () => {} },
      register(options, component) { registered.push({ options, component }); return () => {} },
    },
  }
  plugin.apply(ctx)
  return { registered, dictionaries, injected }
}

function projection(data) {
  return key => data[key]
}

const PRESSURE = {
  contextPressure: { projectedTokens: 96_180, contextWindow: 256_000 },
  contextBreakdown: { systemTokens: 1_300, toolsTokens: 4_900, messageTokens: 63_300 },
}

test('registers one dock entry and both dictionaries', () => {
  const { registered, dictionaries, injected } = setup()
  assert.deepEqual(injected, ['conversation.composer.dock'])
  assert.equal(registered.length, 1)
  assert.equal(registered[0].options.name, 'conversation.composer.dock')
  assert.equal(registered[0].options.id, 'context-readout')
  assert.equal(typeof registered[0].component, 'function')
  assert.deepEqual(dictionaries.map(entry => entry.locale), ['en', 'zh'])
})

test('trigger reads percent, used, and window', () => {
  const { registered } = setup()
  const tree = render(projection(PRESSURE), { component: registered[0].component })
  const button = tree.props.children[1]
  assert.equal(button.type, 'button')
  assert.equal(button.props['aria-label'], '38% of context used')
  assert.equal(button.props.title, '38% of context used')
  const label = button.props.children[1]
  assert.equal(label.props.children, '38% · ~96.2K / 256K')
})

test('ring tracks the bounded percent', () => {
  const { registered } = setup()
  const tree = render(projection(PRESSURE), { component: registered[0].component })
  const svg = tree.props.children[1].props.children[0]
  const fill = svg.props.children[1]
  const circumference = 2 * Math.PI * 5.5
  assert.equal(fill.props.strokeDasharray, `${circumference * 38 / 100} ${circumference}`)
})

test('stylesheet carries the theme-derived type and the shipped-meter rule', () => {
  const { registered } = setup()
  const tree = render(projection(PRESSURE), { component: registered[0].component })
  const css = tree.props.children[0].props.children
  assert.match(css, /font-size:calc\(var\(--dsh-content-font-size-secondary,13px\) - 1px\)/)
  assert.match(css, /\[data-composer-dock\]>span\[style\*="--dsh-context-"\]\{display:none!important\}/)
})

test('renders nothing without a reported capacity', () => {
  const { registered } = setup()
  assert.equal(render(projection({ contextPressure: { pressureTokens: 1_200 } }), { component: registered[0].component }), null)
  assert.equal(render(projection({}), { component: registered[0].component }), null)
})

test('renders nothing when the dock injects no projection seat', () => {
  const { registered } = setup()
  assert.equal(registered[0].component({}), null)
})

test('millions stay in the compact form', () => {
  const { registered } = setup()
  const tree = render(projection({
    contextPressure: { pressureTokens: 1_048_576, contextWindow: 2_097_152 },
  }), { component: registered[0].component })
  assert.equal(tree.props.children[1].props.children[1].props.children, '50% · ~1M / 2.1M')
})
