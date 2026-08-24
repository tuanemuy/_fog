# ADR — Issue #38: Durable Objects 構成のドキュメントとセキュリティ・運用手順を更新する

本 Issue は `[docs]` だが、**「手順として書けるかどうか」がコードの有無に依存する**箇所が複数あり、そこで線を引く判断が発生する。線引きそのものと、線の内側で必要になった設計判断をここに記録する。

**改訂履歴:**

- **1周目** — operator 到達経路の新設が Issue の委任範囲を越えているという指摘（coverage P-001 / arch P-009・P-010）に対し、**ユーザーが「設計記録に留める」を選択した。** これに伴い ADR-002 / ADR-003 / ADR-004 / ADR-011 を**却下**とし、ADR-001 / ADR-005 / ADR-006 / ADR-007 / ADR-010 / ADR-012 / ADR-014 を改訂し、ADR-015〜ADR-018 を追加した。
- **2周目** — 事実確認を伴う指摘2件を**自分で実測して裏を取った**うえで反映した。**ADR-009 を撤回**（DLQ ハンドラが全件即 ack するため保持期間の値上げが何も買わない。差し替えは **ADR-019**）、**ADR-007 を差し替え**（`*_lease_idx` は部分述語を保ったまま先頭列を足せる。差し替えは **ADR-020**）。あわせて ADR-008 / ADR-010 / ADR-016 / ADR-017 を改訂した。
- **3周目（最終）** — 事実確認を伴う指摘2件を**再び自分で実測して裏を取った**（claim 側の EQP / `__miniflare_do_name`。**どちらもレビュアーの指摘が正しかった**）。**ADR-021〜ADR-024 を追加**し、**ADR-008 の導出表の EQP を実測形へ訂正**、**ADR-017 #1 に用途セルを追加**、**ADR-020 の「本番側の代償はゼロ」の判定基準を差し替え**た。レビューループはここで上限（3周）に到達し終了する。

**却下・撤回した ADR は削除せず、判断の経緯として残す。**

---

## ADR-001（改訂）: コード変更とドキュメントの線引き

### Context

Issue は「運用 runbook を書き切る」ものだが、受け入れ条件は手順が**実行できる形で揃っていること**を要求しているように読める（「`quarantined` の一覧・再駆動・明示削除、DLQ の確認・再駆動 … が揃っている」）。調査の結果、次が判明した。

- maintenance RPC は3本しか実装されておらず、**そのどれにも到達手段が無い**
- **Outbox backlog の観測手段が無い**（#51 ADR-008 が本 Issue へ帰属させた）
- **`quarantined` の明示削除の口が無く、名前も未確定**（`spec/database/index.md:938`）
- spec が定める表24個のうち実装済みは8個で、PITR 必須ステップが触る対象や `reset_request_windows` は**そもそも表が無い**。`jobs.kind` の handler も0件

初版はここから「中心章が実行不能な手順になるものは実装する」という条件を立て、operator 到達経路を含む6件をコード変更に入れた。**レビューで、Issue 本文・受け入れ条件・引き継ぎ元（`.thread/51/adr.md` ADR-005）のいずれも実装を要求しておらず、すべて「定める / 確定させる / 記録する」で書かれていることが指摘された。**

### Decision

**線は「Issue 本文の文言」で引く。**

- 文言が**「定める」「確定させる」「記録する」「文書化する」**なら → **記録**（runbook が成果物であり、コードは書かない）
- 文言が**「実装する」**を要求しているなら → **実装**（本 Issue のスコープに残すか、別 Issue へ送るかを別途判断する）

この規則を Issue 本文の全項目に当てたところ、**「実装する」を要求している項目は1つも無かった。** したがってコード変更は、**記録だけでは受け入れ条件が自己矛盾するもの**に限られる。

| # | 変更 | なぜ記録だけでは足りないか |
|---|---|---|
| C1 | Alarm 再武装の4本を索引の seek にする | #51 が「索引を足すか、コストを受け入れて件数上限へ織り込むか」の**判断そのもの**を本 Issue へ渡した（Issue コメント5 §3）。判断が決まらないと運用値章と Alarm 章が書けない。判断の結果が「seek にする」である以上、クエリ文を直すところまでが1つの判断である（ADR-007） |
| C2 | 運用値を確定形にする（JSDoc の書き替え + `dlqRetentionMs` の実値） | 受け入れ条件4 が「確定している」を求めているのに、コードが自ら「Values here are provisional」「実体は #38」と書いている。**runbook に確定値を書いてもコードが否定する**状態が残る |
| C3 | spec の最小訂正3点 | C1 で実測と spec の断定が入れ替わる。断定は spec の持ち分であり、コードだけ直すと spec が古びる（ADR-017） |

**それ以外はすべてドキュメントで扱う。** 実体が無い手順は「無い」と書き、追跡 Issue を添える（ADR-010）。

### Consequences

- 良い点: `[docs]` Issue が `[docs]` の範囲で閉じる。新しい特権面をインターネットへ晒す判断が、それ専用の Issue とレビューを経て行われる
- 良い点: 線引きが Issue 本文の文言という外形的な基準になり、「ついでに」が入ったときに落とせる
- トレードオフ: **runbook の中心章（配送の operator 導線）が「契約は確定・実行手段は無い」という形になる。** これは事実の正確な反映であり、書かないより悪くはない（`CLAUDE.md`「guarantee には限界を並記する」）。ただし**手順を実体があるかのように書いたら失敗である**ことを ADR-010 で書き方の規約として縛る
- トレードオフ: TC-45 / TC-46 のブラウザ検証は本 Issue では回せない。マニュアルテストの前提手段の表に `なし（#NNN）` として載る

---

## ADR-002（却下）: operator 到達経路は request Worker の `/__operator/*` 1本にし、秘密の存在そのものをゲートにする

> **却下**（理由: ユーザー判断により到達経路の実装をスコープ外とした）。
> 代わりの判断は **ADR-015**。以下は却下した案の記録である。

### Context

`spec/database/index.md:924` / `spec/rotation/index.md:198` / `spec/recovery/index.md:447` が「到達制御・監査ログ・運用手順の実体は運用設計が定める」と本 Issue へ委ね、`.thread/51/adr.md` ADR-005 が「露出の設計は #38 へ引き継ぐ。#38 が終わるまで operator は帯域外手段でしか叩けない」と明記している。**帯域外手段は実在しない** — wrangler に DO の RPC を直接呼ぶ口は無く、state Worker は `fetch` を持たない（常に 404）。

選択肢: (a) request Worker に operator 専用の HTTP ルートを1本置く / (b) 露出せず、「到達手段が無いこと」を runbook に書いて追跡 Issue を切る / (c) `/__diagnostics` の var ゲートを流用する。

### 却下された Decision

(a)。`POST /__operator/<entry>` を request Worker の `fetch` に置き、`OPERATOR_TOKEN` 秘密の存在そのものをゲートにし、`Authorization: Bearer` の定数時間比較で認証し、公開エントリを5本に固定する。

### 却下の理由

- Issue の受け入れ条件9項目はすべてドキュメントの状態で書かれており、**到達経路の実装を要求する条件が1つも無い**
- 引き継ぎ元が渡したのは**設計**である（`.thread/51/adr.md` ADR-005「露出の**設計**は #38 へ引き継ぐ」）
- **#73 が解けるまで request Worker はデプロイできない**ので、実装しても本番では到達できない。(a) が (b) に対して今日買うのは**ローカル到達性だけ**であり、その対価が「公開ホスト上の特権面が1本増える / レート制限を持たない / 総当たり耐性は秘密の長さそのもの」である（arch P-009 が指摘した釣り合いの評価不足）
- **Cloudflare Access 等の既製の到達制御が選択肢として1つも評価されていなかった**（arch P-010）。ADR-015 でこれを評価する

---

## ADR-003（却下）: 監査ログは request Worker のルート側に置き、載せる項目を4つに固定する

> **却下**（理由: ユーザー判断により到達経路の実装をスコープ外とした）。
> **要件の内容そのものは ADR-015 が設計記録として引き取る**（監査ログは実装しないが、何を載せ何を載せないかは runbook で定める）。

### Context

`spec/database/index.md:924` は監査ログを要求しているが、置き場所を指定していない。同時に、衛生規則の禁止則2条（`spec/async/index.md:64-65`）が「Queue メッセージ全体をログへ出さない。載せてよいのは `event.id` と `type` まで」と定めており、監査ログもこの規則の射程内にある。

### 却下された Decision

ルート側（request Worker）に置き、載せる項目を `entry` / `locator` / `outcome` / `eventId` の4つに固定する。`payload` / `owner_token` / `terminal_reason` / 宛先 / 生トークンは載せない。応答本文をログへ写さない。呼び出し元の識別子は bearer 1本しか無いので記録しない。

### 却下の理由

置き場所の決定はルートの実装と不可分であり、ルートを実装しない以上ここで決めても実装時に再検討される。**ただし「載せてよいものの列挙で書く」「応答本文を写さない」という要件は実装非依存**なので、ADR-015 が設計記録として保持する。

---

## ADR-004（却下）: Outbox backlog の観測は読み取り専用の maintenance RPC 1本にし、全数列挙へ1行足す

> **却下**（理由: ユーザー判断により到達経路の実装をスコープ外とした。到達経路が無い状態で RPC だけ足すと「呼べない口」が増える）。
> 代わりの判断は **ADR-016**。

### Context

`spec/manual-tests/account.md` TC-44 は「backlog の観測手段は DO へ入る RPC なので migration ゲートの対象である」という性質を前提に fail-closed の切り分け手順を組んでいる（**backlog が増えるのではなく読めないのが fail-closed の徴候**）。一方 `spec/database/index.md:924` の maintenance 経路の全数列挙に backlog 観測エントリは無く、#51 ADR-008 は「全数宣言を壊さないために足さず #38 へ帰属させる」と決定した。

### 却下された Decision

`read-delivery-backlog` を新設し、`spec/database/index.md` の全数列挙へ1行加える。読みのみ・`rearm()` しない・migration ゲートは通す・返す値は `pendingCount` / `publishingCount` / `oldestCreatedAt` の3つ。

### 却下の理由

到達経路が無いまま RPC だけ足すと、**テストからしか呼べない口が1本増えるだけ**で、TC-44 は依然として実行できない。加えて `spec/database/index.md` の全数列挙を伸ばすのは #51 が意図的に避けた変更であり、**その代償を払う理由（到達可能になること）が消えた。** 契約の内容そのものは ADR-016 が runbook へ移す。

---

## ADR-005（改訂）: 明示削除の口の名前を2つ確定させる。実装はどちらも本 Issue で行わない

### Context

明示削除の口は3箇所で spec が名前を確定させずに運用設計へ委ねている — `spec/database/index.md:938`（`outbox_events` の `quarantined`）、`:949`（`jobs` の `poison`）、`spec/recovery/index.md:296`（`cleanup-material-lost:*` の行だけは再投入ではなく明示削除）。一方 `list-poisoned-jobs` / `requeue-poisoned-job` は **#74** に移っている。

初版は `quarantined` 側だけ実装する判断だったが、ADR-001 の改訂によりどちらも実装しない。

### Decision

**名前と契約を2つとも確定させる。実装はどちらも本 Issue で行わない。記録先は `docs/runtime_cloudflare.md` であり、`spec/` は動かさない**（ADR-016）。

| 口 | 対象 | 実装 |
|---|---|---|
| `delete-quarantined-event` | `outbox_events` の `status = 'quarantined'` の行1件 | **Phase 5 で起票する operator 経路 Issue** |
| `delete-poisoned-job` | `jobs` の `status = 'poison'` の行1件（`cleanup-material-lost:*` を含む） | **#74** |

共通の契約:

- **1 RPC = 1 行**（一括削除を置かない）。誤操作の影響を1行に閉じる
- **`WHERE id = ? AND status = 'quarantined'` の等値2条件**で、状態を条件に含める。`requeue-quarantined-event` と同じ形にし、非終端行を operator が消せる経路を作らない
- **matched row を読み返して `{ deleted: boolean }` を返す**（`updateMatchedRow` と同じ形）。「消えた」と「もともと無かった」を呼び出し側が区別できる
- **`rearm()` しない**（実行可能な行を増やさない）
- **削除は監査ログの対象**（ADR-015）。行が消えると `terminal_reason` という唯一の記録も同時に消えるので、消したという事実はログ以外に残らない

**適用場面を手順で絞る**（arch S-007）: `requeue-quarantined-event` は TTL 切れの行に対しても機能する — 再駆動 → claim → publish → consumer が `nothing-to-send` → `published` → 保持期間後に prune で**自動的に減る**。したがって **TTL 切れは明示削除が要る場面ではなく、再駆動で片付く場面である。** 明示削除が本当に要るのは**再駆動しても `pending` から動かない場合**（Queue producer binding が壊れたまま等）に限られる。

### Consequences

- 良い点: 「減らす手段は再駆動と明示削除の2つだけ」（`spec/database/index.md:938` / `:949`）の後半に名前が付く
- 良い点: 適用場面を絞ったことで、**取り返しのつかない操作の射程が最小になる**
- トレードオフ: 契約が spec ではなく runbook にしか無い期間ができる。#74 と operator 経路 Issue の両方が runbook を正本として読む必要があり、その旨を runbook に明記する
- トレードオフ: 実装 Issue が確定済みの契約に従わない可能性は残る。契約は Issue 本文ではなく runbook に置き、Issue からは runbook を参照する

---

## ADR-006（改訂）: `list-quarantined-events` は keyset カーソル `(completed_at, id)` を確定形にし、`list-poisoned-jobs` を同型で予約する

### Context

`spec/database/index.md:930` / `spec/recovery/index.md:284` が件数上限と「続きの引き方（カーソルかオフセットか）」を運用設計へ委ねている。#51 は暫定で keyset カーソル `(completed_at, id)` を採り、JSDoc に暫定と明記した（`delivery/types.ts:146`）。

選択肢: (a) 現行の keyset カーソルを確定形にする / (b) `LIMIT/OFFSET` に変える。

### Decision

**(a)。`(completed_at, id)` の keyset カーソルを確定形とし、上限は 50 のまま確定させる。`list-poisoned-jobs` は `(completed_at, operation_key)` の同型で予約する。**

- オフセットを採らない理由: 隔離は**一斉に起きうる**（producer binding 障害）ので、ページングの最中に `requeue` / `delete` で行が減る。オフセットは行が減ると**残りを飛ばす** — 一斉隔離からの復旧という、まさにページングが必要な場面で取りこぼす
- 上限 50 を動かさない理由: 応答は6列・PII 無しで小さく、`outbox_completed_idx (status, completed_at)` で解ける。**50 は「1画面で読める量」として選ぶ**（機械が回すのではなく人が読む口である）
- `list-poisoned-jobs` の tie-break が `id` ではなく `operation_key` なのは、`jobs` の主キーが `operation_key` であり返す5列に `id` が無いため
- **記録先は runbook と、既に実装のある `delivery/types.ts` / `tuning.ts` の JSDoc。`spec/` の該当箇所（「実値と続きの引き方は運用設計が定める」）は動かさない** — spec が委ねた先が運用設計であり、runbook がその運用設計だからである

### Consequences

