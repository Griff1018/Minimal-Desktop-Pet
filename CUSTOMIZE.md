# 自定义指南：做一个你自己的专属秘书

这个桌宠是一个**模板**。下面列出所有可以换的地方：每一项都写了在哪里改、改哪个文件、改完是否需要重启。

管理窗口里，凡是带 <kbd>● 自定义</kbd> 小标签的地方都在这份文档里，左侧栏「我的专属秘书」页面汇总了全部入口。把鼠标悬停在标签上，能看到对应的文件。

> **角色素材文件夹在哪？**
> - 安装版：`%APPDATA%\desktop-pet-todo\pet`
> - 源码运行：项目里的 `assets/pet/`
>
> 托盘菜单「打开角色素材文件夹」或管理窗口「我的专属秘书 → 📂 打开角色素材文件夹」可以直接打开。

## 总览

| # | 可以改什么 | 在哪改 | 文件 | 生效 |
| --- | --- | --- | --- | --- |
| 1 | 秘书名字、对你的称呼 | 我的专属秘书 → 名字与称呼 | `persona.json` → `name` / `userCall` | 立即 |
| 2 | 立绘 / 动作图 | 角色素材文件夹 | `<状态>[_N].png` | 立即 |
| 2b | 强制休息壁纸 | 角色素材文件夹 | `break.png`（或 .jpg / .webp） | 下次休息 |
| 3 | 全部台词 | 我的专属秘书 → ✏️ 编辑全部台词 | `persona.json` → `lines` | 保存即生效 |
| 4 | 缺图时的 emoji | 同上 | `persona.json` → `emoji` | 保存即生效 |
| 5 | 好感度等级名 | 同上 | `persona.json` → `bondNames` | 保存即生效 |
| 6 | 主题（亮 / 暗） | 我的专属秘书 → 主题配色 | 设置项 `bubbleTheme` | 立即 |
| 7 | 配色（颜色本身） | 改源码 | `renderer/theme.css`、`renderer/manager.html` | 重开窗口 |
| 8 | 多套秘书（profile）随时切换 | 我的专属秘书 → 我的秘书们；托盘 / 宠物右键「🎀 切换秘书」 | 角色素材文件夹下的 `<名字>/`（每套一个文件夹） | 立即 |
| 8b | 秘书包（打包分享） | 我的秘书们 → 📦 导入秘书包 | 一个文件夹 → 变成新的一套 | 立即 |
| 9 | 应用图标 | 改源码 | `build/icon.png` | 重启；安装包需重新打包 |
| 10 | 行为与提醒偏好 | 设置页 | `data/settings.json` | 立即（省电模式需重启） |

---

## 1. 名字与称呼

- **名字**（`name`）：台词里的 `{name}` 会替换成它，左侧栏顶部也显示它。
- **称呼**（`userCall`）：秘书怎么叫你，台词里的 `{user}`。例如：你 / 主人 / 老板 / 学长。

在管理窗口改完会自动写进角色文件夹的 `persona.json`。

## 2. 立绘 / 动作图

把图片放进角色素材文件夹，**文件名 = 状态名**（小写英文），保存后宠物会自动刷新。

| 状态 | 什么时候出现 | 必需？ |
| --- | --- | --- |
| `idle` | 平时待机 | 强烈建议（其他状态缺图时都回退到它） |
| `talk` | 任务对话框打开时 | 可选 |
| `urgent` | 有高优先级 / 已逾期的待办 | 可选 |
| `sleep` | 没有待办；键鼠久不动时犯困 | 可选 |
| `happy` | 刚完成任务的 3 秒 | 可选 |
| `drag` | 被鼠标拖着走 | 可选 |
| `type` | 你打字时（每按一次键换一帧） | 可选，建议 `type_1` / `type_2` |
| `watch` | 一键开工专注中（监工） | 可选 |
| `nudge` | 死缠烂打催你 / 抓到摸鱼 | 可选（缺了用 `urgent`） |

