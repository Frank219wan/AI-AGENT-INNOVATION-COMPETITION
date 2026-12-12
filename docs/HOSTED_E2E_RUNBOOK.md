# 线上（hosted）端到端测试清单 — 11 Dec 2026 下午

目标：在营业时间 14:00–17:00（Asia/Kuala_Lumpur）内，用 hosted Supabase `parcelflow-dev`（ref `hbrlydegfhpcxgpwfmxg`）跑通完整流程，并留下比赛证据。
流程：学生直接取号 → Personal Agent 在学生确认后取号 → 员工叫号 / 重呼 / 完成（可选：过号等待时长到后过号，默认 180 秒）→ 暂停 / 恢复取号 → 公告人工确认后发布。

脚本：`scripts/hosted-e2e.mjs`。它只走公开 HTTP API（和学生、员工一样），不读 service-role key，不创建 Auth 用户，证据文件里不写 token、cookie、密码或 JWT。

线上网址（Vercel 生产）：**https://parcelflow-ai.vercel.app**（旧网址 https://ai-agent-innovation-competition.vercel.app 仍可访问，但比赛材料和测试统一用新网址）。
直接测线上站点时，把网址作为第一个参数传给脚本，例如：

```bash
pnpm e2e:hosted -- https://parcelflow-ai.vercel.app --preflight
```

不传网址时默认测本机 `http://localhost:3000`（`pnpm build && pnpm start`）。

## 0. 原则

- 不在聊天、截图、提交里出现任何密钥或密码。员工密码只在终端用 `read -s` 输入。
- 只用合成数据。脚本发布的公告写明 "synthetic message, please ignore"。
- 昨晚已推 006–008 并建好 staff.demo / manager.demo，今天只复核，不重做。
- 全流程前队列必须为空（没有 called，也没有 waiting），否则脚本拒绝运行。

## 1. 上午 / 任何时间：预检（只读，约 10 秒）

在 Mac 的 `/Users/wansiyu/Desktop/AI黑客松`：

```bash
git fetch origin && git checkout main && git pull   # 合并本脚本 PR 后
pnpm install
npx supabase migration list --linked                # 复核：001–008 本地/远端两列都有
pnpm build && pnpm start                            # 生产模式，读取 .env.local（hosted）
```

另开一个终端：

```bash
read -s E2E_STAFF_PASSWORD; export E2E_STAFF_PASSWORD      # 输入 staff.demo 的密码
read -s E2E_MANAGER_PASSWORD; export E2E_MANAGER_PASSWORD  # 可选，manager.demo
pnpm e2e:hosted -- --preflight
```

预检通过应看到（营业时间外）：

- [ ] app health / hours / 公共队列 200（说明 app 连上 hosted DB）
- [ ] staff.demo 登录成功，`/api/staff/queue` 200 且 role=staff（006 + staff_members 正常）
- [ ] manager.demo 登录成功，role=manager（如设置了密码）
- [ ] 匿名可读 `station_realtime`，只有 3 列（007 正常）；Realtime 订阅 SUBSCRIBED
- [ ] 营业时间外 `POST /api/tickets` → 409 STATION_CLOSED（B1）

若失败：`.env.local` 的 `NEXT_PUBLIC_SUPABASE_URL` 必须是 `https://hbrlydegfhpcxgpwfmxg.supabase.co`；`PARCELFLOW_MOCK_API` 必须为 false；服务端需有 `SUPABASE_SERVICE_ROLE_KEY`、`TICKET_TOKEN_ACTIVE_KEY_VERSION`、`TICKET_TOKEN_HMAC_KEY_V1`（32 字节 base64url）。

## 2. 下午 14:05 之后：全流程（约 1 分钟；带过号约 4 分钟）

```bash
pnpm e2e:hosted -- --with-skip      # 推荐：含过号（B5，等待站点设置的过号时长，默认 180 秒）
# 时间紧：pnpm e2e:hosted            # 不含过号，B 直接完成
```

脚本覆盖的检查（全部应为 PASS）：

| 环节                  | 检查点                                                                                                                                                                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 学生 A 直接取号       | 跨站 403；201 waiting；no-store；同 key 重放 200 同票；再取号 409 ACTIVE_TICKET；`/api/tickets/me` 找回；私有链接 200                                                                                                                         |
| 学生 B Personal Agent | 无真实批准 403 APPROVAL_REQUIRED；学生确认 → issue-approval 201；他人浏览器不能用该批准；issue-ticket 201；peopleAhead=1；同 key 重试 200 同 token；批准复用 409 APPROVAL_USED                                                                |
| 学生 C 取消           | 取号 201 → cookie 取消 200 cancelled                                                                                                                                                                                                          |
| 员工                  | FIFO 为 [A, B]；call_next 叫 A；同 key 重放；第二次 call_next 409 CALLED_TICKET_EXISTS；学生页显示 called；recall 保留 calledAt；过号等待时长内 skip 409 NO_SHOW_TIMER；旧版本 complete 409 STALE_VERSION；complete 200；学生页显示 completed |
| Agent 票叫号          | call_next 叫 B；学生页 called；（`--with-skip`）计时器 = 站点过号等待时长（默认 180 秒），到时 skip 200，学生页 skipped                                                                                                                       |
| 暂停 / 恢复           | pause 200；暂停中取号 409 ISSUANCE_PAUSED；resume 200 open                                                                                                                                                                                    |
| 公告                  | 批准 201；改文字后发布 403 APPROVAL_REQUIRED；原文发布 201；公共队列显示公告                                                                                                                                                                  |
| Realtime              | 每次变更 5 秒内收到版本提示，记录延迟                                                                                                                                                                                                         |

脚本结束时会自动：恢复取号（如果是它暂停的）、完成或取消它自己留下的票。

## 3. 证据

- 输出在 `evidence/hosted-e2e-<mode>-<KL时间>.json` 和 `.md`（时间、commit、每项 PASS/FAIL、HTTP 状态、耗时、Realtime 延迟）。
- 拷贝到项目文件夹 `AI黑客松/evidence/`，供 M6 和比赛材料引用。
- 建议同时录屏终端（全流程约 1–4 分钟），并在 Supabase Dashboard 截一张 `queue_events` 表（含 actor_type=agent 的 issue 记录）。截图前确认画面里没有密钥。

## 4. 出问题时

| 现象                                   | 处理                                                                                                                              |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `STOP Supabase URL is not project ...` | `.env.local` 指向了别的项目，先改正                                                                                               |
| `queue empty before full run` FAIL     | 队列里有残留票，用员工 API 完成或学生取消后重跑                                                                                   |
| `station open for full run` FAIL       | 不在 14:00–17:00 或处于暂停；暂停时用 `/api/staff/issuance` 恢复                                                                  |
| 单个 Realtime 提示超时                 | 记录下来，不影响队列正确性；若全部超时，检查 Dashboard → Database → Publications 里 `supabase_realtime` 是否含 `station_realtime` |
| 429                                    | 同一浏览器每分钟最多 5 次取号尝试；等 1 分钟后重跑                                                                                |
| 中途中断                               | 再跑一次 `--preflight` 看队列状态，清理后重跑全流程                                                                               |

## 5. 已在本地演练

11 Dec 上午在本地 `supabase start`（001–008 + 时钟前移到营业时间）上跑过：全流程含 `--with-skip` 56/56 通过，营业时间外预检 11/11 通过，证据文件中没有 token / cookie / JWT。hosted 结果以下午实测为准。
