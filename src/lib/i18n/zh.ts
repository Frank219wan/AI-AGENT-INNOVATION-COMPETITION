// Simplified Chinese translations. Keys are the English source text exactly as
// it appears in the UI or in service error messages. `{name}` placeholders must
// appear in both the key and the translation.

type Parts = (part: string) => string;
type Pattern = [RegExp, (match: RegExpExecArray, translate: Parts) => string];

const ui: Record<string, string> = {
  // App shell & metadata
  "One campus parcel queue with AI agents for students and staff.":
    "校园包裹站统一排队，配有面向学生和工作人员的 AI 智能体。",

  // Landing page
  "AI agents for a campus parcel station": "面向校园包裹站的 AI 智能体",
  "Pick up parcels without standing in line.": "取包裹，不用再排长队。",
  "ParcelFlow AI runs one shared queue for the campus parcel station. Students take a digital ticket and get notified when it is their turn; staff call, skip and complete tickets from one console.":
    "ParcelFlow AI 为校园包裹站提供统一的线上排队。学生领取电子号，轮到时会收到提醒；工作人员在同一个控制台里叫号、过号和完成取件。",
  "Choose your role": "选择你的身份",
  "Back to home": "返回首页",
  "For students": "学生使用",
  "Student Space": "学生空间",
  "Get a queue ticket, follow your place in line live, or ask the Personal Collection Agent.":
    "领取排队号，实时查看排位，或者问问个人取件智能体。",
  "Open Student Space": "进入学生空间",
  "For station staff": "工作人员使用",
  "Call the next ticket, manage the queue and station hours, and review the Operations Agent's suggestions.":
    "叫下一个号、管理队列和营业时间，并审核运营智能体的建议。",
  "Open Staff Console": "进入工作人员控制台",
  "Live station status": "站点实时状态",
  Hours: "营业时间",
  "Ticket issuance paused": "暂停取号",
  "{open}–{close} daily (Malaysia time)": "每天 {open}–{close}（马来西亚时间）",
  "Live status is not available right now. Open Student Space for the latest queue.":
    "暂时无法获取实时状态，请进入学生空间查看最新队列。",
  "How it works": "工作方式",
  "Personal Collection Agent": "个人取件智能体",
  "Students ask in plain language. The agent checks the live queue, suggests when to come, and can request a ticket once the student confirms.":
    "学生用日常语言提问，智能体查看实时队列、建议什么时候来，并在学生确认后帮忙申请排队号。",
  "Staff get a live view of the queue, delay alerts and draft announcements that only go out after a staff member approves them.":
    "工作人员可以看到实时队列和延误提醒，智能体起草的公告要经工作人员批准后才会发布。",
  "A person confirms every write": "每一次写入都由人确认",
  "Agents read and suggest. Issuing a ticket or publishing an announcement always waits for a human confirmation.":
    "智能体只负责读取和建议，发号或发布公告都必须等人确认。",
  "ParcelFlow AI · XMUM AI Agent Competition 2026":
    "ParcelFlow AI · XMUM AI 智能体竞赛 2026",
  "Student Space · ParcelFlow AI": "学生空间 · ParcelFlow AI",
  "Plan your campus parcel pickup and recover your queue ticket.":
    "规划校园取件时间，并找回你的排队号。",
  "Staff Console | ParcelFlow AI": "工作人员控制台 | ParcelFlow AI",
  "Staff workspace for the campus parcel station": "校园包裹站工作人员工作台",
  "Skip to content": "跳到正文",

  // Student shell
  Home: "首页",
  "My Ticket": "我的号码",
  "AI Assistant": "AI 助手",
  "YOUR CAMPUS. IN FLOW.": "校园生活，井然有序。",
  "STUDENT SPACE": "学生空间",
  "Student navigation": "学生导航",
  "Mobile student navigation": "学生导航（移动端）",
  "A little less waiting.": "少一点等待，",
  "A little more campus life.": "多一点校园生活。",
  "Plan your pickup with AI.": "用 AI 规划取件。",
  "Meet your assistant": "认识你的助手",
  "No account needed": "无需注册账号",
  "One browser. One active ticket.": "一个浏览器，一张有效号码。",
  "Student space": "学生空间",
  "Synthetic demo": "模拟演示",
  DEMO: "演示",
  STUDENT: "学生",
  "Cancellation confirmed for {ticket}.": "{ticket} 已确认取消。",
  "Ticket {ticket} is confirmed.": "号码 {ticket} 已确认。",
  "Queue updates are temporarily unverified. Your confirmed result is preserved; retry refresh if needed.":
    "队列更新暂时无法核实。你已确认的结果已保留，如有需要请重新刷新。",
  "No success has been assumed. Do not request another ticket.":
    "系统没有默认操作成功，请不要再取一个号。",
  "Recovering…": "正在恢复…",
  "Retry same request": "重试同一请求",
  "Retry recovery": "重试恢复",
  "Displayed data may be stale.": "显示的数据可能已过期。",
  "Retry refresh": "重新刷新",
  "Connection interrupted. Data may be stale. Visible ticket pages refresh every 10 seconds.":
    "连接中断，数据可能已过期。打开中的号码页面每 10 秒刷新一次。",
  "Live Realtime is not connected. Use HTTP refresh; visible ticket pages poll every 10 seconds. No simulated events are presented as live updates.":
    "实时推送未连接。请使用 HTTP 刷新；打开中的号码页面每 10 秒自动查询一次。不会把模拟事件当作实时更新展示。",
  "Browser storage is unavailable. This synthetic ticket lasts only for this session; refresh recovery is unavailable.":
    "浏览器存储不可用。此模拟号码仅在本次会话中有效，刷新后无法恢复。",
  "Made for the moments between classes.": "为课间的每一刻而设计。",
  "ParcelFlow AI · Campus collection": "ParcelFlow AI · 校园取件",
  "Synthetic demo controls": "模拟演示控制",
  Loading: "加载中",
  "Local synthetic snapshots only. No real queue, AI provider or credentials. The demo clock progresses independently of your system time.":
    "仅使用本地模拟快照，不连接真实队列、AI 服务或凭据。演示时钟独立于系统时间运行。",
  Scenario: "场景",
  "Demo scenario": "演示场景",
  "Load snapshot": "加载快照",
  "Disconnect demo": "断开演示连接",
  "Reconnect demo": "重新连接演示",
  "Send update hint": "发送更新提示",
  "Reset this scenario": "重置此场景",

  // Student common
  "Student service unavailable. Use Retry refresh above; no Mock fallback is active.":
    "学生服务暂不可用。请使用上方的“重新刷新”；当前没有启用模拟数据兜底。",
  "Connecting you to your campus queue…": "正在连接校园队列…",
  "Demo updates connected": "演示更新已连接",
  "Demo updates disconnected": "演示更新已断开",
  "Live updates connected": "实时更新已连接",
  "HTTP updates · Realtime unavailable": "HTTP 更新 · 实时推送不可用",
  "Updated {time} MYT": "更新于 {time}（马来西亚时间）",
  "Refresh queue": "刷新队列",
  Refreshing: "刷新中",
  Refresh: "刷新",
  "Sample size: {count}.": "样本数：{count}。",
  "Getting your campus queue ready…": "正在准备校园队列…",
  "No mock or live write service has been enabled.":
    "尚未启用模拟或真实的写入服务。",

  // Student home
  "Closed for today": "今日已关闭",
  "Issuance paused": "暂停取号",
  "Open for pickup": "开放取件",
  "CAMPUS LIFE, UNINTERRUPTED": "校园生活，不被打断",
  "Your pickup.": "你的取件，",
  "On your time.": "按你的节奏。",
  "Less time in line. More time for what’s next.":
    "少排一会儿队，多留些时间给接下来的事。",
  "Your campus parcel pickup, a little smarter.": "让校园取件更聪明一点。",
  "A smoother pickup": "取件更顺畅",
  "GOOD THINGS ARE ON THE WAY": "好东西正在路上",
  "YOUR COLLECTION POINT": "你的取件点",
  "Daily, 2:00 PM – 5:00 PM": "每天 14:00 – 17:00",
  "· Kuala Lumpur time": "· 吉隆坡时间",
  "NOW SERVING": "正在服务",
  "We’ll see you at the next opening.": "下次开放时见。",
  "One shared queue. One service counter.": "一条共享队列，一个服务柜台。",
  "People waiting": "等待人数",
  "Estimated time to call": "预计叫号时间",
  min: "分钟",
  "View my ticket": "查看我的号码",
  "Getting your ticket…": "正在取号…",
  "Get a Ticket": "取号",
  "Ticketing opens daily at 2:00 PM. No overnight queue.":
    "每天 14:00 开始取号，不设隔夜排队。",
  "No sign-up. Your synthetic ticket stays in this browser.":
    "无需注册，模拟号码保存在此浏览器中。",
  "No sign-up. Recovery uses this site's secure browser cookie.":
    "无需注册，通过本站的安全浏览器 Cookie 找回号码。",
  "No sign-up. Ticket is kept for this session only.":
    "无需注册，号码仅在本次会话中保留。",
  "YOUR PICKUP CO-PILOT": "你的取件副驾",
  "Good timing.": "时机刚好，",
  "A little AI thinking.": "AI 帮你想一想。",
  "Class at three? Plans after? Find a pickup moment that fits your day.":
    "三点有课？之后有安排？找一个适合你今天的取件时间。",
  "“I have class until 3:30 PM.": "“我的课 15:30 才结束，",
  "When should I pick up?”": "什么时候去取件好？”",
  "Let’s look at the queue and closing time together.":
    "我们一起看看队列和关门时间。",
  "Ask AI Pickup Assistant": "问问 AI 取件助手",
  "Synthetic conversations. You’re always in control.":
    "模拟对话，一切由你决定。",
  "Live Personal Agent integration is not yet available.":
    "个人智能体的真实接入暂未开放。",
  "A calmer way to collect.": "更从容的取件方式。",
  "Three simple steps. More room in your day.": "简单三步，让你的一天更宽裕。",
  "Join from anywhere": "随时随地排队",
  "Get one ticket during opening hours.": "在开放时间内取一个号。",
  "Keep your day moving": "该干嘛干嘛",
  "Check your place. We’ll flag when you’re close.":
    "随时查看位置，快到你时会提醒。",
  "Head over when called": "叫号后再过去",
  "Staff will verify your parcel at the counter.":
    "工作人员会在柜台核对你的包裹。",

  // Issue confirmation
  "Close ticket confirmation": "关闭取号确认",
  "YOUR NEXT PICKUP": "你的下一次取件",
  "Ready to join the queue?": "确定要排队吗？",
  "Review the queue before taking a ticket. Nothing is issued until you confirm.":
    "取号前请先看看队列情况。在你确认之前不会发号。",
  "Ticketing paused": "暂停取号",
  "Station closed": "站点已关闭",
  "~{minutes} min": "约 {minutes} 分钟",
  Unavailable: "暂无",
  "Closes at": "关门时间",
  "5:00 PM · Kuala Lumpur time": "17:00 · 吉隆坡时间",
  ". Unfinished waiting or called tickets expire at closing and do not carry over to another day. Estimates exclude travel and your own service time.":
    "。关门时仍在等待或已叫号但未完成的号码将失效，不会顺延到其他日期。预计时间不含路程和你自己的办理时间。",
  "You already have active ticket {ticket}. Close this sheet and open My Ticket; no new request will be sent.":
    "你已有有效号码 {ticket}。请关闭此窗口并打开“我的号码”；不会发送新的请求。",
  "Ticketing changed while you were reviewing. No ticket can be issued now.":
    "你查看期间取号状态已变化，现在无法发号。",
  "The previous request needs recovery. Close this sheet and use Retry same request; do not request another ticket.":
    "上一个请求需要恢复。请关闭此窗口并使用“重试同一请求”，不要再取新号。",
  "Not Now": "暂不",
  "Confirm & Get Ticket": "确认并取号",

  // Student ticket
  "You’re in the flow.": "你已在队列中。",
  "Keep this page handy. Your place is saved in this browser.":
    "请保留此页面，你的位置已保存在此浏览器中。",
  "It’s your turn.": "轮到你了。",
  "Please head to the collection counter. Staff will verify your parcel.":
    "请前往取件柜台，工作人员会核对你的包裹。",
  "All picked up.": "取件完成。",
  "Your collection is complete. Enjoy the rest of your day.":
    "你已完成取件，祝你今天愉快。",
  "Your turn was missed.": "你错过了叫号。",
  "This ticket cannot be restored. Get a new ticket during opening hours.":
    "此号码无法恢复，请在开放时间内重新取号。",
  "Plans change. That’s okay.": "计划有变，没关系。",
  "Your ticket is cancelled. Join again during opening hours when you’re ready.":
    "你的号码已取消。准备好后可在开放时间内重新排队。",
  "A fresh start next time.": "下次重新开始。",
  "This ticket expired at closing. It cannot be used on another day. Return during the next 2:00 PM–5:00 PM opening period for a new ticket.":
    "此号码已在关门时失效，不能在其他日期使用。请在下一个 14:00–17:00 开放时段重新取号。",
  "YOUR CAMPUS PASS": "你的校园号码",
  "Your next pickup starts here.": "下一次取件从这里开始。",
  "No synthetic ticket is saved in this browser yet.":
    "此浏览器中还没有保存模拟号码。",
  "No active ticket was recovered. If your ticket is terminal or your cookie was lost, reopen your private link.":
    "没有找回有效号码。如果号码已结束或 Cookie 丢失，请重新打开你的私人链接。",
  "Join during opening hours and we’ll keep your place.":
    "在开放时间内排队，我们会为你保留位置。",
  "Check the queue": "查看队列",
  "A clear place in line. A little peace of mind.":
    "清楚知道排在哪，心里更踏实。",
  "Saved in this browser": "已保存在此浏览器",
  "Saved for this session only": "仅在本次会话中保存",
  "Private ticket link": "私人号码链接",
  "Last ticket · inactive": "上一个号码 · 已失效",
  "You’re next in line.": "下一个就是你。",
  "Your turn is getting close.": "快轮到你了。",
  "Wait for your number to be called. You have not been called yet.":
    "请等待叫号，你目前还没有被叫到。",
  "Only {count} people ahead. Stay nearby and keep this page open.":
    "前面只剩 {count} 人。请留在附近并保持此页面打开。",
  "Your ticket": "你的号码",
  waiting: "等待中",
  called: "已叫号",
  completed: "已完成",
  skipped: "已过号",
  cancelled: "已取消",
  expired: "已失效",
  "YOUR TICKET NUMBER": "你的号码",
  "Keep this page open. This ticket is stored only for this session; refresh recovery is unavailable.":
    "请保持此页面打开。此号码仅保存在本次会话中，刷新后无法恢复。",
  "Keep your private link safe. Reopen that link to recover this ticket if you refresh or leave this page.":
    "请妥善保管你的私人链接。刷新或离开此页面后，可重新打开该链接找回号码。",
  "Collection point": "取件点",
  "Operating date": "营业日期",
  "SYNTHETIC CAMPUS PASS · NOT A PARCEL RECEIPT": "模拟校园号码 · 非包裹凭证",
  "QUEUE TICKET · NOT A PARCEL RECEIPT": "排队号码 · 非包裹凭证",
  "Your queue, at a glance": "队列一览",
  "Now serving": "正在服务",
  "People ahead": "前面人数",
  "Your turn": "轮到你了",
  "A quick heads-up": "温馨提示",
  "Daily pickup: 2:00 PM–5:00 PM, Kuala Lumpur time. Unfinished tickets expire at 5:00 PM. There’s no overnight queue.":
    "每日取件时间：14:00–17:00（吉隆坡时间）。未完成的号码在 17:00 失效，不设隔夜排队。",
  "Cancel my ticket": "取消我的号码",
  "Back to the queue": "返回队列",
  "Clipboard access is unavailable. Keep this page open; the private link was not copied.":
    "无法访问剪贴板。请保持此页面打开，私人链接未复制。",
  "Private link copied. Keep it private; it grants access to this ticket.":
    "私人链接已复制。请勿外传，拿到链接的人可以访问此号码。",
  "Clipboard access failed. Keep this page open; the private link was not copied.":
    "剪贴板访问失败。请保持此页面打开，私人链接未复制。",
  "Copy private ticket link": "复制私人号码链接",
  "Need help planning your pickup?": "需要帮忙规划取件吗？",
  "Ask your AI Assistant": "问问你的 AI 助手",
  "Leave the queue?": "确定离开队列？",
  "Cancel ticket {ticket}? You’ll lose this place. You can get a new ticket during opening hours.":
    "取消号码 {ticket}？你将失去当前位置，之后可在开放时间内重新取号。",
  "Keep my ticket": "保留号码",
  "Cancelling…": "正在取消…",
  "Yes, cancel ticket": "确认取消",

  // Student assistant
  "How long is the queue?": "现在排队要多久？",
  "When is the best time to collect my parcel?": "什么时候取件最合适？",
  "I have class until 3:30 PM.": "我的课 15:30 才结束。",
  "Can I get a ticket now?": "我现在可以取号吗？",
  "Will I have enough time before closing?": "关门前我来得及吗？",
  "Live Personal Agent integration is not connected. Use ordinary ticketing from Home; no chat request can issue a ticket here.":
    "个人智能体的真实接入尚未连接。请在首页正常取号；在这里聊天不会发号。",
  "Hi, I’m your pickup co-pilot. Tell me about your day and I’ll help you find a good moment to collect your parcel. What’s on your mind?":
    "你好，我是你的取件副驾。告诉我你今天的安排，我帮你找一个合适的取件时间。有什么想问的？",
  "Your synthetic ticket is {ticket} — {status}. This is the actual mock result. Open My Ticket for your queue position and updates.":
    "你的模拟号码是 {ticket}（{status}）。这是模拟服务返回的实际结果。打开“我的号码”查看排队位置和更新。",
  "A LITTLE LESS GUESSWORK": "少一点猜测",
  "Your pickup co-pilot": "你的取件副驾",
  "A plan that fits around your day, not the other way around.":
    "让计划适应你的一天，而不是反过来。",
  "Synthetic assistant": "模拟助手",
  "Personal Agent · not connected": "个人智能体 · 未连接",
  "AI Pickup Assistant": "AI 取件助手",
  "Live connection unavailable": "实时连接不可用",
  "Here to help you plan": "帮你规划取件",
  MOCK: "模拟",
  UNAVAILABLE: "不可用",
  Conversation: "对话",
  "TODAY · SYNTHETIC CONVERSATION": "今天 · 模拟对话",
  "PERSONAL AGENT · NOT CONNECTED": "个人智能体 · 未连接",
  "YOUR CONFIRMATION NEEDED": "需要你确认",
  "Join today’s queue": "加入今天的队列",
  Station: "站点",
  Action: "操作",
  "Issue one synthetic ticket": "发放一个模拟号码",
  "Valid until": "有效期至",
  "No ticket has been issued by this proposal. Confirm only if you want to join today’s queue at this station.":
    "此提议尚未发放任何号码。只有在你确实想加入该站点今天的队列时才确认。",
  "Confirm ticket": "确认取号",
  "Proposal declined. No ticket was issued by this proposal. You can keep planning or ask again when you’re ready.":
    "已拒绝提议，未发放号码。你可以继续规划，准备好后再问我。",
  Decline: "拒绝",
  "Proposal expired. Ask for a new proposal to continue.":
    "提议已过期，请重新请求一个提议。",
  "This proposal is no longer pending.": "此提议已不再等待确认。",
  "Checking your campus queue…": "正在查看校园队列…",
  "Retry message": "重发消息",
  "New proposal": "新的提议",
  "Use ordinary ticketing": "使用普通取号",
  "Message your assistant": "给助手发消息",
  "Tell me about your day…": "说说你今天的安排…",
  "Send message": "发送消息",
  "You decide. AI never joins the queue without your confirmation.":
    "由你决定。没有你的确认，AI 绝不会替你排队。",
  "START A CONVERSATION": "开始对话",
  "What’s on your mind?": "想问点什么？",
  "Your campus, right now": "校园此刻",
  "Campus Parcel Station": "校园包裹站",
  "{count} waiting": "{count} 人等待",
  "Daily 2:00–5:00 PM": "每天 14:00–17:00",
  "Advice uses a synthetic queue and an assumed service duration. No real LLM or live campus service is connected.":
    "建议基于模拟队列和假设的服务时长，未连接真实的大模型或校园服务。",
  "Queue data uses the HTTP service. Live Personal Agent and LLM integration are not enabled.":
    "队列数据来自 HTTP 服务。个人智能体和大模型的真实接入尚未启用。",
  "View My Ticket": "查看我的号码",

  // Staff console
  Overview: "概览",
  "Station overview": "站点概览",
  "Pickup queue": "取件队列",
  "Operations Agent": "运营智能体",
  "Station settings": "站点设置",
  Staff: "工作人员",
  Manager: "经理",
  "Pause ticket issuance?": "暂停取号？",
  "Confirm parcel pickup": "确认包裹已取",
  "Review announcement": "审核公告",
  "Staff Console": "工作人员控制台",
  "Staff sign-in": "工作人员登录",
  "Staff email": "工作邮箱",
  Password: "密码",
  "Signing in…": "正在登录…",
  "Sign in": "登录",
  "Supabase sign-in is unavailable in this environment.":
    "当前环境无法使用 Supabase 登录。",
  "Try either role with synthetic data in the local demo.":
    "可以在本地演示中用模拟数据体验任一角色。",
  "Continue as staff": "以工作人员身份继续",
  "Continue as manager": "以经理身份继续",
  "Close dialog": "关闭对话框",
  "Students won’t be able to request new tickets. You can still serve the existing queue.":
    "学生将无法领取新号码，你仍可继续服务现有队列。",
  "Reason shown to students": "向学生显示的原因",
  "Confirm you verified and handed over the parcel for":
    "请确认你已核对并交付包裹，号码：",
  ".": "。",
  Cancel: "取消",
  "Pause issuance": "暂停取号",
  "Confirm pickup": "确认取件",
  "Approve and publish": "批准并发布",
  "Station details": "站点信息",
  "Station display name": "站点显示名称",
  "Save station name": "保存站点名称",
  "Station name editing is unavailable in the live console.":
    "实时控制台暂不支持修改站点名称。",
  "A manager can edit the station name.": "经理可以修改站点名称。",
  "Fixed station policy": "固定站点规则",
  "Operating hours": "营业时间",
  "Daily, {hours}": "每天 {hours}",
  "Time zone": "时区",
  "No-show threshold": "过号等待时长",
  "{seconds} seconds": "{seconds} 秒",
  "Daily numbering starts at": "每日编号起始",
  "End-of-day handling": "日终处理",
  "Unfinished tickets expire at {time}": "未完成的号码于 {time} 失效",
  "Station status": "站点状态",
  "Station open": "站点开放中",
  "Serving until {time} today": "今天服务至 {time}",
  "Daily pickup hours are {hours}": "每日取件时间为 {hours}",
  "Shift statistics": "本班统计",
  "Waiting in queue": "排队等待",
  "Tickets awaiting a call": "等待叫号的号码",
  "Completed today": "今日已完成",
  "Parcels handed over": "已交付包裹",
  "Estimated wait": "预计等待",
  "Metrics service pending": "统计服务待接入",
  "Expired today": "今日已失效",
  "Unfinished at closing": "关门时未完成",
  "Station hours": "站点时间",
  "{hours} MYT · Daily": "{hours}（马来西亚时间）· 每天",
  "Demo ": "演示",
  Operator: "操作员",
  "Local session": "本地会话",
  "Supabase session": "Supabase 会话",
  "Sign out": "退出登录",
  "Campus Parcel Service": "校园包裹服务",
  "Local demo": "本地演示",
  "Live updates": "实时更新",
  "Checking for updates": "正在检查更新",
  "Resume issuance": "恢复取号",
  "Dismiss message": "关闭消息",
  "Loading the station workspace…": "正在加载站点工作台…",
  "Checking your session…": "正在检查登录状态…",

  // Staff queue panel
  Waiting: "等待中",
  Called: "已叫号",
  Completed: "已完成",
  Skipped: "已过号",
  Cancelled: "已取消",
  Expired: "已失效",
  "{minutes} min assumed per pickup": "按每次取件 {minutes} 分钟估算",
  "Latest terminal tickets for this shift": "本班最近结束的号码",
  "Tickets are called in arrival order": "按到达顺序叫号",
  "Queue view": "队列视图",
  History: "历史",
  "Find a ticket": "查找号码",
  "Find ticket...": "查找号码…",
  Order: "顺序",
  Ticket: "号码",
  Status: "状态",
  Updated: "更新时间",
  Joined: "排队时间",
  "No tickets match this search.": "没有匹配的号码。",
  "No completed or closed tickets yet.": "还没有已完成或已关闭的号码。",
  "The waiting queue is empty.": "当前没有人排队。",
  "Showing the first {count} waiting tickets.":
    "仅显示前 {count} 个等待中的号码。",
  "Counter 01": "01 号柜台",
  "CURRENT TICKET": "当前号码",
  "COUNTER STATUS": "柜台状态",
  Available: "空闲",
  "Called at {time}": "{time} 叫号",
  "No ticket currently called": "当前没有叫号",
  "Complete pickup": "完成取件",
  Recall: "再次叫号",
  Skip: "过号",
  "Call next": "叫下一位",
  "Skip unlocks {seconds} seconds after the first call.":
    "首次叫号 {seconds} 秒后才能过号。",
  "Skip if the customer has not arrived.": "如果学生未到场，可以过号。",

  // Configurable operating hours
  "Daily {hours}": "每天 {hours}",
  "Ticketing opens daily at {time}. No overnight queue.":
    "每天 {time} 开始取号，不设隔夜排队。",
  "{time} · Kuala Lumpur time": "{time} · 吉隆坡时间",
  "This ticket expired at closing. It cannot be used on another day. Return during the next opening period for a new ticket.":
    "此号码已在关门时失效，不能在其他日期使用。请在下一个开放时段重新取号。",
  "Daily pickup: {hours}, Kuala Lumpur time. Unfinished tickets expire at {closes}. There’s no overnight queue.":
    "每日取件时间：{hours}（吉隆坡时间）。未完成的号码在 {closes} 失效，不设隔夜排队。",
  "Station policy": "站点规则",
  "Operating hours (daily, {timezone})": "营业时间（每天，{timezone}）",
  "Opens at": "开门时间",
  "Opening time must be before closing time.": "开门时间必须早于关门时间。",
  "1 unfinished ticket today.": "今天还有 1 个未完成的号码。",
  "{count} unfinished tickets today.": "今天还有 {count} 个未完成的号码。",
  "Complete, skip or let them expire before changing hours.":
    "请先完成、过号或等它们失效，再修改营业时间。",
  "Applies to every day. Unfinished tickets expire at the closing time.":
    "对每天生效。未完成的号码在关门时失效。",
  "Save operating hours": "保存营业时间",
  "A manager can change the operating hours.": "经理可以修改营业时间。",
  "A manager can change the operating hours and the no-show wait.":
    "经理可以修改营业时间和过号等待时长。",
  "No-show wait": "过号等待时长",
  "Seconds before staff can skip ({min}–{max})":
    "叫号后多少秒才能过号（{min}–{max}）",
  "Enter a whole number from {min} to {max}.":
    "请输入 {min} 到 {max} 之间的整数。",
  "Applies from the next call. Staff can skip a called ticket only after this wait.":
    "从下一次叫号起生效。叫号后要等满这个时长，员工才能过号。",
  "Save no-show wait": "保存过号等待时长",

  // Operations Agent
  Low: "低",
  Normal: "正常",
  High: "高",
  Critical: "严重",
  "<1 min": "不到 1 分钟",
  "{minutes} min": "{minutes} 分钟",
  "1 valid completion": "1 次有效完成记录",
  "{count} valid completions": "{count} 次有效完成记录",
  "Median service pace is {pace} per pickup from {samples}.":
    "根据 {samples}，每次取件的中位服务时长为 {pace}。",
  "Assumes {pace} per pickup ({samples}).":
    "按每次取件 {pace} 估算（{samples}）。",
  "Analysis unavailable": "暂无分析",
  "{level} congestion": "拥堵程度：{level}",
  Demo: "演示",
  "Live queue": "实时队列",
  "View operations": "查看运营分析",
  "Announcement draft": "公告草稿",
  "Station announcement": "站点公告",
  "Live announcement": "当前公告",
  "Published {time}": "发布于 {time}",
  "Students see it today": "学生今天可见",
  "Hidden from students (published on an earlier day)":
    "学生看不到（不是今天发布的）",
  "No announcement is live. Students see none.":
    "目前没有公告，学生端不显示公告。",
  Edit: "编辑",
  Withdraw: "撤回",
  "Withdraw announcement?": "撤回公告？",
  "Students will stop seeing this announcement. Nothing replaces it.":
    "学生将不再看到这条公告，也不会有新公告替代。",
  "Announcement withdrawn. Students no longer see it.":
    "公告已撤回，学生端不再显示。",
  "Review the exact text before publishing it to the station.":
    "发布到站点前，请核对公告原文。",
  "Announcement text": "公告内容",
  "Use suggested copy": "使用建议文案",
  "Published this session": "本次会话已发布",
  "No demo announcements published yet.": "还没有发布演示公告。",
  "No announcements published in this session.": "本次会话还没有发布公告。",
  "Shift analysis": "本班分析",
  Congestion: "拥堵程度",
  "Time until closing": "距关门",
  "Estimated pickup slots for waiting tickets": "预计可服务的等待号码数",
  "At risk of expiring": "可能失效",
  "Includes the current call": "含当前叫号",
  "Completed this shift": "本班已完成",
  "Skipped this shift": "本班已过号",
  "Cancelled this shift": "本班已取消",
  "Expired this shift": "本班已失效",
  "Skip rate over {minutes} min": "{minutes} 分钟内过号率",
  "Live history includes up to 20 recent completed, skipped, cancelled, or expired tickets.":
    "实时历史最多包含最近 20 个已完成、已过号、已取消或已失效的号码。",
  "The skip rate is unavailable because the window is incomplete.":
    "统计窗口不完整，暂无法计算过号率。",
  "Confirm this exact text for publication to the demo station.":
    "请确认将以下原文发布到演示站点。",
  "Confirm this exact text for publication to {station}.":
    "请确认将以下原文发布到 {station}。",
};