- **动画**：同一状态放多张，按序号轮播（每 0.5 秒一帧）：`idle_1.png`、`idle_2.png`、`idle_3.png`。只有一张就叫 `idle.png`。
- **格式**：PNG（推荐）/ gif / webp / jpg。
- **建议**：透明背景；所有图片画布一样大、脚底对齐（宠物按底边对齐显示）；画布约 800×900。
- 某个状态没有图 → 显示 `persona.json` 里的 emoji（见第 4 节）。

**强制休息壁纸**：设置里开启「强制休息」后，护眼 / 走动 / 喝水提醒会铺满屏幕。想用自己的图，就把 `break.png`（或 `.jpg` / `.webp`）放进当前秘书的文件夹，建议横图、1920×1080 以上，会自动加一层暗色遮罩保证字看得清。没有这张图时用渐变背景 + `idle` 立绘。每套秘书可以有自己的壁纸。

素材文件夹里还有一份 `README.txt`，内容和这里一致。

## 3. 台词

所有用户能看到的话（提醒、打气、闲聊、反应）都在 `persona.json` 的 `lines` 里，默认值在 `renderer/persona.default.json`。

**规则**

- 在「我的专属秘书」点 **✏️ 编辑全部台词**，会把全部台词（你改过的 + 默认的，新版本新增的也会补上）写进这套秘书的 `persona.json` 再打开，直接改就行。
- 自己手写 `persona.json` 时也可以**只写想改的项**，没写的用默认。
- 每项是一个数组，每次随机挑一句。
- 某项写成空数组 `[]` 表示这类话不说，对应的提醒也不弹。
- 通用占位符：`{name}` 秘书名字，`{user}` 对你的称呼。
- 有些台词有专用占位符，默认文件里在同名的 `_键名` 注释里写明，例如 `"_dueSoon": "{title} {left} = 剩余时间 {tail} = 根据优先级的补充"`。

**示例**（`persona.json`）

```json
{
  "name": "小葵",
  "userCall": "学长",
  "lines": {
    "done": ["学长好厉害！又完成一项～", "搞定！奖励学长一朵小红花 🌸"],
    "water": ["学长，喝水时间到啦 💧"],
    "chat": []
  }
}
```

**台词分组**（键名，详见 `renderer/persona.default.json`）

| 分组 | 键名 |
| --- | --- |
| 打气 | `hint` `cheerNormal` `cheerUrgent` `cheerFew` `cheerNone` |
| 完成 | `done` `combo` `allClear` `repeatDone` `added` |
| 截止提醒 | `dueSoon` `dueSoonTailHigh` `dueSoonTailClose` `dueSoonTailFar` `dueNow` `dueMissed` `overdueOne` `overdueMany` `nagAgain` |
| 上课 | `courseSoon` `courseNow` |
| 健康 | `eye` `move` `water` `bed` `sleepy` |
| 强制休息 | `breakTitle` `breakHint` `breakDone` `breakSkip` |
| 日常 | `brief` `back` `backHeld` `backLong` `chat` `chatMorning` `chatLunch` `chatTea` `chatDinner` `lonely` `song` |
| 互动 | `pat` `dizzy` `snack` `snackFull` `lvup` `careOk` |
| 专注 / 监工 | `focus` `focusPick` `focusFree` `focusStart` `focusEnd` `focusEndCaught` `focusRestEnd` `caught` `caughtAgain` |
| 看你在用什么软件 | `fgRead` `fgCode` `fgVideo` `fgGame` |

> 开发者注意：新增台词时，要加到 `persona.default.json`（同时写 `_键名` 说明占位符），代码里用 `L('键名')` 取，不要写死。

## 4. 缺图时的 emoji

```json
"emoji": { "idle": "😺", "talk": "😸", "urgent": "🙀", "happy": "😻", "sleep": "😴", "drag": "😿" }
```

