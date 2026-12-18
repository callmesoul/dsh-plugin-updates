# @local/dsh-plugin-updates

DSH 插件：插件页“更新”标签，批量查看与逐个更新插件。

安装后打开“插件”→“插件更新”即可使用。实现细节见 `docs/DETAIL.md`。

变更历史见 `CHANGELOG.md`。

## 发布约束

**每次更新推送代码前，必须递增 `package.json` 中的 `version`，并在 `CHANGELOG.md` 补充对应版本的变更记录。** 仓库安装了 `pre-push` 钩子，未满足这两项时会拒绝推送。

推荐流程：

1. 安装钩子（每个 clone 只需一次）：`npm run install:hooks`
2. 准备发布：`npm run release -- <新版本号>`，例如 `npm run release -- 1.1.0`。该命令会递增版本号并插入带日期的 `CHANGELOG.md` 小节。
3. 把 `[未发布]` 中的变更整理进新版本小节，替换占位文字。
4. 本地自检：`npm run check:release`。
5. 提交并推送。推送成功后运行 `npm run release:done`，把本次版本记录为下一次发布的基线。

`release-state.json` 保存上一次发布的版本号与 `CHANGELOG.md` 哈希，由 `release:done` 更新，请勿手动修改。

若当前环境无法使用 `npm`，可直接用 `node` 执行对应脚本，例如 `node scripts/check-release.mjs`、`node scripts/release.mjs 1.1.0`。