// Messages produced in English by services and shown to users at runtime.
const runtime: Record<string, string> = {
  // Staff notices
  "Next ticket called.": "已叫下一位。",
  "Queue refreshed.": "队列已刷新。",
  "New ticket issuance paused.": "已暂停发放新号码。",
  "Ticket issuance resumed.": "已恢复取号。",
  "Station name saved.": "站点名称已保存。",
  "Announcement published to the demo station.": "公告已发布到演示站点。",
  "Announcement published to the station.": "公告已发布到站点。",
  "The station or shift changed. Review the draft again before publishing.":
    "站点或班次已变化，请重新核对草稿后再发布。",
  "The queue changed since you reviewed this announcement. Review the draft and confirm again.":
    "你审核公告后队列已变化，请重新核对草稿并确认。",
  "The approval did not match the reviewed text. Review and confirm again.":
    "批准内容与审核的文本不一致，请重新审核并确认。",
  "The returned announcement did not match the reviewed text.":
    "返回的公告与审核的文本不一致。",
  "A manager must change the operating hours.": "营业时间需由经理修改。",
  "A manager must change the no-show wait.": "过号等待时长需由经理修改。",
  "Manager role required to change the no-show wait":
    "需要经理权限才能修改过号等待时长",
  "No-show wait must be a whole number from 60 to 600 seconds":
    "过号等待时长必须是 60 到 600 之间的整数秒",
  "Complete or skip the ticket being served before changing the no-show wait.":
    "请先完成或过号当前正在服务的号码，再修改过号等待时长。",
  "The no-show wait for this ticket has not finished yet.":
    "此号码的过号等待时间还没到。",
  "Finish or close out all waiting and called tickets before changing hours.":
    "请先处理完所有等待中和已叫号的号码，再修改营业时间。",
  "Ticketing is closed. Return during the station's opening hours (Kuala Lumpur time).":
    "当前不在取号时间，请在站点营业时间（吉隆坡时间）内再来。",

  // Operations Agent recommendations and estimates
  "Refresh the queue for the current operating day.":
    "请刷新当前营业日的队列。",
  "Review the backend’s recorded expiry counts for this operating day.":
    "请查看后台记录的本营业日失效数量。",
  "Review the closing forecast and prepare a notice for customers who may not be served today.":
    "请查看关门预测，并为今天可能无法服务的学生准备一条通知。",
  "Consider pausing new ticket issuance if the existing queue cannot clear before closing.":
    "如果现有队列在关门前无法清空，建议暂停发放新号码。",
  "Review the queue and consider posting a delay notice so customers can plan their arrival.":
    "请查看队列，并考虑发布延误通知，方便学生安排到达时间。",
  "The queue snapshot is from another operating day. Refresh it for a current estimate.":
    "队列快照来自其他营业日，请刷新以获取当前估算。",

  // Student live API (codes)
  "Your ticket or queue changed. Refresh and review before trying again.":
    "你的号码或队列已变化，请刷新并确认后再试。",
  "Too many requests. Wait before retrying the same request.":
    "请求过于频繁，请稍候再重试同一请求。",
  "The requested ticket was not found. Check browser recovery or your private link.":
    "找不到该号码。请检查浏览器恢复或你的私人链接。",
  "Ticketing is closed. Return during 2:00 PM–5:00 PM Kuala Lumpur time.":
    "当前不在取号时间，请在吉隆坡时间 14:00–17:00 再来。",
  "New tickets are paused. Please review the latest station status.":
    "新号码已暂停发放，请查看站点最新状态。",
  "Browser recovery is unavailable. Reopen your private link if you have one.":
    "无法通过浏览器找回号码。如果你有私人链接，请重新打开它。",
  "This request was not authorized. Reload this site's student page.":
    "此请求未获授权，请重新加载本站的学生页面。",
  "The request was rejected. Refresh and review before trying again.":
    "请求被拒绝，请刷新并确认后再试。",
  "The ticket service is unavailable. No Mock fallback has been enabled.":
    "取号服务暂不可用，当前没有启用模拟数据兜底。",
  "The service rejected this request. Refresh before retrying.":
    "服务拒绝了此请求，请先刷新再重试。",
  "The write outcome is unknown. Retry the original request safely; no success has been assumed.":
    "写入结果未知。请安全地重试原请求；系统没有默认操作成功。",
  "The service response could not be verified. No success has been assumed.":
    "无法核实服务响应，系统没有默认操作成功。",
  "Request recovery storage cannot be verified. New writes are blocked; use browser/private-link recovery and ask for help.":
    "无法核实请求恢复存储，新的写入已被阻止。请通过浏览器或私人链接找回，并寻求帮助。",
  "A confirmed ticket request still needs a verified outcome. Retry that same request, not a new ticket.":
    "一个已确认的取号请求尚未得到核实的结果。请重试同一请求，不要重新取号。",
  "A cancellation still needs a verified outcome. Retry that same cancellation before any new write.":
    "一次取消操作尚未得到核实的结果。请先重试同一取消请求，再进行其他操作。",
  "Browser request recovery storage is unavailable. No new ticket request will be sent; keep this page open and restore storage before retrying.":
    "浏览器请求恢复存储不可用，不会发送新的取号请求。请保持此页面打开，恢复存储后再重试。",
  "Another write is still running.": "另一个写入操作仍在进行中。",
  "The service could not be reached. No Mock fallback is enabled; retry the read.":
    "无法连接服务，当前没有启用模拟数据兜底，请重新读取。",
  "Refresh timed out. Your last state is preserved. Retry refresh to try again.":
    "刷新超时，已保留上一次的状态，请重新刷新。",
  "The write response was interrupted. Retry the same request to recover its outcome.":
    "写入响应中断，请重试同一请求以获取结果。",
  "No original request is available to replay. Refresh browser recovery.":
    "没有可重放的原始请求，请刷新浏览器恢复。",
  "Wait for Retry-After before replaying the original request.":
    "请等待重试时间到后再重放原始请求。",
  "Reopen the same private ticket link to safely retry this cancellation. No new write was sent.":
    "请重新打开同一个私人号码链接以安全重试此取消，未发送新的写入。",
  "This private link belongs to a different ticket. Reopen the original ticket link; no cancellation was sent.":
    "此私人链接属于另一个号码。请重新打开原号码链接；未发送取消请求。",
  "This private link is not valid. No other ticket has been substituted.":
    "此私人链接无效，也没有用其他号码代替。",
  "The cancellation result did not match the reviewed ticket. Recover the original request before any new write.":
    "取消结果与你确认的号码不一致。请先恢复原请求，再进行其他写入。",
  "The recovered ticket changed. Refresh and review it before cancellation.":
    "找回的号码已变化，请刷新并确认后再取消。",
  "The read has not caught up with your confirmed ticket. Your confirmed result is preserved; retry refresh.":
    "读取结果尚未同步到你已确认的号码。已确认的结果已保留，请重新刷新。",
  "The station hours response does not match the approved queue contract.":
    "站点营业时间的响应与约定的队列接口不一致。",
  "Assumed 2 min per waiting person + 1 min remaining for a current call.":
    "按每位等待者 2 分钟、当前叫号剩余 1 分钟估算。",
  "Based on the server queue, with no measured service-duration samples. Excludes travel and your service; not a promise.":
    "基于服务器队列，尚无实测的服务时长样本。不含路程和你的办理时间，不构成承诺。",
  "Assumed 2 min per person + 1 min remaining for the current call.":
    "按每人 2 分钟、当前叫号剩余 1 分钟估算。",
  "Synthetic estimate, not a promise. No measured service samples; excludes travel and your own service time.":
    "模拟估算，不构成承诺。没有实测服务样本，不含路程和你自己的办理时间。",
  "Live Agent issuance is not enabled. No ticket request was sent.":
    "智能体代取号尚未启用，未发送取号请求。",
  "Personal Agent live integration is not available. Use ordinary ticketing.":
    "个人智能体的真实接入暂不可用，请使用普通取号。",

  // Student UI flow errors
  "You already have an active ticket. Close this sheet and open My Ticket.":
    "你已有一个有效号码。请关闭此窗口并打开“我的号码”。",
  "Ticketing is no longer open. No issue request was sent.":
    "取号已关闭，未发送取号请求。",
  "The station or operating date changed. Review a fresh confirmation.":
    "站点或营业日期已变化，请查看新的确认信息。",
  "Recover the previous request outcome before starting another write.":
    "请先恢复上一个请求的结果，再进行新的操作。",
  "Something went wrong. Please retry.": "出了点问题，请重试。",
  "Unable to load the demo.": "无法加载演示。",
  "Unable to refresh. Please try again.": "无法刷新，请重试。",
  "We couldn’t refresh the queue. Your last update may be out of date.":
    "无法刷新队列，上一次的数据可能已过期。",

  // Synthetic Agent / proposals (APPROVAL_USED etc.)
  "This proposal is no longer available. Ask for a new proposal.":
    "此提议已失效，请重新请求一个提议。",
  "This proposal is no longer pending. Ask for a fresh proposal.":
    "此提议已不再等待确认，请重新请求一个提议。",
  "This proposal expired while refreshing. Review a fresh proposal before continuing.":
    "此提议在刷新时已过期，请查看新的提议后再继续。",
  "The queue or operating day changed. Review a new proposal before confirming.":
    "队列或营业日已变化，请查看新的提议后再确认。",
  "This approval expired. Ask for a fresh proposal.":
    "此次审批已过期，请获取新的提案。",
  "The Agent ticket result did not match the confirmed operating day. Recover before another write.":
    "智能体取号结果与确认的营业日不符。再次操作前请先恢复结果。",
  "Wait for Retry-After before recovery.":
    "请等待服务器指定的重试时间后再恢复。",
  "No Agent ticket was recovered. Keep this request blocked; ask support to verify the outcome before trying again.":
    "尚未找回智能体取号结果。请勿发起新请求，先联系支持人员核实。",
  "The proposal is no longer available. Ask again.":
    "该提案已失效，请重新咨询。",
  "This proposal was already confirmed. Check My Ticket.":
    "该提案已确认，请查看“我的票据”。",
  "The confirmed action changed. Ask for a new proposal.":
    "确认的操作已变化，请获取新提案。",
  "This proposal expired. Ask for a new proposal.":
    "提案已过期，请获取新提案。",
  "The queue or operating day changed. Ask for a new proposal.":
    "队列或营业日已变化，请获取新提案。",
  "Ticketing is closed. Ask again when the station is open.":
    "当前已关闭取号，请在驿站开放后再咨询。",
  "New tickets are paused. Ask again when issuance resumes.":
    "当前暂停取号，请在恢复后重新咨询。",
  "You already have an active ticket. Check My Ticket.":
    "你已有有效票据，请查看“我的票据”。",
  "This approval expired. Ask for a new proposal.":
    "此次审批已过期，请获取新提案。",
  "Ticketing or your active ticket changed. Review a new proposal.":
    "取号状态或你的有效号码已变化，请查看新的提议。",
  "The demo assistant is unavailable. You can still get a ticket from Home.":
    "演示助手暂不可用，你仍可在首页取号。",
  "Please enter a valid availability time, such as 3:30 PM.":
    "请输入有效的空闲时间，例如 3:30 PM。",
  "The station is closed. Ticketing is available daily from 2:00 PM to 5:00 PM (Kuala Lumpur time). You can return during the next opening period; I cannot reserve a future ticket.":
    "站点已关闭。每天 14:00 至 17:00（吉隆坡时间）可以取号。你可以在下一个开放时段再来；我无法为你预约以后的号码。",
  "Your class ends after ticketing closes at 5:00 PM. Consider another day between 2:00 PM and 5:00 PM. I cannot reserve a place or promise parcel readiness.":
    "你的课在 17:00 停止取号之后才结束。可以考虑改天 14:00 至 17:00 之间来。我无法为你预留位置，也无法保证包裹已到。",
  "The ticket request outcome is unknown. Refresh to recover this synthetic session; do not request a second ticket.":
    "取号请求结果未知。请刷新以恢复此模拟会话，不要再取第二个号。",
  "The ticket request outcome is unknown. Recover this session before trying any new ticket request.":
    "取号请求结果未知。请先恢复此会话，再尝试新的取号请求。",
  "The queue changed. We’ve refreshed your ticket; review it before trying again.":
    "队列已变化，已为你刷新号码，请确认后再试。",
  "Your ticket changed. Refresh and review its current status.":
    "你的号码已变化，请刷新并查看当前状态。",
  "Your ticket request didn’t go through. No ticket was issued. Please try again.":
    "取号请求未成功，未发放号码，请重试。",
  "New tickets are temporarily paused. Please try again shortly.":
    "新号码暂时停止发放，请稍后再试。",
  "New tickets are temporarily paused. Existing tickets remain readable. Please check the station status again before joining.":
    "新号码暂时停止发放，已有号码仍可查看。排队前请再次确认站点状态。",
  "Ticket issuance is available daily from 2:00 PM to 5:00 PM.":
    "每天 14:00 至 17:00 可以取号。",
  "The ticket request is invalid.": "取号请求无效。",
  "The local request was not valid. No write was sent.":
    "本地请求无效，未发送写入。",

  // Staff live client & auth
  "Another operator already called a ticket. The queue has been refreshed.":
    "其他操作员已经叫了号，队列已刷新。",
  "There are no tickets waiting.": "当前没有等待中的号码。",
  "The ticket or station changed. Review the refreshed queue before trying again.":
    "号码或站点已变化，请查看刷新后的队列再试。",
  "This ticket has expired.": "此号码已失效。",
  "This ticket is no longer being served.": "此号码已不在服务中。",
  "That ticket is no longer being served.": "该号码已不在服务中。",
  "Sign in again to access the staff queue.": "请重新登录以访问工作人员队列。",
  "This account does not have access to the staff queue.":
    "此账号没有访问工作人员队列的权限。",
  "Could not reach the queue service. Check your connection and refresh.":
    "无法连接队列服务，请检查网络后刷新。",
  "The queue service is unavailable. Refresh to try again.":
    "队列服务暂不可用，请刷新重试。",
  "The queue service returned an unexpected response.":
    "队列服务返回了意外的响应。",
  "Could not load the queue. Refresh to try again.":
    "无法加载队列，请刷新重试。",
  "Could not refresh the queue.": "无法刷新队列。",
  "The operation failed. Review the current state and try again.":
    "操作失败，请查看当前状态后重试。",
  "The sign-in service is unavailable. Try again shortly.":
    "登录服务暂不可用，请稍后再试。",
  "Sign-in failed. Check your email and password.":
    "登录失败，请检查邮箱和密码。",
  "Your staff session ended. Sign in again.":
    "工作人员会话已结束，请重新登录。",
  "Could not sign out. Try again.": "无法退出登录，请重试。",
  "A manager must change the station name.": "站点名称需由经理修改。",
  "Approve the exact announcement text again.": "请重新批准公告原文。",
  "The approval expired. Review the text again.":
    "批准已过期，请重新审核文本。",
  "Enter a station display name.": "请输入站点显示名称。",
  "Station not found.": "找不到站点。",
  "Announcement not found": "找不到这条公告。",
  "The next ticket is no longer available. Review the queue.":
    "下一个号码已不可用，请查看队列。",
  "The queue changed. Review the refreshed state and try again.":
    "队列已变化，请查看刷新后的状态再试。",
  "The station is closed.": "站点已关闭。",
  "The remaining shift may be too short to serve everyone. Review a closing notice.":
    "本班剩余时间可能不够服务所有人，请审核一条关门提醒。",
  "Keep an eye on the queue and review a notice if delays continue.":
    "请留意队列，如果持续延误请审核一条通知。",
  "The queue is within expected limits. Continue serving in arrival order.":
    "队列在预期范围内，请继续按到达顺序服务。",

  // Server API messages
  "AI is temporarily unavailable.": "AI 暂时不可用。",
  "Agent data is temporarily unavailable.": "智能体数据暂时不可用。",
  "Agent request timed out.": "智能体请求超时。",
  "Agent tool-call limit reached.": "智能体工具调用次数已达上限。",
  "Invalid Agent tool arguments.": "智能体工具参数无效。",
  "Invalid Agent tool call.": "智能体工具调用无效。",
  // POST /api/agent/consult (Personal Agent consultation)
  "Too many Agent requests": "智能体请求过于频繁",
  "Invalid Agent request": "智能体请求无效",
  "Agent is unavailable; ordinary ticketing still works":
    "智能体暂不可用；普通取号仍可使用",
  "Queue data is unavailable; try again shortly":
    "暂时无法读取排队数据，请稍后再试",
  "You already have an active ticket. Open My Ticket to see it; no new ticket is proposed.":
    "你已有一张有效号票。请在“我的号票”中查看；不会再为你准备新的取号请求。",
  "Station hours are missing or invalid; refresh before confirming.":
    "营业时间缺失或无效；请刷新后再确认。",
  "Queue data is for a different station or operating date; refresh before confirming.":
    "排队数据不属于当前站点或营业日；请刷新后再确认。",
  "Queue information is stale; refresh before confirming a ticket.":
    "排队信息已过时；请刷新后再确认取号。",
  "The estimated call time does not fit a supplied availability window. No slot is reserved.":
    "预计叫号时间不在你提供的空闲时段内。系统不会为你预留名额。",
  "Wait uses an assumed service duration, so timing is uncertain.":
    "等待时间基于假设的服务时长，结果并不确定。",
  "A ticket can be requested now after you review and explicitly confirm the exact action. This does not reserve a pickup time.":
    "你核对并明确确认该操作后即可取号。这并不会预留取件时间。",
  "No ticket request is prepared. Check the warnings and refresh the queue or choose another valid operating day.":
    "未准备取号请求。请查看提示，刷新排队信息或选择其他营业日。",
};

