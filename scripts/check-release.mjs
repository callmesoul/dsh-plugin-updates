// 发布门禁：推送前校验版本号已递增、CHANGELOG.md 已补充对应版本内容。
// 由 .git/hooks/pre-push 调用，也可通过 `npm run check:release` 手动运行。
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGE_FILE = join(ROOT, 'package.json')
const CHANGELOG_FILE = join(ROOT, 'CHANGELOG.md')
const STATE_FILE = join(ROOT, 'release-state.json')

const errors = []

function reject(message) {
  errors.push(message)
}

function readJson(path, label) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    reject(`无法读取 ${label}：${error.message}`)
    return null
  }
}

// 只比较 major.minor.patch，忽略预发布/构建元数据。
function compareVersion(a, b) {
  const left = String(a).split(/[-+]/, 1)[0].split('.').map(part => Number.parseInt(part, 10) || 0)
  const right = String(b).split(/[-+]/, 1)[0].split('.').map(part => Number.parseInt(part, 10) || 0)
  for (let i = 0; i < 3; i++) {
    if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1
  }
  return 0
}

function versionSection(changelog, version) {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const heading = new RegExp(`^##\\s*\\[v?${escaped}\\]`, 'm')
  const match = heading.exec(changelog)
  if (!match) return null
  const rest = changelog.slice(match.index + match[0].length)
  const next = rest.search(/^##\s/m)
  return (next === -1 ? rest : rest.slice(0, next)).trim()
}

function main() {
  const pkg = readJson(PACKAGE_FILE, 'package.json')
  const state = readJson(STATE_FILE, 'release-state.json')

  let changelog = ''
  try {
    changelog = readFileSync(CHANGELOG_FILE, 'utf8')
  } catch (error) {
    reject(`无法读取 CHANGELOG.md：${error.message}`)
  }

  if (!pkg || !state) return report()

  const version = pkg.version
  const previous = state.version || '0.0.0'

  if (!/^\d+\.\d+\.\d+/.test(version || '')) {
    reject(`package.json 的 version 不是合法版本号：${version}`)
  } else if (compareVersion(version, previous) <= 0) {
    reject(`版本号必须从 ${previous} 递增，当前仍是 ${version}。`)
  }

  const section = versionSection(changelog, version)
  if (!section) {
    reject(`CHANGELOG.md 缺少 ## [${version}] 版本小节。`)
  } else {
    const hasEntry = section.split('\n').some(line => /^\s*[-*+]\s+\S/.test(line))
    if (!hasEntry) reject(`CHANGELOG.md 的 ## [${version}] 小节还没有任何变更条目。`)
    if (section.includes('请在此补充本次更新内容')) {
      reject(`CHANGELOG.md 的 ## [${version}] 小节仍是占位文字，请补充实际变更内容。`)
    }
  }

  const hash = createHash('sha256').update(changelog).digest('hex')
  if (state.changelogHash && state.changelogHash === hash) {
    reject('CHANGELOG.md 自上次发布以来没有变化。')
  }

  report(version, previous)
}

function report(version, previous) {
  if (errors.length) {
    console.error('[release-gate] 推送被拒绝：')
    for (const error of errors) console.error('  - ' + error)
    console.error('  请先运行 npm run release -- <新版本号> 并补全 CHANGELOG.md，再重新推送。')
    process.exitCode = 1
    return
  }
  console.log(`[release-gate] 校验通过：${previous} → ${version}，CHANGELOG.md 已更新。`)
}

main()
