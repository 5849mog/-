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

export const PRO_PROMPT=AI_PROMPT+`

高级脚本扩展（Pro 1，兼容 API v2）
请将代码块内的第一行写为 // @ricochet-pro，下一行起编写完整的同步 decide(state) 和辅助函数。仍只输出一个 Markdown JavaScript 代码块。普通脚本可直接省略标记。若 state.pro 不存在，使用原始快照独立决策。扩展只增加输入，动作格式不变。
- const p = state.pro。p.version 为 1，p.decisionTicks 为 6。p.ammo 是剩余在场弹丸名额，p.ready 表示下一步冷却与名额允许开火，未判断炮口遮挡。
- p.rivals 按距离列出最近 12 个仍存活的对手。每项有 id、distance、bearing（弧度）、closing（接近速度，正值表示靠近）、visible（弹丸半径直线无墙）、direct（坦克半径直线无墙）、lead（匀速 0.3 秒后的 x,y）。请结合对手冷却、掩体、队友和比赛目标判断威胁。
- p.projectiles 给出最近 24 发弹的 id、path、closest。path 最多推演 0.8 秒和 2 次反弹，每段含 x1,y1,x2,y2,start,end（相对当前的秒数）。closest 为自身保持当前速度时最近的 {at,clearance}，负间距代表可能碰撞。自身首段免伤会跳过，若无有效段为 null。预测不判断其他坦克截弹、队友免伤或护盾，按 owner、team、shield 再过滤。高密弹幕要检查未列出的 state.bullets。
- p.exits 是 16 个方向 {x,y,free}，x,y 为单位向量，free 是按 0.1 秒步长、最多 0.4 秒的直线路程采样，只检查可见墙体和边界。p.nav 为当前挑战目标或最近对手的 {x,y,next}，next 是绕墙寻路建议点 {x,y}，没有目标时 nav 为 null。
- 建议按剩余弹道时间评估候选移动的最近间距，模拟首个决策周期的轴向碰撞，比较风险、目标进度与逃生空间。保留短期记忆，检测卡墙、开局和 round 变化，避免在对称选项间抖动。所有推演都可能因之后的转向或未观测环境而失效。

独立关卡使用 state.mode === "challenge"，每场仅一局。仅移动生效，其他选手不可攻击。const c = state.challenge，c.course 是关卡名，c.level 为 0–2，c.config 给出本关规则。c.goal 为当前目标 {x,y} 或 null，c.goals 为目标列表，c.radius 为触发半径，c.progress 为通过数量或就位状态，c.ghosts 为 true 时选手可互相穿过。
- dodge 极限闪避按存活时间排名。escape 突围要在火力中抵达出口。c.turrets 为固定炮台 {id,x,y,aim,fireAt,shots}，发射前 18 tick 锁定方向，fireAt 是 roundTick，弹丸 owner 为 -1。闪避关每 10 秒增加压力，20/40 秒起分别发射三联和五联，夹角 0.17 弧度。结合当前弹道、预警与出口空间躲避。
- maze 穿越迷宫，route、unknown 顺序通过检查点，chase 截获带 vx,vy 的移动目标。fog 的 state.seed 为 null、出生点隐藏，墙与选手按 c.config.sight 半径过滤，只能根据观测建立记忆。sync 需要所有选手同时站在各自目标内，c.hold 连续达到 c.config.holdTicks 才能完成。
请同时适配竞技模式与挑战，在没有对手、没有目标或弹幕密集时仍能正常决策。`;
