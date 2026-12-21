import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { runInNewContext } from 'node:vm'

// Load the actual browser factory, exposing its private store only in the test VM.
// No tab renderer or live plugin-manager operations are involved here.
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const marker = 'function createUpdatesStore(remote) {'
assert.equal(source.split(marker).length, 2, 'expected one store factory')
const loadClient = (now = Date.now) => {
  const vm = { Date: { now }, window: { __ModuleLoader__: { load: ({ factory }) => factory(() => ({})) } } }
  runInNewContext(source.replace(marker, `globalThis.createStore = createUpdatesStore\n    ${marker}`), vm)
  return vm
}
const vm = loadClient()

const ok = value => ({ ok: true, value })
const bundle = name => ({ name, installed: true, version: '1.0.0', update: 'registry' })
const listed = (installed, ...values) => ok({ status: 'listed', installed, versions: values.map(version => ({ version, bundle: true })) })
const versions = (...values) => listed('1.0.0', ...values)
const registerTab = store => {
  const unsubscribe = store.subscribe(() => {})
  return { unsubscribe, initialCheck: store.ensureChecked() }
}

test('remounting during or after a check reuses the same check and choices', async () => {
  const pending = Promise.withResolvers()
  let calls = 0
  const store = vm.createStore({
    listBundles: async () => { calls++; return ok([bundle('A')]) },
    listVersions: () => pending.promise,
  })
  const first = registerTab(store)
  first.unsubscribe()
  const second = registerTab(store)
  assert.equal(store.getSnapshot().phase, 'loading')
  assert.equal(second.initialCheck, undefined)
  pending.resolve(versions('1.2.0', '1.1.0'))
  await first.initialCheck
  store.patchRow('A', { target: '1.1.0', selected: false })
  second.unsubscribe()
  const third = registerTab(store)
  assert.equal(third.initialCheck, undefined)
  assert.equal(calls, 1)
  assert.equal(store.getSnapshot().rows[0].target, '1.1.0')
  assert.equal(store.getSnapshot().rows[0].selected, false)
  third.unsubscribe()
  store.dispose()
})

test('batch continues without a tab, never runs twice, and refreshes once after finishing', async () => {
  const pending = Promise.withResolvers()
  const secondStarted = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const updates = []
  let scans = 0
  const store = vm.createStore({
    listBundles: async () => ok(++scans === 1 ? [bundle('A'), bundle('B')] : []),
    listVersions: async () => versions('1.1.0'),
    updateBundle(name, target) {
      updates.push([name, target])
      if (name === 'A') return pending.promise
      secondStarted.resolve()
      return finish.promise
    },
  })
  const tab = registerTab(store)
  await tab.initialCheck
  const batch = store.runUpdate()
  tab.unsubscribe()
  await store.runUpdate()
  store.invalidate()
  pending.resolve({ ok: false, error: { message: 'update failed' } })
  await secondStarted.promise
  const reopened = registerTab(store)
  assert.equal(store.getSnapshot().progress.name, 'B')
  assert.equal(store.getSnapshot().log[0].status, 'failed')
  assert.equal(scans, 1)
  reopened.unsubscribe()
  finish.resolve(ok({ result: { application: 'restart-required' } }))
  await batch
  assert.deepEqual(updates, [['A', '1.1.0'], ['B', '1.1.0']])
  assert.equal(scans, 2)
  assert.equal(store.getSnapshot().phase, 'ready')
  assert.equal(store.getSnapshot().log[1].status, 'restartRequired')
  store.dispose()
})

test('coalesces invalidations during a check and discards outdated responses', async () => {
  const pending = Promise.withResolvers()
  let scans = 0
  const seen = []
  const store = vm.createStore({
    listBundles: () => ++scans === 1 ? pending.promise : Promise.resolve(ok([bundle('fresh')])),
    listVersions: async name => { seen.push(name); return versions('1.1.0') },
  })
  const check = store.ensureChecked()
  store.invalidate()
  store.invalidate()
  assert.equal(store.refresh(), undefined)
  pending.resolve(ok([bundle('stale')]))
  await check
  assert.equal(scans, 2)
  assert.deepEqual(seen, ['fresh'])
  assert.equal(store.getSnapshot().rows[0].name, 'fresh')
  store.dispose()
})