- 良い点: 暫定だった2点（上限・続きの引き方）が確定し、`delivery/types.ts:146` と `tuning.ts:143` の「provisional」を外せる
- 良い点: #74 が形を選び直す余地が消える
- トレードオフ: `completed_at` が同値の行が 50 件を超えると、tie-break の `id` / `operation_key` に依存して順序が安定する必要がある。両方とも UNIQUE なので成立するが、**`completed_at` が NULL の行を `0` に落とす現行の実装**（`durableObjectBase.ts:472-481`）と組み合わせると、NULL の行が先頭に固まる。`quarantined` 行は必ず `completed_at` を持つので実害は無いが、限界として JSDoc に残す

---

## ADR-007（改訂 → 2周目に **ADR-020** で差し替え）: Alarm 再武装の4本を索引の seek にする。索引宣言は動かさず、クエリ側で解く

> **差し替え**（理由: (b)（索引の再定義）の却下理由が事実誤認だった。`*_lease_idx` は部分述語を保ったまま先頭列を足せる — 2周目に実測で確認した）。
> **「seek にする側を採り、コストを受け入れる側を採らない」という判断そのものは ADR-020 が引き継ぐ。** 変わったのは解き方（`INDEXED BY` → 索引定義の変更）だけである。以下は差し替え前の記録である。

### Context

`spec/database/index.md`「Alarm の多重化」と `spec/inventory/adapter.md` の `ADP-outbox-relay-001` は「4本はいずれも宣言済みの索引で引ける」と断定するが、`alarmSchedule.ts:18-29` が実測で否定している。Issue コメント5 §3 はこの食い違いを本 Issue へ渡し、**「索引を足す（例: `status` 等値で min が seek になる形）か、コストを受け入れて件数上限へ織り込むかの判断が要る」**という2択を明示している。

初版は (a)（冗長述語）を第一候補に置いたが、**レビューが実測で否定した。** 本 ADR の改訂にあたり、SQLite 3.51 に spec が宣言する3索引を張って `EXPLAIN QUERY PLAN` を全数で取り直した。

| クエリ | 現状 | (a) 冗長述語のみ | (b) 非部分索引へ再定義 | (d) `INDEXED BY` + 冗長述語 |
|---|---|---|---|---|
| `min(next_run_at) WHERE status='pending'` | `SEARCH USING INDEX jobs_completed_idx (status=?)` | `SEARCH USING COVERING INDEX jobs_runnable_idx (status=?)` ✔ | ✔ | ✔ |
| `min(lease_until) WHERE status='running'` | `SEARCH USING INDEX jobs_completed_idx (status=?)` | **変わらない** ✘ | `SEARCH USING COVERING INDEX jobs_lease_idx (status=?)` ✔ | `SEARCH USING COVERING INDEX jobs_lease_idx` ✔ |

`outbox_events` 側も同型で同じ結果になる。補足の実測:

- `INDEXED BY jobs_runnable_idx` を付けて**冗長述語を書かない**と、クエリの準備が **`no query solution` で失敗する**（部分索引の述語を構文的に満たしていないため）
- `*_completed_idx` が無いと `pending` 側の min は索引がまったく効かず全走査になる（現行 JSDoc の記述どおり）

### Decision

**2択のうち「seek にする」側を採る。「コストを受け入れて件数上限へ織り込む」は採らない。** そのうえで、**索引宣言を1文字も動かさない (d) を採る。**

**「コストを受け入れる」を採らない理由が判断の中心である。** 件数上限が縛るのは**1回のパスで claim する行数**であって、**backlog そのものではない**。`status` グループのサイズは relay / job runner の処理速度と流入量の差で決まり、運用値では有界にならない。したがって「コストを織り込んだ件数上限」は存在せず、これは判断ではなく先送りになる。spec が4本に分けた理由が「全走査を避けるため」である以上、全走査が残っている状態は spec の意図そのものが未達である。

**(d) を (b) より優先する理由:**

- **スキーマも `spec/database/index.md` / `spec/inventory/adapter.md` の索引宣言も変えずに済む。** 変更が `alarmSchedule.ts` のクエリ文4本に閉じる
- **(b) は代償が初版の記述より大きい。** `*_lease_idx` は先頭列が1本増え、**かつ部分述語を失う**ので、`done` / `poison` / `published` / `quarantined` を含む全行（`lease_until` が NULL の行も）が索引に載る。10 GB に対しては小さいが、「部分索引を非部分へ置き換えるだけ」ではない
- **(b) は初期化済みのローカル DO の作り直しを要求する**（DDL の変更）。(d) は要求しない
- **(d) は保護が強い。** 索引が消えた / 改名された瞬間も、冗長述語が消された瞬間も、クエリの準備が `no query solution` で失敗する。ADR 初版が心配していた「次の人が冗長述語を消す」に対して、JSDoc より強い

**(a) は採らない** — lease 側2本に適用形が存在せず、4本 seek は原理的に達成できない。

**テストは索引名を assert する**（arch P-002）。現行4本の EQP は `SEARCH ... USING INDEX *_completed_idx` であり **`SCAN` を含まない**ので、「`SCAN` を含まない」assertion は修正前でも通り、守るべき性質を1つも守らない。

### Consequences

- 良い点: spec の断定が実測と一致し、`alarmSchedule.ts` の "Limit: none of the four is a seek to the minimum." を**限界の並記ではなく削除**で閉じられる
- 良い点: 件数上限を「再武装のコストを吸収するために低く抑える」必要が消え、ADR-008 の確定が backlog サイズから独立する
- トレードオフ: `INDEXED BY` はプランナへの指示であり、SQLite 固有の構文である。`CLAUDE.md` が宣言する「意図的なランタイムのロックイン」の1つが増える
- トレードオフ: 保護の現れ方が**実行時の例外**（rearm が throw する）なので、テストで先に落ちることが前提になる。ステップ6 でその assertion を置く
- 限界: **spec の断定は無条件では真にならない。** 「宣言済みの索引で引ける」のは、部分索引の述語を構文的に満たし索引を名指しした形で書いた場合に限る。ADR-017 でこの条件を spec に並記する

---

## ADR-008（改訂）: 3階層の上限と relay の件数上限は「spike ではなく導出」で確定させ、導出であることを書く

### Context

`spec/database/index.md:480` は「値は実装が spike で出して運用設計が確定する」と書き、#51 は `jobs.kind` の handler 登録が0件のため spike が成立せず暫定値に留めた。**本 Issue でも状況は変わっていない** — `DurableObjectRuntimeConfig.jobRegistry` は今も未指定で、実際に走るジョブは1つも無い。

### Decision

**宣言済みの上限（プラットフォーム側の硬い数）からの導出で確定させ、「導出であって実測ではない」ことを `tuning.ts` の JSDoc と runbook の両方に書く。値は現行の宣言値を動かさない。**

| 値 | 確定値 | 導出の根拠 |
|---|---|---|
| `jobsMaxRowsPerChunk` | 100 | SQLite の 100 bind parameter 上限（`spec/database/index.md:471`）。**1行あたり1 bind を超える文はこの上限を分母で割った値を使うこと**を JSDoc に書く |
| `jobsMaxChunkIterations` | 20 | 上と合わせて 1ジョブあたり最大 2,000 行。#37 の実測 3.4 ms/1,000 行から ≒7 ms |
| `jobsMaxJobsPerPass` | 10 | 上と合わせて 1起床あたり最大 20,000 行 ≒70 ms。Workers の CPU 予算に対して十分内側 |
| `relayMaxRowsPerPass` | 25 | 1行1 `send()` の**ネットワーク**上限であり CPU ではない。jobs と独立に持つ（`spec/database/index.md:530`） |
| `jobsMaxAttempts` / `relayMaxAttempts` | 5 | backoff 総経過 = 1+2+4+8+16 = **31 秒**。マニュアルテストの所要時間見積もりの根拠になる。`createIdentityTuning` の予約 TTL 下限（2周分 = 62 秒）もここから出る |
| `jobsLeaseMs` / `relayLeaseMs` | 60,000 | 1パスの導出上限（≒70 ms）に対して3桁の余裕。lease 切れの再 claim が正常時に起きない |

**導出に claim 側のソートを1行として織り込む**（2周目 arch P-004）。`spec/database/index.md:471` は「実行可能集合の索引は `(status, next_run_at)` で `status` が2値なので `next_run_at` の昇順は1本のシークにならず、ソートが毎起床載る」ことを**明示的に件数上限の材料として本 Issue へ渡している。** 実測（SQLite 3.51、`schema/plan.ts` と同一の DDL）:

**3周目に表を訂正した**（arch P-001。初版は**現物と違う文を測っていた** — 現物の第2の `status` は**バインドパラメータ**であり、リテラルではない）。実測（SQLite 3.51.0、`schema/plan.ts` と同一の DDL。`jobs` / `outbox_events` の両方で同型・同結果）:

| 文 | EQP |
|---|---|
| **`SELECT * FROM jobs WHERE status IN ('pending', ?) AND next_run_at IS NOT NULL AND next_run_at <= ? ORDER BY next_run_at ASC LIMIT ?`（`rowRunner.ts:174-181` の現物）** | **`SEARCH jobs USING INDEX jobs_completed_idx (status=?)`** + **`USE TEMP B-TREE FOR ORDER BY`** |
| 参考: 同じ文の `?` を `'running'` のリテラルにしたもの（**採らない案**） | `SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?)` + `USE TEMP B-TREE FOR ORDER BY` |

**プランナは部分索引の述語 `status IN ('pending','running')` をバインド値が満たすことを証明できないので `*_runnable_idx` を採れず、`*_completed_idx` の `status` 等値へ落ちる。** 帰結として **`next_run_at <= ?` は索引制約として効かず残余述語になる** — 走査量は「実行可能集合 ∧ due」ではなく**実行可能集合そのもの**に比例し、due で絞られるのはソート対象だけである。**ADR-008 の結論（件数上限では有界にならない）は保たれるどころか強くなる。** この食い違いそのものの扱いは **ADR-021**。

| 項 | 大きさ | 値を動かさない理由 |
|---|---|---|
| claim の `SELECT` の走査（relay パスと jobs パスで**各1回・毎起床**） | `status` 等値の索引走査だが `next_run_at` が残余述語なので、**実行可能集合の件数 M** に比例する | 同上。`LIMIT` は取得件数に掛かるだけで走査量に掛からない |
| claim の `SELECT` のソート（同上） | 一時 B-tree は **`LIMIT` ではなく「実行可能集合 ∧ `next_run_at <= now`」の件数 N** に比例する（`LIMIT` は取得件数に掛かってソート対象には掛からない）。N log N | **件数上限では有界にならない**ので、上限を下げても消えない。下げて効くのは claim 後の実行コストだけであり、走査項・ソート項に対しては無力である。したがって上限値の決定材料としては「上限を下げてもこの項は残る」という**限界の記述**であって、値を動かす理由にならない |

**この項は C1 では1ミリも減らない。** C1 が触るのは再武装の4本であり、claim の `SELECT` は別の文である。**したがって ADR-020 の帰結は「再武装のコストが backlog サイズから独立した」であって、「1起床のコストが backlog サイズから独立した」ではない。** 後者を書くと `spec/database/index.md:471` の委任だけが閉じずに残る。

**限界の並記**: これらは**プラットフォーム上限と1件の過去実測からの導出**であり、実走行の測定ではない。**加えて上の claim 側ソート項は導出値では有界にならない。** `jobs.kind` の handler が実装された時点（#12 / #74 など）で再測定する。

**この判断は spec の記述を1箇所動かす**（arch P-005）。`spec/database/index.md` の「値は実装が spike で出して運用設計が確定する」を、**spike の成立条件（handler が1つ以上）と、それまでの値が導出であること**を書いた形へ訂正する。訂正しないと、spec が「実装が spike で出す」と言い、コードが「確定済み」と言い、runbook が「導出であって実測ではない」と言う三重の状態が残る。再測定の約束を runbook にだけ書くのは `CLAUDE.md`（乖離は docs に記録しない）の反対側に立つので、**再測定は Issue で追跡する**（ステップ6）。

### Consequences

- 良い点: 「確定している」が満たされ、かつ**どうやって確定したかと、それが何でないか**が残る
- 良い点: 値を動かさないので、`wranglerConfig.test.ts` の突き合わせと `createDeliveryTuning` / `createIdentityTuning` の検証がそのまま通る
- トレードオフ: 実走行の材料は依然として無い。**「暫定」を「導出」に置き換えただけで、実測になったわけではない**
- トレードオフ: spec の持ち分を1行動かす。ADR-017 が動かす範囲の全数に含める

---

## ADR-009（撤回）: `dlqRetentionMs` を 600,000 → 1,800,000 へ上げる

> **撤回**（理由: 診断が原因を取り違えていた。DLQ ハンドラが全メッセージを無条件に ack するので、DLQ の滞在時間は保持期間ではなく consumer の到着間隔で決まる — 2周目に実測で確認した）。
> 代わりの判断は **ADR-019**。以下は撤回した案の記録である。

### Context

制約2本は左辺 `queueMaxRetryPeriodMs + dlqRetentionMs` を `resetTokenTtlMs`（3,600,000）と `publishedRetentionMs`（86,400,000）で押さえる。現行の 600,000（10分）は両方を満たすが、**DLQ の滞留を能動通知する仕組みは #23 でスコープ外**であり、検知は operator の手動確認しかない。10分は人間の反応時間に対して短く、事実上「気づいたときには消えている」設定になる。

### Decision

**1,800,000（30分）へ上げる。**

- 制約1: `300,000 + 1,800,000 = 2,100,000 < 3,600,000` ✔（DLQ 滞在の末期に再駆動しても、リセットトークンの残余は 25 分ある）
- 制約2: `2,100,000 ≤ 86,400,000` ✔
- Queue の値域: `message_retention_period` は 60〜1,209,600 秒で、1,800 秒はその内側 ✔
- **露出窓は実質伸びない。** 持参人証で引ける材料（生リセットトークン）は `resetTokenTtlMs` で有界であり（`spec/async/index.md:117`）、30分の保持は TTL 1時間の内側に完全に収まる
- 追随: 両 request `.tpl` ヘッダの `--message-retention-period-secs` を **1800** にする。`wranglerConfig.test.ts` がヘッダの秒数と `dlqRetentionMs / 1000` の一致をピン留めしているので、片方だけ動かすとテストが落ちる（意図どおり）

### Consequences

- 良い点: DLQ の確認・再駆動が人間の反応時間で回る手順になる
- トレードオフ: DLQ に行が滞在する時間が3倍になる。防壁は保持期間ではなく禁止則2条と到達制御（`spec/async/index.md:123` が「この制約は持参人証に対する防壁ではない」と明示している）なので、防壁の強さは変わらない
- 限界: **キューの実設定がこの値になっているかを、このリポジトリのどこからも観測できない。** ピン留めしているのは手順書の指示であってキューの状態ではない

---

## ADR-010（改訂）: 実体の無い手順は「無い」と書き、実体3値の判定規則と未実装章の書き方を規約として固定する

### Context