某个状态没有图片时，宠物显示对应的 emoji。

## 5. 好感度等级名

```json
"bondNames": ["初次见面", "有点熟了", "好朋友", "好搭档", "心有灵犀", "形影不离", "命中注定", "灵魂伴侣"]
```

从低到高排列，个数可以增减。

## 6. 主题（亮 / 暗）

管理窗口「我的专属秘书 → 主题配色」，或者设置项 `bubbleTheme`（`light` / `dark`）。管理窗口、宠物对话框、速记框、任务窗口会一起切换。

## 7. 配色（改颜色本身）

整体风格参考 Vault：蓝图配色、悬浮面板、大圆角、柔和阴影。颜色都写在 CSS 变量里，改变量就能换色，不用动别的代码。

**宠物对话框、速记框、任务窗口**：`renderer/theme.css` 顶部

| 变量 | 作用 |
| --- | --- |
| `--b-bg` / `--b-fg` / `--b-sub` | 背景 / 文字 / 次要文字 |
| `--b-border` / `--b-line` / `--b-tint` | 边框 / 分隔线 / 悬停底色 |
| `--b-accent` / `--b-accent-fg` | 强调色 / 强调色上的文字 |
| `--b-chip-bg` / `--b-chip-fg` | 附件标签 |
| `--b-p3` / `--b-p2` / `--b-p1` | 高 / 中 / 低优先级色条 |
| `--b-warn` / `--b-ok` | 逾期红 / 完成按钮 |
| `--b-radius` / `--b-shadow` / `--b-font` | 圆角 / 阴影 / 字体 |
| `--g-bg` / `--g-fg` | 宠物旁圆形按钮 |

**管理窗口**：`renderer/manager.html` 顶部 `<style>` 的前两组变量（`[data-theme="light"]` / `[data-theme="dark"]`）

| 变量 | 作用 |
| --- | --- |
| `--bg` / `--surface` / `--surface-2` / `--surface-3` | 窗口底色 / 面板 / 悬停 / 更深一层 |
| `--text` / `--text-muted` / `--text-faint` | 文字三档 |
| `--accent` / `--accent-strong` / `--accent-soft` | 强调色 / 按下 / 淡底 |
| `--p3` / `--p2` / `--p1` / `--danger` | 优先级色 / 危险操作 |
| `--dot` | 背景点阵颜色 |
| `--r-lg` / `--r` / `--r-sm` | 圆角三档 |

⚠️ 宠物窗口是透明窗口：不要在 `theme.css` 或 `pet.html` 里加 `backdrop-filter` 或无限循环的动画，会让整窗不停重绘，CPU 会明显升高。

## 8. 多套秘书（profile）

可以同时准备好几套秘书，每套有自己的立绘、名字、称呼、台词，点一下就换。

- **在哪换**：管理窗口「我的专属秘书 → 我的秘书们」点卡片；或者托盘菜单 / 宠物右键菜单里的「🎀 切换秘书」。
- **存在哪**：每套秘书就是角色素材文件夹（`assets/pet/` 或 `%APPDATA%\desktop-pet-todo\pet`）下的**一个子文件夹**，大家平级，没有特殊的“默认”：

  ```
  pet/
  ├── README.txt
  ├── Desire/      ← 立绘图片 + persona.json（+ 可选的 break.png 休息壁纸）
  └── 小葵/
  ```

  - 当前用的是哪一套记在设置的 `petProfile` 里（= 文件夹名；找不到就用第一套）。
  - 旧版本的布局（立绘直接放在 `pet/` 里、其他秘书在 `pet/profiles/<名字>/`）会在启动时自动搬成这个样子：散在根目录的立绘和 `persona.json` 搬进以秘书名字命名的文件夹，`profiles/` 里的搬上来一层。只搬位置，不删任何素材。
