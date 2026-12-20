# 《星际大时代》后端

整个世界的模拟器底座：时间、消息、记忆、金钱、新闻、AI 角色。前端（电脑桌面）以后通过 HTTP 接口接上来。

只需要 Node 24 或更新版本，**不用装任何依赖**。数据库用 Node 自带的 SQLite。

## 跑起来

```bash
cd server
echo "DEEPSEEK_API_KEY=你的密钥" > .env      # 只放本机，.gitignore 已经挡住，不会上传
npm start                                     # http://127.0.0.1:8787
```

存档在 `server/data/saves/slot1.db`（不上传）。换存档：`SAVE_SLOT=别的名字 npm start`。

## 测试

| 命令 | 用不用 AI | 测什么 |
|---|---|---|
| `npm test` | 不用，几秒跑完 | 时钟、消息延迟、已读、谁知道什么、钱守恒、存档读档、世界观 |
| `node live/eval.js` | 真 DeepSeek | 每个 AI 角色在 关/低/高 思考档位下各跑多次，另一个 AI 打分 |
| `node live/chat.js` | 真 DeepSeek | 一段真实聊天：日常、越狱、套话、问不存在的设定 |
| `node live/headline.js` | 真 DeepSeek | 玩家怂恿海盗动手 → 有没有上头条、因果链对不对 |
| `node live/soak.js 7` | 真 DeepSeek | 没人玩的情况下世界自己过 7 天 |

真实测试的结果写在 `live/out/`（不上传）。

## 世界观

所有正式设定在仓库根目录的 `世界观/世界观设定集.md`。改完重启后端就生效。AI 只能补小东西（一家店、一句黑话），不能发明星区、组织、大事件。

## 代码在哪

```
src/
  world.js        世界总控：时钟、调度、玩家操作、给前端的视图
  server.js       HTTP 接口 + 实时推送
  db.js           存档表结构和版本升级
  ledger.js       流水账：发生过的每件事 + 谁知道
  jobs.js         定时任务（按时间顺序执行）
  messaging.js    消息：路上延迟、送达、已读、要不要回
  schedule.js     NPC 作息：睡觉、上班、多久看一次手机
  economy.js      钱：复式记账，总数永远对得上
  judge.js        NPC 想做的事 → 程序判定成没成
  attention.js    算力分档：谁在台前、谁在幕后
  memory.js       NPC 的记忆
  lore.js         设定词条
  canon.js        读世界观设定集
  agents/         各个 AI 角色：NPC、总编辑、路人、记忆整理
  ai/             DeepSeek 接入、每个角色用什么模型和思考档位、提示词、防穿帮
```
