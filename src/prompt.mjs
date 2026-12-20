// The Pro button copies this same contract plus the detailed reference below.
export const AI_PROMPT = `请为原创坦克竞技平台 Ricochet Lab 编写一个能独立参赛的 JavaScript 算法。自行设计、实现和优化策略，以当前模式的胜利条件为目标，兼顾生存、走位、弹道、时间和队友。兼容多人、动态地图、无存活对手和独立挑战。

【交付】
只输出一个 Markdown JavaScript 代码块，以 \`\`\`javascript 开始、\`\`\` 结束。块内放完整源码，块外不要输出文字。必须声明同步函数 function decide(state) { ... }。可用顶层变量和辅助函数。平台在每席独立的 Worker 中按严格模式执行。禁用 async、import/export、外部依赖、网络、存储和自行跨线程通信。

【决策与动作】
每秒 60 tick，dt=1/60 秒。小局 roundTick 从 0 开始，每 6 tick 同时向全部存活 AI 请求一次决策，等齐再推进。返回一个对象，例如 {moveX:0.6, moveY:-0.8, aim:0, fire:true}。动作保持至下次决策或小局结束，fire:true 在周期内每 tick 都尝试，未成功不排队。
1. moveX、moveY 是世界坐标速度比例，无惯性。非有限数按 0，各自截到 [-1,1] 后长度超过 1 再归一化。每 tick 尝试位移 move × tankSpeed × dt，先 X 后 Y，碰墙、边界或其他活坦克则该轴不走，可沿另一轴滑动，不推挤、不反弹。
2. +x 向右、+y 向下，角度为绝对弧度，0 向右、π/2 向下。移动输入长度 >0.03 时车身 heading 以 turnSpeed（默认 8 rad/s）向输入方向转动，不限制平移。有限 aim 立即设置炮塔角度。aim 为 null、省略或无效时，移动输入超过阈值就跟随更新后的 heading，否则保留炮塔原角度。
3. 全员先减冷却、移动、瞄准，再发射。只有布尔 true 才开火。冷却未到不处理。冷却已到先立即解除护盾，再查本人在场弹数和中心至炮口的墙或边界遮挡。满弹或被挡不发射，不重置冷却、不占名额。炮口距中心 tankRadius+bulletRadius+8。坦克不阻挡生成，炮口落在有效目标碰撞范围内可当 tick 命中。
4. 弹丸按线段连续检测墙、边界及移动后的坦克。命中有效目标即消失，扣 1 HP。穿过队友、开盾者和先前已出局者。未反弹时不伤自己，反弹后可自伤。shield 是持续免弹伤的剩余 tick。伤害同 tick 汇总，允许互杀。射手出局不清除在飞弹，小局结束后停止结算。
5. 仅 o.config.radio 开启时可附 message 字符串，截取前 32 个 UTF-16 单元，非空消息供下一决策的队友从 o.messages=[{from,text}] 读取。

【输入 state，简称 s，API v2 独立快照】
- s.apiVersion=2。s.reset 只在该席本场首次 decide 为 true，含中途接棒。每场新建 Worker，顶层变量跨小局保留。兼容旧平台可用顶层首次调用标志。s.tick 为全场累计步数，s.round 从 1 开始，比较 round 变化识别新小局。平局也换局，加时、复活不换局。s.seed 为本小局种子，迷雾关为 null。
- s.dt、s.timeLeft 单位秒。令 T=s.rules.roundTime，T>0 时，timeLeft=max(0,T-s.roundTick/60)，经典默认 95 秒。仅 T=0 的常规阶段为 Infinity，表示不限时。进入加时后，timeLeft 改为本次加时剩余秒数，包括不限时局。用 Number.isFinite 判断。
- s.map={name,width,height,walls:[{x,y,w,h}],spawns:[{x,y}]}。原点左上，墙的 x,y 为左上角。坦克圆心必须在 [radius,width-radius] × [radius,height-radius] 内。出生点列表不随席号轮转，实际位置看 self。
- s.rules 包含 width,height,roundTime,roundsToWin,maxRounds 和以下参数（列出默认值，始终按实值计算）tankRadius=17,tankSpeed=152,turnSpeed=8,health=3,bulletRadius=3,bulletSpeed=345,fireCooldown=0.48,bulletLife=6,maxBounces=7,maxBulletsPerTank=6。
- s.playerCount 是席位总数，s.aliveCount 是存活数（迷雾下为可见存活数）。s.self 为本人。s.tanks 含本人，s.opponents 排除自己与队友，均按席号顺序，可含死者。s.opponent 优先选最近活对手，无活对手时可为死者或 id=-1 占位。筛选 hp>0，按 id 查找，不依赖数组下标。
- Tank={id,x,y,vx,vy,heading,aim,hp,cooldown,shots,hits,kills,radius,alive}。位置为圆心，vx,vy 为上一 tick 碰撞处理后的实际速度（单位/秒），cooldown 为剩余秒数。除 classic 和 challenge，另有 s.allies（不含本人）、s.objective（记作 o），可见坦克公开 team,shield,respawn（预计复活 roundTick，0 表示无）,cargo（整数载量）。接力候补不在这些坦克数组内。
- s.bullets=[{id,owner,x,y,vx,vy,bounces,life}]。life 是剩余秒数，bounces 是已反弹次数。默认第 7 次反弹后仍飞行，第 8 次撞墙消失。owner 是发射席号，挑战中 -1 是中立炮台，可伤所有人。

【模式与胜负，按 s.mode 分支】
s.score[id] 为该席已赢小局数，胜队全员各加 1（含候补）。平局不加胜局但消耗一局。达到 roundsToWin 或打完 maxRounds（通常 15）结算，胜局最多的一方胜，并列则整场平。极限生存、标准评测和独立挑战只打一局。
- classic 最后存活者胜，team 最后存活队胜，relay 每队按席号依次接棒。到时比较个人或本队剩余总 HP，最高并列或同时全灭为平。relay 的 o.lineups=[{team,active,waiting}]，active 为当前席号或 null，候补总 HP=waiting×s.rules.health，另加场上队员当前 HP。
- zone 动态缩圈，按个人存活和 HP 判胜。o.ring={x,y,radius,next:{x,y,radius},phase,shrinking}。圆心在圈外累计每 120 tick 扣 1 HP，进圈或换圈不清零，护盾不挡。令 u=min(4,roundTick/((T||95)×60)×4.4)，i=min(3,floor(u))，phase=i+1。各阶段前 45% 静止，随后以 f=max(0,(u-i-0.45)/0.55) 将该阶段起始中心和半径线性插值到 next，u=4 后保持末圈。
- 计分模式看 o.config（mode,target,delay 及适用的 points,capacity,density,radio），o.scores=[{team,score}] 为本局各方精确分数。首次最高分达到 target 或常规时间到，若独自领先立即胜，哪怕只差 1/60 分。最高分并列才开始一次 10 秒加时。加时继续得分，领先至少 1 整分提前胜。最后一 tick 得分后比较精确分，仍并列本局平。o.overtime 常规为 0，加时固定为 10，倒计时读 s.timeLeft。计分模式出局后 delay 秒尝试复活，复活和接棒有 60 tick 护盾。
- control / domination 的 o.zones=[{x,y,radius,owner,claim,progress,contested,holders}]。单队占领累计 120 tick 后每点每秒 1 分，多队争夺或敌方正在占领时停分。respawn 每淘汰一名敌人得 1 分。
- crown 的 o.crown={x,y,holder,idle}，持有者席号 holder 可为 null，每持有一秒得 1 分。resource 的 o.resources=[{x,y,value}] 可收集至 capacity，进入 o.bases=[{x,y,team}] 己方基地 43 单位内全部交付得分。两种拾取半径均为 29，要求无遮挡，出局原地掉落。
- survival 单人或全员合作，无对手。o.wave 是波次，o.dangers=[{x,y,radius,at}] 在 roundTick=at 时对圈内圆心扣 1 HP，同 tick 重叠只扣一次。限时到仍有人活着即通关，不限时持续至全灭，没有定时通关。
- challenge 仅移动有效。s.challenge 记作 c，含 course,level,config,goal,goals,radius,progress,ghosts,turrets,hold。ghosts 为 true 可穿过其他选手。dodge 躲固定炮台，按存活时间排名，无目标。escape 穿越炮火到出口，maze 走迷宫，route、unknown 按顺序经过检查点，chase 追移动目标，fog 在有限视野内走到已知终点。以上竞速关靠近 c.goal 至距离 ≤ c.radius 算到达，progress 为已通过数量。sync 各自站上 c.goals[s.self.id]，progress 为本人是否就位的 0/1，全员连续就位 c.config.holdTicks 才通关。

【运行限制】
竞技场普通模式至少 2 席，survival 至少 1 席，无固定人数上限，地图随人数扩展。基础地图最大 2400×1600，墙最多 60，扩展后尺寸以 s.map 为准。普通在飞弹最多 playerCount×maxBulletsPerTank。挑战 1–16 席，另有独立炮台弹。按实际数组长度遍历，限制搜索深度与候选数。
初始化上限 1200ms。决策超时计时为发送给 Worker 后约 150ms 的实际经过时间，包含调度等待，多 AI 会争用 CPU。请留充分余量。异常、异步返回、非动作对象或超时会停用该算法，竞技场该席改为空动作，不直接淘汰，独立挑战停止且不计成绩，标准评测排除该局并记录异常。可读 Date、performance.now、Math.random 或使用 console，避免频繁日志。建议用 seed 和自身 id 构造可复现的伪随机序列。回放重放已记录动作，不重新运行算法。`;

