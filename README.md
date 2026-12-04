# 动物餐厅 · 收集手账

中文玩家图鉴和个人收集管理工具。使用 Vue 3、TypeScript、Vite 和浏览器本地存储，可作为静态网站部署到 GitHub Pages。

## 本地开发

需要 Node.js 24、npm 和 Python 3.12。Python 数据工具仅依赖标准库。

```sh
npm ci
npm run dev
npm test
python -m unittest discover -s tests
python scripts/catalog.py validate
npm run build
npm run preview
```

生产文件生成在 `dist/`。站内使用哈希路由，支持直接打开 GitHub Pages 项目子路径及刷新页面。

## 记录和备份

在图鉴卡片勾选“已获得”，或在详情中选择已解锁、未获得、待确认和收藏目标。批量修改作用于当前页勾选的条目。解锁推荐使用图鉴里的结构化条件和在推荐页填写的玩家资源。

在「数据管理」导出 JSON 或 Excel（.xlsx）备份。载入后可预览匹配结果并选择合并或覆盖。合并完整备份时，较新的修改覆盖对应 ID 的旧记录。批量文本支持中文、英文及已核实别名，重名和未匹配名称均会列在预览里。导入文本可登记已获得条目，同时保留这些条目原有的收藏目标。

用户数据保存在当前浏览器的 `animal-restaurant-collection:v1` 键下。图鉴更新不修改本机记录，未知或暂时移出公共图鉴的 ID 仍保留在备份中。跨浏览器、设备或域名迁移请使用备份导入。初次访问没有任何预设收藏。

## 图鉴与更新

- `data/observed.json` 保存逐项取自公开索引的记录，每项带来源链接。
- `data/corrections.json` 按稳定 ID 保存审核过的中文映射、依赖、数值或国服新增项。
- `data/catalog.json` 是前端实际读取的结构化数据库。
- `data/metadata.json` 记录可核实的官方版本、活动和数据范围。

```sh
python scripts/catalog.py fetch
python scripts/catalog.py update
python scripts/catalog.py validate
```

`fetch` 通过 MediaWiki 公开 API 查询各类索引、区域子页面及分类分页，并在 `.cache/wiki-candidates.json` 记录条目、来源修订号和访问错误。候选中的图片链接与条件链接用来审核。核对条目分类、游戏版本和版权后，将有证据的改动写入 `observed.json` 或 `corrections.json`。

`update` 读取旧数据库与审核后的记录，保留旧 ID，最后应用人工校订。它在 `.cache/data-update.json` 输出新增 ID、变更字段、当次未观测条目和完整性报告。删除或改名需要人工确认 ID 对应关系。只改名称时保留旧 ID。新数据通过校验后再原子替换线上 JSON，并通过提交审核纳入官方数据库。

每周三 11:17（北京时间）工作流检查公开 Wiki，并归档候选报告。网络拒绝和结构变化会在报告中留痕。候选报告需审核，工作流不自动改动正式图鉴。

## 数据来源和当前覆盖

- 国际版游戏资料来自 [Animal Restaurant Wiki](https://animalrestaurant.fandom.com/wiki/Animal_Restaurant_Wiki)；社区文字和结构化资料按原站标注适用 [CC BY-SA](https://creativecommons.org/licenses/by-sa/3.0/)，逐条保留来源页面，保留其另行标注的权利。本站收录可追溯的事实、数值和条件整理。
- 国服 11.31.0 确认了冬日幻想、铃响暖冬、极光童话系列及霜糖甜梦壁纸。官方配图给出圣诞设施限购和员工头饰折扣档期，未披露名称的预览项目不会计入总数。 [TapTap 官方更新](https://www.taptap.cn/moment/877239583081759482)
- 国服官网和 TapTap 官方公告可核实版本及更新内容。截至本轮核查，未找到官方公开维护的国服全图鉴。玩家整理可作为寻找中文名称、活动条目和历史统计的线索。 [国服官网](https://restaurant.dhgames.cn/) · [TapTap 官方公告](https://www.taptap.cn/app/175600/topic?type=official) · [国服信件社区资料](https://www.sina.cn/news/detail/5366661411770539.html)
- 配方示例会注明社区来源；没有可靠测量或官方数据时，页面不显示数值概率。英文名称保留原文，未核对的中文名称明确提示待补。
- 首页插画为本站制作。游戏图像及官方公告配图权利归各自权利人。本仓库只保留公告和资料来源链接，图鉴图片需要逐项确认使用许可后补录。

首页进度按已有中文名的已录入条目计算，国服各分类总量待核验。图鉴可以切换到英文索引或全部名称。仅有英文名的条目也可继续登记，已有记录与稳定 ID 保存在原来的本机收藏中。

本站客人类包含普通客人、特殊客人、鱼塘摊主和演出嘉宾，纪念物类包含普通纪念物、装扮和海报。游戏图鉴可能受是否解锁前院等因素影响，例如国际 Wiki 记载部分海报在解锁前院后才会显示。与微信小程序图鉴核对时，应先对应分类范围和显示条件，再逐条匹配名称。 [国际 Wiki 纪念物说明](https://animalrestaurant.fandom.com/wiki/Mementos)

当前环境请求 Fandom 时收到 HTTP 403，基础数据来自已公开索引及单项页面中可核实的字段。国际版的客人和设施统计口径仍需对照国服。大量条目缺少明确解锁条件、中文名称及图片，数值、菜谱涨价、摊位准确招租时段、演出召集条件和新增区域需要继续核对。11.31.0 未公布的逐件名称、获取条件及后续圣诞活动时间需用国服公告和游戏内图鉴补充。

## GitHub Pages

源代码仓库为 `git@github.com:Knight3050/animal-restaurant-wiki.git`。有权限的仓库在 **Settings → Pages → Build and deployment** 将 **Source** 设为 **GitHub Actions**。推送 `main` 后，工作流执行测试、校验、构建及 Pages 部署。也可从 Actions 手动运行。工作流成功后，`deploy` 作业会给出实际站点地址。

GitHub Free 支持从公共仓库发布，私有用户仓库需要支持私有 Pages 的计划。仓库的可见性和 Pages 站点的可见性是两项设置。 [GitHub Pages 官方文档](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
