# 指摘台帳 — Issue #38

**ラウンド:** R1（1周目。継承すべき既出指摘は無い）
**方針フェーズ:** 実施（本ファイルは方針のみ。修正の実行は別担当）

## 判定の運用規則（本 Issue 固有）

本 Issue の**成果物そのものが runbook（ドキュメント）**であるため、`fix` / `fix-editorial` は「触るファイルがコードかドキュメントか」では分けない。

- **`fix`** — 記述された**事実が現物と違う**、または**書かれるべき内容が欠けている**。読み手の行動が変わる
- **`fix-editorial`** — 事実は正しく、**文言・記法・重複の整理**に閉じる。読み手の行動は変わらない

## 台帳

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `docs/runtime_cloudflare.md:17,915/実装済み RPC の本数と呼び出し元` | R1 | fix | 実装は3本で正しいが `readSchemaVersion` には呼び出し元がある（`apps/web/app/server.cloudflare.ts:96`）。実体3値の唯一の worked example が誤り | 0 |
| `docs/runtime_cloudflare.md:445/8.3–8.5 の実装済み本数` | R1 | fix | 8.3–8.5 の7エントリ中の実装済みは2本。同文書 `:485`「Two of the three」と直接矛盾 | 0 |
| `docs/runtime_cloudflare.md:765,766,772,773/backoff 曲線の確定根拠` | R1 | fix | 実計算で 2+4+8+16 = 30 秒（ADR-008 の 31 秒は 1+2+4+8+16）。cap 300,000 は attempt ≥ 9 まで到達せず maxAttempts=5 では一度も効かない。application B-001 と同一指摘 | 0 |
| `docs/runtime_cloudflare.md:705,735-746/PITR 退会禁止の相互参照` | R1 | fix | 11.2 → 11.3、11.3(a) → below の双方が空を指す。`spec/database/index.md:902` が委ねる承認手続きが未記述で AC-30(a) を満たさない | 0 |
| `docs/runtime_cloudflare.md:219-232/4.1 第1手順の前提` | R1 | fix | `Pulumi.{staging,production}.yaml` は `REPLACE_WITH_CF_ACCOUNT_ID` ほか5値がプレースホルダのまま。Available と宣言した手順が第1歩で止まる | 0 |
| `docs/runtime_cloudflare.md:67/D1 era 検出語の literal` | R1 | fix | 4語の literal が書かれておらず、素直に引く `processed-events` は `backend_implementation_example.md:294,460` を返す。9.2 と非対称 | 0 |
| `docs/runtime_cloudflare.md:173,177/3章の「the three」` | R1 | fix | `:173` と `:177` が異なる集合を「三つ目」と数えている。`.dev.vars.example:40-42` の数え方は後者 | 0 |
| `docs/runtime_cloudflare.md:292,299/5章「all three are settable」` | R1 | fix | Queue maximum retry period は派生値で設定項目ではない（表と `:297` 自身がそう書いている） | 0 |
| `docs/runtime_cloudflare.md:33-49/トポロジ図の consumer の矢印` | R1 | fix | 矢頭が state Worker → request Worker を直結して見え、「Queue が唯一の transport」と食い違う | 0 |
| `docs/runtime_cloudflare.md:189-195,221-248/cwd と認証の前提` | R1 | fix | 同一コードブロック内で cwd が混在（`wrangler` は `apps/web` 相対、`pulumi`/`pnpm` はルート相対）。B-005 と同一原因なので統合 | 0 |
| `docs/runtime_cloudflare.md:84/render スクリプトの引用` | R1 | fix | 現物 `render-wrangler.ts:73` は `--show-secrets` を付ける。手で再現すると出力が変わる | 0 |
| `docs/runtime_cloudflare.md:307,331/解決先の無い "this issue"` | R1 | fix-editorial | 事実は正しいが変更の経緯であり運用手順ではない。規則だけに縮める | 0 |
| `docs/runtime_cloudflare.md:856/CLOSED 済み #58 への参照` | R1 | fix-editorial | #58 は CLOSED（確認済み）。AC-39 は満たしているので、過去形へ直すだけ | 0 |
| `alarmSchedule.ts:7-58/nextAlarmTime の JSDoc 消失` | R1 | fix-editorial | 定数挿入で関数の JSDoc が定数のものになり、冒頭1文が `readonly string[]` に不成立。ブロックを2つに割る | 0 |
| `alarmSchedule.integration.test.ts:120-129/EQP の位置ベース対応` | R1 | fix | クエリが増えた側を検知できない。既存 `it` の中に `toHaveLength` を1行足す（新規ケースは足さない） | 0 |
| `複数/機構説明の写し7箇所` | R1 | fix-editorial | 縮めるのは `schema/plan.ts` と2つのテストコメントのみ。runbook と spec 2本の写しは AC-20 / AC-21 が要求しているので削らない（application W-006 との裁定は下記） | 0 |
| `alarmSchedule.integration.test.ts:118-120,151/時点参照と SCAN の矛盾` | R1 | fix-editorial | 「before this issue's fix」を時点非依存へ。`not.toContain("SCAN")` が補助条件であることを半行で添える | 0 |
| `schema/plan.ts:56-61/v1 拡張規則の限界が規則の隣に無い` | R1 | fix-editorial | 既存オブジェクトの**定義変更**には `IF NOT EXISTS` が届かない。CLAUDE.md「限界を規則の隣に自分の文で」— 参照で代替しない | 0 |
| `docs/runtime_cloudflare.md:765,766/backoff 曲線（application）` | R1 | fix | runbook B-003 と同一。統合して1単位で直す | 0 |
| `spec/usecases/identity.md:11/「暫定値」の残存` | R1 | fix | 本 PR が `identity/tuning.ts` を「settled」にして作った矛盾。文の書き替えのみで行を足さない。**C3 の4点を超えるため要確認** | 0 |
| `docs/runtime_cloudflare.md:767,768/tier 1・tier 2 の確定根拠` | R1 | fix | 「derived, pending the spike」だけで導出が runbook のどこにも無い。ADR-008 に導出（20×100=2,000 行/ジョブ ≒7 ms 等）がある。`.thread/` は残る記録ではない | 0 |
| `docs/runtime_cloudflare.md:762/relayMaxRowsPerPass の根拠` | R1 | fix | relay は1行1 `send()` なので consumer の `max_batch_size` は producer を縛らない。ADR-008 の根拠（ネットワーク上限）へ差し替え | 0 |
| `identity/tuning.ts:18-21/reservationTtlMs「導出」の説明` | R1 | fix-editorial | 値は固定リテラルで曲線に追随しない。動くのは下限のみ。runbook 12.2 の書き方が正しいのでそちらへ揃える | 0 |
| `delivery/types.ts:149-153/QuarantinedEventCursor の Limit` | R1 | fix-editorial | `durableObjectBase.ts:299` の `?? 0` でカーソルが 0 へ潰れる点を limit に足す。**`?? 0` 自体の変更は採らない**（NULL は同一文で書かれるので発生しない。過度に防御的） | 0 |
| `docs/runtime_cloudflare.md:811,823/スロットル窓の制約の並記` | R1 | fix | `spec/database/index.md:786` の制約（窓 < リセットトークン TTL）と現行値での成立、検査が無いことが並記されていない。CLAUDE.md の「限界を並記」に当たる | 0 |
| `docs/runtime_cloudflare.md:754/32値の写しであることの明示` | R1 | fix-editorial | 値は全件一致（確認済み）。`:754` に「正本は `tuning.ts`、この表は写し」を1文足す。**テスト追加案は採らない**（plan「テストは1本も足さない」） | 0 |
| `delivery/tuning.ts:245-247/制約1の理由が実体と噛み合わない` | R1 | fix-editorial | 「re-driving from the DLQ」は実在しない操作。runbook `:806` の実体非依存の言い方へ JSDoc とテストコメントを揃える（乖離は書かない） | 0 |
| `spec/database/index.md:1027,1030/索引利用表の食い違い` | R1 | fix | ADR-028 の前提「#84 が閉じる範囲に入る」は**偽**（#84 本文の射程は `:457` / `:1026` のみで、修正形は「spec を1文字も動かさなくてよい」）。**ADR 逸脱のため要確認** | 0 |
| `spec/database/index.md:506-515/素朴形のコードブロック` | R1 | fix | `:517` が根拠として参照するブロックが、`:517` 自身が否定する形をそのまま示す。ブロック内2行の書き替えで行は増えない | 0 |
| `spec/database/index.md:480/強調記法の破れ` | R1 | fix-editorial | `。****relay` と `****` が連続し閉じ側になれない。書き替え時に空白が落ちたもの | 0 |
| `alarmSchedule.integration.test.ts:3491-3522/EQP テストの TC ID 欠落` | R1 | fix | 台帳が判定点を3点へ広げたのに、新設の `describe`/`it` だけ TC ID を持たず台帳から辿れない。名前だけの修正 | 0 |
| `.thread/38/testing.md:548/全数ゲートの期待件数` | R1 | fix-editorial | 45 はどこにも対応しない数（`research.md` は 57）。手順どおり回すと必ず不一致になる | 0 |
| `.thread/38/adr.md:588 / steps.md:72/章番号 8.5 → 8.6` | R1 | fix-editorial | 実際の runbook は 8.5 が `poison`、8.6 が DLQ。ADR-024 は既に 8.6 と正しく書いている | 0 |

## 逆方向の裁定

- **adapter W-003（写しが7箇所）と application W-006（32値の二重管理）** — どちらも「写しを減らせ」で方向は同じ。ただし **runbook が値と機構を載せること自体は AC-15 / AC-20 / AC-21 が要求している**（plan.md 受け入れ基準）。したがって**写しは減らさず、「正本はコード側の宣言であり、この表・この節は写しである」という限界を1文で並記する**方を採る（CLAUDE.md「保証にはテストか型か、限界を自分の文で」）。写しを実際に縮めるのは、AC が要求していない `schema/plan.ts` と2つのテストコメントに限る。

## ラウンドブロック

R1: 新規 33 / fix 20 / fix-editorial 13 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 実施）

fix内訳: runbook 11 / adapter 1 / application 5 / spec 3
