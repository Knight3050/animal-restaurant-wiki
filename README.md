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
- `data/sources.json` 记录五类公开来源的入口及用途。
- `data/name-evidence.json` 保存人工核对过的简繁名称和逐字段来源。
- `data/name-mappings.json` 是生成的映射库，包含稳定条目 ID、英文 Wiki 身份、简繁名称及字段证据。
- `data/version-pending.json` 记录公告中已发现、仍待逐项补录的新版本内容。
- `data/catalog.json` 是前端实际读取的结构化数据库。
- `data/metadata.json` 记录可核实的官方版本、活动和数据范围。

```sh
python scripts/catalog.py fetch
python scripts/public_sources.py --out .cache/public-sources.json
python scripts/catalog.py update
python scripts/catalog.py validate
```

`fetch` 通过 MediaWiki 公开 API 查询各类索引、区域子页面及分类分页，并在 `.cache/wiki-candidates.json` 记录条目、来源修订号和访问错误。候选中的图片链接与条件链接用来审核。核对条目分类、游戏版本和版权后，将有证据的改动写入 `observed.json` 或 `corrections.json`。

`update` 读取旧数据库与审核后的记录，保留旧 ID，最后应用人工校订。它在 `.cache/data-update.json` 输出新增 ID、变更字段、当次未观测条目和完整性报告。删除或改名需要人工确认 ID 对应关系。只改名称时保留旧 ID。新数据通过校验后再原子替换线上 JSON，并通过提交审核纳入官方数据库。

「检查公开图鉴来源」仅在 GitHub Actions 中手动触发，运行后归档 Wiki 候选和中文来源检查状态。中文来源的逐条候选只在本机生成。网络拒绝和结构变化会在报告中留痕，正式图鉴通过人工审核更新。

### 核对名称和补录版本

