export const AI_PROMPT = `你正在为原创坦克 AI 竞技平台 Ricochet Lab 编写一个可以独立参赛的 JavaScript 算法。请自行设计、实现和优化全部策略，不需要修改游戏引擎。

输出要求：将完整 JS 源代码放在一个 Markdown JavaScript 代码块中（使用 \`\`\`javascript 开始，以 \`\`\` 结束），便于一键复制。代码块之外不要输出任何解释、标题或其他文字；不要拆分成多个代码块，也不得省略代码。必须声明同步函数 function decide(state) { ... }。可定义顶层变量和辅助函数；每方在独立 Worker 中运行，决策函数不能使用 async、import/export 或外部依赖。所有存活的 AI 每 6 个 tick（模拟时间 0.1 秒）在同一个模拟时间点各决策一次，平台等齐动作后再推进引擎；单次耗时上限 150ms；尽量远低于此上限。状态变量跨回合保留，新比赛重置。不要访问网络、浏览器存储或全局通信。

环境与坐标：
- 经典模式至少 2 方自由混战，无固定人数上限，无队友。新模式可分队或单人生存。按 playerCount 和数组实际长度遍历，不要写死席位数。x 向右，y 向下，角度以弧度表示，0 向右，π/2 向下。
- 60Hz 固定步进。地图会按参赛人数自动扩展并补足出生点。根据 state.map 的实际宽高动态适配，出生点按局轮换。墙体为轴对齐矩形。坦克用圆形碰撞，不能穿墙、穿过未淘汰坦克，炮塔和移动独立。
- 每辆坦克初始 3 HP，半径 17，速度 152 单位/秒；弹丸半径 3、速度 345、开火冷却 0.48 秒，每方最多 6 个活动弹丸，寿命 6 秒，最多 7 次反弹。炮口距坦克中心 28 单位。弹丸撞墙或边界反射；未反弹时不伤自己，反弹后可自伤。经典模式消灭对手，每局最后存活者胜；默认限时 95 秒（可配置，以 state.rules.roundTime 为准）时独占最高 HP 者获胜，否则平局。每回合轮换出生点；先达到获胜局数者胜，最多 15 局。
- state.rules.roundTime 为 0 表示不限时，常规阶段 state.timeLeft 为 Infinity。计分模式仍需达标，达标并列时照常加时。动态缩圈按默认 95 秒节奏缩至末圈后保持，极限生存持续到全员出局。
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
经典模式 opponents 含全部其他坦克（包括淘汰者），使用 hp>0/ alive 筛选。opponent 是最近的存活对手，兼容旧版算法。score 的下标与坦克 id 对应；bullet.owner 为发射者 id。速度单位是单位/秒，时间单位是秒。

竞技模式扩展（apiVersion 仍为 2）：
- state.mode 默认 classic。其他玩法另有 state.allies（队友）、state.objective（下文记作 o）。Tank 增加 team、shield（保护剩余 tick，开火解除）、respawn（复活 roundTick，0 表示无）、cargo。队友免伤，opponents 排除队友和候补。暂无对手时 opponent 可能是已出局者或 id=-1、hp=0 的占位，仍需执行目标。按 id 查找 tanks，不要假定下标。
- o.config 包含 mode 以及适用的 target（目标分）、delay（复活秒数）、capacity（容量）、density（资源密度倍数，默认 1）、points（据点数）、radio。o.scores=[{team,score}] 是本局成绩，state.score 仍为各席胜局数。计分模式达标或到时最高分并列，从该帧起加时 10 秒，领先第二名至少 1 分提前胜出，加时到点按精确分判定，仍并列则本局平。o.overtime 正常为 0，加时为 10，实际剩余秒数看 state.timeLeft。日常对抗平局不加胜局，最多 15 局，届时比较胜局数。生存挑战与标准评测每场只打一局。位置均为地图坐标 x,y，下述时刻均为 roundTick。
- control / domination 独占据点 120 tick 后每点每秒得 1 分，争夺或敌方占领中停分。o.zones=[{x,y,radius,owner,claim,progress,contested,holders}]，owner/claim 为队号或 null，progress 为 tick。
- crown 靠近 o.crown={x,y,holder,idle} 拾取，holder 为席号或 null，持有每秒得 1 分，出局掉落。resource 开局数量随人数与密度变化，每 120 / o.config.density 个 tick 尝试补充一处。靠近 o.resources=[{x,y,value}] 收集，到 o.bases=[{x,y,team}] 己方基地 43 单位内交付，出局掉落。两者拾取半径 29。respawn 每淘汰一个对手得 1 分。
- zone 的 o.ring={x,y,radius,next:{x,y,radius},phase,shrinking}，圈外累计 120 tick 扣 1 HP，最后存活或限时生命最高胜。team 最后存活队或超时总 HP 最高队胜。relay 每队一人依次出场，超时含候补生命。o.lineups=[{team,active,waiting}] 仅公开当前席号与候补数，不提供候补算法或出场表。
- survival 单人或合作，无对手，o.wave 为波次，o.dangers=[{x,y,radius,at}] 在 at 时圆内扣 1 HP，同帧只扣一次。设有限时时，到时至少一人存活即通关。
- 开启 radio 时可在动作加 message 字符串，每次决策最多 32 个 UTF-16 单元，下一决策仅队友从 o.messages=[{from,text}] 收到。不提供其他算法源码、私有变量或动作。

返回：{moveX, moveY, aim, fire}
- moveX,moveY 各为 -1~1，向量长度超过 1 会归一化。
- aim 为有限弧度，null 或省略时移动方向控制炮塔；fire 必须为 true 才尝试射击。
- 无效数值被引擎清洗；没有其他控制接口，不能直接改变世界状态。

目标：自行选择强大的策略，综合多对手目标选择、路径规划、连续弹道及反弹预测、多弹丸躲避、避免自伤、进攻和防守时机、卡墙恢复与超时预算。请针对拥挤和超大地图泛化，不仅适用于固定地图。输出可直接导入平台的完整 JS 代码。`;
