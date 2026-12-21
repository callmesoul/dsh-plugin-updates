// 把发布门禁安装为当前仓库的 pre-push 钩子。
// 用法：npm run install:hooks
// 钩子本身存放在 .git/hooks 中（不会被 git 跟踪），因此换机器/重新 clone 后需要重跑一次。
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync, copyFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MARKER = 'dsh-plugin-updates release gate v2'

const HOOK = `#!/bin/sh
# ${MARKER}：推送前校验版本号与 CHANGELOG.md，由 npm run install:hooks 安装。
repo_root=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
script="$repo_root/scripts/check-release.mjs"
[ -f "$script" ] || exit 0

# 仅当本次推送包含插件内容变更（release-state.json 为发布收尾记录，除外）时才执行校验。
changed=0
while read -r local_ref local_sha remote_ref remote_sha; do
  [ -z "$local_sha" ] && continue
  case "$remote_sha" in
    0000000000000000000000000000000000000000|"")
      changed=1
      ;;
    *)
      if git diff --name-only "$remote_sha" "$local_sha" 2>/dev/null | grep -v '^release-state\.json$' | grep -q .; then
        changed=1
      fi
      ;;
  esac
done
[ "$changed" -eq 1 ] || exit 0

exec node "$script"
`

function gitDir() {
  try {
    return execFileSync('git', ['rev-parse', '--git-dir'], { cwd: ROOT, encoding: 'utf8' }).trim()
  } catch (error) {
    console.error('无法定位 git 仓库，请在 git 仓库内运行本脚本。')
    process.exit(1)
  }
}

const hooksDir = resolve(ROOT, gitDir(), 'hooks')
mkdirSync(hooksDir, { recursive: true })
const hookPath = join(hooksDir, 'pre-push')

if (existsSync(hookPath)) {
  const existing = readFileSync(hookPath, 'utf8')
  if (existing.includes(MARKER)) {
    console.log('pre-push 发布门禁已安装，无需重复操作。')
    process.exit(0)
  }
  const backup = hookPath + '.backup-' + Date.now()
  copyFileSync(hookPath, backup)
  console.warn(`检测到已有的 pre-push 钩子，已备份到 ${backup} 并安装发布门禁。`)
}

writeFileSync(hookPath, HOOK)
chmodSync(hookPath, 0o755)
console.log(`已安装 pre-push 发布门禁：${hookPath}`)
