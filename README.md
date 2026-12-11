# Ricochet Lab · 坦克算法竞技场

一个原创、可扩展的 2D 坦克竞技场。核心以纯 JavaScript 实现，游戏逻辑与 Canvas 渲染、控制器完全分离。无第三方运行时依赖，可静态部署到 GitHub Pages。

## 启动

```sh
npm test
npm run serve
# 打开 http://localhost:8080
```

不要直接双击 HTML：ES Module 和 Worker 需要 HTTP(S) 环境。

- 人机对战：蓝方玩家，橙方为内置或者自定义算法。
- 机机对战：双方独立选择内置算法或自定义脚本。
- 桌面：WASD / 方向键移动，鼠标瞄准，空格或鼠标左键射击。
- 触屏：左摇杆移动，右摇杆瞄准并持续射击，中间开火按钮可以保持原炮塔角度射击。
- 配置地图种子、胜局目标，支持 0.5× / 1× / 2× / 4× 比赛速度及暂停。
- 自定义：编辑/导入 JS，点击“使用此算法”，启动新对局。双方源代码独立。
- 内置算法：Pursuit（路径追踪）、Bank（反弹射击搜索）、Guard（距离控制与反弹射击）。

## 规则

- 960×600 逻辑坐标，固定 60 Hz 更新；每辆坦克 3 HP，独立炮塔。
- 圆形坦克碰撞体、矩形障碍、连续射线弹道检测。
- 子弹在障碍和边界自动反弹，反弹后可能误伤发射者，最多 7 次反弹。
- 开火冷却 0.48 s，单方最多 6 颗活动弹丸，弹丸寿命 6 s。
- 95 秒回合限时，HP 较高者胜；同时阵亡或者相同 HP 的限时局为平局。每回合交换出生位置；先达到目标胜局数的选手获胜。最多 15 局，届时按胜局数判定，积分相同则整场平局。
- 地图由种子派生；同一初始种子、相同输入序列、相同引擎版本可复现纯引擎结果。

## 自定义算法 API v1

脚本需声明同步函数 `decide(state)`，不使用 import/export，可在脚本顶层声明变量与辅助函数。每方独立 Worker，单局切换不会清除自定义脚本内变量；新比赛创建新 Worker。每 6 tick（模拟时间 100ms）请求一次决策。如果上一次请求仍未结束，不会堆积请求。异步结果由后续模拟 tick 使用，因此浏览器 Worker 调度可能造成实际对决时序不同；严格复现实验请直接使用纯引擎。

```js
function decide(state) {
  const { self, opponent } = state;
  const dx = opponent.x - self.x;
  const dy = opponent.y - self.y;
  const angle = Math.atan2(dy, dx);
  return {
    moveX: Math.cos(angle),
    moveY: Math.sin(angle),
    aim: angle,
    fire: true
  };
}
```

### 输入快照

所有坐标均以像素逻辑单位表示，x 向右、y 向下；角度单位弧度，0 向右，π/2 向下。速度以单位/秒表示，时间单位秒。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| apiVersion | number | 当前为 1 |
| tick / roundTick | number | 比赛总步数 / 本回合步数 |
| dt | number | 1/60 秒 |
| round / timeLeft | number | 当前回合 / 剩余秒数 |
| seed | number | 本回合地图种子 |
| map | object | width, height, walls: {x,y,w,h}[] |
| rules | object | 坦克半径、速度、弹速、冷却、HP 等参数 |
| self / opponent | Tank | 自己和对手 |
| tanks | Tank[] | 两辆坦克，按 id 排列 |
| bullets | Bullet[] | 活动弹丸 |
| score | number[] | 蓝方、橙方胜局数 |

`Tank = {id,x,y,heading,aim,hp,cooldown,shots,hits,radius}`

`Bullet = {id,owner,x,y,vx,vy,bounces,life}`

输入为独立快照，修改不会修改物理引擎世界。

### 输出指令

| 字段 | 规则 |
|---|---|
| moveX / moveY | 各为 -1～1；引擎将总长度限制为 1 |
| aim | 有限弧度数值；null 或省略时移动方向控制炮塔 |
| fire | true 时尝试开火，仍受冷却及弹丸数量限制 |

非法数值会归零；非布尔 true 不会开火。Worker 初始化限时 1200ms，单次决策限时 150ms，抛错或超时立即终止对应 Worker，控制器停止行动。

**安全边界：** Worker 防止普通算法阻塞页面线程，不是恶意代码安全沙箱；自定义程序仍有 Web Worker 的浏览器权限。只加载可信任的源代码。没有服务器端执行、排名服务器或在线联机服务。

## 纯引擎接入

```js
import { Arena, DT } from './src/engine.mjs';
import { getAction } from './src/bots.mjs';

const arena = new Arena({ seed: 123, rules: { roundsToWin: 3 } });

while (arena.status === 'running') {
  const actions = [getAction('pursuit', arena.snapshot(0)),
                   getAction('bank', arena.snapshot(1))];
  const events = arena.step(actions); // 固定 1/60 秒
  // events: shot / hit / bounce / roundOver / matchOver
}
console.log(arena.score, arena.status);
if (arena.status === 'roundOver') arena.nextRound();
```

`traceShot(map,x,y,angle,options)` 返回预测弹道线段；`lineClear(map,x,y,tx,ty,radius)` 判断路径能否穿透障碍；`createMap(seed)` 生成地图。引擎不引用 DOM，支持 Node.js 测试、离线批量评测与其他渲染器。

## 文件结构

- `src/engine.mjs` — 世界状态、规则、几何碰撞、弹道反射、计分、API 快照
- `src/bots.mjs` — 内置策略、简易路径规划、弹道搜索
- `src/bot-worker.js` — 自定义 JS 算法执行线程
- `src/controller.mjs` — 调度、超时、指令清洗
- `src/app.mjs` — 页面输入、控制、固定步进循环、渲染
- `index.html` / `styles.css` — 响应式工作台
- `tests/` — Node.js 自动化测试

版本 0.1.0 — 基础竞技场与算法接口；后续可扩展赛事批处理、地图编辑、回放和多种道具。

### 整场离线算法评测

可使用 `simulateMatch` 直接进行无界面、同步、可复现的机机比赛，无需等待真实时间：

```js
import { simulateMatch } from './src/simulate.mjs';
import { bots } from './src/bots.mjs';
const result = simulateMatch(bots.bank, bots.guard, { seed: 5849 });
console.log(result); // winner, score, ticks, rounds
```

也可把任意自己的同步 `decide(state)` 函数作为两个参数传入。此接口不使用 Worker，务必只调用可信的、能够及时返回的函数。结果包含各回合 HP、命中、射击、种子和步数，可用作排行榜/赛事系统的后续基础。
