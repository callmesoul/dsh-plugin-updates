// 发布收尾：在推送成功后运行，把当前版本与 CHANGELOG 内容记录为新的发布基线。
// 用法：npm run release:done
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
const hash = createHash('sha256').update(changelog).digest('hex')
const stateFile = join(ROOT, 'release-state.json')

writeFileSync(stateFile, JSON.stringify({ version: pkg.version, changelogHash: hash }, null, 2) + '\n')
console.log(`已记录发布基线：${pkg.version}。下一次推送前必须递增版本并更新 CHANGELOG.md。`)
