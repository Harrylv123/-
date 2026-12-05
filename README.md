# 《经纬参考 · THE BRIEF》全栈部署清单

## 1. 在 Netlify 配置环境变量
进入 Netlify 项目 → **Project configuration → Environment variables**，添加：
- `DEEPSEEK_API_KEY`：你的 DeepSeek API Key（`sk-...`）
- `TRIGGER_SECRET`：自定义手动刷新口令（例如 `brief2026`）

## 2. 上传并关联部署（iPad 全程浏览器可完成）
1. 在 GitHub 新建私有仓库，上传本压缩包解压后的全部文件。
2. 在 Netlify 项目设置中点击 **Link repository** 关联该仓库并等待自动构建完成。

## 3. 定时时间说明（修改 `netlify/functions/scheduled-refresh.mjs`）
- 北京时间每天 07:30（默认）：`schedule: "30 23 * * *"`
- 美中时间（CST, UTC-6）每天 07:30：`schedule: "30 13 * * *"`
- 联调高频测试（每 10 分钟）：`schedule: "*/10 * * * *"`（测完请改回每日一次）

## 4. 手动联调验证
部署完成后，在浏览器依次访问：
1. 手动触发抓取与生成：
   `https://<你的站点域名>/api/brief/refresh?token=brief2026`
2. 查看今日已生成的简报 JSON：
   `https://<你的站点域名>/api/brief/today`
3. 打开首页 `https://<你的站点域名>/`，页面将自动加载今日最新热点。
