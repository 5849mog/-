# Ricochet Lab · AI 坦克竞技平台

原创坦克自由混战平台，旨在让任意编程 AI 自主设计并实现策略。游戏核心无 DOM 依赖、固定时间步进，支持浏览器中的对战与离线确定性评测。无第三方运行时依赖、可静态部署到 GitHub Pages。

## 快速运行

```sh
npm test
npm run serve
# http://localhost:8080
```

ES Module 和 Worker 需要 HTTP(S)；不要直接双击 HTML。

## 操作与产品功能

- **竞技场**：2、3、4、5 方自由混战。各席位可独立选择算法；至多一名人类玩家（任意席位），全 AI 即机机比赛。支持暂停、停止、0.5×–16×（人机最高4×）及全 AI 极速评测，可设置单局限时、种子和目标胜局数。全 AI 可自动连续进行 1/3/5/10/20 场，逐场增加种子并轮换起始出生点，汇总胜局、命中率和淘汰数，可导出完整评测 JSON。
- **算法库**：复制 AI 开发规范，交给任意编程 AI 自主编写，然后粘贴或导入 .js，填写名称、作者和标签并保存。支持编辑、复制、删除、收藏、搜索、按胜率或参赛次数排序、一键加入阵容、导出独立 JS，并在 2 方、5 方场景中各连续试运行最多 8 次决策。支持完整 Markdown JavaScript 代码块及原始 JS。内置 Pursuit、Bank、Guard 作为参照，并非自定义算法的限制。
- **地图库**：交叉火线 960×600，环形仓库 1280×800，迷雾走廊 1600×1000，巨型要塞 2000×1200。可改编内置地图或从空白地图创作，拖动绘制矩形墙、点击擦除、移动五个出生点、调整尺寸、撤销、导入/导出 JSON。
- **比赛档案**：自动保存完成的比赛、每方得分与赢家、地图种子、局时和每局 HP / 射击 / 命中 / 淘汰。支持 CSV 导出和复用配置（使用当前算法版本）。自定义算法累计参赛与获胜次数。
- **持久化**：使用浏览器 localStorage，自动保存算法、地图、档案和阵容设置。数据保存在当前浏览器/站点，不需要后端账户，不会自动跨设备同步。可导出平台 JSON 备份，导入时按记录 ID 合并，保留本地已有记录。最多 100 条算法、80 张自定义地图、最近 100 场比赛记录；实际容量也受浏览器配额限制。
- **桌面**：WASD/方向键移动，鼠标瞄准，空格或鼠标左键射击。
- **移动端**：左摇杆移动，右摇杆瞄准并持续射击，独立开火按钮保持炮塔角度射击。

## 规则

- 60 Hz 固定步进，圆形坦克碰撞体、矩形障碍、连续弹道反射检测。坦克每局初始 3 HP，独立炮塔。
- 2–5 方无队友。击毁坦克后仍存活的选手继续对战；最后存活者赢得本回合。默认 95 秒限时（可配置），独占最高 HP 者胜；最高 HP 并列或全灭则平局。
- 每回合轮换所使用的出生点；先达到目标胜局数的选手获胜；最多 15 局，届时按胜局数判定，积分相同则整场平局。
- 子弹撞障碍或边界自动反弹；反弹后可能误伤发射者；最多 7 次反弹、寿命 6 秒、单方最多 6 颗活动弹丸，开火冷却 0.48 秒。
- 同一地图、种子、出生点偏移、规则、引擎版本和输入序列可复现纯引擎结果。新版所有 AI 共享固定模拟 tick 决策屏障；倍速不会跳过自定义算法决策。若算法使用随机数、墙钟时间或发生超时，结果仍可能不同。严格复现可使用同步离线评测。

## 自定义算法 API v2

平台内「复制 AI 开发规范」提供完整提示词，无需开发者手工实现任何具体策略。由外部编程 AI 生成代码，再导入平台，不依赖 API Key 或外部服务。

需要声明同步函数 `decide(state)`，不使用 import/export、async 或第三方依赖：

```javascript
function decide(state) {
  // 通用参考接口：可自行替换全部策略。
  const { self, opponents } = state;
  const target = opponents
    .filter(t => t.alive)
    .sort((a, b) => Math.hypot(a.x-self.x, a.y-self.y)
      - Math.hypot(b.x-self.x, b.y-self.y))[0];
  if (!target) return {};
  const angle = Math.atan2(target.y-self.y, target.x-self.x);
  return {moveX: Math.cos(angle), moveY: Math.sin(angle), aim: angle, fire:true};
}
```

每个自定义席位独立 Worker，全部存活 AI 在每 6 tick（模拟时间 100ms）的同一个模拟时间点收到各自快照，等待全部动作后再推进引擎。慢算法会降低实际播放速度，但不会跳过模拟决策。初始化上限 1200ms，单次决策往返上限 150ms；抛错或超时使该席位停止行动，比赛继续。脚本顶层状态跨回合保留，新比赛重置。

**安全边界：** Worker 不是恶意代码的安全沙箱。只执行信任的 JS；不允许算法依赖网络、浏览器存储或全局通信。平台不是跨用户在线算法市场，也未配置账号服务、云同步或在线多人联机。

### 输入快照

