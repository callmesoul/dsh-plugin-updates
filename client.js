window.__ModuleLoader__.load({
  id: '@local/dsh-plugin-updates',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = '@local/dsh-plugin-updates'

    const zh = {
      tab: '插件更新',
      title: '可用更新',
      subtitle: '检查已安装插件的新版本，选择目标版本后一键逐个更新。',
      checking: '正在检查更新（{current}/{total}）…',
      refreshing: '正在重新检查…',
      empty: '暂无可用更新。',
      current: '当前版本 {version}',
      target: '更新到',
      include: '更新此插件',
      skipHint: '取消勾选即可在本次一键更新中跳过',
      noEligible: '没有兼容当前 DSH 的可安装版本，已默认跳过。',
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
      listError: '无法读取版本列表：{message}',
      loadError: '检查失败：{message}',
      checkWarnTitle: '部分插件的版本检查未完成',
      checkWarn: '{name}：{reason}',
      emptyWithWarnings: '未能确认可用更新，请重新检查。',
      retry: '重新检查',
    }
    const en = {
      tab: 'Plugin Updates',
      title: 'Available updates',
      subtitle: 'Check installed bundles for newer releases, pick a target version, then apply them one by one.',
      checking: 'Checking updates ({current}/{total})…',
      refreshing: 'Rechecking…',
      empty: 'No updates available.',
      current: 'Current {version}',
      target: 'Update to',
      include: 'Update this plugin',
      skipHint: 'Uncheck to skip this plugin in the one-click run',
      noEligible: 'No installable version is compatible with this DSH; skipped by default.',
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
      listError: 'Could not list versions: {message}',
      loadError: 'Check failed: {message}',
      checkWarnTitle: 'Some version checks did not finish',
      checkWarn: '{name}: {reason}',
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

    function versionNote(version, t) {
      if (version.incompatible !== undefined) return t('incompatible')
      if (version.deprecated !== undefined) return t('deprecated')
      if (version.bundle !== true) return t('notBundle')
      if (version.prerelease === true) return t('prerelease')
      return ''
    }

    function stepLabel(step, t) {
      if (step === 'check') return t('stepCheck')
      if (step === 'remove') return t('stepRemove')
      if (step === 'install') return t('stepInstall')
      return step
    }

    function outcome(answer, t) {
      if (!answer.ok) return { ok: false, tone: 'bad', status: t('failed') }
      const application = answer.value && answer.value.result && answer.value.result.application
      if (application === 'failed') return { ok: false, tone: 'bad', status: t('failed') }
      if (application === 'restart-required') return { ok: true, tone: 'warn', status: t('restartRequired') }
      if (application === 'cancelled') return { ok: false, tone: 'warn', status: t('cancelled') }
      if (application === 'overridden') return { ok: false, tone: 'warn', status: t('overridden') }
      return { ok: true, tone: 'ok', status: t('succeeded') }
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.pluginManager'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-plugin-updates: dictionaries')
        const t = ctx.locale.bind(NS)

        const css = {
          root: {
            display: 'flex', flexDirection: 'column', gap: '16px', padding: '4px 2px 24px',
            color: 'var(--dsw-alias-label-primary)', font: 'inherit',
          },
          header: {
            display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px',
          },
          action: { display: 'flex', alignItems: 'center', gap: '10px' },
          title: { margin: '0 0 4px', fontSize: '17px', fontWeight: 600, lineHeight: 1.4 },
          subtitle: { margin: 0, fontSize: '13px', color: 'var(--dsw-alias-label-secondary)', lineHeight: 1.5 },
          status: { margin: 0, fontSize: '13px', color: 'var(--dsw-alias-label-secondary)' },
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
          const [rows, setRows] = React.useState([])
          const [phase, setPhase] = React.useState('loading')
          const [progress, setProgress] = React.useState('')
          const [error, setError] = React.useState('')
          const [warnings, setWarnings] = React.useState([])
          const [log, setLog] = React.useState([])
          const [, force] = React.useReducer(x => x + 1, 0)
          const alive = React.useRef(true)
          const busy = React.useRef(false)

          React.useEffect(() => {
            const off = ctx.locale.subscribe(() => force())
            return () => { if (typeof off === 'function') off() }
          }, [])

          const load = React.useCallback(async () => {
            if (busy.current) return
            setPhase('loading')
            setError('')
            setProgress('')
            setWarnings([])
            try {
              const answer = await ctx.remote.pluginManager.listBundles({})
              if (!answer.ok) throw new Error(answer.error && answer.error.message || answer.error && answer.error.code || 'listBundles failed')
              const bundles = answer.value.filter(bundle => bundle.installed === true && bundle.update === 'registry' && !bundle.error)
              const next = []
              const collected = []
              for (let i = 0; i < bundles.length; i++) {
                const bundle = bundles[i]
                if (!alive.current) return
                setProgress(t('checking', { current: i + 1, total: bundles.length }))
                const versionAnswer = await ctx.remote.pluginManager.listVersions(bundle.name, {})
                if (!versionAnswer.ok) {
                  const reason = versionAnswer.error && (versionAnswer.error.message || versionAnswer.error.code) || t('failed')
                  collected.push({ name: bundle.name, reason })
                  continue
                }
                const list = versionAnswer.value
                if (!list) {
                  collected.push({ name: bundle.name, reason: t('failed') })
                  continue
                }
                if (list.status === 'listed' && (!Array.isArray(list.versions) || list.versions.length === 0)) continue
                if (list.status !== 'listed') {
                  const reason = list.error && (list.error.message || list.error.code) || String(list.status)
                  collected.push({ name: bundle.name, reason })
                  continue
                }
                const options = list.versions.map(version => ({
                  value: version.version,
                  enabled: installable(version),
                  note: versionNote(version, t),
                }))
                const candidate = pickDefault(list)
                next.push({
                  name: bundle.name,
                  title: localized(bundle.meta && bundle.meta.title, bundle.name),
                  description: localized(bundle.meta && bundle.meta.description, bundle.description || ''),
                  installed: bundle.version || '',
                  registry: list.registry,
                  options,
                  target: candidate ? candidate.version : '',
                  selected: candidate !== undefined,
                  note: candidate === undefined ? t('noEligible') : '',
                })
              }
              if (!alive.current) return
              setRows(next)
              setWarnings(collected)
              setPhase('ready')
              setProgress('')
            } catch (cause) {
              if (!alive.current) return
              setError(t('loadError', { message: cause && cause.message ? cause.message : String(cause) }))
              setPhase('error')
              setProgress('')
            }
          }, [t])

          React.useEffect(() => {
            alive.current = true
            void load()
            const offChanged = ctx.remote.$on('plugin-manager/changed', () => { if (!busy.current) void load() })
            const offReset = typeof ctx.on === 'function'
              ? ctx.on('connection/reset', () => { if (!busy.current) void load() })
              : undefined
            return () => {
              alive.current = false
              if (typeof offChanged === 'function') offChanged()
              if (typeof offReset === 'function') offReset()
            }
          }, [load])

          const selectedCount = rows.filter(row => row.selected && row.target).length

          const runUpdate = async () => {
            if (busy.current) return
            const picked = rows.filter(row => row.selected && row.target)
            if (picked.length === 0) {
              setError(t('noneSelected'))
              return
            }
            busy.current = true
            setError('')
            setLog([])
            setPhase('updating')
            for (let i = 0; i < picked.length; i++) {
              const row = picked[i]
              if (!alive.current) break
              setProgress(t('updating', { current: i + 1, total: picked.length, name: row.name }))
              const entry = { name: row.name, from: row.installed, to: row.target, ok: false, detail: '' }
              try {
                const answer = await ctx.remote.pluginManager.updateBundle(row.name, row.target, { registry: row.registry })
                const verdict = outcome(answer, t)
                entry.ok = verdict.ok
                entry.tone = verdict.tone
                entry.status = verdict.status
                const result = answer.ok ? answer.value : null
                const parts = []
                if (result && result.step) parts.push(t('step') + ': ' + stepLabel(result.step, t))
                if (result && result.result && result.result.error && result.result.error.diagnostic) parts.push(result.result.error.diagnostic)
                if (!answer.ok) parts.push(answer.error && answer.error.message ? answer.error.message : String(answer.error))
                entry.detail = parts.length ? '（' + parts.join('；') + '）' : ''
              } catch (cause) {
                entry.status = t('failed')
                entry.tone = 'bad'
                entry.detail = '（' + (cause && cause.message ? cause.message : String(cause)) + '）'
              }
              if (alive.current) setLog(previous => previous.concat(entry))
            }
            busy.current = false
            if (!alive.current) return
            setPhase('ready')
            setProgress('')
            await load()
          }

          const patchRow = (name, change) => {
            setRows(previous => previous.map(row => row.name === name ? Object.assign({}, row, change) : row))
          }

          const busyNow = phase === 'loading' || phase === 'updating'

          return h('div', { style: css.root },
            h('div', { style: css.header },
              h('div', null,
                h('h2', { style: css.title }, t('title')),
                h('p', { style: css.subtitle }, t('subtitle')),
              ),
              h('div', { style: css.action },
                h('button', {
                  type: 'button',
                  style: Object.assign({}, css.button, (busyNow || selectedCount === 0) ? css.buttonMuted : null),
                  disabled: busyNow || selectedCount === 0,
                  title: selectedCount === 0 && !busyNow ? t('noneSelected') : '',
                  onClick: () => { void runUpdate() },
                }, t('updateAll', { count: selectedCount })),
                selectedCount === 0 && !busyNow && phase === 'ready'
                  ? h('span', { style: css.hint }, t('noneSelected'))
                  : null,
              ),
            ),
            progress ? h('p', { style: css.status, role: 'status' }, progress) : null,
            error ? h('div', { style: css.error, role: 'alert' }, error) : null,
            warnings.length === 0 ? null : h('div', { style: css.warnBox, role: 'status' },
              h('p', { style: css.logTitle }, t('checkWarnTitle')),
              warnings.map((warning, index) => h('p', {
                key: warning.name + ':' + index,
                style: css.logLine,
              }, t('checkWarn', { name: warning.name, reason: warning.reason }))),
            ),
            phase === 'ready' && rows.length === 0
              ? h('div', { style: css.empty }, warnings.length ? t('emptyWithWarnings') : t('empty'))
              : null,
            rows.length === 0 ? null : h('div', { style: css.list }, rows.map(row => {
              const hasTarget = row.target !== ''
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
                      disabled: !hasTarget || busyNow,
                      onChange: event => patchRow(row.name, { selected: event.target.checked }),
                    }),
                    t('include'),
                  ),
                  h('label', { style: css.label },
                    h('span', null, t('target')),
                    h('select', {
                      style: css.select,
                      value: hasTarget ? row.target : '',
                      disabled: busyNow || !hasTarget,
                      onChange: event => {
                        const next = event.target.value
                        patchRow(row.name, { target: next, selected: row.target === '' ? next !== '' : row.selected })
                      },
                    },
                      hasTarget ? null : h('option', { value: '' }, '—'),
                      row.options.map(option => h('option', {
                        key: option.value,
                        value: option.value,
                        disabled: !option.enabled,
                        title: option.note,
                      }, option.note ? option.value + ' · ' + option.note : option.value)),
                    ),
                  ),
                  h('span', { style: css.cardName }, t('current', { version: row.installed || '—' })),
                ),
                row.note ? h('p', { style: css.note }, row.note) : null,
                hasTarget ? h('p', { style: css.hint }, t('skipHint')) : null,
              )
            })),
            log.length === 0 ? null : h('div', { style: css.log },
              h('h3', { style: css.logTitle }, t('results')),
              log.map((entry, index) => h('p', {
                key: entry.name + ':' + index,
                style: Object.assign({}, css.logLine, entry.tone === 'warn' ? css.warn : (entry.ok ? css.ok : css.bad)),
              }, t('resultLine', {
                name: entry.name,
                from: entry.from || '—',
                to: entry.to || '—',
                status: entry.status || (entry.ok ? t('succeeded') : t('failed')),
                detail: entry.detail,
              }))),
            ),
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
