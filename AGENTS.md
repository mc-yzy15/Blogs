# AGENTS.md

个人博客仓库：Hexo 8 + Butterfly 主题，部署在 GitHub Pages（自定义域名 https://blogs.yzy15.dpdns.org，`source/CNAME`）。主分支是 `master`（不是 main），生产站点由 CI 构建推送到 `gh-pages` 分支。

## 常用命令（包管理器是 pnpm，Node 20）

```bash
pnpm install          # 安装依赖（首次或依赖变更后）
pnpm server           # 本地预览 http://localhost:4000
pnpm build            # hexo generate 生成静态文件到 public/
pnpm clean            # 清空 public/ 和 db.json
```

- `public/`、`db.json`、`.deploy_git/` 均已 gitignore，**不要提交**。
- 生成时 `scripts/obfuscate-js.js` 会对 `source/js/webinfo-stats.js` 和 `stats-renderer.js` 做混淆，只影响 public/ 产物，源码不受影响。
- `tools/` 下只剩 `detect_langs.py`（部署时用）和 `fetch_busuanzi.py`（流量采集），均为标准库/CI 使用。

## 发布流程（重要）

推送到 master 只触发部署；流量采集每 2 小时回写一次统计数据：

| 工作流 | 触发条件 | 行为 |
|---|---|---|
| `deploy.yml` | push master / workflow_dispatch | `hexo clean && hexo generate`（先跑 `detect_langs.py` 重写 `_config.yml` 的 `language:` 列表），部署到 gh-pages |
| `fetch-busuanzi.yml` | 每 2 小时 / 文章变更 / 手动 | 更新 `source/stats/views.json`、`history.json`（不蒜子真实 PV/UV，禁止加 offset 造假） |

2026-12-20 已删除用不上的工作流：AI 自动改文章、SEO 自动优化、37 语言翻译、WordPress 同步、外部统计同步，及其 `tools/` 脚本和假数据 `offset.json`。不要把它们加回来。

## 文章约定

- 原文（简体中文）放 `source/_posts/*.md`（根目录）。
- Frontmatter 惯例：`title` / `date: YYYY-MM-DD HH:mm:ss` / `sticky`（置顶）/ `categories` / `tags` / `cover`。`updated_option: 'mtime'`，URL 使用 `:title/`。
- `source/stats/views.json`、`history.json` 由不蒜子采集自动化维护，只存真实 PV/UV，不要手工编辑、不要加偏移量。
- 新建文章建议用 scaffold：`hexo new post "标题"`（scaffolds/post.md）。

## 本地工具与安全

- 仓库里已存在 WordPress 同步时期的 URL 编码重复文件（如 `%e5%85%ac%e5%91%8a.md` 与 `公告.md` 并存），清理时要小心。