export const PRO_PROMPT=AI_PROMPT+`

【Pro 1 · 代码格式】
代码块内的第一行必须单独写下面这行注释，第二行起写同步 decide(state) 及辅助函数。
// @ricochet-pro
这样在竞技、挑战、试运行和评测时都能收到 s.pro。若旧平台缺少该字段，回退到原始快照。下列预测每次决策重算，仅使用本席已知数据，动作格式与 API v2 相同。

【Pro 字段，p=s.pro】
- p.version=1，p.decisionTicks=6。p.ammo=maxBulletsPerTank 减本席在场弹数。p.ready 为非挑战且 self.cooldown≤dt 且 ammo>0，未检查炮口或预测其他坦克移动。
- p.rivals 为距离最近的至多 12 名存活对手，等距按 id。每项 id, distance（圆心距）, bearing=atan2(对方y-自身y,对方x-自身x)（世界弧度）, closing（相对速度在连线方向的接近分量，正为靠近）, lead={x,y}（对方匀速外推 0.3 秒，未裁剪）。visible 和 direct 都从自身圆心连到对方圆心，分别按弹丸半径、坦克半径减 0.025 检查静态障碍，不考虑其他坦克。
- p.projectiles 按当前距离选最近 24 发，含己方弹。用 id 关联 s.bullets。path 为最多 min(0.8,life) 秒、最多两次剩余反弹的分段 [{x1,y1,x2,y2,start,end}]，时间相对当前，单位秒。closest 为 {at,clearance} 或 null。假定自身保持当前速度，at 是路径上最近时刻，clearance 是该时刻中心距减双方半径之和，≤0 表示预测接触。跳过本人未反弹首段。未模拟截弹、转向、队友免伤和护盾。密集弹幕还要检查未入选的高速来弹。
- p.exits 是 16 个 {x,y,free}。第 i 项为角度 i×π/8 的单位向量。free 是距离，沿该方向以满速 0.1、0.2、0.3、0.4 秒位置逐一检查直线路径，取首次受阻之前的最远采样值或 0。只考虑已知墙与边界。
- p.nav={x,y,next:{x,y}} 优先指向 c.goal，否则指向最近存活对手（多人 dodge 可能是其他选手），无目标为 null。next 是当前地图上的绕墙建议，找不到可用路线时也可能直接返回目标点。未考虑动态阻挡或未观测区域。

【精确模拟顺序】
- 每局初始 heading 与 aim 指向地图中心，满血、冷却 0，无出生盾。出生点下标为 (id+round-1+初始偏移)%playerCount，偏移未单独公开。seed 会随小局变化，同种子不代表同场。脚本对局内按 round 清理战术缓存，检测复活或接棒后的位移突变。暂未登场和死亡期间不调用 decide。
- 每 tick 先递增 tick 和 roundTick。按全场 tick%playerCount 开始循环席号，依次移动。坦克圆与矩形、其他活坦克圆判交，受阻轴整个步长取消。全员完成后按相同顺序开火。冷却先减 dt 至不低于 0，≤1e-6 可尝试。名额用本 tick 处理弹丸前的计数。炮口路径按弹丸半径膨胀墙体。
- 包括新弹在内，先 life-=dt，≤0 先消失。每 tick 每弹至多处理 5 段，沿剩余时间求最近交点，坦克用移动后圆心和半径之和，墙用向各边扩张 bulletRadius 的轴对齐矩形。没有对坦克运动轨迹做相对扫掠。墙与坦克同时相交优先墙，多坦克等时选小 id。墙面反射法向分量，同一矩形两轴同时进入时两分量都反转。不同墙面等时取先检测面，边界先 X 后 Y 再按墙数组顺序。沿法线移开 0.001 后继续剩余时间。
- 按弹数组顺序累计伤害，已累计致死的目标当 tick 仍挡后续弹，但超额不计命中，最后一份有效伤害决定击杀。统一扣血后依次结算环境、出局与入场、据点或拾取交付、胜负。盾在弹道处理后递减，环境直接扣血。复活时间为出局 roundTick+60×delay。入场优先在不与活坦克重叠的出生点中选离最近敌人最远的点，再尝试可通行采样点，无处入场则后续 tick 再试。接棒在出局当 tick 尝试，胜方保留当前状态。不公开候补算法、未来出场表或其他席位的动作。

【目标规则细节】
- 非 classic 竞技中按 team 判阵营，单人一方时通常 team=id，survival 全员同队。o.config 不含分队数组。o.scores 是各方本局分，team、relay、zone 在首个物理步后按剩余 HP 更新。计时得分内部用整数 tick，比较时可用 Math.round(score*60)。加时若在 k 帧触发，则 k+600 帧结算，期间不会因为再次并列而续期。
- control 有 1 点，domination 有 o.config.points 个点（1–5）。己方圆心距点 ≤62 且连线无遮挡才算进入。owner 为当前归属队，claim 为正在占领的队，初始均 null。多队在场 contested=true，冻结 claim 和 progress 并停分。单一非归属队进场则每 tick 加 1，换队先清零，人数不加速。满 120 当 tick 改归属并开始计分，holders 记录夺下时的席号列表，不随之后站位变化。无人或仅归属队在场时清除 claim 和进度，已有归属仍得分。每点每 tick 加 1/60 分。
- crown 和 resource 同 tick 多人接触时取无遮挡且符合条件的最近者，完全等距由局内伪随机选择。王冠每 tick 跟随 holder 加 1/60 分，拾取当 tick 即计分。idle 为未持有且未被拾取的等待 tick，持有时不递增，掉落置 0。达到 720 后重置至随机可通行点，优先离所有活坦克 >80。出局掉落可在当 tick 被拾取。
- resource 设 d=o.config.density??1，可取 0.25/0.5/1/2/4。开局尝试 min(48,round(min(24,max(4,2×playerCount))×d)) 次。每逢 roundTick 是 120/d 倍数、拾取前且场上数量 <min(48,48×d) 才尝试补 1 处。每次最多从距所有基地 >85 的候选点抽 12 次，要求离现有资源均 >50，价值从 [1,1,2,3] 抽，否则本次不生成。按数组顺序每处只分给一个未满载者，取 min(value,capacity-cargo)，余量留地。先拾取后交付，基地需无遮挡。死亡把全部 cargo 合为原地一处，任何阵营可捡。掉落时若已有 64 处，先移除最早一处。
- zone 设 W,H 为地图宽高，L=min(W,H)。初圈中心 (W/2,H/2)，半径 hypot(W/2,H/2)。后四圈半径为 L×[0.51,0.34,0.22,0.12]。下一中心从距地图中心 <0.24L 且能让新圈内含于前圈的可通行样点中选；无候选时首圈用中央据点算法，之后沿用前中心。未来中心以 o.ring.next 为准。
- survival 每 600 tick 升一波。每批生成时令 l=min(12,wave-1)，危险区数 min(24,活人数+l+2)，半径 66+4l，预警 100-5l tick。先取活坦克当时位置，余下用地图样点，结算后再生成下一批。

【独立挑战的完整字段】
c.level=0/1/2，c.config 是实际参数。场地 960×600，c.radius 通常按难度取 36/29/22，sync 固定 30。每 tick 移动、伤害后更新目标和进度，死亡优先，最后一个限时 tick 仍可完成。仅 dodge、escape、sync 会阻挡其他坦克。没有 o。挑战中的 opponents 是其他选手，无法互射。
- dodge、escape 各有 N=c.turrets.length 座固定中立炮台，N 为 2/4/6/8/12/16。从场心按种子决定的初始角度作 N 条等角射线，取距外框向内 19 的矩形交点布置。炮台不阻挡移动。c.config 含 tankSpeed,health,bulletSpeed,reloadTicks,maxBounces，默认按难度分别有生命 5/3/2、弹速 220/285/355、基础间隔 138/102/78 tick、反弹 0/1/2 次。炮台弹从炮台中心出发，寿命 6 秒，每发 1 伤，不占玩家名额。
- 每座 {id,x,y,aim,fireAt,shots} 首射 roundTick=60+floor(id×reloadTicks/N)。发射前 18 tick 锁定方向，按存活席号表中 (id+shots)%活人数 选目标，shots 为已射轮数，每逢 shots%3=0 瞄当前位置，其余按当前速度外推 0.6×min(0.75,距离/弹速) 秒。发射时 k=fireAt，dodge 令 q=min(6,floor(k/600))，escape 恒 q=0。下次间隔 max(24,round(reloadTicks×(1-0.1q)))。q<2 单发，2≤q<4 三联，之后五联，以 aim 为中心相邻差 0.17 弧度。
- dodge 的 goal=null、goals=[]、progress=0。escape、maze、fog 出口都是 c.goals[0]，坐标看 c.goal。route、unknown 分别依次通过 5、3 个点，索引从 0 开始，每 tick 最多通过一个。竞速关 c.progress 为整数，当前目标 c.goal=c.goals[c.progress]，全部完成后退出。
- chase 无墙。光球每 tick 更新，令 t=s.roundTick/60×c.config.targetSpeed/265。目标 x=610+160×cos(t)，y=300+190×sin(1.25t)，c.goal.vx,vy 为瞬时速度。用移动后的目标判定圆心距 ≤ c.radius。
- fog 公开目标坐标，隐藏种子及出生点。仅保留距自身中心 ≤ c.config.sight 的坦克和最近点在半径内的完整墙矩形。每次收到当前快照，无增量、无历史，该关无弹、炮台或其他竞技目标。自行按墙坐标去重记忆。
- sync 的目标按绝对席号分配。c.goal=c.goals[s.self.id]。c.hold 为全员同时在各自圈内已连续保持的 tick 数，任一人离开即归零，达到 c.config.holdTicks 全队通过。

【局部快照 → 合法动作示例】
下列只摘录字段演示数据形状，数组可省略其余项，动作仅示范格式。不要硬编码这些坐标和返回值。
{"mode":"classic","self":{"id":0,"cooldown":0}} → {"moveY":1,"aim":0.4,"fire":true}
{"mode":"team","self":{"team":0},"allies":[{"id":2}]} → {"moveX":1,"aim":0}
{"mode":"control","objective":{"zones":[{"owner":null,"progress":0}]}} → {"moveX":0.8,"moveY":0.6}
{"mode":"domination","objective":{"config":{"points":3}}} → {"moveX":1}
{"mode":"respawn","objective":{"config":{"delay":3,"target":8}}} → {"aim":0.46,"fire":true}
{"mode":"zone","objective":{"ring":{"phase":1,"next":{"radius":306}}}} → {"moveX":1}
{"mode":"crown","objective":{"crown":{"holder":null,"idle":0}}} → {"moveX":0.8,"moveY":0.6}
{"mode":"resource","self":{"cargo":0},"objective":{"config":{"capacity":5,"density":1}}} → {"moveY":-1}
{"mode":"relay","objective":{"lineups":[{"team":0,"active":0,"waiting":1}]}} → {"moveX":1,"fire":false}
{"mode":"survival","objective":{"wave":1,"dangers":[{"radius":66,"at":100}]}} → {"moveX":1}
{"mode":"challenge","challenge":{"course":"dodge","goal":null,"turrets":[{"fireAt":60}]}} → {"moveY":1}
{"mode":"challenge","challenge":{"course":"escape","goal":{"x":902,"y":464}}} → {"moveX":1}
{"mode":"challenge","challenge":{"course":"maze","progress":0,"goal":{"x":902}}} → {"moveX":0.7,"moveY":-0.7}
{"mode":"challenge","challenge":{"course":"route","goal":{"x":395,"y":110}}} → {"moveX":0.9,"moveY":-0.4}
{"mode":"challenge","challenge":{"course":"unknown","goals":[{"x":902,"y":80}]}} → {"moveX":1}
{"mode":"challenge","challenge":{"course":"chase","goal":{"x":770,"y":300}}} → {"moveX":1}
{"mode":"challenge","seed":null,"map":{"spawns":[]},"challenge":{"course":"fog","config":{"sight":165}}} → {"moveX":1}
{"mode":"challenge","self":{"id":0},"challenge":{"course":"sync","goal":{"x":715,"y":265.5},"hold":0,"config":{"holdTicks":90}}} → {"moveX":1}

请以实际快照为准。先按最早可能接触时间筛选威胁，再评估多组候选速度，模拟接下来 6 tick 的碰撞、逃生空间、目标进度和时间预算。反弹射击要检查首个有效命中与回弹自伤。用实际位移检测卡墙，避免在两条等价路线间抖动。限制每次搜索工作量。最终只给一个完整的 JavaScript 代码块，块内首行保留上面的 Pro 标记。`;