spec が定める表24個のうち実装済みは8個で、PITR 必須ステップが触る対象の大半、`reset_request_windows`、`jobs.kind` の handler が存在しない。マニュアルテストの前提手段も6つ中4つが実体を持たない。ADR-001 の改訂により、**配送の operator 導線という中心章も実体を持たなくなった。**

初版は実体3値を定義したが、**`ローカルのみ` と `なし` を分ける基準を書いていなかった**（coverage S-010）。また「実体が `なし` の節をどう書くか」の規約が無かった。

### Decision

**`docs/runtime_cloudflare.md` の手順を持つ節すべてに、手順そのものと同じ粒度で「実体」を並記する。**

- 実体の3値と**判定規則** — 判定は**「本番で今日実行できるか」**で行い、**コードの存在では判定しない**
  - **`あり`** = 本番で実行できる
  - **`ローカルのみ`** = `pnpm dev` では実行できるが本番では手段が無い
  - **`なし（#NNN）`** = どちらでも実行できない（追跡 Issue 付き）
- **`なし` の手順を省略しない。** 手順は spec が定める運用契約であり、実装より先に存在する。省略すると、実装した人が契約を知らずに別の形を作る
- **実体が `なし` の節は、次の3つをこの順で書く。**
  1. **経路は未実装であること**と、実装を受け取る Issue 番号
  2. **現状の代替手段は何か。存在しないならそう書く**（「帯域外手段がある」と読ませない）
  3. そのうえで**契約**（名前・引数・返す値・掛かるガード）
  手順の本文を、実体があるかのように命令形の手順書として書かない
- **追跡 Issue が存在しないものは本 Issue の作業として起票する**（`CLAUDE.md`）。docs 側に書くのは Issue 番号への参照だけにする
- **3値を増やさずに「デプロイ前 / デプロイ後」を注記で分ける**（2周目 arch S-003）。判定規則を「本番で今日実行できるか」に固定すると、`wrangler secret put` / `wrangler queues update` / Pulumi の `up` のように**それ自体は今日実行できるがその先が #73 で止まる**手順が `あり` とも `なし` とも読める。**これらは `あり` である**（本番のリソースに対して今日実行できる）。そのうえで、runbook の章4（デプロイ）と章5（帯域外設定）の中で **「デプロイ前手順（今日実行できる）」と「デプロイ後にしか意味を持たない手順（#73 で不可）」を節見出しで分ける。** 3値そのものは増やさない — 増やすと判定規則が2軸になり、どちらの軸で `なし` なのかが読めなくなる

### Consequences

- 良い点: runbook が「今できること」と「契約」を同時に運べる。読み手が実行可能性を誤認しない
- 良い点: 判定規則が明示されたので、`/__operator/*` が実装されて #73 が未解決という中間状態でもステータスがぶれない（`なし` である — 本番で実行できないため）
- トレードオフ: **ステータス欄は古びる。** 実装 Issue が閉じるたびに doc を触る必要がある。緩和として、ステータスの根拠を「この Issue が閉じたら `あり`」という形で書き、条件を機械的に判定できるようにする

---

## ADR-011（却下）: D1 は撤去せず、実態を正確に記述する。誤ったコメントだけ是正する

> **却下**（理由: 既存 Issue **#79**「[整理] D1 アダプターの残骸を撤去する」が同じ範囲を持っており、ADR-001 の条件「本 Issue が唯一の帰属先である」を満たさない）。
> 代わりの判断は **ADR-018**。

### Context

D1 のランタイム読み手はゼロだが、binding・Pulumi リソース・migrations・npm script はすべて残っている。加えて `README.md:51` の記述、`infra/cloudflare/pulumi/resources/index.ts:22` のコメント、per-stage の D1 スクリプト名の3つが実態と食い違う。

### 却下された Decision

D1 の撤去は行わず、`README.md` の修正と Pulumi のコメント是正を行い、スクリプト名の食い違いは追跡 Issue を起票する。

### 却下の理由

**#79 が (i) `DB` binding と `[[d1_databases]]` の去就、(ii) 陳腐化したコメントの是正、(iii) 波及先として `infra/cloudflare/pulumi/resources/index.ts` を名指しで持っている。** Pulumi のコメント是正は #79 の持ち分であり、新規の追跡 Issue も不要である。

---

## ADR-012（改訂）: 発信元単位のレート制限は「WAF ルールの記録 + #18 への引き渡し」に留め、デプロイ前チェックリストの必須手順には置かない

### Context

`spec/database/index.md:794` と `spec/recovery/index.md:309` が同じ帰属を書いている — **transport 境界の責務であり両 spec の範囲外**。Issue のスコープ外節も「実装は #51 / #18。本 Issue は運用として何を置くかの記録まで」と明示する。効き先は2つ — 共有 bucket の逼迫による巻き添えと、未認証の登録を終端させて `poison` を積む経路。

初版は WAF ルールを両 `.tpl` の「Before first deploy」へ**必須手順として**足す判断だったが、**値（窓とリクエスト数）を本 Issue で確定させない**ため、「値未定の必須手順」がチェックリストに載る（coverage S-006）。

### Decision

**コードも `.tpl` も足さず、runbook に「何を置くか」を記録する。**

- **Cloudflare WAF の rate limiting rule** を `POST /password-reset` / `POST /signup` に対して client IP キーで置く。値（窓とリクエスト数）は本 Issue が確定させず、**canonical 単位のスロットル窓（ADR-013 の 15 分）より短い窓を持つこと**という関係だけを記録する — 発信元単位が canonical 単位より粗いと、canonical 側で止まる前に発信元側が止まる意味が無い
- **`.tpl` の「Before first deploy」には置かない。** 値未定の必須手順は、実行者がそこで止まるか、独自の値を入れて記録しないかのどちらかを生む。runbook 側に「推奨。値の確定は #18」として置き、**制約から導ける具体値の例を1つ添える**
- **アプリケーション側の実装（#18）が入るまでの唯一の防壁が WAF である**ことを明記する。WAF は Pulumi にも wrangler にも現れないので、**設定されているかどうかはこのリポジトリから観測できない** — 「観測できない帯域外設定」の並びに置く

### Consequences

- 良い点: スコープ外を守りつつ、AC の「運用として何を置くかを記録する」を満たす
- 良い点: デプロイ前チェックリストに実行不能な必須手順が入らない
- トレードオフ: 必須でない以上、置かれないまま運用される可能性が残る。runbook で「唯一の防壁である」ことを明記して代替する

---

## ADR-013: 読み手の居ない運用値はコードに置かず、runbook に確定値として記録して実装 Issue へ渡す

### Context

本 Issue が確定させる運用値のうち、**コード上の読み手が存在しない**ものが3つある。

| 値 | 読み手 | 実装 Issue |
|---|---|---|
| スロットル窓の長さ / `expires_at` の猶予 | `reset_request_windows` 表そのものが未実装 | #12 |
| 1回のエクスポートの総バイト数上限 | エクスポート機能が未実装 | #15 |
| 発信元単位のレート制限の値 | transport 境界に実装が無い | #18 |

`spec/database/index.md:787` は「窓の長さは単一の設定値で、ユースケース側とアダプター側の2層が同じ DI コンテナから同じ値を受け取る。**2箇所に別々の定数を置かない**」と要求している。

### Decision

**確定値は `docs/runtime_cloudflare.md` に置き、コードには足さない。置き場所（どのモジュールの、どの型の、どのフィールドか）まで runbook が指定する。**

- スロットル窓 → `packages/core/src/application/identity/tuning.ts` の `IdentityTuning` に `resetRequestWindowMs` / `resetRequestWindowGraceMs` として、**#12 が置く**。制約 `resetRequestWindowMs < resetTokenTtlMs` を `createIdentityTuning` の検証へ足すことまで指定する
- 確定値: **`resetRequestWindowMs = 900_000`（15分）/ `resetRequestWindowGraceMs = 900_000`**。根拠 — 制約は `< resetTokenTtlMs`（3,600,000）。窓が TTL に近いと「窓が明ける前にトークンが切れて再依頼もできない」死角が生まれるので TTL の 1/4 に置く。猶予を同値にすると窓行は 30 分生き、`sweep-reset-tokens` の掃除周期に対して余裕を持つ
- エクスポート上限 → **数値は確定できない**（機能が無く spike が成立しない）。本 Issue が確定させるのは**上限の導出規則**である — 「1回のエクスポートが DO の 10 GB 上限と Workers のレスポンスサイズ上限のうち小さいほうを超えない」「超える場合は分割し、分割の単位を利用者に見せる」。**数値の確定は #15 に帰属する**ことを runbook に書く
- 空のフィールドを先に足さない理由: 読み手の無い設定値は**検証も使用も受けない宣言**であり、`createIdentityTuning` の検証を書いても走らない

### Consequences

- 良い点: 値が1箇所（runbook）で確定し、置き場所も指定されるので、#12 / #15 が形を選び直さない
- トレードオフ: **確定値が runbook にしか無い期間ができる。** その間 runbook が唯一の権威になるので、その旨と受け取る Issue 番号を明記する
- 限界: **エクスポート上限だけは数値を確定できない。** Issue 受け入れ条件4 の「エクスポート上限が確定している」に対しては**導出規則の確定と数値の帰属先の明示**をもって満たすものとし、**これが Issue 要件からの意図的な後退である**ことを plan.md のスコープ節に明示する（coverage P-005）

---

## ADR-014（改訂）: バケット共有 DO の占有時間は既存の統合テストで一過性に計測し、常設のアサーションにはしない

### Context

Issue のスコープ外節は「#58 の P-001 差し戻し条件の改訂は対象外。ただし**バケット共有 DO の負荷実測は項目3の材料として残る**」としている。元の宣言は「送信材料 RPC は配送1件あたり共有 Identity Directory DO を1回占有する。負荷の実測は #38 であり、閾値を超えた場合の逃げ道は差し戻しである」。

### Decision

**新しいベンチを作らず、既存の DO 統合スイートで `getResetMailMaterials` の所要時間を計測し、値と計測条件を runbook に記録する。計測は一過性であり、テストには残さない。**

- 記録するのは **1呼び出しの所要時間**と、そこから導ける**bucket あたりの理論スループット**（1000 / 所要 ms）
- **判断は行わない。** P-001 の差し戻しはスコープ外であり、本 Issue は材料を置くところまで
- **計測条件を必ず併記する** — miniflare 上のローカル計測であって本番の値ではない
- **性能アサーションを統合スイートへ足さない**（arch S-002）。miniflare 上の時間計測は CI で不安定で、失敗理由を取り違えさせる。plan.md の「テスト方針」に性能テストが1つも挙がっていないのはこの判断による

### Consequences

- 良い点: 委任が「実測した値が runbook にある」という形で閉じ、#58 が材料を持って開始できる
- トレードオフ: miniflare の値は本番の値ではない。**桁の材料にはなるが閾値の判定には使えない**
- トレードオフ: 一過性の計測なので、値は記録した時点のスナップショットであり、コードが変わっても自動では追随しない。runbook に計測日を書く

---

## ADR-015（新規）: operator 到達経路は設計として runbook に書き切り、実装は別 Issue へ送る。到達制御は既製手段を第一候補として評価する

### Context

ADR-002 が却下されたことで、「では何を成果物とするのか」を決める必要がある。Issue 受け入れ条件3 は **「DLQ への到達制御が**定められ**、`(event.id, owner_token)` が持参人証であることが理由として書かれている」**であり、対応項目2 も「名前・到達制御・監査ログを**確定させる**」である。**求められているのは定めることであって作ることではない。**

同時に、arch P-010 が「新設する特権面に対して Cloudflare 側の到達制御が選択肢として1つも評価されていない」と指摘した。ADR-002 が限界として認めた「レート制限を持たない」と ADR-003 が限界として認めた「operator を個人特定できない」を**両方同時に緩める**唯一の手段が、この未評価の選択肢である。

### Decision

**本 Issue の成果物は `docs/runtime_cloudflare.md` の「到達経路」章であり、コードは1行も書かない。** 章は次の5つを持ち、これが揃っていることが受け入れ条件である。

1. **経路の名前と形** — `POST /__operator/<entry>`。request Worker の `fetch` の先頭、`handleDiagnostic` の隣。DO stub は既存の `doStubs.ts` の口から引く（`idFromName` 以外を使わない）。値オブジェクトの再構築は DO の中で起きるので、渡すのはプリミティブだけ
2. **到達制御の方式** — 3案を評価し、採る案と理由を書く

   | 案 | 内容 | 評価 |
   |---|---|---|
   | (i) **Cloudflare Access（Zero Trust）** | `/__operator/*` を Access のポリシー配下に置き、認証を Cloudflare 側で終端する | **第一候補。** 追加コード無しでレート制限・個人特定・監査を Cloudflare 側に持てる。bearer 1本では得られない「誰が」がログに載る。代償は Pulumi の routes スタックへの波及と、帯域外設定が1つ増えること |
   | (ii) **専用ホスト名 + routes 分離** | operator エントリを公開ホストから分け、routes で面そのものを絞る | (i) と併用可。単独では認証を持たないので (i) か (iii) と組む |
   | (iii) **`OPERATOR_TOKEN` 秘密 + 定数時間比較の bearer** | アプリケーション側で完結する。秘密未設定なら 404 | **単独では採らない。** レート制限を持たず、総当たり耐性が秘密の長さそのもの。operator の個人特定ができない。**(i) が使えない環境の退避路としてのみ位置づける** |

   **`/__diagnostics` の var ゲートを流用する案は採らない** — `DIAGNOSTICS_ENABLED` は staging / production の `.tpl` に**意図的に不在**で `wranglerConfig.test.ts:310-314` がそれをピン留めしており、operator を通すとその封じ込めを崩す（この理由は #73 に依存しない）
3. **監査ログの要件**（ADR-003 の内容を実装非依存な形で引き取る） — 載せるのは `entry` / `locator` / `outcome` / `eventId` の4つ。**「載せてよいものの列挙」で書く**（除外の列挙で書くと列が増えたときに黙って漏れる）。**応答本文を写さない。** `payload` / `owner_token` / `terminal_reason` / 宛先 / 生トークンは載せない。置き場所は呼び出し元を知っている側（request Worker）であり、DO 側のログは「何が起きたか」しか書けず監査にならない
4. **公開するエントリの範囲** — 実装済み3本（`read-schema-version` / `list-quarantined-events` / `requeue-quarantined-event`）と、名前と契約だけ確定した2本（`read-delivery-backlog` / `delete-quarantined-event`。ADR-016）。**未実装のエントリの口は開けない**
5. **実体** — **未実装（Phase 5 で起票する Issue）。現状の代替手段は存在しない** — wrangler に DO の RPC を直接呼ぶ口は無く、state Worker は `fetch` を持たない（常に 404）。テストから DO stub を直接呼ぶ以外に経路が無い。**さらに #73 が解けるまで request Worker はデプロイできない**ので、実装 Issue が閉じても本番の到達性は #73 に従属する

### Consequences