test('checks up to three bundles at once and advances progress in completion order', async () => {
  const names = ['A', 'B', 'C', 'D', 'E']
  const pending = new Map(names.map(name => [name, Promise.withResolvers()]))
  const started = []
  const progress = []
  let inFlight = 0
  let peak = 0
  const store = vm.createStore({
    listBundles: async () => ok([
      ...names.map(bundle),
      { ...bundle('git'), update: 'git' },
      { ...bundle('missing'), installed: false },
      { ...bundle('broken'), error: { code: 'not-bundle' } },
    ]),
    async listVersions(name) {
      started.push(name)
      peak = Math.max(peak, ++inFlight)
      try { return await pending.get(name).promise } finally { inFlight-- }
    },
  })
  store.subscribe(() => {
    const value = store.getSnapshot().progress
    if (value) progress.push([value.current, value.total])
  })

  const check = store.ensureChecked()
  await setImmediate()
  assert.deepEqual(started, ['A', 'B', 'C'])
  assert.deepEqual(progress, [[0, 5]])

  pending.get('C').resolve(versions('1.1.0'))
  await setImmediate()
  assert.deepEqual(started, ['A', 'B', 'C', 'D'])
  assert.deepEqual(progress, [[0, 5], [1, 5]])

  pending.get('D').resolve(ok({ status: 'refused', reason: 'registry unavailable' }))
  await setImmediate()
  assert.deepEqual(started, names)
  assert.deepEqual(progress, [[0, 5], [1, 5], [2, 5]])

  pending.get('E').resolve(versions('1.1.0'))
  pending.get('B').resolve(versions('1.1.0'))
  pending.get('A').reject(new Error('network lost'))
  await check
  const result = store.getSnapshot()
  assert.equal(peak, 3)
  assert.deepEqual(progress, [[0, 5], [1, 5], [2, 5], [3, 5], [4, 5], [5, 5]])
  assert.equal(result.phase, 'ready')
  assert.equal(result.progress, null)
  assert.deepEqual(Array.from(result.rows, row => row.name), ['B', 'C', 'E'])
  assert.deepEqual(Array.from(result.warnings, warning => [warning.name, warning.reason]), [
    ['A', 'network lost'], ['D', 'registry unavailable'],
  ])
  store.dispose()
})

test('invalidation drains active lookups without starting queued work or publishing stale progress', async () => {
  const pending = new Map(['A', 'B', 'C'].map(name => [name, Promise.withResolvers()]))
  const started = []
  const ready = []
  let scans = 0
  const store = vm.createStore({
    listBundles: async () => ok((++scans === 1 ? ['A', 'B', 'C', 'queued'] : ['fresh']).map(bundle)),
    listVersions(name) {
      started.push(name)
      return pending.get(name)?.promise ?? versions('1.1.0')
    },
  })
  store.subscribe(() => {
    const { phase, rows } = store.getSnapshot()
    if (phase === 'ready') ready.push(Array.from(rows, row => row.name))
  })
  const check = store.ensureChecked()
  await setImmediate()
  assert.deepEqual(started, ['A', 'B', 'C'])
  store.invalidate()
  const rechecking = store.getSnapshot()
  assert.equal(rechecking.rechecking, true)
  assert.equal(rechecking.progress, null)
  store.invalidate()
  pending.get('A').resolve(versions('1.1.0'))
  pending.get('C').reject(new Error('stale failure'))
  await setImmediate()
  assert.equal(scans, 1)
  assert.equal(store.getSnapshot(), rechecking)
  assert.deepEqual(started, ['A', 'B', 'C'])

  pending.get('B').resolve(versions('1.1.0'))
  await check
  assert.equal(scans, 2)
  assert.deepEqual(started, ['A', 'B', 'C', 'fresh'])
  assert.deepEqual(ready, [['fresh']])
  assert.equal(store.getSnapshot().rechecking, false)
  assert.equal(store.getSnapshot().warnings.length, 0)
  store.dispose()
})

