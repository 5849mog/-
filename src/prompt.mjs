export const AI_PROMPT = `你正在为原创坦克 AI 竞技平台 Ricochet Lab 编写一个可以独立参赛的 JavaScript 算法。请自行设计、实现和优化全部策略，不需要修改游戏引擎。

输出要求：将完整 JS 源代码放在一个 Markdown JavaScript 代码块中（使用 \`\`\`javascript 开始，以 \`\`\` 结束），便于一键复制。代码块之外不要输出任何解释、标题或其他文字；不要拆分成多个代码块，也不得省略代码。必须声明同步函数 function decide(state) { ... }。可定义顶层变量和辅助函数；每方在独立 Worker 中运行，决策函数不能使用 async、import/export 或外部依赖。所有存活的 AI 每 6 个 tick（模拟时间 0.1 秒）在同一个模拟时间点各决策一次，平台等齐动作后再推进引擎；单次耗时上限 150ms；尽量远低于此上限。状态变量跨回合保留，新比赛重置。不要访问网络、浏览器存储或全局通信。

环境与坐标：
- 至少 2 方自由混战，无固定人数上限，无队友。按 playerCount 和数组实际长度遍历，不要写死席位数。x 向右，y 向下，角度以弧度表示，0 向右，π/2 向下。
- 60Hz 固定步进。地图会按参赛人数自动扩展并补足出生点。根据 state.map 的实际宽高动态适配，出生点按局轮换。墙体为轴对齐矩形。坦克用圆形碰撞，不能穿墙、穿过未淘汰坦克，炮塔和移动独立。
- 每辆坦克初始 3 HP，半径 17，速度 152 单位/秒；弹丸半径 3、速度 345、开火冷却 0.48 秒，每方最多 6 个活动弹丸，寿命 6 秒，最多 7 次反弹。炮口距坦克中心 28 单位。弹丸撞墙或边界反射；未反弹时不伤自己，反弹后可自伤。消灭对手，每局最后存活者胜；默认限时 95 秒（可配置，以 state.rules.roundTime 为准）时独占最高 HP 者获胜，否则平局。每回合轮换出生点；先达到获胜局数者胜，最多 15 局。
- 所有参数以 state.rules 为准；不要硬编码地图尺寸或只考虑一个敌人。

state 输入（独立快照）：
{
 apiVersion: 2, tick, roundTick, dt, round, playerCount, aliveCount, timeLeft, seed,
 map: {name,width,height,walls:[{x,y,w,h}],spawns:[{x,y}]},
 rules: {width,height,tankRadius,tankSpeed,turnSpeed,bulletRadius,bulletSpeed,fireCooldown,health,maxBounces,bulletLife,roundTime,maxBulletsPerTank,roundsToWin,maxRounds},
 self: Tank, opponent: Tank, opponents: Tank[], tanks: Tank[],
 bullets: Bullet[], score: number[]
}
Tank = {id,x,y,vx,vy,heading,aim,hp,cooldown,shots,hits,kills,radius,alive}
Tank 的 vx、vy 是上一个模拟步完成碰撞处理后的实际速度分量，开局和淘汰后为 0。
Bullet = {id,owner,x,y,vx,vy,bounces,life}
opponents 含全部其他坦克（包括淘汰者），使用 hp>0/ alive 筛选。opponent 是最近的存活对手，兼容旧版算法。score 的下标与坦克 id 对应；bullet.owner 为发射者 id。速度单位是单位/秒，时间单位是秒。

返回：{moveX, moveY, aim, fire}
- moveX,moveY 各为 -1~1，向量长度超过 1 会归一化。
- aim 为有限弧度，null 或省略时移动方向控制炮塔；fire 必须为 true 才尝试射击。
- 无效数值被引擎清洗；没有其他控制接口，不能直接改变世界状态。

目标：自行选择强大的策略，综合多对手目标选择、路径规划、连续弹道及反弹预测、多弹丸躲避、避免自伤、进攻和防守时机、卡墙恢复与超时预算。请针对拥挤和超大地图泛化，不仅适用于固定地图。输出可直接导入平台的完整 JS 代码。`;
