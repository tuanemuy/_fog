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

---

# R2（2周目）

**継承:** R1 の33件と Key が完全一致する指摘は **0 件**。R2 の27件はすべて新規として審議した（同じファイル・同じ節を指すものはあるが、いずれも主張する命題が R1 と異なる。個別の関係は理由欄に記す）。

## 台帳

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `docs/runtime_cloudflare.md:291-293/スキュー期間の焼き切り機構の帰属`（runbook B-001） | R2 | fix | 現物確認: `migrationGate.ts:125` の判定は `meta.schema_version > input.plan.targetVersion` だけで、`plan` は DO を所有する state Worker 自身のバンドル由来 — request Worker の世代は比較に入らない。焼き切りはロールバック（と state Worker 自身の版の伝播窓）の帰結であり、2 Worker のスキューの帰結は `queueHandlers.ts:117-124` の「未知の `event.type` を retry → DLQ」である。**AC-6 / ADR-024 の文言に触れるため要確認** | 0 |
| `docs/runtime_cloudflare.md:738,746-751/PITR 必須ステップの実装状況`（runbook B-002） | R2 | fix | 現物確認: `session_epoch` は `schema/userData.ts:40` に、`failed_attempts` / `next_attempt_allowed_at` は `schema/identityDirectory.ts:68-69` に実在する。不在は `ai_client_connections`（実装ツリーに0件）と `password_reset_tokens`（`identityDirectory.ts:14`）の**2つ**。「tables」も外れ（2つは列） | 0 |
| `docs/runtime_cloudflare.md:451-455/7.5 の Reality マーカー欠落`（runbook W-001） | R2 | fix | `sweep-reset-tokens` は handler も投入元ユースケースも未実装なので記述の挙動は今日1度も起きない。冒頭 `:7` / `:20` の読み方の規約に対して 7.3 / 7.4 と非対称。内容は AC-29 が要求しているので削らず、マーカーと限定1文を足す | 0 |
| `docs/runtime_cloudflare.md:929/リセットトークン TTL 短縮手順の失敗範囲`（runbook W-002） | R2 | fix | 検算: `queueMaxRetryPeriodMs + dlqRetentionMs = 900,000` なので `resetTokenTtlMs` を 900,000 以下に下げると `createDeliveryTuning` が `CONFIGURATION_ERROR` を投げる。同文書 12.3 が制約を正しく書いているのに手順側に反映が無い | 0 |
| `docs/runtime_cloudflare.md:881,963,581/spec との乖離を本文に書いている`（runbook W-003） | R2 | fix | 冒頭 `:22` の自己宣言・CLAUDE.md「never recorded in the docs」・plan.md:123・ADR-019 (3) のいずれにも反する。3箇所とも「性質 + Issue 番号」に削る（削除であって行は増えない） | 0 |
| `docs/runtime_cloudflare.md:807/予約 TTL 床の依存先`（runbook W-004 = application W-003） | R2 | fix | 現物確認: `identity/tuning.ts:90-100` の `totalBackoffMs` が読むのは `jobsMaxAttempts` / `jobsBackoffBaseMs` / `jobsBackoffMaxDelayMs`。今日両曲線が同値なので数字だけ一致している。12.2 `:835` は正しく、誤りはこの1行 | 0 |
| `docs/runtime_cloudflare.md:639-643/9.2 の grep 期待出力`（runbook W-005） | R2 | fix | 実行確認: `git grep -n "message.body" -- apps/web/app/worker` は**5行**返り、`queueHandlers.ts:79` は JSDoc の散文（`.` がワイルドカードとして当たる）。記載の期待に含まれていない | 0 |
| `docs/runtime_cloudflare.md:424,877,505,852,775/次の編集者宛の指示と本 PR の変更履歴`（runbook W-006） | R2 | fix-editorial | 事実は正しく、読み手の行動は変わらない。前2者を現在形の事実へ、後3者は断定だけ残して禁止文を落とす。`:852` は spec の全数宣言（制約2本）を守る断定なので**断定側は残す** | 0 |
| `spec/usecases/identity.md/C3 の4点外の spec 編集`（runbook W-007） | R2 | wont-fix | **ADR-030 で決着済み**（C3 の範囲を5点目まで認める）。前提の再確認: ADR-030 は `adr.md:926` に実在し、R1 でメインが裁定済み。なお ADR-030 の点数勘定の破れは spec W-004 が別途拾う（場所の行番号 `:622` も現物 `:11` と食い違うが、実体は同じ書き替え） | 0 |
| `docs/runtime_cloudflare.md:474/state Worker の fetch handler`（runbook W-008） | R2 | fix | 現物確認: `apps/web/app/worker/cloudflare/state.ts:21-25` は 404 を返す `fetch` を持つ。文字どおりには偽で、#80 の実装者が契約として読む節。**同じ文が `state.ts:16` の JSDoc にもあり、そちらを含めるかは要確認** | 0 |
| `README.md:55/per-stage チェックリストの所在`（runbook W-009） | R2 | fix | 現物確認: `wrangler.state.staging.toml.tpl` のヘッダは「描画元」「request より先にデプロイ」の2点のみで、6手順は request 側 `.tpl` にしか無い。同 README `:84` は正しく単数形 | 0 |
| `alarmSchedule.integration.test.ts:111 / schema/plan.ts:88-90 / runbook:424/「唯一の検知手段」の射程`（adapter W-001） | R2 | fix | 現物確認: `schema.integration.test.ts:75-83` は索引名の配列を `toEqual` で完全一致比較しており、**削除も改名もそこで赤くなる**。唯一なのは「名前も本数も変えずにプランだけ壊す改変」（索引の列構成・部分述語の変更、runnable 側の冗長述語の削除）に限る。同一 PR 内の2コメントが正面から矛盾している | 0 |
| `schema/plan.ts:63-67/定義変更が既存 DO に届かない機構`（adapter W-002） | R2 | fix | 現物確認: `runMigrationGate`（`migrationGate.ts:143-144`）は `step.version <= meta.schema_version` を読み飛ばすので、v1 済み DO では `CREATE INDEX IF NOT EXISTS` の行が**そもそも実行されない**。「`IF NOT EXISTS` が黙って何もしない」場面は発生せず、読み手が「外せば再適用される」と誤結論しうる。runbook `:332` の同じ機構説明も同時に揃える | 0 |
| `spec/database/index.md:1032/索引利用表の runnable 側が素朴形`（adapter W-003 = spec W-001） | R2 | fix | 本 PR が `:508-511` / `:517` で「素朴形では `*_completed_idx` に落ちる」と訂正した当の命題を、同ファイルの索引全数表がそのまま示している。R1 の `:1027` / `:1030`（ADR-029）は lease 側の用途セルで別行 — 同ファイルの取り残し。セル内の書き替えのみで行は増えない | 0 |
| `alarmSchedule.ts:10-16/正本宣言の段落が写しを9つ目にした`（adapter W-004） | R2 | wont-fix | **R1 の裁定を維持する。** R1 は「写しは AC-20 / AC-21 が要求しているので減らさず、『正本はコード側の宣言でこれは写しである』という限界を1文で並記する」と裁定し、追加された段落は**その限界の並記そのもの**である。方針を反転させる理由が R2 に無い（**要確認**として上げる）。ただし段落内の「the two integration tests」という数を持たない指示だけは adapter W-001 の修正に相乗りさせて数を落とす | 0 |
| `delivery/tuning.ts:5-17/「settled by derivation」の根拠列挙が閉じた形で偽`（application B-001） | R2 | fix | 27フィールドを全数で数え直して確認: A（プラットフォーム上限）4本 / B（構築時制約に名前が現れる）4本 / C（#37 の実測）2本で、残る 17 本はどれにも当たらない。しかも**同じファイルの2段落先（`:29-37`）が第4のカテゴリ「wrangler config の写し」を自ら書いている**。閉じた宣言を開いた形に落とす。**3文書が逆のことを言うという主張も真**（`tuning.ts:5-11` は #37 の実測、`:90-99` は tier 3 = bind 上限、`spec/database/index.md:480` は「プラットフォーム上限からの導出」） | 0 |
| `delivery/tuning.ts:29-37/「held by config review」`（application W-001） | R2 | fix | 現物確認: `wranglerConfig.test.ts:234-250` が `REQUEST_CONFIGS` 全本に対し `max_retries` / DLQ `max_retries` / `max_batch_timeout` / `retry_delay ?? 0` の4値を assert している。人手のレビューではなくテストが持っている。CLAUDE.md の保証則は「テストがあるなら名指す」方向 | 0 |
| `delivery/types.ts:150-159/`completed_at` の nullability を型・テスト・Issue のいずれも持たずに記録`（application W-002） | R2 | wont-fix | **R1 の判定を維持する。** R1 は「`NULL` は同一文で書かれるので発生しない。`?? 0` 自体の変更は過度に防御的」と裁定し、限界の並記（R1 の fix-editorial）だけを採った。追跡 Issue の起票は「gap が実在する」ことを前提にするが、R1 はそれを否定している。判断が割れうるので**要確認**として上げる | 0 |
| `docs/runtime_cloudflare.md:807/予約 TTL 床の依存先（application）`（application W-003） | R2 | fix | runbook W-004 と同一箇所・同一原因。統合して1単位で直す | 0 |
| `delivery/tuning.ts:52-55 / runbook:824,322/床 90,000 ms に固定が無い`（application W-004） | R2 | fix-editorial | 主張は正しい（`tuning.test.ts:77-83` は不等式だけを assert し値に触れない）。ただし plan.md:132「テストは1本も足さない」を採るので、**テスト追加案は採らない** — 「今日の宣言値から計算した値である」という限界を JSDoc と runbook に1句足す方を採る | 0 |
| `delivery/tuning.ts:247-248 / tuning.test.ts:25-26 / runbook:847/制約1の根拠が実在しない経路`（application W-005） | R2 | fix-editorial | 「a delivery that takes the whole budget」は主語が実在しない（`handleDlqBatch` は全件 ack し DLQ からメールは出ない）。R1 は旧文「re-driving from the DLQ」を実体非依存へ揃えよと裁定したが、置いた新文が別の実在しない経路になった。`tuning.ts:158-162` が自ら書く「ハンドラに届くまでの最悪齢」の言い方へ揃える（乖離は書かない） | 0 |
| `spec/usecases/identity.md:11/(ii) の「不等式からの導出」と末尾一文の射程`（application W-006） | R2 | fix | 現物確認: `identity/tuning.ts:17-24` は「宣言値は床に追随しない固定リテラル」と書き、3,600,000 は床 62,000 の58倍。spec だけが「導出」と読める。編集対象の行は ADR-030 が既に認めた5点目なので、追加の範囲拡大にはならない。末尾「測定の材料は存在しない」の射程を (iii) に限定する | 0 |
| `docs/runtime_cloudflare.md:826-828/「measured Cloudflare Queue ceiling」の出所`（application W-007） | R2 | fix | 現物確認: `delivery/tuning.ts:173-179` は「miniflare's queues broker: `MAX_MESSAGE_BATCH_COUNT` / …」と出所を書いている。測ったのは本番の Queue ではない。同章 12.6 / 12.7 は出所と限界を明記しており、この3行だけが基準を外している | 0 |
| `spec/database/index.md:1032/索引利用表（spec）`（spec W-001） | R2 | fix | adapter W-003 と同一行・同一原因。統合して1単位で直す | 0 |
| `spec/database/index.md:480/spike の確定根拠の provenance`（spec W-002 = application B-001 (b)） | R2 | fix | `adr.md:262` / `runbook:809` / `delivery/tuning.ts:9-14` はいずれも「プラットフォーム上限**と1件の過去実測（#37）**」で揃っており、spec だけが後半を落としている。落ちているのは tier 2 そのもの。1語ぶん広げるだけで行は増えず、AC-22 の趣旨も壊れない | 0 |
| `.thread/38/adr.md:873/ADR-028 の見出しに却下印が無い`（spec W-003） | R2 | fix-editorial | 同ファイル `:11` が「却下・撤回した ADR は印を付けて残す」と宣言し、ADR-002/003/004/007/009 は実際に持つ。ADR-028 だけが欠き、`grep '^## '` する読み手には live に見える。見出し1行 + blockquote 1行 | 0 |
| `.thread/38/testing.md:149 / adr.md:942/spec 訂正の最終範囲と検証手順`（spec W-004） | R2 | fix | 実害があるのは testing.md 側 — **出荷された spec 変更のうち `:1027` / `:1030` / `:471` と `spec/usecases/identity.md:11` の4箇所が、AC でも確認手順でも1つも検証されない**。ADR-030 の「4点から5点へ。広げたのはこの1点だけ」も ADR-029 が先に広げている以上偽。`plan.md` / `steps.md` は着手時点の契約として据え置き、ADR 側に最終範囲を1行でまとめる | 0 |