test('automatic scans reuse unchanged successes, retry failures and drop removed bundles', async () => {
  let inventory = ['A', 'empty', 'removed', 'changed', 'source', 'refused', 'offline'].map(bundle)
  let scans = 0
  let lookups = []
  const store = vm.createStore({
    listBundles: async () => { scans++; return ok(inventory) },
    async listVersions(name) {
      lookups.push(name)
      if (name === 'empty') return versions()
      if (scans === 1 && name === 'refused') return ok({ status: 'refused', reason: 'unavailable' })
      if (scans === 1 && name === 'offline') throw new Error('offline')
      return listed(inventory.find(bundle => bundle.name === name).version, '2.0.0')
    },
  })
  await store.ensureChecked()
  store.patchRow('A', { selected: false })

  const progress = []
  store.subscribe(() => {
    const value = store.getSnapshot().progress
    if (value) progress.push([value.current, value.total])
  })
  lookups = []
  inventory = [
    bundle('new'), { ...bundle('A'), meta: { title: 'Updated title' } },
    { ...bundle('changed'), version: '1.5.0' }, { ...bundle('source'), source: 'source@^1.0.0' },
    bundle('empty'), bundle('refused'), bundle('offline'),
  ]
  await store.invalidate({ reason: 'install' })
  assert.deepEqual(lookups, ['new', 'changed', 'source', 'refused', 'offline'])
  assert.deepEqual(progress, [[0, 5], [1, 5], [2, 5], [3, 5], [4, 5], [5, 5]])
  const result = store.getSnapshot()
  assert.deepEqual(Array.from(result.rows, row => row.name), ['new', 'A', 'changed', 'source', 'refused', 'offline'])
  assert.equal(result.rows[1].title, 'Updated title')
  assert.equal(result.rows[1].selected, false)
  assert.equal(result.rows[2].installed, '1.5.0')
  assert.equal(result.warnings.length, 0)

  lookups = []
  await store.invalidate({ reason: 'remove' })
  assert.deepEqual(lookups, [])
  assert.equal(progress.length, 6, 'an all-cached scan does not report registry progress')
  inventory.push(bundle('removed'))
  await store.invalidate({ reason: 'install' })
  assert.deepEqual(lookups, ['removed'])
  store.dispose()
})

test('cached results expire from the original lookup and manual recheck bypasses them', async () => {
  const ttl = 5 * 60 * 1000
  let clock = 0
  let calls = 0
  let response = versions('1.1.0')
  const store = loadClient(() => clock).createStore({
    listBundles: async () => ok([bundle('A')]),
    listVersions: async () => { calls++; return response },
  })
  await store.ensureChecked()
  clock = ttl - 1
  await store.invalidate()
  assert.equal(calls, 1)
  clock = ttl
  await store.invalidate()
  assert.equal(calls, 2)

  response = { ok: false, error: { message: 'offline' } }
  await store.refresh()
  assert.equal(calls, 3)
  assert.equal(store.getSnapshot().warnings[0].reason, 'offline')
  response = versions('1.2.0')
  await store.invalidate()
  assert.equal(calls, 4)
  assert.equal(store.getSnapshot().rows[0].target, '1.2.0')
  store.dispose()
})

test('a version lookup for a different installed version is neither selectable nor cached', async () => {
  let calls = 0
  let installed = '1.0.0'
  const store = vm.createStore({
    listBundles: async () => ok([{ ...bundle('A'), version: installed }]),
    listVersions: async () => { calls++; return listed('1.1.0', '1.2.0') },
  })
  await store.ensureChecked()
  assert.equal(store.getSnapshot().rows.length, 0)
  assert.equal(store.getSnapshot().warnings[0].reasonKey, 'installedChanged')
  installed = '1.1.0'
  await store.invalidate()
  assert.equal(calls, 2)
  assert.equal(store.getSnapshot().rows[0].target, '1.2.0')
  assert.equal(store.getSnapshot().warnings.length, 0)
  store.dispose()
})

test('updating a cached row leaves registry selection to the host', async () => {
  const registry = 'https://registry.example.test/'
  const options = []
  let lookups = 0
  const store = vm.createStore({
    listBundles: async () => ok([bundle('A')]),
    listVersions: async () => { lookups++; return ok({ ...versions('1.1.0').value, registry }) },
    async updateBundle(_name, _target, updateOptions) {
      options.push(updateOptions)
      return { ok: false, error: { message: 'simulated failure' } }
    },
  })
  await store.ensureChecked()
  await store.invalidate()
  assert.equal(lookups, 1)
  await store.runUpdate()
  assert.equal(Object.hasOwn(options[0], 'registry'), false)
  assert.equal(lookups, 2)
  await store.runUpdate()
  assert.equal(options[1].registry, registry)
  store.dispose()
})

