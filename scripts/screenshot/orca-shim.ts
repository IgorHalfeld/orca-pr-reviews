// A stand-in for the `orca` module, so scripts/screenshot/shoot.cjs can run src/panel.tsx outside
// Orca: atoms are plain values, storage and plugin.request answer from window.__SHOT__, and
// components are names the shot's renderer turns into HTML. Never loaded by Orca itself.
type Shot = { storage: Record<string, unknown>; answer: (name: string, input: unknown) => unknown }
declare const window: { __SHOT__: Shot }

export type Atom<T> = { value: T }
export function atom<T>(keyOrInitial: unknown, initial?: T): Atom<T> {
  return { value: (arguments.length >= 2 ? initial : keyOrInitial) as T }
}
export const read = <T>(a: Atom<T>): T => a.value
export const set = <T>(a: Atom<T>, value: T): void => void (a.value = value)
export const update = <T>(a: Atom<T>, fn: (v: T) => T): void => void (a.value = fn(a.value))
export const derived = <T>(compute: () => T) => ({ get value() { return compute() } })

export const storage = {
  get: async (key: string) => window.__SHOT__.storage[key] ?? null,
  set: async (key: string, value: unknown) => void (window.__SHOT__.storage[key] = value)
}
export const plugin = { request: async (name: string, input?: unknown) => window.__SHOT__.answer(name, input) }
export const shell = { openExternal: async () => ({ opened: true }) }

// Components are their names; the renderer in shoot.cjs draws them.
export const Stack = 'Stack', Row = 'Row', Box = 'Box', Text = 'Text', Heading = 'Heading', Button = 'Button'
export const IconButton = 'IconButton', Badge = 'Badge', Link = 'Link', Select = 'Select', Input = 'Input'
export const Callout = 'Callout', EmptyState = 'EmptyState', Spinner = 'Spinner', RelativeTime = 'RelativeTime'
export const Tabs = 'Tabs', Tab = 'Tab'

export type OrcaNode = unknown
export const jsx = (type: unknown, props: Record<string, unknown>) => ({ type, props })
export const jsxs = jsx
export const jsxDEV = jsx
export const Fragment = 'Fragment'