## 逆方向の裁定（R2）

- **adapter W-004 と R1 の裁定** — R1 は「写しを減らさず、正本の所在と限界を1文で並記する」を採り、その並記が `alarmSchedule.ts:10-16` として実装された。R2 の W-004 は**その並記そのものを「9つ目の写し」として削除**せよと言う。**R1 の裁定を維持する** — 写しの存在は AC-15 / AC-20 / AC-21 が要求しており、R2 は AC 側を動かす根拠を出していない。したがって W-004 は `wont-fix`。ただし段落内の「the two integration tests」が数を持たない指示である点だけは正しいので、adapter W-001 の修正に相乗りさせて落とす。
- **application B-001 (b) と spec W-002** — どちらも `spec/database/index.md:480` を指し、方向は同じ（「プラットフォーム上限からの導出」だけでは偽）。**spec W-002 の書き替え（「プラットフォーム上限と1件の過去実測（#37）からの導出」）を採る** — 行が増えず、`adr.md:262` / `runbook:809` / `tuning.ts:9-14` の3者と一語一句そろい、AC-22 の文言からの逸脱が最小だからである。application B-001 (b) の「tier 3 は上限・tier 1 / tier 2 は #37 からの見積り」という細分は、行を足さずに収まる場合にだけ採る。

## ラウンドブロック