test('connection reset discards cached and in-flight results; bundle changes refresh compatibility', async () => {
  let inventory = [bundle('A')]
  const pending = Promise.withResolvers()
  const lookups = []
  let bCalls = 0
  let cCalls = 0
  const store = vm.createStore({
    listBundles: async () => ok(inventory),
    listVersions(name) {
      lookups.push(name)
      if (name === 'B') return versions(++bCalls === 1 ? '1.1.0' : '1.2.0')
      if (name === 'C' && ++cCalls === 1) return pending.promise
      return versions('1.1.0')
    },
  })
  await store.ensureChecked()
  inventory = ['A', 'B', 'C'].map(bundle)
  const check = store.invalidate({ reason: 'install' })
  await setImmediate()
  assert.deepEqual(lookups, ['A', 'B', 'C'])
  assert.equal(store.getSnapshot().progress.current, 1)
  store.resetConnection()
  assert.equal(store.getSnapshot().rechecking, true)
  pending.resolve(versions('1.1.0'))
  await check
  assert.deepEqual(lookups, ['A', 'B', 'C', 'A', 'B', 'C'])
  assert.equal(store.getSnapshot().rows[1].target, '1.2.0')
  await store.invalidate({ reason: 'bundle' })
  assert.deepEqual(lookups.slice(6), ['A', 'B', 'C'])
  store.dispose()
})

test('post-batch automatic scan refreshes attempted bundles and reuses untouched ones', async () => {
  const lookups = []
  let versionA = '1.0.0'
  const store = vm.createStore({
    listBundles: async () => ok([{ ...bundle('A'), version: versionA }, bundle('B'), bundle('C')]),
    async listVersions(name) {
      lookups.push(name)
      if (name === 'A' && versionA === '1.1.0') return listed(versionA)
      return versions('1.1.0')
    },
    async updateBundle(name) {
      if (name === 'B') return { ok: false, error: { message: 'failed' } }
      versionA = '1.1.0'
      return ok({ result: { application: 'applied' } })
    },
  })
  await store.ensureChecked()
  store.patchRow('C', { selected: false })
  await store.runUpdate()
  assert.deepEqual(lookups, ['A', 'B', 'C', 'A', 'B'])
  assert.deepEqual(Array.from(store.getSnapshot().rows, row => row.name), ['B', 'C'])
  assert.equal(store.getSnapshot().rows[1].selected, false)
  store.dispose()
})

test('disposing the plugin prevents queued version lookups and further progress', async () => {
  const pending = Promise.withResolvers()
  const started = []
  const store = vm.createStore({
    listBundles: async () => ok(['A', 'B', 'C', 'queued'].map(bundle)),
    listVersions(name) { started.push(name); return pending.promise },
  })
  const check = store.ensureChecked()
  await setImmediate()
  assert.deepEqual(started, ['A', 'B', 'C'])
  const before = store.getSnapshot()
  store.dispose()
  pending.resolve(versions('1.1.0'))
  await check
  assert.equal(store.getSnapshot(), before)
  assert.deepEqual(started, ['A', 'B', 'C'])
})

test('preserves valid choices on refresh and disables a missing target or stale rows', async () => {
  let list = versions('1.2.0', '1.1.0')
  let failure = false
  const store = vm.createStore({
    listBundles: async () => failure ? { ok: false, error: { message: 'offline' } } : ok([bundle('A')]),
    listVersions: async () => list,
    updateBundle: () => assert.fail('must not update from an unavailable target or a stale snapshot'),
  })
  await store.ensureChecked()
  store.patchRow('A', { target: '1.1.0', selected: false })
  await store.refresh()
  assert.equal(store.getSnapshot().rows[0].target, '1.1.0')
  assert.equal(store.getSnapshot().rows[0].selected, false)
  list = versions('1.2.0')
  await store.refresh()
  assert.equal(store.getSnapshot().rows[0].target, '')
  assert.equal(store.getSnapshot().rows[0].selected, false)
  assert.equal(store.getSnapshot().rows[0].note, 'targetUnavailable')
  await store.runUpdate()
  store.patchRow('A', { target: '1.2.0' })
  failure = true
  await store.refresh()
  assert.equal(store.getSnapshot().phase, 'error')
  assert.equal(store.getSnapshot().rows[0].selected, true)
  await store.runUpdate()
  store.dispose()
})

test('disposing the plugin stops the rest of an in-flight batch', async () => {
  const pending = Promise.withResolvers()
  let scans = 0
  const updates = []
  const store = vm.createStore({
    listBundles: async () => { scans++; return ok([bundle('A'), bundle('B')]) },
    listVersions: async () => versions('1.1.0'),
    updateBundle(name) { updates.push(name); return pending.promise },
  })
  await store.ensureChecked()
  const batch = store.runUpdate()
  store.dispose()
  pending.resolve(ok({ result: { application: 'applied' } }))
  await batch
  assert.deepEqual(updates, ['A'])
  assert.equal(scans, 1)
})