- 良い点: **新しい特権面をインターネットへ晒す判断が、それ専用の Issue とレビューを経る。** `[docs]` Issue の中で暗黙に決まらない
- 良い点: 既製の到達制御（Cloudflare Access）を第一候補に据えたことで、bearer 1本の案が抱えていた2つの限界（レート制限なし・個人特定不可）に対する答えが設計段階で用意される
- 良い点: 実装 Issue は「作るもの」と「守るべき契約」が揃った状態で始められる
- トレードオフ: **runbook の中心章が「今日は実行できない手順」になる。** ADR-010 の書き方の規約でこれを誤読させない
- トレードオフ: (i) を採ると帯域外設定が増える（WAF / DLQ 保持期間に次いで）。runbook の「観測できない帯域外設定」の節が受け皿になる
- 限界: 到達制御の**最終決定は実装 Issue が行う**。本 Issue が固定するのは評価と第一候補までであり、Pulumi routes スタックの実地確認は実装時に要る

---

## ADR-016（新規）: maintenance RPC 2本は名前と契約だけ確定させ、記録先を runbook に置く。spec の全数列挙は伸ばさない

### Context

`read-delivery-backlog`（#51 引き継ぎ6 が本 Issue を名指し）と `delete-quarantined-event`（`spec/database/index.md:938` が名前を運用設計へ委ねている）は、**帰属としては本 Issue で正しい。** ADR-001 の改訂で実装しないことが決まったが、「では確定させた契約をどこへ書くか」が残る。

`spec/database/index.md:924` の operator 専用 maintenance 経路は**全数列挙**であり、#51 は「全数宣言を壊さないために足さず #38 へ帰属させる」と決めた。

### Decision

**名前と契約を確定させ、記録先は `docs/runtime_cloudflare.md` にする。`spec/database/index.md` の全数列挙は1行も伸ばさない。**

- **伸ばさない理由:** 全数列挙は「この経路に何が属するか」の宣言である。**実装が無いエントリを列挙に加えると、宣言と実装の乖離を spec 側に作る。** #51 が避けた変更を、その代償を払う理由（到達可能になること）が無いまま行うことになる
- **runbook が正本になる理由:** spec 自身が「実体は運用設計が定める」と委ねており、**runbook がその運用設計である。** spec を動かさずに委任を閉じられる
- 確定させる契約:

  | エントリ | 契約 |
  |---|---|
  | `read-delivery-backlog` | 読みのみ・1行も書かない・`rearm()` しない。**migration ゲートの対象である**（`enterRpc()` を経由する）— **fail-closed の DO ではこの RPC 自体が `SystemError` を返す**のであって、通過して 0 件を返すのではない。TC-44 の fail-closed 切り分けはこの性質に依存する（「ゲートを通す」と書くと「ゲートの対象外にする」とも読めるので、その表現を使わない。2周目 arch S-002）。返すのは `pendingCount` / `publishingCount` / `oldestCreatedAt`（`status IN ('pending','publishing')` の最小 `created_at`、無ければ `null`）の3値。**`quarantined` を数えない。** `payload` / `owner_token` / `aggregate_id` / `event.id` を返さない |
  | `delete-quarantined-event` | ADR-005 の共通契約（1 RPC = 1 行 / 等値2条件 / `{ deleted: boolean }` / `rearm()` しない / 監査ログの対象） |
- **実装は Phase 5 で起票する operator 経路 Issue へまとめる**（到達経路と同じ Issue）。到達経路が無いあいだ「呼べない口」だけが増える状態を避けるため、2本を先に足さない

### Consequences

- 良い点: spec の全数宣言が1つも動かない。#51 の判断と一貫する
- 良い点: 契約が確定しているので、実装 Issue が形を選び直さない
- トレードオフ: **契約が spec ではなく runbook にしかない。** spec を読んだだけの人はこの2本を知らない。runbook が正本であることを、spec の委任文が指す先として明示する
- 限界: TC-44 は本 Issue の後も実行できない。マニュアルテストの前提手段の表に `なし（#NNN）` として載る

---

## ADR-017（新規 → 2周目に改訂 → R2 に **ADR-029** / **ADR-030** が5点目・6点目を追加）: spec の改訂は4点に絞り、行を1つも足さない

> **範囲が広がった**（下の4点は着手時点の列挙である。**C3 の最終範囲は6点で、正本は ADR-030 の Consequences**）。**「行を1つも足さない」という制約そのものは追加分にも掛かり、破れていない。**

### Context

初版は spec の改訂対象を `spec/database/index.md` / `spec/recovery/index.md` / `spec/async/index.md` の3本とし、maintenance 経路の全数列挙を伸ばす前提で組んでいた。ADR-004 / ADR-005 / ADR-016 の改訂でその前提が消えた一方、arch P-003 が「索引の断定は `spec/database/index.md` だけに無い」「テストケース台帳も伸びる」と指摘した。**波及先を実際に読み直して、残るものだけに絞る必要がある。**

### Decision

**spec の改訂は次の4点に限る。行を1つも足さず、全数列挙・全数表・制約2本のいずれも動かさない。** #1 は ADR-020 への差し替えに伴って2周目に書き替えた。

| # | 対象 | 変更 | 理由 |
|---|---|---|---|
| 1 | `spec/database/index.md:458` の `jobs_lease_idx` の行 / `:565` の `outbox_lease_idx` の行 — **定義セルと用途セルの2セル**（3周目 arch S-004 で用途セルを追加） | 定義セル: **`(lease_until) WHERE status = '…'` → `(status, lease_until) WHERE status = '…'`**。用途セル: **「DO がリセットされた行の回収」→「Alarm の張り直し」**（**どちらもセルの書き替え。行は増えない**） | ADR-020。索引定義そのものを実測に合わせる。**#1 が「断定を弱める」から「定義を直す」へ変わったことで、`spec/database/index.md:517` の断定は lease 側2本については無条件で真になる**。用途セルを併せて直すのは、**同じファイルの `:471` が「回収用の `jobs_lease_idx` / `outbox_lease_idx` は Alarm の張り直しの材料であって、claim の入口ではない」と明示しており、回収そのものは claim の `SELECT` が行う**ため。定義セルだけ直すと用途セルが `:471` と食い違ったまま残る |
| 2 | `spec/database/index.md:517`「4本はいずれも宣言済みの索引の先頭列等値 + 次の列の最小で引ける」/ `spec/inventory/adapter.md:167` の `ADP-outbox-relay-001` にある同じ断定 | **runnable 側2本にだけ条件を並記する**（部分索引の述語（`status IN ('pending','running')`）を構文的に満たす形で書いた場合に限る。素朴に `WHERE status = 'pending'` とだけ書くとプランナは `*_completed_idx` を選ぶ）。**lease 側2本には条件が要らない** | ADR-020。**断定が2箇所にあり、片方だけ直すともう片方が古びる。** ADR-007 の下では4本すべてに条件が要ったが、ADR-020 では2本に減る |
| 3 | `spec/database/index.md:480` の3階層の上限の「値は実装が spike で出して運用設計が確定する」 | **spike の成立条件（`jobs.kind` の handler が1つ以上）と、それまでの値が導出であることを書く** | ADR-008。spec・コード・runbook が三重にずれるのを防ぐ |
| 4 | `spec/testcases/async/outboxDelivery.md:14`「索引で解ける形への分解は…実装レビューの確認項目とする」/ `spec/inventory/test.md:874` の対応行 | **`EXPLAIN QUERY PLAN` のアサーションで機械的に確認する旨へ直す。あわせて同じ文の前段にある「本ケースが PASS / FAIL を判定するのは**この2点だけである**」を3点へ整合させる**（2周目 arch S-001）。**2箇所とも同じ文を持つので両方直す** | ステップ3 でその確認が機械化される。**注記の書き替えであって行の追加ではない。** 前段を残すと同じケースの中で判定点の数が食い違う |

**触らないもの（読んだうえで不要と判断した波及先）:**

- `spec/database/index.md:924` の maintenance 経路の全数列挙 — ADR-016（エントリを実装しない）
- `spec/database/index.md:930` / `:938` / `:949`、`spec/recovery/index.md:284` / `:296` の「実値と続きの引き方 / 明示削除の口の名前は運用設計が定める」 — **委任先が runbook であり、runbook に書けば委任は閉じる。** spec 側の文言は真のまま
- `spec/inventory/test.md` の**行数** — #68 が「台帳の総数が実数と食い違う」ことを追跡中であり、同種の乖離を新たに作らない
- `spec/async/index.md` の3類型の全数表 — maintenance RPC は `event.type` でも `jobs.kind` でもないので、初版の時点から動かす必要が無い

### Consequences

- 良い点: spec への変更が「既存のセル・既存の断定を実測に合わせる」だけになり、宣言の全数性がどこも崩れない。**索引一覧の行数も、テストケース台帳の行数も変わらない**
- 良い点: 索引の断定が2箇所にあることを明示的に拾ったので、片肺の改訂にならない
- 良い点: ADR-020 への差し替えにより、**断定を弱める改訂が「4本すべてに条件」から「runnable 側2本にだけ条件」へ縮んだ**（lease 側は定義を直したので断定がそのまま真になる）
- トレードオフ: spec を読んだだけでは、確定した運用値と maintenance の口2本を知れない。runbook への参照が spec 側の委任文に既にあることに依存する

---

## ADR-018（新規）: D1 に関する変更は #79 に委ね、runbook は「復活しない / 読み手はゼロ / 撤去は #79」の記述に留める

### Context

ADR-011 は Pulumi の D1 コメント是正を本 Issue のコード変更に入れていたが、**#79「[整理] D1 アダプターの残骸を撤去する（呼び出し元0件のコード・binding・陳腐化したコメント）」が既にオープンで、波及先として `infra/cloudflare/pulumi/resources/index.ts` を名指ししている。** ADR-001 の条件「本 Issue が唯一の帰属先である」を満たさない。

### Decision

**`infra/` にも `apps/web/wrangler*.toml*` の D1 記述にも触らない。runbook と README での記述だけを行う。**

- runbook: 「**D1 は復活しない。** 正本は User Data DO / Identity Directory DO の SQLite。binding・Pulumi リソース・migrations・npm script は残っているが**ランタイムの読み手はゼロ**であり、撤去は **#79**」
- runbook: `{ protect: true }` について、**残す理由**（未撤去のリソースを事故で消さないため）と**解除手順**（`pulumi state unprotect` 系のコマンド、およびそれを使う場面が #79 の D1 撤去であること）の両方を書く（コメント1 §3 が「手順を書き残すだけでよい」として送った項目。coverage P-006）
- README: `:51` の「D1 carries the legacy `users` path only」を実態へ直し、per-stage の D1 スクリプトが**Pulumi が作らない名前を指しており動かない**ことを **#79** 付きで書く
- **新規の追跡 Issue は起票しない。** #79 が既に持っている

### Consequences

- 良い点: 同じ変更を2つの Issue が持つ状態が消える
- 良い点: `protect` の解除手順という、#37 からの引き継ぎ項目が落ちずに済む
- トレードオフ: Pulumi の誤ったコメント（「D1 is the system of record」）が #79 が閉じるまで残る。runbook が正しい記述を持つことで、次に触る人が誤解する窓は狭まる

---

## ADR-019（新規）: DLQ は「滞在」も「再駆動」もしない。ADR-009 を撤回し、spec との乖離は新規 Issue で追跡する

### Context

ADR-009 は `dlqRetentionMs` を 600,000 → 1,800,000 へ上げる判断を、「10 分は人間の反応時間に対して短く、事実上『気づいたときには消えている』設定になる」という診断から導いていた。**2周目のレビューがこの診断を否定したので、現物を読んで自分で確かめた。**

**実測（コードの読み取り）:**

- **`apps/web/app/worker/cloudflare/queueHandlers.ts:192-209`（`handleDlqBatch`）は、`event.id` と `type` をログへ落としたあと、例外の有無に関わらず `message.ack()` する。** ループの外にも中にも `retry()` は無い
- **`runQueueBatch`（同 `:282-315`）も、DLQ バッチについては `ackAll()` する。** 「DLQ には自前の dead-letter が無いので retry は1回の再配信のあと恒久破棄になる」という理由が JSDoc に書かれている
- **DLQ には consumer が実際に紐付いている** — `apps/web/wrangler.toml:76-80` と `wrangler.{staging,production}.toml.tpl` の `[[queues.consumers]]` が `${DLQ_QUEUE_NAME}` を宛先にしている

**したがって:**

1. **DLQ の滞在時間は `message_retention_period` ではなく、DLQ consumer のバッチ到着間隔（`max_batch_timeout = 30` 秒）で決まる。** `message_retention_period` が縛るのは **consumer が引く前の未配送分**だけである。600,000 → 1,800,000 は運用上**何も買わない**
2. **「DLQ の再駆動」という操作は実在しない。** ack 済みのメッセージは消えており、Cloudflare Queues に「消費済みメッセージを読み戻す」口は無い
3. **`spec/async/index.md:177`「デプロイのスキュー期間に publish 済みのメッセージは … retry を焼き切って DLQ へ落ちる。復旧は DLQ の再駆動である」は、実装で満たせない保証である。** 同 `:123` の制約1が持つ運用上の帰結（「DLQ 滞在の末期に再駆動しても有効なリンクが届く」）と `:200` の同旨の記述も同じ根を持つ
4. **DO 側でも回収できない。** その行は `published` になっているので `requeue-quarantined-event` の対象ではない

### Decision

**3つに分けて決める。**

**(1) ADR-009 を撤回し、`dlqRetentionMs` は 600,000 のまま据え置く。**

- 値上げが買うはずだった「人間の反応時間で回る手順」は、**即 ack である以上どの値でも成立しない。** 根拠が成立しないので、値を動かす理由が無い
- **代わりの根拠を立てて値を維持することもしない。** 保持期間が効くのは「consumer が引く前」だけであり、その状況（request Worker が未デプロイで consumer が存在しない）では**そもそも events キューにも consumer が無いので DLQ へ落ちる経路自体が無い**。したがって現行値に対して上げ下げのどちらの根拠も立たない
- **帰結: C2 のコード変更は JSDoc の書き替えだけになる。** `apps/web/wrangler.{staging,production}.toml.tpl` は**触らない**（`--message-retention-period-secs 600` のまま）。`wranglerConfig.test.ts` は `DELIVERY_TUNING_DEFAULTS.dlqRetentionMs / 1000` との**導出**で突き合わせているので、据え置けばそのまま緑である
- **制約2本は現行値で満たされている** — `300,000 + 600,000 = 900,000 < 3,600,000` かつ `≤ 86,400,000`。`tuning.ts` の JSDoc には、**この値が「DLQ 滞在時間の運用設計」ではなく「未配送分の保持上限」であること**を限界として書く

**(2) runbook は「DLQ の再駆動」を手順として書かない。**

- DLQ の章（runbook の見出し `The queue side: the DLQ`。現行の番号は 8.6 で、8.5 は `jobs` の `poison` 側である）の実体は **`なし`** である。ADR-010 の書き方の規約に従い、「**DLQ ハンドラは記録して破棄する。再駆動の手段は無い**」を節の先頭に置く
- **DLQ から得られるのは、ハンドラが落とすログ1行（`event.id` と `type` だけ）である。** これが operator 導線2つのうち Queue 側の実体の全部であり、`spec/async/index.md:170`「operator 導線は2つ」の Queue 側は**現状ログの読み取りに縮んでいる**ことを書く
- **AC-10 の「空振りする3条件」は書けない。** 3条件は「再駆動が空振りする条件」の列挙であり、再駆動が無い以上リストの前提が無い。AC-10 は「**DLQ に落ちた時点で何が失われ、何が残るか**」を書く形へ差し替える（plan.md）