export const zh: Record<string, string> = { ...runtime, ...ui };

// Runtime messages with dynamic parts. `translate` recursively translates the
// captured English fragments.
export const zhPatterns: Pattern[] = [
  [
    /^([\s\S]+) Retry after (\d+) seconds\.$/,
    (m, tr) => `${tr(m[1])}请在 ${m[2]} 秒后重试。`,
  ],
  [/^(\S+) called again\.$/, (m) => `已再次叫号 ${m[1]}。`],
  [
    /^No-show wait saved: (\d+) seconds\.$/,
    (m) => `过号等待时长已保存：${m[1]} 秒。`,
  ],
  [
    /^Operating hours saved: (\S+) daily\.$/,
    (m) => `营业时间已保存：每天 ${m[1]}。`,
  ],
  [
    /^The station is closed\. Daily operating hours are (\S+)\.$/,
    (m) => `站点已关闭。每日营业时间为 ${m[1]}。`,
  ],
  [/^(\S+) skipped\.$/, (m) => `${m[1]} 已过号。`],
  [/^(\S+) completed\.$/, (m) => `${m[1]} 已完成取件。`],
  [
    /^Station is closed or paused; tickets are available only (\S+)–(\S+) Kuala Lumpur time\.$/,
    (m) => `站点已关闭或暂停；仅在吉隆坡时间 ${m[1]}–${m[2]} 可以取号。`,
  ],
  [
    /^Service before (\S+) is unlikely; unfinished tickets expire at closing and do not carry over\.$/,
    (m) =>
      `${m[1]} 前可能轮不到你；未完成的号票会在关门时失效，不会顺延到下一天。`,
  ],
];