英文 Wiki 提供身份和国际版基础资料。奇奇笔记用于核对繁体名称及历史来访条件。TapTap 攻略和玩家反馈用于发现补录线索，官方公告用于核对更新内容。好游快爆提供历史版本线索，各来源的版本号按原页面保留。候选采集遵守站点访问限制，缺失来源时仍可根据其余已审核资料更新。 [英文 Wiki](https://animalrestaurant.fandom.com/wiki/Animal_Restaurant_Wiki) · [奇奇笔记](https://kikinote.net/160179) · [TapTap 攻略](https://www.taptap.cn/app/175600/strategy) · [TapTap 论坛](https://www.taptap.cn/app/175600/topic) · [好游快爆历史日志](https://m.3839.com/gamehistorylog/116565.htm)

正式记录保留现有图鉴 ID。取得真实的英文 Wiki `pageId` 后，通过此身份将今后的英文改名对应到同一条记录。索引链接或页面标题先保留为来源线索，页面号在可验证时补录。

- 在 `data/name-evidence.json` 下找到对应 ID，使用 `zhHans`、`zhHant` 分别记录名称。每个名称保存 `value`、`status`、`evidence`、`sources` 和 `checked`。游戏画面或官方明确写明的名称才能标记 `original`。审核未公开的游戏截图时，可以用 `reference` 记录可公开的画面描述，并将 `sources` 留空。社区攻略中的写法和暂译使用 `provisional`。缺少对应名称时，生成结果标记 `unmatched`。
- 对价格、条件等具体事实，可在同一条记录下的 `fields` 指定字段路径及证据。例如 `price.amount` 可用 `corroborated`、`reported` 或 `pending`，并填写 `sources` 和 `checked`。没有逐字段复核的旧数据保留条目的来源，并显示字段待复核。
- 在 `data/version-pending.json` 中补充公告记录及待核字段。核对到实际项目后，在 `data/corrections.json` 新增或修订对应稳定 ID，再写入名称证据和逐字段来源。更新脚本最后应用人工校订。

### 在网站补录顾客

打开「图鉴 → 客人 → 顾客 → 补录格位」，翻页找到格位，填写游戏中的名字并复制发布内容。在 GitHub 上点 **Run workflow**，选择 `main`，将内容粘贴到「补录数据」并运行。有仓库写入权限的维护者可发布。流程校验原格位、核对重名并重新生成图鉴，再触发 GitHub Pages 部署。

补录时会优先匹配已有的顾客 ID，改名会保留原 ID 和曾用名。遇到格位已更新或重名时，发布会停止并提示重新核对。

### 核对个人名称清单

个人已拥有项目的名称清单支持在「数据管理」载入并预览，也可以在本机运行下面的命令。匹配使用名称、别名和分类。同名冲突与未匹配项留在报告中，唯一匹配项可在确认后登记到本机。

```sh
node scripts/audit-collection.ts path/to/personal-collection.json .cache/private-name-review.json
```

报告放在 Git 忽略的 `.cache/` 目录，原文件和逐条匹配结果属于个人数据。个人清单上的写法可作为后续查证线索，游戏原名由独立证据确认。

## 数据来源和当前覆盖

- 国际版游戏资料来自 [Animal Restaurant Wiki](https://animalrestaurant.fandom.com/wiki/Animal_Restaurant_Wiki)；社区文字和结构化资料按原站标注适用 [CC BY-SA](https://creativecommons.org/licenses/by-sa/3.0/)，逐条保留来源页面，保留其另行标注的权利。本站收录可追溯的事实、数值和条件整理。
- 国服 11.31.0 确认了冬日幻想、铃响暖冬、极光童话系列及霜糖甜梦壁纸。官方配图给出圣诞设施限购和员工头饰折扣档期，未披露名称的预览项目不会计入总数。 [TapTap 官方更新](https://www.taptap.cn/moment/877239583081759482)
- 国服官网和 TapTap 官方公告可核实版本及更新内容。截至本轮核查，未找到官方公开维护的国服全图鉴。玩家整理可作为寻找中文名称、活动条目和历史统计的线索。 [国服官网](https://restaurant.dhgames.cn/) · [TapTap 官方公告](https://www.taptap.cn/app/175600/topic?type=official) · [国服信件社区资料](https://www.sina.cn/news/detail/5366661411770539.html)
- 配方示例会注明社区来源。缺少官方数据或可靠测量的概率保留为空。玩家界面显示中文名称，英文原文作为匹配和核对资料保存在映射数据库。
- 首页插画为本站制作。图鉴条目以文字显示，并保留公告和资料来源链接。

首页进度按已有中文名的已录入条目计算。微信小程序截图中，客人总数为 494，纪念物总数为 1073。分类页分别显示小程序总数与本站中文收录数，个人记录继续使用原有稳定 ID。

主分类下方显示对应的子分类。客人分顾客、特殊、摊主、嘉宾，纪念物分纪念、装扮、海报。信件分独立信件和系列信件，系列信件下可按员工、客人、其他和具体系列浏览。涨价许可归入「其他」下的一个系列。设施按地点提供部位和主题入口。客人、纪念物及信件主要导航以微信小程序截图为依据。 [国际 Wiki 信件分类](https://animalrestaurant.fandom.com/wiki/Letters)

`data/catalog-order.json` 记录从微信小程序截图核对过的条目顺序。「顾客」截图按页面和三列格位记录，`null` 表示显示「???」或名称无法辨认的格位。核对出名称后，可在原格位填入条目 ID。其余待核对条目沿用现有数据顺序。筛选及翻页沿用图鉴的条目顺序。

`data/default-collection.json` 记录公开的默认收藏。浏览器首次使用这份默认收藏时，清单内尚无本机记录的顾客会显示为已获得。已有记录及之后的修改优先。

当前环境请求 Fandom 时收到 HTTP 403，基础数据来自已公开索引及单项页面中可核实的字段。国际版的客人和设施统计口径仍需对照国服。大量条目缺少明确解锁条件、中文名称及图片，数值、菜谱涨价、摊位准确招租时段、演出召集条件和新增区域需要继续核对。11.31.0 未公布的逐件名称、获取条件及后续圣诞活动时间需用国服公告和游戏内图鉴补充。

## GitHub Pages

源代码仓库为 `git@github.com:Knight3050/animal-restaurant-wiki.git`。有权限的仓库在 **Settings → Pages → Build and deployment** 将 **Source** 设为 **GitHub Actions**。推送 `main` 后，工作流执行测试、校验、构建及 Pages 部署。也可从 Actions 手动运行。工作流成功后，`deploy` 作业会给出实际站点地址。

GitHub Free 支持从公共仓库发布，私有用户仓库需要支持私有 Pages 的计划。仓库的可见性和 Pages 站点的可见性是两项设置。 [GitHub Pages 官方文档](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