**(3) `spec/async/index.md` の乖離は本 Issue では訂正せず、新規 Issue で追跡する。**

- **理由: 訂正が「文言を実測に合わせる」で済まないからである。** `:177` の「復旧は DLQ の再駆動である」を落とすと、`:123` の制約1が**機能要件としての根拠を失う**（制約は残るが、それが何を担保するのかが空になる）。埋め合わせるには「DLQ ハンドラを retain 側へ変える」「DLQ に consumer を付けず pull consumer で読む」「その保証を落とす」のいずれかを選ぶ**設計判断**が要る
- **ADR-001 の線引きに当たると、これは「実装する」側である。** 本 Issue が持つ C3（spec の最小訂正）は「**既存の断定を実測に合わせる。行を足さない**」であり、機能要件の根拠を組み替える改訂はその外にある
- **`CLAUDE.md`「実装が規則に追いついていない箇所は、閉じるか Issue で追跡する。docs に記録しない」に従い、Issue で追跡する。** progress.md の起票候補に1本足す（5番）。**runbook 側に書くのは実体3値と Issue 番号への参照だけ**であり、「spec はこう言っているが実装はこうである」という乖離の記述は書かない

### Consequences

- 良い点: **根拠の成立しない値変更が計画から落ちた。** 変更が3ファイル（`tuning.ts` + `.tpl` 2本）から1ファイルへ縮み、ステップが1つ消える
- 良い点: runbook の中心章が「実行できない手順を実行できるように書く」失敗を1つ回避する。plan.md がリスク節で「本 Issue の品質の中心」と呼んでいるもの
- 良い点: 乖離が Issue として残るので、DLQ ハンドラの設計（#51 が決めた ack）を変えるかどうかの判断が、それ専用のレビューを経る
- トレードオフ: **Issue の受け入れ条件2 の「DLQ の確認・再駆動が手順として書かれている」は、「確認（= ログ）の手順 + 再駆動が存在しないことの記録」という形でしか満たせない。** これは事実の正確な反映であり、ADR-001 のトレードオフと同種である
- 限界: **本 Issue は乖離を検出して記録するところまでであり、`spec/async/index.md` は乖離を抱えたまま残る。** 閉じるのは新規 Issue である

---

## ADR-020（新規、ADR-007 を差し替え）: Alarm 再武装は `INDEXED BY` をやめ、`*_lease_idx` の再定義 + runnable 側の冗長述語で解く

### Context

ADR-007 は (b)（索引の再定義）を却下する理由として「`*_lease_idx` は先頭列が1本増え、**かつ部分述語を失う**ので、`done` / `poison` / `published` / `quarantined` を含む全行が索引に載る」と書いていた。**2周目のレビューがこれを事実誤認だと指摘したので、自分で EQP を取り直した。**

**実測（SQLite 3.51.0、`packages/core/src/adapters/cloudflare/schema/plan.ts:89-127` と同一の DDL）:**

| 索引定義 | クエリ | EQP |
|---|---|---|
| `jobs_lease_idx (lease_until) WHERE status='running'`（現行） | `SELECT min(lease_until) FROM jobs WHERE status='running'` | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` ✘ |
| **`jobs_lease_idx (status, lease_until) WHERE status='running'`**（再定義） | 同上（**`INDEXED BY` 無し・冗長述語無し**） | **`SEARCH jobs USING COVERING INDEX jobs_lease_idx (status=?)`** ✔ |
| `jobs_runnable_idx (status, next_run_at) WHERE status IN ('pending','running')`（現行のまま） | `SELECT min(next_run_at) FROM jobs WHERE status IN ('pending','running') AND status='pending'` | **`SEARCH jobs USING COVERING INDEX jobs_runnable_idx (status=?)`** ✔ |
| 同上 | `SELECT min(next_run_at) FROM jobs WHERE status='pending'`（冗長述語なし） | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` ✘ |

`outbox_events` 側も同型・同結果（`outbox_lease_idx` を `(status, lease_until) WHERE status='publishing'` に再定義すると素朴なクエリが `COVERING INDEX outbox_lease_idx` になる）。

**したがって却下理由は成立しない — 先頭列の追加と部分述語の保持は排他ではない。** `CREATE INDEX ... (status, lease_until) WHERE status = 'running'` は部分索引のままであり、`done` / `poison` の行は載らない。比較の決め手が消えた。

### Decision