R2: 新規 27 / fix 20 / fix-editorial 4 / wont-fix 3 / defer 0 / 継承 0（方針フェーズ: 実施）

fix内訳: runbook 9 / adapter 3 / application 5 / spec 3

---

# R3（3周目）

**件数の実態:** 4観点の生の指摘は **24 件**（runbook B2/W6・adapter B1/W3・application B1/**W7**・spec B2/W2）。application レビューの Summary は「Warnings: 6」と書いているが本文は W-001〜W-007 の **7 件**を挙げている（Summary 側の数え落とし）。重複4組を統合して **20 件**を審議した。

**統合した重複（4組）:**

- runbook B-001 = application B-001 —— `docs/runtime_cloudflare.md:328` / `:837` の「90,000 ms の床は pin されていない」
- adapter W-003 = application W-001 —— `delivery/types.ts:157-160` の「non-null として読んでよい」と `?? 0` の同居
- adapter W-001 = spec W-002 —— `spec/inventory/adapter.md:167` の4本の列挙が素朴形のまま
- application W-007 = spec B-002 —— `plan.md:132`「テストは1本も足さない」と出荷された2本

**継承:** Key が完全一致する既出は 0 件。ただし `alarmSchedule.ts:10-16` の段落削除要求だけは R2 adapter W-004 と**同一ファイル・同一行・同一命題**なので継承として扱う（再指摘 3）。

**再指摘 3 到達（エスカレーション対象、4件）:** 下表の「再指摘」欄が 3 のもの。いずれも ADR で決着させ、以後のラウンドで蒸し返さない。

## 台帳

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `docs/runtime_cloudflare.md:328,837/90,000 ms の床が「pin されていない」`（runbook B-001 = application B-001） | R3 | fix | 現物確認: 本 PR が `delivery/__tests__/tuning.test.ts` に `QUEUE_RETRY_FLOOR_MS = 90_000` を両側から留める2本を足しており、「not itself pinned anywhere」「goes stale in silence」は同一 PR 内の `tuning.ts:67-71` の JSDoc と正面から矛盾する。**テストのほうが強い担保なので runbook を実態へ合わせる**（逆向きは採らない） | 1 |
| `docs/runtime_cloudflare.md:603,581/DLQ のログ行が「Workers Logs に残る」`（runbook B-002） | R3 | fix | 実行確認: `grep -rn observability apps/web/wrangler*` は **0 件**（6本すべてに `[observability]` が無い）、`gh issue view 22` は **OPEN**。章8 の唯一の残余を実体より強く書いており、章14 に追跡行も無い | 0 |
| `docs/runtime_cloudflare.md:831/pruneMaxRowsPerPass の 100-bind 根拠`（runbook W-001） | R3 | fix | 現物確認: `rowRunner.ts:341-358` の `pruneCompleted` は `DELETE … WHERE key IN (SELECT … LIMIT ?)` で **bind は件数に依らず常に3個**。同関数の JSDoc 自身が「the 100-parameter ceiling is not in play」と書いており、章12冒頭の4形式の分類にも反する（判断値であって上限ではない） | 0 |
| `docs/runtime_cloudflare.md:829,838/「constraint 1 / 2 from above」の前方参照`（runbook W-002） | R3 | fix-editorial | 現物確認: 番号が振られるのは 12.3（`:856`）だけで、12.1（`:812`）より**後ろ**。読み手が上へ探して見つからないが、行き先は同章内なので行動は変わらない。`constraint 2 (12.3)` の形へ | 0 |
| `docs/runtime_cloudflare.md:330,668/WAF ルールの実体3値が2つある`（runbook W-003） | R3 | fix | 現物確認: 章5 が `both are Available`、9.4 が `Reality: None (#18)`。冒頭の規約（マーカーが答えるのは1問だけ）を同じ対象で2度破っている。9.4 を唯一のマーカー保持者にする | 0 |
| `docs/runtime_cloudflare.md:488/operator ハンドラの設置場所`（runbook W-004） | R3 | fix | 現物確認: diagnostic handler（`DIAGNOSTIC_PATH` / `handleDiagnostic`）は `apps/web/app/server.cloudflare.ts:46,77` にあり `app/worker/cloudflare/` には無い。#80 が契約として読む節なので、モジュールと配線点を分けて書く | 0 |
| `docs/runtime_cloudflare.md:538/requeue が書く列数`（runbook W-005） | R3 | fix | 現物確認: `durableObjectBase.ts:338-341` の `UPDATE` は `status, next_run_at, attempt, completed_at, owner_token` の **5列を1文で書く**。「4列」と直後の `owner_token` 再発行が同居している。コード側 JSDoc も同時に揃える | 0 |
| `docs/runtime_cloudflare.md:486,708,898,457/次の編集者への指示・編集判断の弁明`（runbook W-006） | R3 | fix-editorial | **同族の3回目**（R1 `:307,331` / R2 `:424,877,505,852,775`）。方針は毎回同じで、残っている箇所だけが変わっている。**今回で打ち切るため、`git grep` で「編集指示・弁明」形の全数を洗って一括で落とす**。ADR で「本文に編集方針を書かない」を規則として固定し、以後は指摘しない | 3 |
| `alarmSchedule.integration.test.ts:111-114 / schema/plan.ts:93-97 / runbook:432 / spec/testcases/async/outboxDelivery.md:14/「部分述語の変更でも落ちる」が偽`（adapter B-001） | R3 | fix | **自分で実測して確認**: `jobs_runnable_idx` の部分述語を `IN ('pending','running')` → `= 'pending'` へ**狭める**と、`alarmSchedule.integration.test.ts` は 12 passed、統合スイート全体も 230 passed で**1本も赤くならない**（確認後に `git checkout` で復元済み・作業ツリー clean）。文が `AND status = 'pending'` を綴るので狭めた述語を構文的に満たすため。**直し方は「テストを強くする」ではなく「4箇所の断定を実態へ合わせ、限界を1文で並記する」を採る** — ADR-020 が「守りは EQP テストだけ」と決めた射程を広げず、CLAUDE.md の第2の選択肢（限界の並記）で閉じる | 0 |
| `spec/inventory/adapter.md:167 / spec/testcases/async/outboxDelivery.md:14/4本の列挙が素朴形のまま`（adapter W-001 = spec W-002） | R3 | fix | **同族の3回目**（R1 `spec/database/index.md:506-515` / R2 `spec/database/index.md:1032`）。毎回1箇所ずつ直しては別の写しが残る形なので、**今回は `git grep "WHERE status='pending'"` で残る全数を洗い、発行形へ一括で揃える**。セル内の書き替えのみで行は増えず C3 の「行を足さない」に抵触しない | 3 |
| `alarmSchedule.ts:10-16/冒頭段落がドキュメント運用のメタ記述`（adapter W-002） | R3 | wont-fix（継承） | **R1・R2 の裁定を維持する** — 写しは AC-15 / AC-20 / AC-21 が要求しており、この段落はその「限界の並記」そのもの。R3 も AC 側を動かす根拠を出していない。**同一行への3回目**なので ADR で決着を固定し、以後は指摘しない。ただし段落内の**4ファイル列挙は現に不完全**（`spec/inventory/adapter.md` / `spec/testcases/async/outboxDelivery.md` が漏れている）ので、**列挙だけを落として「Limit — nothing compares the restatements with this one」の1文へ縮める**（R2 が「the two integration tests」に対して出した裁定の延長） | 3 |
| `delivery/types.ts:157-160/「non-null として読んでよい」と `?? 0` の同居`（adapter W-003 = application W-001） | R3 | fix | **同族の3回目**（R1 fix-editorial / R2 wont-fix）。ただし R3 は命題が違う — **本 PR が新たに書いた「may read the column as non-null」という1文が現物と食い違う**（`durableObjectBase.ts:299` / `:478` は `?? 0`）。**`?? 0` の変更は R1・R2 の裁定どおり採らない**（NULL は同一文で書かれるので発生しない）。**JSDoc の当該1文だけを「不変条件はあるが、実装は `?? 0` で防御的に読む」へ訂正する。** ADR で決着を固定し、以後は指摘しない | 3 |
| `delivery/tuning.ts:190-196/「Measured Cloudflare Queue ceilings」に限界が並記されていない`（application W-002） | R3 | fix | 現物確認: フィールド JSDoc は miniflare の broker 定数を出所として書くが「production の Queue に対しては未検証」を持たず、runbook `:839-841` の3行だけがそれを持つ。**正本をコード側に置いた本 PR の設計と逆向き**（R2 application W-007 が runbook 側を直した対の残り半分）。`Measured` の語も出所どおりの言い方へ | 1 |
| `delivery/__tests__/tuning.test.ts:100-108/床が片側からしか固定されていない`（application W-003） | R3 | wont-fix | 主張は技術的に正しい（第3チェックを `<` → `<=` にすると実効的な床は 90,001 になり 89,999 は依然弾かれる）が、**その 1 ms は operator の行動も設計判断も1つも変えない**。式そのものを両側から留めるテストは既に立っており、宣言値のどれを動かしても赤くなる。3本目のテスト追加は W-007 で是正中のスコープをさらに広げる。**要確認** | 0 |
| `delivery/tuning.ts:264-268 / docs/runtime_cloudflare.md:860/制約1の「far end」に配送が無い`（application W-004） | R3 | fix | **同族の3回目**（R1 `:245-247` / R2 `:247-248`）。毎回「実体の無い経路」を別の言い方で置き直しており、`handleDlqBatch` は全件 `ack()` でメールを1通も出さない以上「far end」も同じ穴。**今回で文言を確定させる** — 押さえるべきは「events queue の最終 retry がトークンの生存中に届くこと」であり、和は そのための保守的な代用。**ADR で確定文を固定し、以後は指摘しない** | 3 |
| `docs/runtime_cloudflare.md:808/「takes four forms」が閉じて読める`（application W-005） | R3 | fix-editorial | 現物確認: `tuning.ts:5-7` は既に「Four kinds recur, and they are neither exhaustive nor disjoint」へ直っており（R2 application B-001 の成果）、runbook 側だけが閉じた言い方で残っている。catch-all の「judgement」が続くので事実は正しい | 1 |
| `docs/runtime_cloudflare.md:810/spike で見直すのは「三階層すべて」`（application W-006） | R3 | fix | 現物確認: `tuning.ts:25-27` は「tiers 1 and 2 are the values to revisit then (tier 3 is the bind ceiling and moves only with SQLite)」と正しく書いており、12.1 の `jobsMaxRowsPerChunk` 行も「SQLite's 100-bind ceiling」。矛盾しているのは章前文1行だけ | 0 |
| `.thread/38/plan.md:132 / steps.md:116/「テストは1本も足さない」と出荷された2本`（application W-007 = spec B-002） | R3 | fix | **テストを足したこと自体は正しい**（`tuning.ts` の JSDoc が「floor of 90,000 ms」という数を伴う保証を書き下ろした以上、CLAUDE.md の保証則がテストを要求する）。**方針宣言のほうを実態へ更新し、ADR を1本起こして決着を記録する。** これを直さないと B-001 の取り残しが再発する | 0 |
| `.thread/38/adr.md ADR-030 / testing.md:157 / plan.md AC-21/C3 の最終範囲が実 diff と1行ずれる`（spec B-001） | R3 | fix | **実行確認**: `git diff --stat $(git merge-base main HEAD) -- spec/` は **5 files / 16 insertions / 16 deletions**、`spec/database/index.md` は **12:12**。ADR-030 の宣言（15 行 / 11:11）と1行ずれ、ずれている `spec/database/index.md:1032` は ADR-030 の列挙に無く、ADR-029 は逆に「もともと一致している側」として挙げている。`testing.md:157`（15 行）と `:204`（16/16・12:12）が同じ確認項目の中で食い違っており、Phase 4 が偽の FAIL を出す | 1 |
| `.thread/38/plan.md/`state.ts` がスコープ3群の外にある`（spec W-001） | R3 | fix | 変更内容は正しく（`state.ts:22-26` の `fetch` は 404 を返す）、メインが「この PR に含める」と裁定済み。欠けているのは **plan.md の「次の3群だけ」という閉じた宣言との整合**だけ。スコープ表に1行足すか但し書きを置く。B-002 / spec B-001 と同じ ADR で拾えば足りる | 0 |

## 逆方向の裁定（R3）

- **adapter B-001 —— 「spec / JSDoc を実態に合わせる」対「テストを強くする」** —— 実測で偽であることは確定した。テストを強くする形（`sqlite_master` の DDL 本文を assert する）は**索引定義の写しをもう1つ増やす**うえ、ADR-020 が「守りは EQP テストだけ」と決めた射程を本 PR で拡張することになる。**CLAUDE.md は「テストか型、またはその場での限界の並記」を等価に認めている**ので、後者を採る。4箇所すべてに**同一の1文**を置き、片側だけ直す形を作らない。
- **adapter W-002 / adapter W-003 / application W-004 / runbook W-006 —— 3回目に達した4件** —— いずれも「毎ラウンド同じ命題が別の行番号で戻ってくる」形である。**判定を ADR に固定し、`git grep` で残る全数を洗って一括で閉じる**（1箇所ずつ直すからこそ再発している）。以後のラウンドでこの4件が再提出されたら、ADR 番号を理由に `wont-fix` とする。
- **application W-003（床の通る側）を wont-fix にする根拠** —— 対称性それ自体は規則ではない。identity 側が両側を留めているのは、そちらの床が**宣言値に追随しない固定リテラル**という別の性質を持つためであって、delivery 側に同じ形を要求する根拠にはならない。

## ラウンドブロック

R3: 新規 19 / fix 15 / fix-editorial 3 / wont-fix 2 / defer 0 / 継承 1（方針フェーズ: 実施）

fix内訳: runbook 6 / adapter 3 / application 4 / spec 2

---

# R4（4周目）

**件数の実態:** 4観点の生の指摘は **8 件**（runbook B0/W1・adapter B0/W1・application B0/W3・spec B0/W3）。**Blocker はゼロ**。重複は0組で、8件すべてが別の場所・別の命題を指す。

**継承:** R1〜R3 の台帳・`triage-keys.md` と Key が完全一致する既出は **0 件**。最も近いのは adapter W-001（`alarmSchedule.ts` の冒頭ブロック）と application W-001（`pruneMaxRowsPerPass` の 100-bind 根拠）だが、いずれも**命題が違う**ので新規として審議した。

- adapter W-001 — ADR-036 が決着させたのは「この段落は写しを増やすから削除せよ」であり、R4 は**段落を残したうえで `canonical` という語の宛先だけを問う**。削除要求ではないので蒸し返しに当たらない
- application W-001 — R3 runbook W-001 は `docs/runtime_cloudflare.md:831` を直し、R4 は**同じ命題の正本側（`delivery/tuning.ts:136`）が直っていない**ことを指す。ファイルが違う

## 台帳

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `docs/runtime_cloudflare.md:484/8.2 の「request Worker の DO 呼び出しは診断だけ」`（runbook W-001） | R4 | fix | **現物確認: request Worker から DO を取る経路は3本ある** — (1) `server.cloudflare.ts:92-96` の診断 `readSchemaVersion`、(2) `queueHandlers.ts:135-136` の mail consumer → `getResetMailMaterials`、(3) `identityGateway.ts`（`di/serverCloudflare.ts:144` で request Worker の container に配線され、`presentation/currentUser.ts:65` / `session.ts:54` から `findCredentialForLogin` / `initializeAccount` / `readAccountState` 等を呼ぶ）。同文書 4.3 `:287` / 8.6 `:589` / 2章 `:130` がこの3本を前提に書かれており、`:484` の3句目だけが孤立して偽。**射程を「maintenance エントリを叩く経路」へ限定する1句を入れる。Reality 判定（None / #80）は動かさない** | 0 |
| `alarmSchedule.ts:10/「canonical」を名乗る場所が2つある`（adapter W-001） | R4 | fix | **現物確認: 正本を名乗る場所が2つある** — `alarmSchedule.ts:10`「This block is the canonical statement of the mechanism below.」と、`spec/database/index.md:1032`「発行形の正本は「Alarm の多重化」」/ `spec/inventory/adapter.md:167`「（発行形の正本は `spec/database/index.md`「Alarm の多重化」）」。**裁定: spec 側を正本とし、JSDoc を「コード側の一次記述であり、正本は `spec/database/index.md`「Alarm の多重化」」の形へ直す** — 理由は3つ。(a) `CLAUDE.md` は spec/ を規則の権威と定める、(b) spec 側は**2箇所が既に spec を指しており**、コード側1箇所を直すほうが変更が小さく片側だけ直した矛盾が残らない、(c) spec を書き替えると C3 の範囲が7点目へ広がり ADR-030 / ADR-034 の宣言を覆すことになるが、JSDoc の事実訂正なら **ADR-035 の但し書き**（どの群にも属さず見つけた時点で直す）に収まる。**ADR-036 の決着（段落そのものは残す）は維持する** — 直すのは語の宛先だけで、段落は削らない | 0 |
| `delivery/tuning.ts:136/pruneMaxRowsPerPass の「100-bind の内側」`（application W-001） | R4 | fix | **現物確認: 掛かっていない制約を確定根拠として書いている** — `rowRunner.ts:347-357` の `pruneCompleted` が発行するのは `DELETE … WHERE key IN (SELECT … WHERE status = ? AND completed_at < ? ORDER BY completed_at LIMIT ?)` で **bind は行数に依らず常に3個**。3箇所のうち**正しいのは runbook `:831`（「The bind ceiling does not apply here … spends three binds whatever the row count」）と `rowRunner.ts:333-335`（「the 100-parameter ceiling is not in play」）の2つで、誤っているのは `tuning.ts:136` の括弧書き1句だけ**。R3 runbook W-001 が runbook 側を直したときに正本側が取り残された形。**括弧内を「1トランザクションで消してよい量の判断であり、bind 上限は掛からない」へ書き替える**（値 50 は動かさない） | 0 |
| `docs/runtime_cloudflare.md:806/「機械的に突き合わされる唯一の例外は dlqRetentionMs」`（application W-002） | R4 | fix | **現物確認: 主張は正しく、宣言は偽** — `wranglerConfig.test.ts` の `queue consumer config matches the declared delivery tuning` は `REQUEST_CONFIGS` 3本すべてに対し `eventsMaxRetries` / `dlqMaxRetries` / `eventsMaxBatchTimeoutMs` / `eventsRetryDelayMs`（`retry_delay ?? 0`）の**4宣言**を突き合わせており、`dlqRetentionMs`（`.tpl` ヘッダの `--message-retention-period-secs 600`）はその5つ目。**同じ PR の `tuning.ts:41-53` は正しく4宣言を書いており、runbook の前文だけが「唯一」と閉じている。** 閉じた形の偽の全数宣言なので開く — 「例外は queue consumer 由来の5宣言であり、いずれも `.tpl` / `wrangler.toml` に対する pin であってこの文書に対する pin ではない」 | 0 |
| `delivery/tuning.ts:41-44/dlqMaxRetries の config 側の対応キー`（application W-003） | R4 | fix | **現物確認: 対応キーは DLQ consumer の `max_retries`** — `apps/web/wrangler.toml:76-80` の2本目の `[[queues.consumers]]`（`queue = "…-events-dlq"`）が `max_retries = 1` を持ち、`wranglerConfig.test.ts` も `dlq?.maxRetries` と突き合わせている。`dead_letter_queue`（`wrangler.toml:72`）は **events consumer 側の文字列**で、テストでは `events?.deadLetterQueue === dlq?.queue` の**名前一致**として別に検証されている。3値3キーの位置対応が1つずれている。runbook `:833`（「mirrors the DLQ consumer's `max_retries`」）は正しいので、**正本側の主語を分ける**（events consumer の `max_retries` / `max_batch_timeout` と、DLQ consumer の `max_retries`） | 0 |
| `.thread/38/testing.md:148/確認項目2 手順3 の期待行番号`（spec W-001） | R4 | fix | **実行確認: 現物は `:24` / `:42` / `:46`**（`git grep -n "status = 'pending'" -- alarmSchedule.ts` の3件）。`testing.md:148` は `:26` / `:44` / `:48` と書いており、R3 の `nextAlarmTime` JSDoc 復元で2行ずれたもの。件数（3件）と形は合うので判定自体は通るが、行番号で突き合わせると偽 FAIL になる。**直し方は「行番号を落として件数と形だけを期待にする」を採る** — 同じ `testing.md` の確認項目15 が「行番号では判定しない」と既に宣言しており、更新ではなく削除のほうが同じずれの再発を止める | 0 |
| `.thread/38/{steps,testing,progress}.md/計画成果物が durableObjectBase.ts の JSDoc 訂正を反映していない`（spec W-002） | R4 | fix | **実行確認: 3点すべて真。** (a) `steps.md:48` は「`durableObjectBase.ts` — **触らない。** maintenance RPC は1本も足さない。」と宣言しているが、同ファイルは JSDoc 訂正（ADR-036 の 2）で出荷されている → 「maintenance RPC は1本も足さない。JSDoc の事実訂正は ADR-035 / ADR-036 に従う」の形へ。(b) `git diff --name-only $(git merge-base main HEAD)...HEAD -- . ':(exclude).thread'` は **18 ファイル**で、`testing.md:780` の「17 ファイル」は1本少ない → 18 へ。(c) `progress.md:43` と **起票済み #80 の本文**が「state Worker は `fetch` を持たない（常に 404）」と書いており、本 PR が `state.ts` の JSDoc をまさに訂正した命題の旧断定が残っている（`gh issue view 80` で本文にも実在を確認）→ 「`fetch` は 404 を無条件に返すだけでルーティングしない」へ。**#80 本文を直すかは要確認** | 0 |
| `.thread/38/review/triage-keys.md/R2・R3 の wont-fix が反映されていない`（spec W-003） | R4 | wont-fix（対応済み） | **現物確認: 既に更新済み。** `.thread/38/review/triage-keys.md` は現に6行の `wont-fix` を載せており（`spec/usecases/identity.md` の C3 範囲 / `alarmSchedule.ts:10-16` の段落 / `delivery/types.ts` の `completed_at` nullability / `tuning.test.ts` の床の片側 / `delivery/tuning.ts` 制約1 の左辺第2項 / 運用値の写し）、ADR-036 の4件も理由の所在として名指ししている。「表が空」「R1 時点のまま」という記述は**配布時点の古い写しを見たもの**で、現物には当たらない。**新たな修正は要らない** | 0 |

## 逆方向の裁定（R4）

- **adapter W-001 —— 「JSDoc を直す」対「spec を直す」** —— 内容は4箇所すべてで一致しているので、どちらを正本にしても記述は変わらない。決め手はコスト非対称性である。**spec 側を正本にすると直すのは1ファイル1語**、**コード側を正本にすると spec 2箇所を書き替えることになり、C3 が7点目へ広がって ADR-030 / ADR-034 の宣言をこのラウンドで覆す**。加えて `CLAUDE.md` は spec/ を規則の権威と置いている。**spec を正本とする。** ADR-036 が守った「段落は残す」とは独立の問題なので、蒸し返しには当たらない。
- **application W-001 / W-002 / W-003 の共通形** —— 3件とも「**正本（`tuning.ts` / runbook 前文）の側だけが誤っていて、写しの側が正しい**」という同じ形をしている。R1 の裁定（写しは減らさず正本の所在を並記する）が正しく効いている一方、正本を直す作業がラウンドをまたいで取り残されやすいことを示している。**3件とも写しには一切触らず、正本の1句ずつだけを直す。**
- **spec W-003 を `wont-fix` にする根拠** —— 「指摘が偽」ではなく「メインが既に是正済み」である。台帳には残すが修正単位は起こさない。R5 で同じ指摘が出たら本行を理由に `wont-fix`。

## ラウンドブロック

R4: 新規 8 / fix 7 / fix-editorial 0 / wont-fix 1 / defer 0 / 継承 0（方針フェーズ: 実施）

fix内訳: runbook 1 / adapter 1 / application 3 / spec 2

---

## R5（確認ラウンド）

新規指摘ゼロ。全4観点がアクティブなまま Blocker 0 / Warning 0 を観測した。

R5: 新規 0 / fix 0 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 省略 — 新規指摘ゼロ）
fix内訳: runbook 0 / adapter 0 / application 0 / spec 0

**完了。** `fix` と仕分けた指摘がゼロのラウンドを観測したのでレビューループを終了する。