- **新建**：输入名字，点「＋ 新建（复制当前这套）」。会把正在用的这套的立绘和 `persona.json` 复制一份作为起点，名字改成新名字，然后自动切过去，接着改图、改台词就行。
- **删除**：卡片上的「删除」会把那个文件夹放进**回收站**（还能找回）。至少要留一套；删正在用的那套会先换到另一套。
- 「名字与称呼」「编辑全部台词」「打开角色素材文件夹」都只作用于**正在用的那一套**。
- 也可以直接在资源管理器里往角色素材文件夹里建一个新文件夹、放图片，列表会自动出现。

## 8b. 秘书包

秘书包就是**一个文件夹**：

```
我的秘书包/
├── persona.json      ← 名字、称呼、台词、emoji、好感度等级名（只写要改的项）
├── idle.png          ← 至少要有 idle
├── talk.png
├── happy_1.png
├── happy_2.png
└── …
```

- 导入：托盘菜单或「我的秘书们 → 📦 导入秘书包…」，选这个文件夹。它会被复制成**新的一套秘书**（`pet/<文件夹名>/`）并自动切过去，原来的秘书都还在，不会被覆盖。
- 分享：在「我的秘书们」点卡片上的 📂 打开那一套的文件夹，打成 zip 发给别人，对方解压后导入即可。

## 9. 应用图标

把方形、透明背景的 `icon.png`（建议 512×512，不小于 256×256）放到 `build/icon.png`。换完运行 `npx tauri icon build/icon.png -o src-tauri/icons` 生成各尺寸图标，再 `npm run build` 打包，托盘、窗口、安装包和 exe 都会用它。

## 10. 行为与提醒偏好（设置页）

这些是使用偏好，不属于“秘书人设”，所以没有 ● 自定义 标签，在管理窗口「设置」里改。设置首页是立绘居中、8 个分类围成一圈慢慢转（鼠标移上去就停），点进去是顶部标签栏 + 单栏；「常用」放最常调的几项，同一项在它自己的分类里也有，改哪边都一样：

| 分组 | 设置项（`settings.json` 键名） |
| --- | --- |
| 秘书 | 当前用哪一套 `petProfile`（在「我的秘书们」里切换，空 = 默认） |
| 常用 | 主题、宠物高度、截止前提醒、护眼、喝水、强制休息、速记快捷键（都是下面各分类里的同一项） |
| 快捷键 | 速记窗口 `quickAddKey`、显示 / 收起对话框 `toggleKey`、剪贴板 → 任务 `clipKey` |
| 提醒 | 截止前提醒 `dueLeads`、上课前提醒 `courseLead`、死缠烂打 `nagMinutes`、逾期催促 `overdueNagMinutes`、提醒停留 `reminderSeconds`、系统通知 `nativeNotify`、离开判定 `awayMinutes`、劝睡时间 `bedtime` |
| 健康 | 护眼 `eyeMinutes`、喝水 `waterMinutes`、走动 `moveMinutes`、强制休息 `forceBreak` / 时长 `breakSeconds` |
| 专注与陪伴 | 专注时长 `focusMinutes`、摸鱼名单 `slackList`、打字拍爪 `typingReact`、看软件 `watchApps`、闲聊 `chatterEnabled`、互动 `interactEnabled` |
| 宠物与对话框 | 宠物高度 `petHeight`、主题 `bubbleTheme`、对话框位置 `bubblePos`、宽度 `bubbleWidth`、最大高度 `bubbleHeight`、气泡消失 `bubbleSeconds`、半透明 `dimEnabled`、打气框 `cheerEnabled` / `cheerSeconds`、收音机 `radioEnabled` |
| AI 拆解 | `aiProvider`（off / ollama；在线 API 预留）、`aiModel` |
| 高级 | 省电模式 `lowPower`（重启生效） |

数据文件位置：安装版 `%APPDATA%\desktop-pet-todo\data\settings.json`，源码运行 `data/settings.json`。