**「seek にする側を採り、コストを受け入れて件数上限へ織り込む側を採らない」という ADR-007 の中心判断はそのまま引き継ぐ**（理由も同じ — `status` グループのサイズは運用値では有界にならないので、後者は判断ではなく先送りになる）。**解き方だけを (b') へ差し替える。**

**(b') = `*_lease_idx` を `(status, lease_until)` へ再定義し、runnable 側2本には冗長述語を書く。`INDEXED BY` は1つも使わない。**

| 対象 | 変更 |
|---|---|
| `packages/core/src/adapters/cloudflare/schema/plan.ts` | `jobs_lease_idx` を `(status, lease_until) WHERE status = 'running'` へ、`outbox_lease_idx` を `(status, lease_until) WHERE status = 'publishing'` へ（**DDL 2行**） |
| `packages/core/src/adapters/cloudflare/alarmSchedule.ts` | runnable 側2本に冗長述語を足す（`WHERE status IN ('pending','running') AND status = 'pending'` / `WHERE status IN ('pending','publishing') AND status = 'pending'`）。**lease 側2本は現行のまま1文字も変えない** |
| `spec/database/index.md` / `spec/inventory/adapter.md` | ADR-017 #1・#2 |

**(d)（`INDEXED BY` + 冗長述語）を採らない理由:**

- **本番コードに `INDEXED BY` を入れると、将来の schema 変更が壊れる形が1つ増える。** 索引が改名・削除された瞬間にクエリの**準備**が `no such index` で失敗し、これは `durableObjectBase.ts:378-384` / `:453-459` の `try / catch`（`alarm()` から throw しない規約）に握られる。**先頭と末尾の両方の `rearm` が同じ理由で落ちると、その DO は Alarm を張り直せないまま静かに止まる**（2周目 arch P-003）。fail-closed と違って固定間隔の張り直しも掛からず、AC-29 が「横断発見の手段が無い」と書く検知不能状態に落ちる。**`alarmSchedule.ts` を新たに throw しうる関数にするのは、この Issue が買いたいもの（コストの低減）に対して高すぎる**
- **ADR-007 が (d) の長所として挙げた「どちらを消してもクエリの準備が失敗するので保護が強い」は、そもそも4本中2本にしか成立していなかった**（同 arch P-003。**実測で再現した** — lease 側2本には冗長述語が無く、`INDEXED BY` を外すと失敗せずに `*_completed_idx` へ**黙って落ちる**）。長所が半分しか無く、短所が上のとおりである
- **(b') では runnable 側の冗長述語を消しても黙って `*_completed_idx` へ落ちるだけで、例外は上がらない。** 保護は弱いが、**壊れ方が「遅くなる」であって「Alarm が張られない」ではない。** 守りは AC-20 の EQP アサーションが持つ（下）

**(b') の代償と、それが払える理由:**

- **既に初期化済みのローカル DO の作り直しが要る**（`CREATE INDEX IF NOT EXISTS` は既存の索引を再定義しない）。**これは本 Issue が AC-27 で runbook に書く `rm -rf apps/web/.wrangler/state` そのものである**
- **本番側の代償はゼロである。** `spec/database/index.md:866` が「**未配備のあいだは、後から足す表も新しいバージョンを起こさず初回のバージョンの DDL を拡張する — `schema_version` を上げるのは最初の本番配備以降である。既に初期化済みの開発環境の DO は拡張後の表を持たないので作り直す（配備前なので影響はそこに限られる）**」と明示している。**「未配備」の判定基準は3周目に差し替えた**（arch S-005）— **判定は「リモートに DO インスタンスが1つも存在しないこと」で行い、#73（request Worker がデプロイできないこと）では行わない。** DO クラスを持つのは state Worker であり `deploy:<stage>:state` は通るので、判定を request Worker の可否に預けると **state だけ先にデプロイされた瞬間に根拠が切れる**。本当の条件は「DO を叩く経路が無いのでインスタンスが作られていない」ことである。**万一リモートに v1 の DO が存在すると、`CREATE INDEX IF NOT EXISTS` は再定義しないので新定義は永久に張られず、EQP テストは新規 DO しか見ないため何も検出しない**（そのときは v2 を起こす形になり (b') の形そのものが変わる = 手戻り）。**今日はリモートの DO の存在を確認する手段が無いので、ステップ1(8) で「未配備」として記録し、その記録を根拠として明示する。** そのうえで **`schema_version` は動かさず、migration step も足さない**

**索引欠落の検知手段を計画に入れる**（2周目 arch P-003）。(b') では索引が落ちても例外が上がらないので、**検知はテストが唯一の手段になる。** ステップ3 で入れる EQP アサーションは4本それぞれが**目的の索引名を選ぶこと**を assert するので、**索引が削除・改名された場合も、部分述語が変えられた場合も、冗長述語が消された場合も落ちる。** テストは `schema/plan.ts` が張る現物の DDL に対して回るので、DDL とクエリのどちらが動いても検出できる。

**テストは索引名を assert する**（ADR-007 から引き継ぐ）。現行4本の EQP は `SEARCH ... USING INDEX *_completed_idx` であり **`SCAN` を含まない**ので、「`SCAN` を含まない」assertion は修正前でも通り、守るべき性質を1つも守らない。

### Consequences

- 良い点: **`spec/database/index.md:517` の断定が、runnable 側の冗長述語という1条件だけで真になる。** ADR-017 #2 の spec 改訂が「4本すべてを条件つきに弱める」から「runnable 側2本にだけ条件を並記する」へ縮み、lease 側は**定義セルの更新だけ**で断定がそのまま真になる（宣言が弱まらない）
- 良い点: **`INDEXED BY` を入れないので、`CLAUDE.md` が言う「意図的なランタイムのロックイン」が1つも増えない。** クエリは移植可能な SQL のままである
- 良い点: **`alarmSchedule.ts` が throw しうる関数にならない。** 索引欠落時の壊れ方が「遅くなる」に留まり、「Alarm が静かに張られなくなる」経路を作らない
- 良い点: 再武装4本が seek になり、**再武装のコストが backlog サイズから独立する**
- トレードオフ: **`schema/plan.ts` の DDL を触る**（ADR-007 は触らずに済ませていた）。`spec` の索引一覧のセルも2つ動く。ただしどちらも行数は変わらず、`schema_version` も migration step も動かない
- トレードオフ: **runnable 側の冗長述語には言語的な保護が無い。** 次の人が「重複した条件だ」と思って消すと黙って遅くなる。守りは EQP テストと `alarmSchedule.ts` の JSDoc の2つであり、**JSDoc には「冗長述語が要るのは runnable 側2本だけで、lease 側は索引定義がその役を果たす」という射程つきの説明を書く**
- 限界: **1起床のコストは backlog サイズから独立しない。** claim の `SELECT` のソートが残る（ADR-008 の改訂）。本 ADR が独立させたのは**再武装の4本だけ**である

---

## ADR-021（新規）: claim の `SELECT` は `*_runnable_idx` を選ばない。実測形を運用値の材料として記録し、spec の断定との食い違いは別 Issue で追跡する

### Context

ADR-008 の導出表は、claim 側の EQP として `SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?)` を「`rowRunner.ts` の現物」として載せていた。**3周目のレビューがこれを「現物と違う文を測っている」と指摘したので、自分で現物を読み、EQP を取り直した。**

**現物**（`packages/core/src/adapters/cloudflare/rowRunner.ts:174-181`）:

```sql
SELECT * FROM ${descriptor.table}
 WHERE status IN ('pending', ?) AND next_run_at IS NOT NULL AND next_run_at <= ?
 ORDER BY next_run_at ASC LIMIT ?
```

第2の `status` は `descriptor.leasedStatus` の**バインドパラメータ**である。**実測**（SQLite 3.51.0、`schema/plan.ts` と同一の DDL）:

| 文 | EQP |
|---|---|
| 現物（バインド） | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY` |
| 現物（バインド、`outbox_events`） | `SEARCH outbox_events USING INDEX outbox_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY` |
| `status` をリテラルにしたもの | `SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?)` + `USE TEMP B-TREE FOR ORDER BY` |

**指摘は正しい。** プランナは部分索引の述語 `status IN ('pending','running')` をバインド値が満たすことを証明できないので `*_runnable_idx` を採れない。**副産物として `next_run_at <= ?` が索引制約にならず残余述語に落ちる** — 走査量は「実行可能集合 ∧ due」ではなく**実行可能集合そのもの**に比例する。

これにより `spec/database/index.md` の次の2箇所が**現状偽**である。

- `:457` — `jobs_runnable_idx` の用途セル「claim（実行可能集合の絞り込み …）と Alarm の張り直し」
- `:1026` — 索引利用表「ジョブの claim（実行可能集合を `next_run_at` の昇順で上限件数まで）→ `jobs_runnable_idx`（集合の絞り込みまで）」（`outbox_runnable_idx` の同型行も同じ）

選択肢: (a) C3 に spec のセル訂正を足す / (b) `rowRunner.ts` の `IN ('pending', ?)` を `descriptor.leasedStatus` のリテラル埋め込みへ変えて断定を真にする / (c) 別 Issue で追跡する。

### Decision

**(c)。本 Issue は実測形を ADR-008 の導出表・ステップ1(2)・AC-40 に反映するところまでとし、`spec/database/index.md:457` / `:1026` は動かさず、乖離は新規 Issue で追跡する**（ステップ6 の起票候補6番）。

**(a) を採らない理由:** C3 の規則は「既存の断定を実測に合わせる。行を足さない」だが、**C1 では spec の訂正と同時にコードが実測を断定へ寄せる**（索引が seek になる）ので、訂正後の spec は真になる。ここで (a) を採ると、**コードは直らないまま spec に「設計意図は達成されていない」と書き込むことになる** — それは訂正ではなく乖離の記録であり、`CLAUDE.md`「実装が規則に追いついていない箇所は、閉じるか Issue で追跡する。**docs に記録しない**」の反対側に立つ。

**(b) を採らない理由:** ADR-001 の線は「Issue 本文が『実装する』を要求しているか」「記録だけでは受け入れ条件が自己矛盾するか」であり、**claim クエリの索引選択はどちらにも当たらない。** #51 が本 Issue へ渡した2択（Issue コメント5 §3）は**再武装の4本**についてのものであって claim ではない。**方法としては安い**（テーブル名・列名は既に同じ閉じた descriptor から埋め込んでおり、実測でプランが切り替わることも確認済み）が、**安さはスコープに入れる理由にならない。** 提案形として追跡 Issue の本文に載せる。

**runbook の書き方の帰結:** AC-40 は claim 側のコストを運用値の材料として書かせるが、**索引名は書かせない。** 索引名を書くと、runbook と spec のどちらかが必ず誤りである状態が読者に見える形で残る。書くのは**性質**（走査は実行可能集合ぶん / ソートは due で絞った集合ぶん / どちらも件数上限では有界にならない）だけであり、これは `spec/database/index.md:471` が運用設計へ委ねた内容そのものである。

### Consequences

- 良い点: **runbook に誤った索引名が刻まれる経路が消えた。** ADR-008 の導出表も現物を測った形になった
- 良い点: ADR-008 の結論（件数上限では有界にならない）が**強くなった** — 走査項が due で絞られないぶん、上限を下げても効かない範囲が広い
- 良い点: 修正の形（リテラル埋め込み）と実測の裏取りが追跡 Issue に残るので、受け取る側が調べ直さずに済む
- トレードオフ: **`spec/database/index.md:457` / `:1026` は偽のまま残る。** 閉じるのは追跡 Issue である。`CLAUDE.md` が許す形（Issue で追跡）だが、本 Issue の中では解消しない
- 限界: **実測は SQLite 3.51.0 のプランナに対するものである。** workerd の SQLite が別のバージョンになれば選択が変わりうる（2周目に (a) ローカル sqlite3 と (b) DO プールが4本すべてで一致していることは確認済みだが、将来を保証するものではない）

---

## ADR-022（新規）: ローカル DO の locator 逆引きは**実在する**。AC-28 を実態へ書き替え、検証手順に migration ゲートの通過を含める

### Context

AC-28 と steps ステップ1(6) は「**DO id のハッシュから locator を逆引きする手段が無い**」を1周目から結論として持ち回っていた。**3周目のレビューがこれを実測と食い違うと指摘したので、作業ツリーの現物で自分で確かめた。**

**実測**（`apps/web/.wrangler/state/v3/do/`）:

- 各 DO の sqlite ファイルは miniflare が張る **`__miniflare_do_name (id INTEGER PRIMARY KEY, name TEXT)`** を持ち、**`idFromName` に渡した名前をそのまま保持している**
  - `…-IdentityDirectoryDurableObject/` の16ファイル → `dir:g1:b0` 〜 `dir:g1:b15`
  - `…-UserDataDurableObject/87b6d09d….sqlite` → `01a02dba-dc30-716d-89c2-005acc2fcebf`（userId そのもの）
- したがって **`for f in …/*.sqlite; do sqlite3 "$f" "SELECT name FROM __miniflare_do_name"; done` でディレクトリ全走査の逆引き表が作れる**
- **副次的な発見:** 現物の17ファイルは**どれも `__miniflare_do_name` しか持たず、`_meta` も業務表も無い。** DO が作られただけで migration ゲートを通っていない状態がありうる

**指摘は正しい。** 結論を先取りした指示（「手段が無いことを確認する」）が、1周目から3周にわたって実測されないまま残っていた。

### Decision

**AC-28・Phase 4 の線引き表・ステップ1(6)・runbook 章立て6 の4箇所を実態へ書き替える。**

1. **ローカルは逆引きできる。** `__miniflare_do_name` の存在と、全走査で逆引き表を作るコマンドを runbook に載せる。**「逆引きできない」と書かない** — 実在する運用手段を「無い」と書くのは `CLAUDE.md`「保証には限界を並記する」の反対側であり、限界を過大に申告する誤りである
2. **限界は本番側に置き直す。** 本番では**ファイルへ触れる手段そのものが無く**、得られるのは `read-schema-version` が返す1値だけである。逆引き以前の話なので、限界の主張はこちらのほうが強い
3. **ステップ1(6) の指示から結論の先取りを外す**（「逆引き手段の有無を実測する」）。**同じ誤りが3周残った直接の原因は、指示が結論を含んでいたことである**
4. **検証手順に migration ゲートの通過を含める。** Phase 4 の「再初期化で新しい索引定義が張られる」は、`rm -rf` の直後に見ると `__miniflare_do_name` しか無いファイルを見ることになり、**「張られていない」と誤判定する。** ゲートを通す操作（ログイン等）まで踏んでから見る

### Consequences

- 良い点: runbook が実在する運用手段を1つ落とさずに済む。ローカルでの障害調査で「どのファイルがどのユーザーか」が引ける
- 良い点: 限界の主張が「逆引きできない」から「本番ではファイルに触れない」へ移り、**強い側の限界が正しく残る**
- 良い点: 誤判定しやすい検証手順（空のファイルを見て索引の有無を判断する）が手順の側で塞がれた
- トレードオフ: **`__miniflare_do_name` は miniflare の実装詳細であり、契約ではない。** 名前も存在も miniflare のバージョンで変わりうるので、runbook に「miniflare の実装詳細に依存する。バージョンが上がったら確かめ直す」を並記する
- 限界: **本番側は変わらない。** 逆引きが要る場面（PITR の影響範囲の特定）は `spec/database/index.md:897` が言うとおり `list-bucket-user-ids` + `read-schema-version` の全走査でしか作れず、その手段も未実装である

---

## ADR-023（新規）: `spec/rotation/index.md` の運用実体は #67 が受け取る。PITR の checkpoint 無効化だけを本 Issue に残す

### Context

`plan.md:22` は runbook の根拠を「`spec/async` / `spec/database` / `spec/rotation` / `spec/recovery` の4本」と宣言しているが、**`spec/rotation/index.md` に対応する AC は AC-31 の「ローテーション4エントリを maintenance 経路の全数表に載せる」しか無かった。** 実測すると同ファイルは運用設計へ次を委ねている。

| 箇所 | 委任の内容 |
|---|---|
| `:52` | 移送の**実行前承認と実行監査の様式・チャンクサイズ**などの運用実体 |
| `:157` | **両ローテーションのデプロイ順序の手順化** |
| `:159` | **両鍵の同時漏えい時の順序の選択と手順** |
| `:16` | **ローテーション直後に旧 bucket 宛のリンクが死ぬことの告知** |
| `:198` | ローテーション maintenance 経路そのものの**到達制御・実行前承認・監査** |
| `:205` | **PITR で復元した bucket の checkpoint は無効として扱い、移送を再駆動してから退役を判定する**（退役デプロイ直前の checkpoint 再読を含む） |

これらは本 Issue の AC にも「含まれないもの」にも無く、**実装フェーズが AC-41 の対応表を作る段（ステップ1(7)）で初めて当たり、そこで「AC を足すか、委任ではない理由を書くか」の判断を迫られる。** 判断材料（#67 との線引き）は計画側にしか無いので、実装中の手戻りになる。

### Decision

**`:52` / `:157` / `:159` / `:16` / `:198` は #67 が受け取る。`:205` だけを本 Issue に残す。**

**#67 へ送る理由:** 5つはいずれも**ローテーションという操作そのものの運用実体**である。ローテーションは `rotate-encryption` の起動もローテーション4エントリも未実装で、**#67 が実装と運用手順の両方を持っている。** 承認の様式・チャンクサイズ・デプロイ順序は、**駆動側（operator 経路の反復呼び出し）の形が決まらないと具体形が書けない** — 本 Issue が書いても #67 で再検討される。ADR-016 が maintenance RPC 2本について採ったのと逆向きに見えるが、あちらは**契約（名前・引数・返す値）**であり実装非依存だったのに対し、こちらは**手順**であって駆動側の形に依存する。

**`:205` を残す理由（非対称の根拠）:** これは**ローテーションの手順ではなく PITR の手順の一部**である。PITR は本 Issue が受け入れ条件7 で必須ステップまで書き切るものであり（AC-30）、`:205` は「PITR を実行したらその bucket の checkpoint を無効として扱う」という**PITR 側の後始末**である。落とすと、PITR の後に**漏えい鍵の退役が checkpoint を根拠に通ってしまう**（安全側に倒れない）。**ローテーションが未実装であることは理由にならない** — AC-30 は既に未実装の表（`session_epoch` / `ai_client_connections` / `password_reset_tokens`）についても手順を書く方針であり、そこだけ別扱いにすると方針が2つになる。

**書き方:** `plan.md`「含まれないもの」に5点を明示列挙し、runbook 章立て10 の maintenance 全数表の脚注に「ローテーションの運用実体は #67」を1行置く。`:205` は runbook 章立て11 の PITR 節に (c) として置く。

### Consequences

- 良い点: **AC-41 の対応表がステップ1(7) で埋まる** — `spec/rotation/index.md` の6ヒットが「#67 が受け取る」5つと「AC-30 (c)」1つに全数で割り当てられ、実装中の判断が残らない
- 良い点: 安全側の手順（`:205`）だけが残り、駆動側の形に依存する手順が #67 へ揃って移る
- トレードオフ: **非対称である。** 同じファイルの委任を分けたので、理由（手順か後始末か / 駆動側の形に依存するか）を明示しないと恣意的に見える。本 ADR がその理由を持つ
- 限界: **#67 が受け取ることは #67 側に書かれていない。** 本 Issue が #67 へコメントを足すかどうかはステップ6 の起票作業の判断に委ねる（新規 Issue は切らない — #67 が既に持っている範囲である）

---

## ADR-024（新規 → R2 に **ADR-031** で機構を差し替え）: デプロイのスキュー期間に in-flight の配送が焼き切れることは、**運用上の事実**として章4 に1箇所で書く

> **改訂**（理由: 焼き切りを **request / state の2 Worker のスキュー**に帰属させたのが誤りだった。migration ゲートはその差では発火しない — R2 に実装を読んで確認した）。
> **「運用上の事実として章4 に書く」「本文は章4 が持ち 8.6 から参照する」「復旧手段の不在を書くことが要点である」という判断そのものは ADR-031 が引き継ぐ。** 変わったのは機構と契機だけである。以下は改訂前の記録である。

### Context

Issue の対応項目2 は「fail-closed になる前に publish 済みのメッセージは、送信材料 RPC が migration ゲートで `SystemError` を返し retry を焼き切って DLQ へ落ちる」を運用手順として記録するよう明示的に求めている。**ADR-019 でこの記述の後段（「復旧は DLQ の再駆動である」）は実体 `なし` として決着したが、前段の「スキーマを進めるデプロイ中に in-flight の配送が焼き切れる」という運用上の事実そのものは決着していなかった。**

`.thread/38` 全体で「スキュー」は ADR-019 と progress.md の**乖離追跡の文脈にしか現れず**、runbook に書く指示がどこにも無かった。AC-10 が求めるのは「DLQ に落ちた時点で何が失われ何が残るか」であって、「**どういう運用操作をすると落ちるのか**」ではない。

### Decision

**運用上の事実として runbook に書く。本文は章4（デプロイ）が持ち、章 8.6（DLQ）からは参照する。**

書く内容は1文である — **「スキーマを進めるリリースは、その時点で publish 済みのメッセージを送信材料 RPC の migration ゲートで焼き切って DLQ へ落とす。復旧手段は無く、利用者の再依頼が唯一の出口である。」**

- **章4 が本文を持つ理由:** これは**デプロイという操作の帰結**であり、デプロイ手順を読む人が知っていなければならない。DLQ の章に埋めると、DLQ を見に行った人しか知らない
- **8.6 から参照する理由:** AC-10 の「落ちた時点で何が失われ何が残るか」の直前に「落ちる典型的な契機」が要る。ただし**同じ事実を2箇所で育てない**（`testing.md` と runbook 章14 に対して既に採っている方針と同じ）
- **これは乖離の記述ではない。** ADR-019 (3) が禁じたのは「spec はこう言っているが実装はこうである」という書き方であり、**「この操作をするとこうなる」は実体の記述である。** 復旧手段が無いことは `なし` の実体そのものであって、spec との突き合わせを読み手にさせるものではない
- **復旧手段の不在を書くことが本項の要点である。** ADR-019 で再駆動が消えた結果、**この経路には出口が1つも無くなった。** 書かないと、operator は原因不明のリセットメール未達を後から説明できない

### Consequences

- 良い点: 対応項目2 の前段が AC を持つ（AC-6 に1句、AC-10 に契機）。Issue 要件のうち唯一 AC の無かったサブ項目が閉じる
- 良い点: **デプロイという最も頻度の高い運用操作の副作用が、デプロイ手順のところに書かれる**
- トレードオフ: デプロイ手順が「ロールバック不可」に加えてもう1つ不可逆な副作用を抱えることになり、読み手の心理的コストが上がる。**それが事実である**
- 限界: **緩和策を書けない。** in-flight を待ってからデプロイする手段（backlog を 0 にしてからデプロイする）は `read-delivery-backlog` が未実装なので**観測できず**、待つべきかどうかを判断できない。これも実体 `なし` として並記する

## ADR-025: Alarm 再武装の4本を定数配列として export し、EQP テストはその配列に対して回す

### Context

ステップ3 の EQP アサーションは「`schema/plan.ts` が張る現物の DDL に対して、`alarmSchedule.ts` が実際に発行する文が目的の索引を選ぶ」ことを確認するものである。ところが4本の SQL は `nextAlarmTime` の中にリテラルとして埋め込まれており、テストから参照する手段が無かった。

素朴な実装はテスト側に同じ4本を書き写すことだが、それでは**写しが本体からずれた瞬間にテストが嘘になる**。テストは「本体が発行する文」ではなく「かつて本体が発行していた文」を測ることになり、ADR-020 が「索引欠落の唯一の検知手段」と位置づけたものが検知しなくなる。しかもそのずれは静かに起きる（両方とも構文的に正しい SQL なので、何も落ちない）。

### Decision

**4本を `ALARM_MINIMUM_QUERIES` として `alarmSchedule.ts` から export し、`nextAlarmTime` はその配列を `map` する。** テストは配列そのものに `EXPLAIN QUERY PLAN` を掛け、期待する索引名を位置で対応づける。

**production コードにテスト専用のデータ（期待索引名）は入れない。** 索引名の配列はテスト側が持ち、配列の位置で本体の文と対応させる。「テストのために本体へフィールドを1つ足す」形を避けるためである。

steps.md はこの export を指示していないが、ステップ4 の「冗長述語を足す」より前に入れても**赤/緑の判定に影響しない**（文面を変えない純粋な構造変更である）ため、ステップ3 の「4本とも落ちることを確認する」はそのまま成立した。実際に4本とも落ちることを確認してからステップ4 を入れている。

### Consequences

- テストが測る対象が本体の文そのものになり、写しのずれという失敗様式が構造的に消える
- `alarmSchedule.ts` の public API が1つ増える。JSDoc に「テストが本体の文を測れるようにするために export している」を書き、意図が読めるようにした
- 索引名とクエリの対応づけが位置に依存する。配列の順序を変えると対応がずれるが、そのときはテスト側の配列も同時に読むことになるので、写しのずれと違って静かには壊れない

## ADR-026: runbook は英語で書く

### Context

`testing.md` の確認手順は `docs/runtime_cloudflare.md` に対して**日本語の grep パターン**（「デプロイ前」「スキュー」「あり」「ローカルのみ」「なし（#」など）を掛ける形で書かれており、runbook が日本語であることを前提にしている。一方 `docs/` 配下の現存4ファイルはすべて英語で、`docs/runtime_cloudflare.md` の現行スタブも `README.md` も `CLAUDE.md` も英語である。

### Decision

**英語で書く。** 判断根拠は「同じディレクトリの他の文書と言語が揃っていること」であり、`docs/` に日本語の文書を1本だけ混ぜると、この runbook を読む前に「どちらの言語で書かれているか」を確かめる手間が恒常的に発生する。参照関係も英語側（`README.md` / `CLAUDE.md` / `.tpl` のヘッダ）から来る。

実体3値のラベルは `Available` / `Local only` / `None (#N)` とする。

### Consequences

- **`testing.md` の日本語 grep パターンはそのままでは0件になる。** 確認する側は対応する英語の語（`Reality` / `Available` / `Local only` / `None (#` / `skew` / `before the deploy` / `after the deploy` など）へ読み替える必要がある。**判定内容そのものは変わらない**（「その節が実体3値を持つか」「スキュー期間の帰結が1箇所にあるか」を見る点は同じ）
- `spec/` は日本語のままなので、runbook から spec の用語を引くときに訳語が挟まる。用語の正本は spec 側にあるので、runbook では初出時に対応が分かる書き方（`quarantined` / `poison` / `terminal_reason` のように列名・状態名はそのまま）を採った

## ADR-027: スロットル窓の運用値は、読み手が無いまま runbook で確定させる

### Context

AC-16 は「スロットル窓の長さと窓行の `expires_at` の猶予の**両方が確定値で**書かれている」ことを求める。一方 ADR-013 は `identity/tuning.ts` に `resetRequestWindowMs` を**足さない**（読み手が無いフィールドを置くとコンテナの roster が実装と食い違う）と決めている。つまり「値は確定させるが、コードには置かない」という状態を作る必要がある。

数値そのものは `spec/` のどこにも無い。

### Decision

**runbook 章 12.4 で、長さ 900,000 ms（15分）・猶予 300,000 ms（5分）を確定値として書き、置き場所（`IdentityTuning` の `resetRequestWindowMs` / `resetRequestWindowGraceMs`）と受け取る Issue（#12）を並記する。**

長さ 15 分は、`loginLockoutMaxMs` / `loginAttemptDecayMs` と同じ桁に揃えた — 濫用抑止の時間尺度が3つバラバラだと運用者が覚えられず、同じ攻撃者に対する体感が経路ごとに変わる。猶予 5 分は、窓を合成する層（ユースケース）と窓行を掃除する層（`sweep-reset-tokens`）のあいだの時計ずれに対する余裕であり、**猶予が 0 だと境界上で `sweep` がまだ数えている窓を消して2通目が飛ぶ**という、`spec/usecases/identity.md:208` が名指ししている失敗様式そのものを防ぐ。

### Consequences

- コードには何も足していないので、`tuning.test.ts` も DI コンテナの roster も動かない
- **確定値が runbook にしか無い期間ができる。** #12 が実装するときに runbook から読み取る形になり、読み落とすと別の値が入りうる。緩和として、章 12.4 にフィールド名まで書いて「ここへ入る」を機械的に辿れるようにした
- 猶予という第2の値の存在自体が spec に無い（`spec/database/index.md:786` が「窓の長さと `expires_at` の猶予」と2つを名指ししているのが唯一の根拠）。値の妥当性は #12 の実装時に再評価される

## ADR-028（覆された → **ADR-029** が差し替え）: `spec/database/index.md` の索引利用表（`:1027` / `:1030`）は本 Issue では触らない

> **覆された**（理由: 前提「この表の整合は #84 が閉じる範囲に入る」が偽だった。#84 の射程は `:457` / `:1026` だけで、本文が「spec 側は1文字も動かさなくてよい」と書いている）。
> 代わりの判断は **ADR-029**。以下は覆した案の記録である。

### Context

ステップ2(1) で `jobs_lease_idx` / `outbox_lease_idx` の**用途セル**を「DO がリセットされた行の回収」から「Alarm の張り直し」へ揃えた（3周目 arch S-004。`:471` が「回収用の `*_lease_idx` は Alarm の張り直しの材料であって claim の入口ではない」と明示しており、回収そのものは claim の `SELECT` が行うため）。

ところが同ファイルの**索引利用表**（`:1027` / `:1030`）にも「lease 満了の `running` 行の回収 → `jobs_lease_idx`」という同型の行があり、こちらは触っていない。

### Decision

**触らない。** steps.md のステップ2 は訂正4点を明示的に列挙しており、索引利用表はそこに入っていない。ステップ2 は同時に「行を足さない。全数列挙・全数表・制約2本のいずれも伸ばさない」と定めている。

### Consequences

- **`:458` / `:565` の用途セルと `:1027` / `:1030` のあいだに食い違いが残る。** ただしこれは本 Issue が作った食い違いではない — `:471` と `:1027` はもともと食い違っており（回収の主体は claim の `SELECT` である）、本 Issue は片方を `:471` へ揃えただけである
- 索引利用表は `spec/database/index.md:1026` の「claim → `*_runnable_idx`」という**現状偽の断定**と同じ表にある。この表の整合は **#84** が閉じる範囲に入るので、そちらで一括して直すのが自然である

---

## ADR-029（ADR-028 の改訂）: 索引利用表（`:1027` / `:1030`）は本 Issue で直す

### Context

**ADR-028 の前提が偽であることが確認された。** ADR-028 は `:1027` / `:1030` の食い違いを「#84 が閉じる範囲に入る」として据え置いたが、`gh issue view 84` で本文を確認したところ **#84 の射程は `:457` / `:1026`（claim → `*_runnable_idx` の断定）だけ**であり、提案する修正形は `rowRunner.ts` 側のリテラル埋め込み、本文は明示的に「spec 側は1文字も動かさなくてよい」と書いている。`:1027` / `:1030` は #84 の対象でも副作用でもなく、**#84 を閉じても偽のまま残る。**

実測でも裏を取った（`sqlite3 3.51.0` に `schema/plan.ts` と同一の DDL を張って `EXPLAIN QUERY PLAN`）:

| 文 | EQP |
|---|---|
| claim の `SELECT`（`status IN ('pending', ?) AND next_run_at IS NOT NULL AND next_run_at <= ?`） | `SEARCH jobs USING INDEX jobs_completed_idx (status=?)` + `USE TEMP B-TREE FOR ORDER BY` |
| 同上のリテラル形（#84 の提案形） | `SEARCH jobs USING INDEX jobs_runnable_idx (status=? AND next_run_at>? AND next_run_at<?)` |
| claim の CAS `UPDATE` | `SEARCH jobs USING INDEX sqlite_autoindex_jobs_1 (operation_key=?)` |
| `min(lease_until) WHERE status = 'running'` | `SEARCH jobs USING COVERING INDEX jobs_lease_idx (status=?)` |

**どちらの回収経路も `lease_until` を絞り込みに使わない。** `*_lease_idx` を `WHERE` の項で読む文はリポジトリ全体で `alarmSchedule.ts` の `min(lease_until)` 2本だけである。

### Decision

**ADR-028 を覆し、`:1027` / `:1030` の用途セルを本 PR で直す。** 偽の断定を、閉じもせず Issue でも追跡しない状態で残さない（CLAUDE.md「実装が規則に追いついていない箇所は、閉じるか Issue で追跡する — docs には記録しない」）。

書き替えの形は「`*_lease_idx` へ寄せる」ではなく**回収側の主体を claim の経路として書き直す**とした。「Alarm の張り直し」へ寄せると `:1032` の行と重複するためである。#84 の射程である `:1026` の索引名の断定は**引用も再掲もしない**（あちらが偽のあいだ、こちらが二重の偽を持たないため）ので、`:1027` / `:1030` は索引名ではなく「claim と同じ経路であり、専用の索引を持たない」ことを述べる形になる。

あわせて `:471` の「**回収用の** `jobs_lease_idx` / `outbox_lease_idx`」から修飾語を落とした。同じ括弧の中身（Alarm の張り直しの材料であって claim の入口ではない）が既に逆を言っており、同じ事実を述べる2箇所の片方だけを直す形を避ける。

### Consequences

- **これが C3 の5点目である** — ADR-017 の列挙（4点）には無い箇所なので、本 ADR は C3 の範囲を広げている。**最終範囲を宣言するのは ADR-030 の Consequences 1箇所である**
- **セルと語句の書き替えだけで、行を1行も足していない。** 全数列挙・全数表・制約2本・索引一覧の行数はいずれも動かない（C3 の「行を足さない」の内側）
- `*_lease_idx` の用途を述べる箇所は `:458` / `:565` / `:471` / `:1032` の4つとも「Alarm の張り直しの材料」で一致する。**ただし `:1032` はもともと一致していたのではなく、本 PR が runnable 側の発行形（`status IN (…) AND status='pending'`）を並記したうえで一致する** — その書き替えは ADR-030 の最終範囲の (2) が数える3箇所目の断定である
- **#84 の射程は変わらない。** `:457` / `:1026` は本 PR では触らない
- ADR-028 の Consequences「この表の整合は #84 が閉じる範囲に入る」は**事実ではなかった**ので、本 ADR が置き換える

---

## ADR-030: spec の訂正を6点目まで認める（`spec/usecases/identity.md:11`）

### Context

plan.md の C3 は「spec の最小訂正4点」を明示的に列挙し、範囲を4点に限っている（**ADR-029 が既に5点目を足しているので、本 ADR が足すのは6点目である**）。`spec/usecases/identity.md:11` は identity が読む運用値3群を挙げたうえで「**いずれも暫定値であって測定値ではない**」と締めており、この6点目は当初の列挙に入っていない。

一方、本 PR は `packages/core/src/application/identity/tuning.ts` の JSDoc を「**The values are settled**」へ書き替えた。対象の5フィールドは `:11` の (ii)(iii) そのものである。

### Decision

**6点目として認め、`:11` を訂正する。** 矛盾を作ったのは本 PR の settled 化そのものであり、`spec/database/index.md:480` の spike 記述を訂正したのと**同じ理由が同じ強さで掛かる**（spec が「暫定」と言い、コードが「確定」と言う二重の状態を残さない）。放置すると、規則の側が実装に追いついていない状態が docs に残る — AC-19 はコード側しか判定しないので静的ゲートでは落ちない。

訂正は「暫定値」を**確定の根拠**へ置き換える形にした。(i) は正本の節が置く制約の内側で運用設計が確定させ、(ii) は構築時に検査する下限の不等式からの導出、(iii) はドメインの3規則が要求する形からの選択であり、いずれも実走行の測定ではない — 測定の材料は存在しない、と現在形で述べる。

### Consequences

- **C3 の最終範囲は6点である。これを宣言するのは `.thread/38` でこの1行だけである** — plan.md / steps.md が着手時点で列挙した4点（(1) `spec/database/index.md:458` / `:565` の索引定義セルと用途セル、(2) `:517`（と直上のコードブロック `:508-511`）／ `:1032` の索引利用表の再武装行 ／ `spec/inventory/adapter.md:167` の**断定3箇所**、(3) `:480` の spike、(4) `spec/testcases/async/outboxDelivery.md:14` ／ `spec/inventory/test.md:874` の検証手段）に、**ADR-029 が足した5点目**（`spec/database/index.md:1027` / `:1030` の索引利用表と `:471` の修飾語）と、**本 ADR が足した6点目**（`spec/usecases/identity.md:11`）を加えたもの。**対象は5ファイルで、行は1行も増減しない**（宣言形の根拠と検証手段は ADR-034）。plan.md / steps.md の「4点」は**着手時点の契約**としてそのまま残し、最終範囲はここを正本とする
- 本 ADR が広げたのは6点目だけであり、`identity/tuning.ts` の settled 化が直接作った矛盾に限る（**「4点から5点へ。広げたのはこの1点だけ」という初版の書き方は、ADR-029 が先に広げている以上、事実ではなかった**）
- **文の書き替えだけで行は増えない。** 制約の不等式は再掲せず、正本（`spec/database/index.md` の `reset_request_windows` の節 / recovery/index.md / domains/identity.md）への参照のまま据え置く
- (i) の実値の確定が運用設計側にあるという `spec/database/index.md` の宣言と衝突しない書き方にしてある

---

## ADR-031（ADR-024 の改訂）: デプロイの帰結は「migration ゲート」と「2 Worker のスキュー」の2つの機構に書き分ける

### Context

ADR-024 は「**スキーマを進めるリリースは、その時点で publish 済みのメッセージを送信材料 RPC の migration ゲートで焼き切って DLQ へ落とす**」を1文として確定させ、これを **request / state の2 Worker のスキュー期間の帰結**として書いた。**この帰属が誤りであることが R2 のレビュー（runbook B-001）で指摘され、実装を読んで確認した。**

- **migration ゲートは2 Worker の差では発火しない。** 判定は `packages/core/src/adapters/cloudflare/migrationGate.ts` の `meta.schema_version > input.plan.targetVersion` ただ1つで、`input.plan` は**その DO を所有する state Worker 自身のバンドル**から来る。**request Worker のコード世代はこの比較に一切入らない。** 前進デプロイでは DO の `schema_version` がその DO 自身のコードの `targetVersion` を超える瞬間が生じない（DO インスタンスは evict されるまで旧コードのまま旧版に留まり、新コードで再起動して初めて版が上がる）。ゲートが `SystemError`（`SchemaVersionAhead`）を返すのは**ロールバック**か、**state Worker 自身の版の伝播窓**である
- **2 Worker のスキューが実際に DLQ を生む経路は別にある。** デプロイは state を先に上げるので、**emitter が request Worker のこのビルドの知らない `event.type` を publish しうる。** `apps/web/app/worker/cloudflare/queueHandlers.ts:117-124` は routing できない `type` を `retry()` し（ack すると at-least-once の契約に反するため）、retry を使い切ったメッセージは DLQ へ落ちる。**バケットを指さない routing key も同じ扱いである**（`:126-133`）。`spec/inventory/adapter.md` の `ADP-mail-consumer-001` が同じことを書いている

初版の書き方は、**前進デプロイのたびに配送が焼かれるという誤った忌避を作り、かつ本物のスキュー経路を運用者に隠す。**

### Decision

**ADR-024 の「1文で書く」を「2つの機構として書き分ける」へ改める。**

- (a) **migration ゲート由来の焼き切り** — 契機は**ロールバック（および state Worker 自身の版の伝播窓）**であり、前進デプロイではない。ロールバックの不可逆性は既に runbook 章4.3 が持っているので、本文はそちらへ寄せる
- (b) **2 Worker のスキュー由来の DLQ** — 契機は「state を先にデプロイすること」そのもので、機構は**古い consumer が routing できない `event.type` の `retry()`**。runbook 章4.4 はこちらを持つ

**ADR-024 のうち機構以外の判断はすべて引き継ぐ** — 本文は章4 が持ち 8.6 から参照する、同じ事実を2箇所で育てない、乖離ではなく実体を書く、**復旧手段が無いことを書くのが本項の要点である**、緩和策は書けない（`read-delivery-backlog` が未実装で backlog を観測できない）。復旧手段の不在は (a)(b) の両方に掛かり、利用者の再依頼が唯一の出口であることも変わらない。

### Consequences

- **AC-6 の1句が、機構ごとの2句になる。** plan.md の AC-6 を本 ADR に合わせて訂正した
- runbook 側（章4.3 / 4.4、および 8.6 と章14 の参照）の書き替えは別担当が行う。**8.6 と章14 の DLQ 行が章4.4 を参照する形は維持する**
- 限界: **(b) は今日は観測できない。** 送信材料 RPC を叩く `event.type` は `PASSWORD_RESET_REQUESTED` の1本だけで、その emitter（`requestPasswordReset`）が未実装（#12）である。したがって「このビルドの知らない `type`」が実際に publish される状況は、2本目の `event.type` が landing するまで発生しない。**それでもデプロイ順序の契約（state 先行）は今日すでに固定されているので、機構は今日書ける**

## ADR-032（ADR-030 の補足）: `spec/` は Issue 番号を持たない

### Context

ADR-030 で spike の確定根拠を `spec/database/index.md:480` に書き下ろした際、実測の出所として GitHub Issue 番号（`#37`）を本文へ入れた。しかし:

- **`spec/` 配下に GitHub Issue 番号が現れるのは前例が0件である。** 既存の委任はすべて「実体は運用設計が定める」のように脱番号化された形で書かれている（確認項目15 の確認ポイントも、委任が `spec/` に literal `#38` を持たないことを前提にしている）
- `CLAUDE.md` は「A gap where the code has not caught up with a documented rule is closed, or tracked on the issue tracker — **never recorded in the docs**」としている。Issue 番号は追跡の座標であって、あるべき姿を現在形で述べる `spec/` の語彙ではない
- 番号は追跡側の都合で意味が変わる（close / 転記 / 統合）。`spec/` が番号を持つと、`spec/` の正しさが Issue トラッカーの状態に従属する

### Decision

**`spec/` から Issue 番号を落とし、以後も持たせない。** 根拠の記述自体は残し、**番号を持たない形**（「プラットフォーム上限と1件の過去実測からの導出であって実走行の測定ではない」）にする。

実測の詳細（どの Issue のどの計測か）は `.thread/38/adr.md` の ADR-008 と `docs/runtime_cloudflare.md` 章12 が持つ。**`docs/` と `.thread/` は番号を持ってよい** — 前者は運用者向けの追跡座標を書く場所であり、後者は本 Issue の作業記録だからである。

### Consequences

- `spec/database/index.md:480` から `（#37）` を落とした。**行数は変わらない**（C3 の「行を足さない」規則を維持）
- `.thread/38/testing.md` の確認項目3 の手順3 の期待結果を、番号を含まない文言へ合わせた
- **`spec/` 全体で Issue 番号は0件である。** `git grep -n "#[0-9]" -- spec/` のヒットはカラーコード（`#191a1d` 等）・リビジョン番号（「リビジョン #1」）・見出しアンカー（`...md#Document`）だけで、Issue 番号は1件も無い
- 限界: これは規約であって型でも lint でもない。`spec/` へ番号が再び入ることを機械的に止めるものは無く、レビューが見る

---

## ADR-033: 床 90,000 ms を固定する2本だけテストを足す（`plan.md` の「テストを足さない」を上書きする）

### Context

`plan.md` のテスト方針と `steps.md` ステップ5 は「**テストは1本も足さない — 上の EQP アサーション以外は**」と現在形で宣言している。根拠は ADR-019 で `dlqRetentionMs` を据え置いたこと、つまり**値を1つも動かさないなら既存の制約検証がそのまま緑である**という理由だった。

ところがステップ5 の JSDoc 書き替えで、`packages/core/src/application/delivery/tuning.ts` が新たに「宣言値 300,000 ms は **90,000 ms の床**（`3 * (0 + 30,000)`）に対して立つ」という**数を伴う保証**を書き下ろした。着手時点の方針は「値を動かすか」だけを見ており、「**保証の文が増えるか**」を見ていなかった。

`CLAUDE.md`:

> Any guarantee written in `CLAUDE.md` or `docs/` needs either a test or a type that fails when it breaks, or its limit stated alongside it in its own sentence.

床の式（`eventsMaxRetries * (eventsRetryDelayMs + eventsMaxBatchTimeoutMs)`）は `createDeliveryTuning` の検査が既に両側から留めている。**留まっていないのは「90,000」という数そのもの**で、3つの宣言のどれかが動けば数は黙って変わる。

### Decision

**限界の並記ではなくテストを採り、床の数を両側から留める2本だけを足す。** `delivery/__tests__/tuning.test.ts` に `QUEUE_RETRY_FLOOR_MS = 90_000` を置き、(a) 宣言済みの consumer 設定がちょうどその床を作ること、(b) 床の 1 ms 下の retry period が拒否されること、の2本で挟む。

- **限界の並記を採らないのは、この数が runbook 章12 と JSDoc の2箇所に写しとして現れるからである。** 写しの側は「機械が両者を比べていない」という限界を章12 冒頭が既に持っている（R3 取り決め1）。正本の側まで限界で済ませると、**この PR が書き下ろした保証を誰も落とさない**ことになる。
- **3本目（床がちょうど通る側）は足さない。** 1 ms の差は operator の行動も設計判断も変えず、式そのものは `createDeliveryTuning` の検査が既に両側から留めている（R3 application W-003 を `wont-fix` とした根拠でもある）。

**`plan.md` / `steps.md` の方針文は、この決定に合わせて出荷形へ更新する。** 成果物は「着手時点の契約」であって履歴ではないので、**現在の契約**（EQP アサーション + 床の2本 = これで全数）を書く。R2 の `plan-002.md:40` / `:58`（「テストは足さない」）は本 ADR が上書きしたものとして扱う。

### Consequences

- `pnpm test:unit` は 1018 → **1020**。増えたのはこの2本だけで、既存のアサーションは1つも変わっていない
- **値は1つも動いていない。** 2本は現行値を固定するものであって、`dlqRetentionMs` 据え置き（ADR-019）と衝突しない
- **今後 JSDoc に数を伴う保証を書き下ろしたら、同じ判断が同じ強さで掛かる。** 「値を動かさないからテストは要らない」は成り立たない — 判定は値ではなく保証の文の増減で行う
- 限界: 床の数が pin されたのは正本（`tuning.ts` の JSDoc と `createDeliveryTuning` の検査）だけである。**runbook 章12 が持つ写しは今日も機械照合されていない**（章12 冒頭がその限界を持つ）

---

## ADR-034（ADR-030 の補足）: C3 の最終範囲は行数ではなく「行を足さない」という不変量で宣言する

### Context

ADR-030 の Consequences は C3 の最終範囲を「**5ファイル・15 行**で、`git diff --stat` は各ファイル 1:1（`spec/database/index.md` のみ 11:11）」という**機械的に検証できる形**で宣言した。R3 のレビュー（spec B-001）が実 diff を回して、宣言が1行ずれていること（実際は `spec/database/index.md` が 12:12）と、**差分の1行 `spec/database/index.md:1032`（索引利用表の再武装行）がどの ADR の列挙にも入っていないこと**を検出した。ADR-029 は逆に `:1032` を「もともと一致している側」として挙げていた。

`:1032` の書き替え**自体は正しい** — runnable 側の発行形を述べる3箇所目であり、ここだけ旧形で残すと plan.md が最も警戒している「同じ事実の片方だけを直す」形になる。落ちていたのは**勘定のほう**である。

数がずれた原因は2つある。**(1)** 5点目・6点目を足した ADR が、点の列挙は更新したが `:1032` を断定の3箇所目として数え直さなかった。**(2)** 宣言に採った量が**行数の総数**という、訂正が1文で済むか2文になるかで動く数だった。総数は C3 が守りたい性質そのものではない — 守りたいのは「**行を足さない**」（全数列挙・全数表・制約2本・台帳総数のどれも伸ばさない）である。

### Decision

**宣言の量を、行数の総数から「どのファイルでも insertions = deletions」という不変量へ移す。** 併せて ADR-030 / ADR-029 の事実誤りを訂正する。

1. ADR-030 Consequences の「5ファイル・15 行 … `spec/database/index.md` のみ 11:11」を「**対象は5ファイルで、行は1行も増減しない**」へ改め、(2) の列挙に `spec/database/index.md:1032` を加えて**断定3箇所**とする
2. ADR-029 Consequences の「`:458` / `:565` / `:471` / `:1032` の4つとも一致する」に、**`:1032` は本 PR が発行形を並記したうえで一致する**ことを明記する
3. `testing.md` 確認項目3 の目的と手順7 を同じ形へ揃え、判定を `git diff --numstat` の insertions = deletions と**対象ファイルが5本ちょうどであること**で行う
4. `plan.md` AC-21 の「断定2箇所」を、出荷された3箇所（`spec/database/index.md:517` / `:1032` / `spec/inventory/adapter.md:167`）へ合わせる

### Consequences

- **C3 の最終範囲の正本は今も ADR-030 の Consequences 1箇所である。** 本 ADR はその宣言の**量の取り方**を差し替えるだけで、正本を2つにしない
- 判定は `git diff --numstat $(git merge-base main HEAD) -- spec/` を awk で畳んだ1行（`OK: all files insertions == deletions`）で済み、**同じ PR で spec の別の訂正が同時に進んでいても偽の FAIL にならない**。行数の総数を判定に使っていた形は、訂正が1文増えるたびに調査を発生させていた
- **`spec/database/index.md:1032` は今後「断定3箇所」の一員として数える。** `plan.md` AC-21 / `testing.md` 確認項目3 手順2 の両方がその形になっている
- 限界: 不変量は「行を足さない」しか見ない。**ファイルの中で何行が書き替わったかは見ないので、範囲外の文をこっそり書き替える改変は検出できない** — そこは手順7 の3本目（`git diff` 全文）と6点の列挙が受け持つ

---

## ADR-035: 事実誤りの JSDoc 訂正は C1 / C2 / C3 のどの群にも属さず、見つけた時点で直す

### Context

`plan.md` の「含まれるもの」は「runbook と `README.md` の同期に加えて、**次の3群だけが runbook 以外への変更である**」と閉じた宣言をしている。ところがレビュー2周目で `apps/web/app/worker/cloudflare/state.ts` の JSDoc の事実誤り（「`fetch` ハンドラが無い」→ 実際は**無条件に 404 を返し何もルーティングしない**）を訂正しており、これは C1 / C2 / C3 のどれにも属さない。R3 のレビュー（spec W-001）が「閉じた宣言と両立しない」として拾った。

**訂正の内容は正しく、export も挙動も型も動かさない。** 記録も `testing.md` の既存機能への影響確認にはあり、無記録ではない。落ちていたのはスコープ宣言の側である。

### Decision

**メインの裁定に従い、この訂正は本 PR に含める。** そのうえで `state.ts` を4群目へ昇格させるのではなく、**3群の外に「事実誤りの JSDoc 訂正」という枠を1つ置く**。

- 条件は「**export も挙動も型も動かさず、現物と1対1で照合できる事実の訂正であること**」。これを満たすものは、群を1つ起こすほどの判断を要さない
- 満たさないものは C1 / C2 / C3 のどれかに入れるか、スコープ外である

**4群目にしないのは、C1 / C2 / C3 が「ADR-001 の線（記録だけでは受け入れ条件が満たせないもの）に当たった判断」の単位だからである。** 事実誤りの訂正はその線と無関係に成り立つ — 誤りだから直すのであって、受け入れ条件のために直すのではない。同じ枠へ混ぜると、3群の「なぜコードを触るのか」という説明力が薄まる。

### Consequences

- `plan.md`「含まれるもの」に但し書きを1行置き、3群は「**判断を要する**変更」として据え置いた
- **この枠は事実の訂正にしか開いていない。** 「ついでに読みやすくする」「限界を1文足す」は入らない — 前者は挙動を動かさなくても判断であり、後者は保証の文を増やすので ADR-033 の判断が掛かる
- 限界: 枠が正しく使われたかを機械で見る手段は無い。**判定は差分レビューが行う** — 該当する変更が JSDoc の1文で、現物と照合できるかを見る

---

## ADR-036: R3 で3回目の再指摘に達した4件の決着（以後は本 ADR を理由に `wont-fix` とする）

### Context

次の4件は R1・R2・R3 と**3ラウンド連続で提出された**。いずれも過去のラウンドで裁定が下っているが、**裁定が ADR に残っていなかったため、次のレビュー担当が同じ箇所を新規の指摘として再提出できる状態だった。** レビューの往復がここで空転する。

### Decision

**4件の決着を本 ADR に確定させ、以後のラウンドで再提出されたら本 ADR の番号を理由に `wont-fix` とする。** 各件の裁定は次のとおりで、R3 での実施は別担当が行う。

1. **`alarmSchedule.ts` 冒頭の「写しの正本」段落（`:10-16`）— 段落は残す。** R1・R2 の裁定「**写しは減らさず、限界を並記する**」を維持する。索引形の断定は正本（`spec/database/index.md`）とコード（`schema/plan.ts`）とテスト（EQP アサーション）に分かれて存在し、**次に索引を触る人が最初に開くのはこのファイルである**（ADR-020 / plan.md のテスト方針が置き場所をそう決めている）。**ただし「腐る4ファイル」の列挙は削除する** — 列挙は写しではなく**保守の指示**であり、増減したときに黙って偽になる。限界の1文で置き換える
2. **`delivery/types.ts` / `durableObjectBase.ts` の `?? 0` — 挙動は据え置き、JSDoc を一義に読める形へ直す。** R1・R2 の裁定を維持する。`completed_at` が `NULL` の行はカーソルの生成源に入らないので `?? 0` は到達しない防御であり、除去すると「到達しないこと」を型でも検査でも表現しないまま挙動だけが変わる。**落ちていたのは JSDoc が `?? 0` の射程を二通りに読める書き方をしていたことだけ**なので、そこだけを直す
3. **制約1（`< resetTokenTtlMs`）の「the far end of that bound」— 実態に即した確定文へ直す。** 押さえるべきは「**events queue の最終 retry がトークンの生存中に届くこと**」であり、左辺の和はそのための保守的な代用、第2項は DLQ ハンドラに届くまでの最悪齢を上乗せしたマージンにすぎない — **DLQ 側の脚は配送を1つも運ばない。** 「a delivery that takes the whole budget must still carry a link that works」は落とす。**乖離そのものは書かず、`spec/async/index.md` の制約2本の全数宣言と左辺には触れない**
4. **運用値の写し（runbook / spec / JSDoc に同じ値が散在）— 写しは減らさない。** R1 の裁定を維持する。読み手が3種類（運用者 / 設計の読み手 / 実装者）いて、それぞれの文脈で値が要る。**代わりに「機械が両者を比べていない」という限界を runbook 章12 冒頭が1箇所で持つ。** 個々の写しへ限界を書き足すと、限界の写しが増えて同じ問題が一段深くなる

### Consequences

- **4件はいずれも「直さない」ではない。** 1・2・3 は文言の訂正を伴い、据え置くのは**構造**（段落の存在 / `?? 0` の挙動 / 制約の左辺）である。4 だけが完全な据え置きで、その代償として章12 冒頭の限界が唯一の担保になる
- **以後のラウンドで同じ4件が提出されたら、指摘の正否ではなく「本 ADR で決着済み」を理由に `wont-fix` とする。** 裁定を覆すには、ADR を改訂する新しい事実（実測・現物の変化）が要る
- 限界: 本 ADR は**裁定の台帳**であって、裁定の実施を保証しない。1・2・3 の文言訂正が実際に出荷されたかは、R3 の各単位の diff レビューが見る
