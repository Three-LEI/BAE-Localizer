# BAE插件汉化 · BAE-Localizer

面向 **BetterEffects（BAE）** 的 Windows CEP 界面汉化工具：一个可热切换名称/参数的极简工具栏、分层词典编辑器、全量插件候选提取与实时捕获，以及从 GitHub Releases 自更新。

> 本项目以 Apache-2.0 许可证开源，与 BAE 作者无关联或背书关系。
> BAE 仓库：<https://github.com/FELIXDAD/BetterEffects>

## 主要功能

- **主面板**：参数开关、名称开关、词典编辑器、自定义快捷键、GitHub 图标与版本号。仅在发现新版本时，右侧显示带下载箭头 SVG 的“更新”按钮；平时隐藏。开关即时生效，状态保存在用户配置目录。
- **三层词典**：效果/分组名称、公共参数（含按钮标题与下拉项）、按插件/效果限定的歧义参数。Hook 运行时先查歧义层，再查公共层和内置层。
- **词典编辑器**：名称 / 参数 / 歧义字典的虚拟表格、搜索、筛选、表格与多行文本编辑、JSON/文本导入导出。名称最多按 match_name 与分组 key 唯一确定。
- **大词典性能（0.0.21）**：查询与模型使用 Map/Set 索引，切页复用模型并缓存搜索文本，未保存状态按修订号缓存判断；输入译文只更新当前词条。隔离压力测试在 10 万名称／参数规模下页面切换约 3–4ms，首次搜索约 48–49ms、缓存后约 9–11ms。
- **全量自动捕获**：从 BAE 的 AEX 扫描缓存提取全部已扫描插件的名称、参数、下拉项和按钮；实时捕获补充 BAE 实际展示的新词条。支持整行勾选、批量接口翻译、删除/恢复。
- **三字典去重捕获**：自动捕获按名称、公共参数、歧义三个字典统一去重；任一字典已有中文译文的原文/效果身份会直接过滤，只显示未翻译项，不再提供“仅显示已有译文”复选框。
- **手动新增词条**：名称、公共参数、歧义字典工具栏均可手动新增。弹窗按页面填写身份键或原文、可选显示原文及中文译文，中文译文必填；新增弹窗不再显示或写入英文译文字段。match_name、分组 key 和参数 source 旁都有“选择…”按钮，可搜索本机效果、已有分组、现有公共参数或自动捕获待翻译项，避免手写内部身份出错；选择器搜索框已收紧上下空白，精确匹配仍排在前面。新增先进入草稿并自动选中，保存后生效；同身份已有词条会直接定位，不覆盖。
- **内置词条也可删除，保存前可撤销**：字典页可删除任意条目；删除只进入草稿，并显示当前页面未保存删除批次的“撤销删除（N）”。撤销按批次恢复纯用户词条、用户覆盖与内置删除遮罩；点击“保存更改”成功后撤销栈立即清空，重启也不会保留可撤销项。保存后的内置删除写入 user.json 的本地删除遮罩，不改内置文件，并持续隐藏。自动捕获页的“恢复已删除”只恢复捕获排除候选，与字典删除相互独立。
- **居中倒计时提示**：临时提示统一显示在页面中心，5 秒自动关闭，带剩余秒数、进度条和“确认”按钮；错误提示使用红色样式，不再显示绿色内联提示。
- **精简关于页**：仅保留版本、四类词典数据、项目/BAE 仓库链接与更新操作；不再显示翻译词库仓库按钮、插件/主题统计和冗长说明。
- **批量翻译保留勾选**：翻译成功后勾选不丢失，可直接继续“加入名称 / 加入公共 / 加入歧义”或“添加到歧义字典 / 加入公共字典”。
- **免费接口批量提速**：Edge、Google 官方默认端点、Yandex 与 DeepL 按原生批量能力合并请求，同时保留服务级串行队列、最小间隔、退避重试；批量响应长度/顺序/非空校验失败时回退逐条。
- **在线词典**：名称/参数页可分别从 [BCCandSapphireTranslation](https://github.com/Three-LEI/BCCandSapphireTranslation) 下载 `ZyName.json` 和 `Replace_Map.json`，直连超时后自动改用 gh-proxy.com、ghproxy.net 或 jsDelivr，解析后并入用户词典；原始 JSON 仍以该仓库为准。
- **应用更新**：外部主面板自动检查更新清单，只有发现新版本才显示“更新”按钮并打开编辑器“关于”页；下载优先直连 GitHub Release，失败后使用公共镜像，核对资产大小与 SHA-256 后启动独立安装器；等待 BAE 完全退出，备份旧扩展、替换并重新启动 BAE。没有 GitHub 代理输入框，也不需要保存网络设置。

## 当前版本 0.0.21

- **词典编辑器大词典优化**：
  - 打开编辑器时不再解析 Hook 专用的 4.5 MB 运行时旧身份回退表，新增精简的 `builtin-editor.json` 供前端使用；
  - 名称、参数、歧义查询改为 Map/Set 索引；10 万用户参数 + 内置共 114,943 条时，模型重建由 5.27 秒降为约 51ms；10 万用户名称 + 内置共 102,181 条时约 58ms；
  - 切换名称/参数字典不再每次重新统计未译捕获、重建模型或 `JSON.stringify` 全量词典；无搜索时直接复用模型数组，搜索文本与筛选结果按修订号缓存，捕获未译统计与后台轮询也按修订号/文件代次缓存；
  - 译文输入只更新当前词条的模型，停顿 180ms 后再做一次精确脏检查；改回内置值仍会恢复“无未保存更改”；
  - 隔离压力实测：10 万参数（114,943 条）切页最终 3.2–4.4ms，首次搜索 49.1ms（含 37.9ms 建索引）、缓存后 9.1ms；10 万名称（102,181 条）切页 2.9–4.2ms，首次搜索 47.9ms、缓存后 11.1ms；小数据切页 65–118ms → 3–5ms，后台捕获轮询 67–87ms → 3–10ms；输入事件 121ms → 9–13ms。
- **Hook 只维护最新版 BAE**：0.0.21 只保留 BAE 0.2.13 实际命中的指令特征，移除旧版参数/浏览器/插件行特征以及 0.2.12 的 `TimelinePanel::open_all` 回退和 `PanelContext.stage` 偏移读取。隔离 0.2.13 返回 `status=full`、`resolve_errors=0`，名称开关与语言切换都会使缓存行重建 1,024 行，重复相同状态不重建；隔离 0.2.12 返回 `status=partial`、`resolve_errors=1216`，编辑器仍可打开、保存并保留核心参数/名称汉化，但浏览器名称与时间轴刷新不可用。Hook ABI 仍为 7，升级后须完全退出并重启 BAE。
- **效果与预设顺序**：切换名称汉化时，BAE 会按当前语言重新排序“效果和预设”列表，因此条目顺序可能变化；这是 BAE 的正常排序表现，本工具不强行固定旧顺序。
- 0.0.20 的名称切换缓存失效修复（不再临时切换 BAE 全局语言、直接失效 `listed()` 线程行缓存）继续保留；手动新增仅中文译文、保存前撤销删除、歧义页修复也继续有效。
- 发布包见 [Releases](https://github.com/Three-LEI/BAE-Localizer/releases)，更新清单见 [update.json](update.json)。

## 安装

1. 从 [Releases](https://github.com/Three-LEI/BAE-Localizer/releases) 下载最新的 `BAE-Localizer-<版本>.zip` 并解压。
2. 完全退出 BAE。
3. 把压缩包内 `local.bae.localizer/` 文件夹安装为：
   - 常规桌面版：`%APPDATA%\Adobe\CEP\extensions\local.bae.localizer`
   - 便携 BAE：`<BAE_HOME>\data\CEP\extensions\local.bae.localizer`
4. 重新启动 BAE，打开 **窗口 ▸ 扩展 ▸ BAE插件汉化**（Window ▸ Extensions）。

压缩包外层还包含 `使用说明.txt`、`user.example.json`、`MinHook` 许可证、项目许可证与第三方声明；这些外层说明不要复制进 CEP 扩展目录。

> 当前发布物是未签名的本地调试扩展，需要本机 CEP PlayerDebugMode 或自行用 Adobe ZXPSignCmd 签名。更新功能只替换用户级扩展目录；若安装在 `Program Files` 等需要管理员权限的位置，请手动更新。

## 自动更新

更新提示位于外部 CEP 主面板，编辑器“关于”页保留手动检查和下载安装：

- 主面板启动后检查仓库 main 分支的 `update.json`；成功检查后 24 小时内不重复，失败后 1 小时再试。只有清单版本高于当前版本时才显示“更新”按钮，点击后写入请求并打开或聚焦编辑器“关于”页。
- 只接受比当前版本更高的严格 `x.y.z` 版本，资产名固定为 `BAE-Localizer-<版本>.zip`。
- 更新清单会查询 GitHub Raw 直连、gh-proxy.com、ghproxy.net、jsDelivr 并选择版本最高的有效项，避免 Raw/CDN 在发布后短时间缓存旧清单；清单提供版本、标签、资产名、大小、SHA-256 和说明。更新包按 GitHub Release 直连、gh-proxy.com、ghproxy.net 顺序下载；大小或 SHA-256 不符直接拒绝。
- 下载 ZIP 与本项目自带的 `update.ps1` 都会复制到用户数据目录的 `updates/` 暂存；**不执行下载包里的脚本**。
- 校验通过后，安装器等待所有使用同一 `bae.exe` 的 BAE 实例退出（最长 15 分钟，不强制结束），等待 CEP/助手释放文件，再把旧扩展移入 `updates/backups/`，把新扩展移入原目录。切换失败会回滚；成功后保留原命令行参数重新启动 BAE（因此会重新打开原来的工程）。
- 安装器只解压 ZIP 中的 `local.bae.localizer/` 子树，拒绝路径穿越、绝对路径、反斜杠、盘符、ADS、控制字符、保留设备名、重复条目和超限条目，并检查 `ExtensionBundleId`、三个 Extension 版本与 `ExtensionBundleVersion`。
- 下载请求只允许 HTTPS、固定的 GitHub/镜像主机链与最多 5 次重定向，不内嵌 Token。当前更新校验基于 HTTPS 与清单/资产 SHA-256；没有独立的发布者代码签名。

发布新版本时，需要创建 GitHub Release，并上传：

- `BAE-Localizer-<版本>.zip`（由 `package_cep.py` 生成）
- `SHA256SUMS.txt`（文本格式 `<64位小写sha256>  BAE-Localizer-<版本>.zip`）
- 将同一 ZIP 的版本、大小与 SHA-256 写入 main 分支根目录的 `update.json`，供主面板检查。

## 在线词典与下载线路

- 项目随包内置的名称/参数词库由最新的 `ZyName.json` 和 `Replace_Map.json` 生成：名称 1,439 条、公共参数 **14,943 条**（全部有中文译文）分别纳入对应层，另保留从 BAE AEX 缓存汇总的 37,180 条身份词条与 8,727 条上下文控件映射用于运行时回退。0.0.18 起不再把 4,191 条缓存专属的遗留自译/未翻译标签并入公共参数层。内置词库嵌入在 Hook DLL 中，随版本发布更新。
- 在名称字典或参数字典页点击“下载在线……字典”时，从词库仓库的 `main` 分支下载并解析；名称键匹配为名称/分组，参数键写入公共参数层。若会覆盖已有译文，或同时会保存其他未保存草稿，会先确认。
- 下载记录在 `online-dictionaries.json`（来源 URL、实际使用线路、SHA-256、时间、条数、新增/更新/未变化数量）。
- 在线字典按 GitHub Raw 直连、gh-proxy.com、ghproxy.net、jsDelivr 顺序下载；直连超时或失败后自动切换，全部失败时给出各线路的错误。下载不会悄悄恢复已被用户明确删除的内置词条。
- 0.0.16 已移除 GitHub 代理输入、自动检查开关和 `github.json`。普通用户不需要理解或填写代理地址。

## 翻译接口

支持：未启用、本地测试 Mock、Edge（免登录）、Google（免登录）、Yandex（免登录）、OpenAI 兼容 chat completions、DeepL。

免费接口的批量大小与保护（实现见 `prototype/cep-panel/editor.js`）：

| 服务 | 请求方式 | 每批上限 | 起步间隔 |
| --- | --- | --- | --- |
| Edge | `POST` JSON 字符串数组 | 32 条 / 2,000 字符 | 2 秒 |
| Google 官方默认端点 | `/translate_a/t?client=dict-chrome-ex`，重复 `q` | 32 条 / 2,000 字符，编码 URL 6,000 字符预算 | 3 秒 |
| Yandex | 表单重复 `text`，ASCII 术语 | 50 条 / 1,000 字符 | 2 秒 |
| DeepL | 表单重复 `text` | 32 条 / 4,000 字符 | 付费接口重试 |

- 批量响应必须数量相等、顺序对应且每项非空。协议/格式/大小问题回退逐条；429、403 异常页或重试耗尽会停止本次剩余批次。
- 请求间隔会在连续故障后放大（Edge/Yandex 最高 6 秒，Google 最高 8 秒），最多尝试 3 次，优先遵循 `Retry-After`（最多 120 秒）。
- OpenAI 兼容接口、Google 自定义转发端点（非官方主机）仍逐条请求。
- 这些免费端点是未经承诺的公共接口，可能随时限流、变更或地区不可用。**不要高频调用、批量调大或通过多开绕过限流**；也需要遵守各服务条款。批量/串行限速用于提升正常使用速度，不保证任何配额或可用性。

## 自动捕获筛选

- 自动捕获始终只显示当前名称/公共/歧义字典都还没有译文的候选；检查按原文与效果身份跨越三个字典去重，而不只查同层同身份。0.0.18 已移除“仅显示已有译文”复选框、查看已译列表模式及其状态逻辑。
- 批量“接口翻译所选”只处理勾选、未翻译且译文草稿为空的捕获条目；成功后保留勾选；不会覆盖已有词典译文。
- 被用户删除的内置词条不再算已有译文；要让它继续隐藏，可保持保存后的删除遮罩，或为它写入新的用户译文。0.0.19 起字典删除只在保存前可以“撤销删除”，保存成功后不能再撤销该内置删除。
- 要修改已有译文，请到对应字典页搜索原文；手动新增与遗留公共参数清理见上方功能说明。

## 从源码构建

环境：Windows、Python 3.11+、Node.js 20+、Rust（支持 edition 2024 的 toolchain，含 C 编译器，MinHook 的 C 源码在仓库内）。

```powershell
# 1. 在仓库根目录准备 Hook 编译时使用的 BAE 参考源码
git clone https://github.com/FELIXDAD/BetterEffects.git BetterEffects-v0.2.7
git -C BetterEffects-v0.2.7 checkout v0.2.7

# 2. 构建 Hook 与本地助手
$env:CARGO_TARGET_DIR = "$PWD\_cargo-target\hook"
cargo test --manifest-path prototype\label-hook\Cargo.toml --lib
cargo build --manifest-path prototype\label-hook\Cargo.toml --release

$env:CARGO_TARGET_DIR = "$PWD\_cargo-target\helper"
cargo test --manifest-path prototype\bridge-helper\Cargo.toml
cargo build --manifest-path prototype\bridge-helper\Cargo.toml --release

New-Item -ItemType Directory -Force prototype\cep-panel\bin | Out-Null
Copy-Item _cargo-target\hook\release\bae_label_hook.dll prototype\cep-panel\bin\
Copy-Item _cargo-target\helper\release\bae-localizer-bridge.exe prototype\cep-panel\bin\

# 3. 测试与打包
node prototype\tools\test_editor_core.js
node prototype\tools\test_network.js
python prototype\tools\package_cep.py --version 0.0.21
```

- `prototype/cep-panel/bin/` 的二进制是构建产物，不提交到 Git；安装包由打包脚本生成到 `dist/`。
- 仓库保留 `prototype/dictionary-sources/` 与已生成的 `prototype/cep-panel/dictionary/builtin*.json`。如要重新生成词库：`python prototype\tools\build_dictionary.py`（需要本机 BAE 的 `aex-plugins.json` AEX 缓存，可用 `--cache`、`--reference`、`--catalog` 指定）。
- 主题调色板由 `python prototype\tools\build_theme.py --skins <BAE>/assets/skins` 生成；仓库已包含生成的 `bae-skins.js`。
- `build_dictionary.py` 会写出供 Hook 使用的 `builtin.json`、`builtin-controls.json`，以及供编辑器使用的精简 `builtin-editor.json`。
- `package_cep.py` 生成 21 个扩展文件、27 个交付文件/ ZIP 条目，并校验 ZIP CRC。扩展文件数变化时需要同步调整该脚本中的校验值。
- 发布时不要提交 `dist/`、`_cargo-target/`、`BetterEffects-v0.2.7/` 或任何本地用户词典/API 配置。

## 目录

```text
update.json                  当前发布版本、资产大小与 SHA-256 的更新清单
prototype/
  cep-panel/                 CEP 扩展源码（panel/editor/shortcuts/network/update.ps1/dictionary）
  bridge-helper/             本地助手（apply / hotkeys / readonly plugin-index）
  label-hook/                运行时 Hook（Rust + 内置 MinHook 源码）
  dictionary-sources/         在线名称/参数字典的构建输入快照
  examples/user.example.json  用户词典示例
  packaging/使用说明.txt      随包使用说明
  tools/                      测试（核心、网络）、词库/主题生成与打包脚本
```

## 许可证与声明

- 项目代码：[Apache License 2.0](LICENSE)。
- 第三方组件与商标声明：[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 上游 BAE：<https://github.com/FELIXDAD/BetterEffects>（Apache-2.0）。
- 在线翻译词库：<https://github.com/Three-LEI/BCCandSapphireTranslation>。
- 本项目只改界面显示，不修改 BAE 安装、工程文件或插件；Hook 通过运行时指令特征动态识别入口，识别不到时安全降级。
