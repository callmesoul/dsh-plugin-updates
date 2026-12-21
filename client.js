window.__ModuleLoader__.load({
  id: '@local/dsh-plugin-updates',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = '@local/dsh-plugin-updates'
    // One bundle can fan out to several registry lookups on the host.
    const CHECK_CONCURRENCY = 3
    const VERSION_CACHE_MS = 5 * 60 * 1000

    const zh = {
      tab: '插件更新',
      title: '可用更新',
      subtitle: '检查已安装插件的新版本，选择目标版本后一键逐个更新。',
      checking: '正在检查更新（已完成 {current}/{total}）…',
      refreshing: '正在读取已安装的插件…',
      rechecking: '正在准备重新检查…',
      empty: '暂无可用更新。',
      current: '当前版本 {version}',
      target: '更新到',
      include: '更新此插件',
      skipHint: '取消勾选即可在本次一键更新中跳过',
      noEligible: '没有兼容当前 DSH 的稳定版本，已默认跳过。',
      targetUnavailable: '之前选择的版本已不可用，请重新选择。',
      continues: '切换页面不会中断本次更新。',
      stale: '下方是上次检查的列表；请重新检查后再更新。',
      notBundle: '未声明插件包',
      incompatible: '不兼容当前 DSH',
      deprecated: '已弃用',
      prerelease: '预发布',
      updateAll: '一键更新（{count}）',
      noneSelected: '请至少勾选一个要更新的插件。',
      updating: '正在更新 {current}/{total}：{name}',
      succeeded: '成功',
      failed: '失败',
      restartRequired: '已更新，需重启后生效',
      cancelled: '已取消',
      overridden: '已被覆盖',
      step: '步骤',
      stepCheck: '检查',
      stepRemove: '移除',
      stepInstall: '安装',
      results: '更新结果',
      resultLine: '{name}：{from} → {to}，{status}{detail}',
      loadError: '检查失败：{message}',
      checkWarnTitle: '部分插件的版本检查未完成',
      checkWarn: '{name}：{reason}',
      installedChanged: '检查期间已安装版本发生变化，请重新检查。',
      emptyWithWarnings: '未能确认可用更新，请重新检查。',
      retry: '重新检查',
    }
    const en = {
      tab: 'Plugin Updates',
      title: 'Available updates',
      subtitle: 'Check installed bundles for newer releases, pick a target version, then apply them one by one.',
      checking: 'Checking updates ({current}/{total} completed)…',
      refreshing: 'Reading installed plugins…',
      rechecking: 'Preparing to recheck…',
      empty: 'No updates available.',
      current: 'Current {version}',
      target: 'Update to',
      include: 'Update this plugin',
      skipHint: 'Uncheck to skip this plugin in the one-click run',
      noEligible: 'No compatible stable version; skipped by default.',
      targetUnavailable: 'The previously selected version is no longer available. Choose another version.',
      continues: 'You can switch pages without interrupting this update.',
      stale: 'This list is from the previous check. Recheck before updating.',
      notBundle: 'No bundle declaration',
      incompatible: 'Incompatible with this DSH',
      deprecated: 'Deprecated',
      prerelease: 'Prerelease',
      updateAll: 'Update selected ({count})',
      noneSelected: 'Select at least one plugin to update.',
      updating: 'Updating {current}/{total}: {name}',
      succeeded: 'Done',
      failed: 'Failed',
      restartRequired: 'Updated — restart required',
      cancelled: 'Cancelled',
      overridden: 'Overridden',
      step: 'Step',
      stepCheck: 'Check',
      stepRemove: 'Remove',
      stepInstall: 'Install',
      results: 'Update results',
      resultLine: '{name}: {from} → {to}, {status}{detail}',
      loadError: 'Check failed: {message}',
      checkWarnTitle: 'Some version checks did not finish',
      checkWarn: '{name}: {reason}',
      installedChanged: 'The installed version changed during the check. Please recheck.',
      emptyWithWarnings: 'Could not confirm available updates. Please recheck.',
      retry: 'Recheck',
    }

    function localized(value, fallback) {
      if (typeof value === 'string') return value
      if (value && typeof value === 'object') {
        return value.zh || value['zh-CN'] || value.en || fallback
      }
      return fallback
    }

    function installable(version) {
      return version.bundle === true && version.incompatible === undefined && version.deprecated === undefined
    }

    function pickDefault(list) {
      if (!list || list.status !== 'listed' || !Array.isArray(list.versions)) return undefined
      return list.versions.find(v => installable(v) && v.prerelease !== true)
    }

    function versionNote(version) {
      if (version.incompatible !== undefined) return 'incompatible'
      if (version.deprecated !== undefined) return 'deprecated'
      if (version.bundle !== true) return 'notBundle'
      if (version.prerelease === true) return 'prerelease'
      return ''
    }

    function stepLabel(step, t) {
      if (step === 'check') return t('stepCheck')
      if (step === 'remove') return t('stepRemove')
      if (step === 'install') return t('stepInstall')
      return step
    }

    function outcome(application) {
      if (application === 'failed') return { tone: 'bad', status: 'failed' }
      if (application === 'restart-required') return { tone: 'warn', status: 'restartRequired' }
      if (application === 'cancelled') return { tone: 'warn', status: 'cancelled' }
      if (application === 'overridden') return { tone: 'warn', status: 'overridden' }
      return { tone: 'ok', status: 'succeeded' }
    }

    // The plugin owns the jobs; a tab mount only subscribes to this snapshot.
    function createUpdatesStore(remote) {
      let snapshot = { phase: 'idle', rows: [], progress: null, rechecking: false, error: '', warnings: [], log: [] }
      const listeners = new Set()
      const choices = new Map()
      let versionCache = new Map()
      let disposed = false

      const getSnapshot = () => snapshot
      const subscribe = listener => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      }
      const publish = change => {
        if (disposed) return
        snapshot = { ...snapshot, ...change }
        for (const listener of listeners) listener()
      }
      const messageOf = error => error && (error.message || error.code) || (error == null ? '' : String(error))

      async function checkVersions(bundles) {
        const answers = new Array(bundles.length)
        const nextCache = new Map()
        const pending = []
        const now = Date.now()
        for (const [index, bundle] of bundles.entries()) {
          const cached = versionCache.get(bundle.name)
          if (cached && cached.answer.value.installed === bundle.version && cached.source === bundle.source
            && cached.checkedAt <= now && now - cached.checkedAt < VERSION_CACHE_MS) {
            answers[index] = { answer: cached.answer, reused: true }
            nextCache.set(bundle.name, cached)
          } else pending.push(index)
        }
        const total = pending.length
        if (total === 0) return { answers, nextCache }

        let next = 0
        let completed = 0
        publish({ progress: { current: completed, total } })
        await Promise.all(Array.from({ length: Math.min(CHECK_CONCURRENCY, total) }, async () => {
          while (!disposed && !snapshot.rechecking && next < total) {
            const index = pending[next++]
            const bundle = bundles[index]
            let answer
            try {
              answer = await remote.listVersions(bundle.name, {})
            } catch (error) {
              answer = { ok: false, error }
            }
            if (disposed || snapshot.rechecking) return
            answers[index] = { answer, reused: false }
            const list = answer.ok ? answer.value : null
            if (list?.status === 'listed' && Array.isArray(list.versions) && bundle.version && list.installed === bundle.version) {
              nextCache.set(bundle.name, { answer, source: bundle.source, checkedAt: Date.now() })
            }
            publish({ progress: { current: ++completed, total } })
          }
        }))
        return { answers, nextCache }
      }

      async function check() {
        do {
          publish({ phase: 'loading', progress: null, rechecking: false, error: '', warnings: [] })
          try {
            const answer = await remote.listBundles({})
            if (disposed || snapshot.rechecking) continue
            if (!answer.ok) throw new Error(messageOf(answer.error) || 'listBundles failed')
            const bundles = answer.value.filter(bundle => bundle.installed === true && bundle.update === 'registry' && !bundle.error)
            const { answers: versionAnswers, nextCache } = await checkVersions(bundles)
            if (disposed || snapshot.rechecking) continue
            const rows = []
            const warnings = []
            for (const [index, bundle] of bundles.entries()) {
              const { answer: versionAnswer, reused } = versionAnswers[index]
              const list = versionAnswer.ok ? versionAnswer.value : null
              if (!list || list.status !== 'listed') {
                const reason = list ? list.reason || messageOf(list.error) || String(list.status) : messageOf(versionAnswer.error)
                warnings.push({ name: bundle.name, reason })
                continue
              }
              if (list.installed !== bundle.version) {
                warnings.push({ name: bundle.name, reasonKey: 'installedChanged' })
                continue
              }
              if (!Array.isArray(list.versions) || list.versions.length === 0) continue
              const options = list.versions.map(version => ({
                value: version.version,
                enabled: installable(version),
                note: versionNote(version),
              }))
              const candidate = pickDefault(list)
              const choice = choices.get(bundle.name)
              const unavailable = choice && !options.some(option => option.enabled && option.value === choice.target)
              rows.push({
                name: bundle.name,
                title: localized(bundle.meta && bundle.meta.title, bundle.name),
                description: localized(bundle.meta && bundle.meta.description, bundle.description || ''),
                installed: bundle.version || '',
                // The install spec doesn't expose the actual registry; for cached rows let the host route anew.
                registry: reused ? undefined : list.registry,
                options,
                target: choice ? (unavailable ? '' : choice.target) : (candidate?.version || ''),
                selected: choice ? !unavailable && choice.selected : candidate !== undefined,
                note: unavailable ? 'targetUnavailable' : !choice && !candidate ? 'noEligible' : '',
              })
            }
            for (const row of rows) {
              if (row.note === 'targetUnavailable') choices.get(row.name).selected = false
            }
            const installed = new Set(answer.value.filter(bundle => bundle.installed === true).map(bundle => bundle.name))
            for (const name of choices.keys()) if (!installed.has(name)) choices.delete(name)
            // Commit only a completed scan; absent or ineligible bundles drop out of the cache.
            versionCache = nextCache
            publish({ phase: 'ready', rows, warnings, progress: null })
          } catch (cause) {
            if (!disposed && !snapshot.rechecking) publish({ phase: 'error', error: messageOf(cause) || 'listBundles failed', progress: null })
          }
        } while (!disposed && snapshot.rechecking)
      }

      function refresh() {
        if (disposed || snapshot.phase === 'loading' || snapshot.phase === 'updating') return
        versionCache.clear()
        return check()
      }

      function ensureChecked() {
        if (snapshot.phase === 'idle') return refresh()
      }

      function invalidate(change) {
        // 'bundle' can mean a compatibility exemption changed, not just enablement.
        if (change?.reason === 'bundle') versionCache.clear()
        // The post-update check also covers change notifications from the batch itself.
        if (disposed || snapshot.phase === 'idle' || snapshot.phase === 'updating') return
        if (snapshot.phase === 'loading') {
          // Drain active calls before restarting so two scans never share the registry budget.
          if (!snapshot.rechecking) publish({ rechecking: true, progress: null })
        } else return check()
      }

      function resetConnection() {
        versionCache.clear()
        return invalidate()
      }

      function patchRow(name, change) {
        if (disposed || snapshot.phase !== 'ready') return
        const row = snapshot.rows.find(row => row.name === name)
        if (!row) return
        const target = change.target ?? row.target
        if (!row.options.some(option => option.enabled && option.value === target)) return
        const selected = change.selected ?? (row.target ? row.selected : true)
        choices.set(name, { target, selected })
        publish({ rows: snapshot.rows.map(item => item === row ? { ...row, target, selected, note: '' } : item) })
      }

      async function runUpdate() {
        if (disposed || snapshot.phase !== 'ready') return
        const picked = snapshot.rows.filter(row => row.selected && row.target)
        if (picked.length === 0) return
        publish({ phase: 'updating', error: '', log: [], warnings: [], progress: { current: 1, total: picked.length, name: picked[0].name } })
        for (const [index, row] of picked.entries()) {
          if (disposed) return
          if (index > 0) publish({ progress: { current: index + 1, total: picked.length, name: row.name } })
          versionCache.delete(row.name)
          const entry = { name: row.name, from: row.installed, to: row.target }
          try {
            const answer = await remote.updateBundle(row.name, row.target, row.registry === undefined ? {} : { registry: row.registry })
            const result = answer.ok ? answer.value : null
            Object.assign(entry, outcome(answer.ok ? result?.result?.application : 'failed'), {
              step: result?.step,
              detail: result?.result?.error?.diagnostic || (!answer.ok ? messageOf(answer.error) : ''),
            })
          } catch (cause) {
            Object.assign(entry, outcome('failed'), { detail: messageOf(cause) })
          }
          publish({ log: snapshot.log.concat(entry) })
        }
        if (!disposed) await check()
      }

      return {
        getSnapshot, subscribe, ensureChecked, refresh, invalidate, resetConnection, patchRow, runUpdate,
        dispose() { disposed = true; listeners.clear(); versionCache.clear() },
      }
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.pluginManager'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-plugin-updates: dictionaries')
        const t = ctx.locale.bind(NS)
        const store = createUpdatesStore(ctx.remote.pluginManager)
        ctx.effect(() => {
          const offChanged = ctx.remote.$on('plugin-manager/changed', change => { void store.invalidate(change) })
          const offReset = ctx.on('connection/reset', () => { void store.resetConnection() })
          return () => {
            store.dispose()
            offChanged()
            offReset()
          }
        }, 'dsh-plugin-updates: jobs')

        const css = {
          root: {
            display: 'flex', flexDirection: 'column', gap: '16px', padding: '4px 2px 24px',
            color: 'var(--dsw-alias-label-primary)', font: 'inherit',
          },
          header: {
            display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px',
          },
          action: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' },
          title: { margin: '0 0 4px', fontSize: '17px', fontWeight: 600, lineHeight: 1.4 },
          subtitle: { margin: 0, fontSize: '13px', color: 'var(--dsw-alias-label-secondary)', lineHeight: 1.5 },
          status: { margin: 0, fontSize: '13px', color: 'var(--dsw-alias-label-secondary)' },
          progress: { display: 'block', width: '100%', marginTop: '6px', accentColor: 'var(--dsw-alias-brand-primary)' },
          hint: { margin: '8px 0 0', fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' },
          error: {
            padding: '10px 12px', borderRadius: '8px', fontSize: '13px',
            border: '1px solid var(--dsw-alias-state-error-primary)',
            color: 'var(--dsw-alias-state-error-primary)',
            background: 'var(--dsw-alias-bg-layer-2)',
          },
          warnBox: {
            padding: '10px 12px', borderRadius: '8px', fontSize: '13px',
            border: '1px solid var(--dsw-alias-state-warn-primary)',
            color: 'var(--dsw-alias-state-warn-primary)',
            background: 'var(--dsw-alias-bg-layer-2)',
          },
          empty: {
            padding: '32px 16px', textAlign: 'center', fontSize: '13px',
            color: 'var(--dsw-alias-label-secondary)',
            border: '1px dashed var(--dsw-alias-border-l2)', borderRadius: '10px',
            background: 'var(--dsw-alias-bg-layer-1)',
          },
          list: { display: 'flex', flexDirection: 'column', gap: '10px' },
          card: {
            padding: '14px 16px', borderRadius: '10px',
            border: '1px solid var(--dsw-alias-border-l1)',
            background: 'var(--dsw-alias-bg-layer-1)',
          },
          cardHead: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '12px' },
          cardTitle: { margin: 0, fontSize: '14px', fontWeight: 600 },
          cardName: { fontSize: '11px', color: 'var(--dsw-alias-label-secondary)', wordBreak: 'break-all' },
          description: {
            margin: '6px 0 10px', fontSize: '12px', lineHeight: 1.5,
            color: 'var(--dsw-alias-label-secondary)',
          },
          controls: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '12px 18px' },
          label: { display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '13px', cursor: 'pointer' },
          checkbox: { width: '15px', height: '15px', accentColor: 'var(--dsw-alias-brand-primary)', cursor: 'pointer' },
          select: {
            font: 'inherit', fontSize: '13px', padding: '5px 8px', borderRadius: '6px',
            border: '1px solid var(--dsw-alias-border-l2)',
            color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-layer-2)',
          },
          note: { margin: '8px 0 0', fontSize: '12px', color: 'var(--dsw-alias-state-warn-primary)' },
          button: {
            alignSelf: 'flex-start', font: 'inherit', fontSize: '13px', fontWeight: 600,
            padding: '8px 16px', borderRadius: '8px', cursor: 'pointer',
            border: '1px solid var(--dsw-alias-brand-primary)',
            color: 'var(--dsw-alias-bg-base)', background: 'var(--dsw-alias-brand-primary)',
          },
          buttonMuted: {
            borderColor: 'var(--dsw-alias-border-l2)',
            color: 'var(--dsw-alias-label-secondary)', background: 'var(--dsw-alias-bg-layer-2)', cursor: 'default',
          },
          buttonSecondary: {
            borderColor: 'var(--dsw-alias-border-l2)',
            color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-layer-2)',
          },
          log: {
            display: 'flex', flexDirection: 'column', gap: '6px', padding: '12px 14px',
            borderRadius: '10px', border: '1px solid var(--dsw-alias-border-l1)',
            background: 'var(--dsw-alias-bg-layer-1)',
          },
          logTitle: { margin: '0 0 2px', fontSize: '13px', fontWeight: 600 },
          logLine: { margin: 0, fontSize: '12px', lineHeight: 1.5 },
          ok: { color: 'var(--dsw-alias-state-success-primary)' },
          warn: { color: 'var(--dsw-alias-state-warn-primary)' },
          bad: { color: 'var(--dsw-alias-state-error-primary)' },
        }

        function UpdatesTab() {
          const { rows, phase, progress, rechecking, error, warnings, log } = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
          const [, force] = React.useReducer(x => x + 1, 0)

          React.useEffect(() => {
            void store.ensureChecked()
            return ctx.locale.subscribe(() => force())
          }, [])

          const selectedCount = rows.filter(row => row.selected && row.target).length
          const busyNow = phase === 'idle' || phase === 'loading' || phase === 'updating'
          const updating = phase === 'updating'
          const canUpdate = phase === 'ready' && selectedCount > 0
          const progressText = updating
            ? t('updating', progress)
            : (progress ? t('checking', progress) : t(rechecking ? 'rechecking' : 'refreshing'))

          return h('div', { style: css.root },
            h('div', { style: css.header },
              h('div', null,
                h('h2', { style: css.title }, t('title')),
                h('p', { style: css.subtitle }, t('subtitle')),
              ),
              h('div', { style: css.action },
                h('button', {
                  type: 'button',
                  style: Object.assign({}, css.button, css.buttonSecondary, busyNow ? css.buttonMuted : null),
                  disabled: busyNow,
                  onClick: () => { void store.refresh() },
                }, t('retry')),
                h('button', {
                  type: 'button',
                  style: Object.assign({}, css.button, canUpdate ? null : css.buttonMuted),
                  disabled: !canUpdate,
                  onClick: () => { void store.runUpdate() },
                }, t('updateAll', { count: selectedCount })),
              ),
            ),
            busyNow ? h('div', null,
              h('p', { style: css.status, role: 'status' }, progressText),
              h('progress', {
                style: css.progress, 'aria-label': progressText, max: progress?.total,
                value: progress ? progress.current - (updating ? 1 : 0) : undefined,
              }),
              updating ? h('p', { style: css.hint }, t('continues')) : null,
            ) : null,
            error ? h('div', { style: css.error, role: 'alert' }, t('loadError', { message: error }),
              rows.length ? h('p', { style: css.hint }, t('stale')) : null,
            ) : null,
            warnings.length === 0 ? null : h('div', { style: css.warnBox, role: 'status' },
              h('p', { style: css.logTitle }, t('checkWarnTitle')),
              warnings.map((warning, index) => h('p', {
                key: warning.name + ':' + index,
                style: css.logLine,
              }, t('checkWarn', { name: warning.name, reason: warning.reasonKey ? t(warning.reasonKey) : (warning.reason || t('failed')) }))),
            ),
            log.length === 0 ? null : h('div', { style: css.log },
              h('h3', { style: css.logTitle }, t('results')),
              log.map((entry, index) => {
                const parts = [entry.step ? t('step') + ': ' + stepLabel(entry.step, t) : '', entry.detail].filter(Boolean)
                return h('p', {
                  key: entry.name + ':' + index,
                  style: Object.assign({}, css.logLine, css[entry.tone]),
                }, t('resultLine', {
                  name: entry.name,
                  from: entry.from || '—',
                  to: entry.to || '—',
                  status: t(entry.status),
                  detail: parts.length ? ' (' + parts.join('; ') + ')' : '',
                }))
              }),
            ),
            phase === 'ready' && rows.length === 0
              ? h('div', { style: css.empty }, warnings.length ? t('emptyWithWarnings') : t('empty'))
              : null,
            phase === 'ready' && selectedCount === 0 && rows.some(row => row.options.some(option => option.enabled))
              ? h('p', { style: css.status }, t('noneSelected'))
              : null,
            rows.length === 0 ? null : h('div', { style: css.list }, rows.map(row => {
              const hasTarget = row.target !== ''
              const canChoose = phase === 'ready' && row.options.some(option => option.enabled)
              return h('div', { key: row.name, style: css.card },
                h('div', { style: css.cardHead },
                  h('h3', { style: css.cardTitle }, row.title),
                  h('span', { style: css.cardName }, row.name),
                ),
                row.description ? h('p', { style: css.description }, row.description) : null,
                h('div', { style: css.controls },
                  h('label', {
                    style: Object.assign({}, css.label, hasTarget ? null : { cursor: 'default' }),
                    title: t('skipHint'),
                  },
                    h('input', {
                      type: 'checkbox',
                      style: css.checkbox,
                      checked: row.selected && hasTarget,
                      disabled: !hasTarget || !canChoose,
                      onChange: event => store.patchRow(row.name, { selected: event.target.checked }),
                    }),
                    t('include'),
                  ),
                  h('label', { style: css.label },
                    h('span', null, t('target')),
                    h('select', {
                      style: css.select,
                      value: hasTarget ? row.target : '',
                      disabled: !canChoose,
                      onChange: event => store.patchRow(row.name, { target: event.target.value }),
                    },
                      hasTarget ? null : h('option', { value: '', disabled: true }, '—'),
                      row.options.map(option => h('option', {
                        key: option.value,
                        value: option.value,
                        disabled: !option.enabled,
                        title: option.note ? t(option.note) : '',
                      }, option.note ? option.value + ' · ' + t(option.note) : option.value)),
                    ),
                  ),
                  h('span', { style: css.cardName }, t('current', { version: row.installed || '—' })),
                ),
                row.note ? h('p', { style: css.note }, t(row.note)) : null,
                hasTarget ? h('p', { style: css.hint }, t('skipHint')) : null,
              )
            })),
          )
        }

        ctx.slots.inject('plugins.tab', () => ctx.slots.register({
          name: 'plugins.tab',
          id: 'updates',
          order: 60,
          label: () => t('tab'),
          locale: NS,
        }, UpdatesTab))
      },
    }
  },
})