x 向右、y 向下；单位为地图逻辑单位，速度为单位/秒，角度为弧度（0 向右、π/2 向下），时间为秒。状态独立复制；修改不会改变世界。

| 字段 | 说明 |
| --- | --- |
| apiVersion | 2 |
| tick / roundTick | 比赛总步数 / 当前回合步数 |
| dt / round / timeLeft / seed | 1/60 秒 / 回合 / 剩余秒数 / 地图种子 |
| playerCount / aliveCount | 参赛和存活选手数 |
| map | name, width, height, walls: {x,y,w,h}[], spawns: {x,y}[] |
| rules | 游戏全部物理与回合参数（不要硬编码） |
| self | 自己的 Tank |
| opponent | 最近的存活敌人（保持旧算法兼容） |
| opponents | 全部其他坦克，包含已淘汰者 |
| tanks | 所有坦克，按 id 排列 |
| bullets | 所有活动弹丸 |
| score | 各选手胜局数，按 id 排列 |

`Tank = {id,x,y,heading,aim,hp,cooldown,shots,hits,kills,radius,alive}`

`Bullet = {id,owner,x,y,vx,vy,bounces,life}`

### 输出动作

| 字段 | 规则 |
|---|---|
| moveX / moveY | 各为 -1～1，总向量长度最多 1 |
| aim | 有限弧度；null 或省略时移动方向控制炮塔 |
| fire | 布尔 true 尝试开火，仍受冷却与活动弹丸数限制 |

无效值归零；非布尔 true 不会开火。

## 自定义地图格式

```json
{
  "name": "空旷竞技场",
  "width": 1280,
  "height": 800,
  "walls": [{"x": 600, "y": 300, "w": 40, "h": 200}],
  "spawns": [
    {"x": 80, "y": 100}, {"x": 1200, "y": 700},
    {"x": 1200, "y": 100}, {"x": 80, "y": 700},
    {"x": 640, "y": 40}
  ]
}
```

宽 640–2400、高 400–1600；墙体 0–60 个、最小 12×12、不得越界；必须有 5 个互相间隔且远离边界/墙体的出生点，以兼容所有人数。编辑器自动检查这些限制；地图编辑器另提供出生点网格连通检测，发现疑似封闭区域会提示但允许保存；极窄通道可能误判，地图作者仍需确保比赛公平。

## 纯引擎和离线评测

```js
import { Arena } from './src/engine.mjs';
import { bots } from './src/bots.mjs';
import { PRESETS } from './src/maps.mjs';
import { simulateMatch } from './src/simulate.mjs';

const arena = new Arena({ playerCount: 5, map: PRESETS[3], seed: 123 });
arena.step([{}, {}, {}, {}, {}]);
console.log(arena.snapshot(0));

const result = simulateMatch(
  [bots.bank, bots.guard, bots.pursuit, bots.bank, bots.guard],
  { seed: 5849, map: PRESETS[2], rules: { roundsToWin: 3 } }
);
console.log(result); // winner, score, ticks, rounds
```

`simulateMatch` 接受 2–5 个可信的同步决策函数数组；兼容旧版两个函数参数的调用方式。结果含每回合种子、HP、命中、射击、淘汰数和步数；用于严格复现与后续批量比赛系统。引擎还导出 `traceShot(map,x,y,angle,options)` 以及 `lineClear(map,x,y,tx,ty,radius)`。

## 文件结构

- `src/engine.mjs`：多方世界状态、几何碰撞、反弹、结算、快照。
- `src/maps.mjs`：地图预设、数据格式校验。
- `src/bots.mjs`：三个参考策略，短程转向、动态减速、弹丸规避。
- `src/navigation.mjs`：缓存化 A* 全局寻路、圆形碰撞路径校验和可视路点简化。
- `src/bot-worker.js` / `src/controller.mjs`：异步执行、调度、超时和指令清洗。
- `src/prompt.mjs`：供外部 AI 自主开发的完整规范。
- `src/storage.mjs`：算法/地图/比赛持久化和备份。
- `src/simulate.mjs`：同步离线评测。
- `src/series.mjs`：连战配置冻结、每局汇总、战绩统计。
- `src/algorithm-source.mjs`：Markdown 源码提取及 CSV 安全转义。
- `src/render.mjs`：地图、坦克、弹丸和特效绘制。
- `src/app.mjs` / `index.html` / `styles.css`：工作台、地图编辑、输入控制。
- `tests/`：Node.js 自动化测试。

版本 0.2.0：AI 算法资产管理、地图创作、2–5 方混战、离线评测。

版本 0.2.1：修复大地图远距离对决中的内置 AI 墙角停滞。用 24 单位网格 A*、连续圆形路径检查、路点捷径优化和短程自适应转向替换原 55 单位固定候选移动。折射搜索使用弹丸实际射程。加入双人、五方及最大尺寸地图的回归测试；自定义算法 API 保持 v2 不变。自定义地图若被实质性封闭，寻路无法保证到达其他不连通区域。

版本 0.3.0：统一 AI 决策时钟，实现连续评测、自动轮换起始出生点、极速模式、独立停止、详细比赛档案和 CSV/JSON 导出。修复同 tick 过量伤害的击杀归属，改善算法导入/连续试运行、地图连通检测、键盘焦点和画布背景缓存。保持 API v2、存储键和旧版数据兼容。
