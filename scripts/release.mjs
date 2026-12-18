// 发布助手：递增 package.json 版本号，并在 CHANGELOG.md 插入对应版本小节。
// 用法：npm run release -- 1.1.0
// 不会改动 release-state.json；推送成功后运行 npm run release:done 记录本次发布状态。
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGE_FILE = join(ROOT, 'package.json')
const CHANGELOG_FILE = join(ROOT, 'CHANGELOG.md')

const next = process.argv[2]
if (!/^\d+\.\d+\.\d+$/.test(next || '')) {
  console.error('用法：npm run release -- <新版本号>，例如 npm run release -- 1.1.0')
  process.exit(1)
}

const pkg = JSON.parse(readFileSync(PACKAGE_FILE, 'utf8'))
const current = pkg.version
if (next === current) {
  console.error(`版本号未变化，当前已是 ${current}。`)
  process.exit(1)
}

const packageText = readFileSync(PACKAGE_FILE, 'utf8')
const updatedPackage = packageText.replace(/("version"\s*:\s*")[^"]+(")/, `$1${next}$2`)
if (updatedPackage === packageText) {
  console.error('未能更新 package.json 中的 version 字段，请检查文件格式。')
  process.exit(1)
}

let changelog = readFileSync(CHANGELOG_FILE, 'utf8')
if (new RegExp(`^##\\s*\\[v?${next.replace(/\./g, '\\.')}\\]`, 'm').test(changelog)) {
  console.error(`CHANGELOG.md 中已存在 [${next}] 小节。`)
  process.exit(1)
}

const today = new Date().toLocaleDateString('sv-SE')
const section = `## [${next}] - ${today}\n\n### 变更\n\n- _请在此补充本次更新内容。_\n\n`
const unreleased = /^##\s*\[未发布\][^\n]*\n/m
if (unreleased.test(changelog)) {
  changelog = changelog.replace(unreleased, match => match + '\n' + section)
} else {
  const introEnd = changelog.search(/^##\s/m)
  const at = introEnd === -1 ? changelog.length : introEnd
  changelog = changelog.slice(0, at) + section + changelog.slice(at)
}

writeFileSync(PACKAGE_FILE, updatedPackage)
writeFileSync(CHANGELOG_FILE, changelog)

console.log(`已将版本从 ${current} 更新为 ${next}，并在 CHANGELOG.md 插入 [${next}] 小节。`)
console.log('下一步：补全 CHANGELOG.md 的变更内容，提交代码并推送；推送成功后运行 npm run release:done。')
