# PR Review #004 — [実装] DOローカルOutbox + Alarm relay + Queue配送を実装する

**PR:** #72
**Date:** 2026-08-22
**Round:** 4回目

## Summary

- Blockers: 0
- Warnings: 10
- Verdict: **APPROVED**（Blocker ゼロ。完了判定は台帳の fix ゼロ）

## レイヤー別ファイル

- Domain: review-004-domain.md（B: 0 / W: 2）
- Application: review-004-application.md（B: 0 / W: 3）
- Adapter / 永続化: review-004-adapter.md（B: 0 / W: 2）
- Worker / Infra: review-004-worker-infra.md（B: 0 / W: 3）

## カバレッジ

- 確認申告ゼロのファイル: なし（`.thread/51/**` は計画・レビュー成果物として全観点がスキップ申告。意図どおり）

## 指摘一覧

### Warnings

**Round 3 の修正が生んだリグレッション（2件）**

- [W-001] `apps/web/app/server.cloudflare.ts:queue()/DLQ の retryAll` — batch 全体の catch が **DLQ の batch にも `retryAll()` を呼び**、`createQueueContainer` の決定的失敗時に DLQ メッセージを恒久破棄する。Round 3 の裁定（DLQ の失敗は `ack`）を entry 側が破っている（Worker W-002）
- [W-002] `apps/web/tsconfig.json:exclude/型生成` — Round 3 で足した `exclude` により `worker-configuration.state.d.ts` が**どの program からも到達不能**になり、state Worker の型検査が0になっている。コメントが示す退避路（明示 import）はグローバルスクリプトなので成立しない（Worker W-001）

**その他**

- [W-003] `apps/web/app/server.cloudflare.ts:138/cross-layer catch` — `queue()` の最外 catch だけログが `retryAll()` の前に無防備で、ログが投げると rejection が `queue()` を抜ける（同スライスの他2箇所は守られていてテストもある）（Application W-001）
- [W-004] `adapters/cloudflare/durableObjectBase.ts:363/worker→root catch` — fail-closed 経路の `await storage.setAlarm(...)` だけ catch 外で、同じ JSDoc の「This never throws.」に担保が無い（Application W-002）
- [W-005] `tuning.ts:6 / durableObjectBase.ts:168 / userDataDurableObject.ts:19/コメント` — 「なぜ #51 でそうしなかったか」を述べるスコープ弁明の JSDoc が本番モジュールに残っている（Application W-003）
- [W-006] `adapters/cloudflare/jobRunner.ts + rowRunner.ts:releaseForNextWakeUp/チャンク上限` — 進捗のコミットと `pending` への解放が別トランザクションになり、AC-12 / `spec/database/index.md` L481 の「同じトランザクション」を字面では満たしていない（#51 はハンドラ0件なので今日は無害）（Adapter W-001）
- [W-007] `adapters/cloudflare/durableObjectBase.ts:runUnitOfWork/migration ゲート` — シーム自身がゲートを走らせないため、後続スライスが `enterRpc()` を忘れると fail-closed をすり抜けて書き込みが通る（Adapter W-002）
- [W-008] `docs/runtime_cloudflare.md + README.md/docs` — 旧 D1 本文が残ったまま警告バナーが差分の経緯を列挙し、README が同じ但し書きを3回繰り返している（Worker W-003）
- [W-009] `domain/identity/__tests__/eventTypeRoster.test.ts:74/テスト実効性` — 常設ゲートが `identity.` 接頭辞の型しか見ておらず、その限界が限界節に書かれていない（`"memo.created"` は落ちない）（Domain W-001）
- [W-010] `domain/common/event.ts:11-15/限界記述の不正確さ` — 「送信材料 RPC のガード」を「DO 自身の表から読み戻した id」に数えているが、その id は Queue を往復して RPC 引数として戻る値（機能上の欠陥は無い）（Domain W-002）
