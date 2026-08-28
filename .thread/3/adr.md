# ADR — Issue #3: メモ編集・履歴・差分・ロールバック

## ADR-001: `DOM-memo-008 memo.edited イベント` は spec 側を正とし、実装しない

### Context

Issue #3 本文の実装チェックリスト先頭行が `DOM-memo-008 memo.edited イベント — spec/domains/memo.md#ドメインイベント` を要求している。しかし転記元の spec を当たると、参照先を含めて実体が無く、4点が一致して逆のことを言っている:

1. `spec/inventory/domain.md`（台帳の正本）に **`DOM-memo-008` の行自体が存在しない** — memo の ID は `DOM-memo-006` の次が `DOM-memo-013` へ飛んでおり、007〜012 は欠番である
2. `spec/domains/memo.md` に **「ドメインイベント」という見出しが無い**（チェックリストが指すアンカーが解決しない）。同ファイル「ドメイン境界に関する前提」は「**検索インデックスについては配送しない。memo ドメインはイベントを定義しない**」と明記する
3. `spec/usecases/memo.md`「共通事項」が「**memo のユースケースはイベントを1つも発行しない**」と明記する
4. `spec/async/index.md`（3類型の全数表の正本）の最終行が「**User Data DO のイベント型: 0件。定義されたイベント型が1つも無い**」と宣言する

`memo.edited` を実装すると、上の4点すべてと矛盾する。特に (4) は「`event.type` を足すときに直すのは本ファイルの表1つである」と自称する全数表であり、そこに1行足すのは spec-revise の領分で、本 Issue の範囲を超える。

選択肢は3つあった:

- (a) チェックリスト行を正として `memo.edited` を実装し、`spec/async/index.md` の全数表も足す
- (b) spec 側を正として実装せず、理由を Issue へコメントする
- (c) 矛盾として報告し、裁定を仰ぐ

### Decision

**(b) を採る（ユーザー裁定、2026-08-29）。** 起票時のラベル誤りとして確定する。チェックは付けず、完了時に Issue #3 へ理由をコメントする（Issue 本文「完了条件」が定める見送り行の手順）。AC-1 の分母は 74 行になる。

前例との一貫性だけでなく、設計としても (b) が正しい。CLAUDE.md「非同期実行契約」の3ルールは**誰が完了を持つか**で機構を決めるが、メモ編集が生む業務書き込み以外の効果を数えると rule 2（Outbox）に落ちるものが1つも無い — FTS5 projection は rule 1（同一 `transactionSync`）、変更履歴は `memo_revisions` という業務テーブルへの書き込みそのものであって「業務書き込み以外の効果」ですらない。`spec/async/index.md` の「**consumer 欄が空のイベントは存在しない**」はこの帰結を不変条件として書いたものであり、(a) を採るには要件から出てこない consumer を発明する必要がある。

さらに (a) には単独の追記で済まないコストがある。`spec/async/index.md` は「**User Data DO のイベントを足すときは、routing key の扱い（`userId` を Queue に載せるか、別の不透明キーへ写すか）を同時に決める**」と先回りして書いている。`userId` は Queue への搭載を禁じられた項目なので、`memo.edited` を作るなら不透明キーへの写像とその解決経路を先に設計することになる。加えて outbox 行は DO の 10 GB キャップを食い、**quarantined になった行は永久に pruned されない** — 最も頻度の高い書き込みに consumer 不在のイベントを積むのは、配送障害が起きた時点から誰も読まないデータでキャップを削り続けることを意味する。

将来 consumer（AI クライアントへの push、webhook など）が現れたときに足すコストは、CLAUDE.md 自身が「roster に1行、一表・一編集」と見積もっている。**後から足すのは安く、consumer 不在で先に持つのは高い** — 順序として、consumer が現れてから足すのが正しい。

### Consequences

- 良い点: `spec/async/index.md` の全数表が全数であり続ける。イベント型を足さないので routing key の PII 判断を本スライスに持ち込まない
- 良い点: `.thread/2/adr.md` ADR-002（`DOM-memo-007 memo.created`）と裁定が一致し、欠番帯 007〜012 に対する扱いが揃う
- トレードオフ: 将来 memo の変更を外部へ配送する要件が出たら、そのときに `spec/async/index.md`・`spec/domains/memo.md`・`spec/usecases/memo.md` の3ファイルを spec-revise で同時に直すことになる
- トレードオフ: 欠番帯 007〜012 の他の行（Issue #7 以降が拾う可能性がある）にも同じ問題が眠っている可能性が高く、本 ADR はその一般解を与えない

---

## ADR-002: `TC-editMemo-002` / `TC-rollbackMemo-002` は行名を捨て、参照先を正として実装する

### Context

Issue #3 本文の両行は「**新リビジョンとイベント**」という名前で、ADR-001 と同じ「イベント」由来のラベル誤りに見える。だが ADR-001 と違い、**参照先には実体がある**:

- `spec/inventory/test.md`（台帳の正本）の実体は両行とも「**新リビジョンと projection 更新**」であり、行そのものは存在する
- 参照先 `spec/testcases/memo/editMemo.md#L8` / `rollbackMemo.md#L8` の期待結果も「同じ `transactionSync` の中で当該メモのエントリが `search_entries` / `search_fts` に作り直される」であって、イベントの話をしていない

### Decision

**行名を捨てて参照先を正とし、両行とも実装する。** 裁定は要らない — ADR-001 が見送りになるのは「対応する spec 要素が存在しない」からであって、「行名に『イベント』と書いてある」からではない。本 ADR の2行は対応する spec 要素が在る。

同じ切り分けは Issue #2 の `TC-postMemo-003` で既に行われている（`.thread/2/adr.md` ADR-003）。

### Consequences

- 起票時ラベル誤りは本 Issue に3件あり、**実体の無い1件（`DOM-memo-008`）だけが見送り**、実体のある2件は実装する
- 両行の期待結果は AC-4 が引き受ける（旧本文で検索してヒットしないこと / `unchanged` でエントリが作り直されないこと）

---

## ADR-003: P-05 に「現在の内容」を置かず、差分の「比較元」をロールバック対象とする

### Context

デザインモック `spec/design/pages/memo-history.html` の通常フローは「現在の内容」→「履歴」の2セクションで構成され、状態例に「版を開いた閲覧画面（現在との差分。復元はこの画面で行う）」がある。一方で spec 側は次のとおりで、モックと完全には一致しない:

- `spec/pages/index.md#P-05` の機能は3つだけ（リビジョン一覧 / 任意二点の差分 / 「この内容に戻す」）で、「現在の内容」の表示は含まれない
- `spec/usecases/memo.md#listMemoRevisions` は出力 DTO を `{ memoId, latestRevisionNumber, revisions }` に固定し、「一覧は『誰が・いつ』のみで**本文を含めない**」と明記する
- 現在本文を返すユースケースは P-05 の経路に存在しない（`getTimeline` 系は active メモのページング、`diffMemoRevisions` は二点指定が必須）

したがって「現在の内容」を出すには、(a) `listMemoRevisions` の出力 DTO に本文を足す、(b) 新しい読み取りユースケースを足す、(c) 既定で最新2版の差分を先読みして `target.body` を流用する、のいずれかが要る。(a) は spec の明示的な決定に反し、(b) は台帳に無い UC の新設、(c) はリビジョン1件のときに成立しない。

また「任意二点」を選ばせると、モックの「この内容に戻す」がどちらの版を指すのかが曖昧になる。

### Decision

**「現在の内容」セクションは実装しない。** P-05 は「戻る導線＋見出し」「履歴一覧」「選択した二点の差分」「その差分の比較元へのロールバック」で構成する。台帳3行（PAGE-memo-history-001 / 002 / 003）と4状態はこれで満たされる。

**ロールバックの対象は差分の「比較元」（1回目に選んだ版）に固定し、ラベルで明示する。** 行のバッジ（比較元 / 比較先）、差分見出し（`第N版 → 第M版 の差分`）、ボタン（`第N版の内容に戻す`）、確認文（`第N版の内容に戻しますか？`）がすべて同じ版を名指すので、「この内容」がどちらかを読者が推測する余地が無い。モックの状態例（`12:30 PM → 12:31 PM の差分` の下に「この内容に戻す」）と同じ並びである。

### Consequences

- 良い点: `spec/usecases/memo.md` の出力 DTO を1つも変えずに P-05 が成立する。「本文を含めない」という決定が実装側でも保たれる
- 良い点: リビジョン1件のときに差分・ロールバックを隠す規則（spec の状態）が、そのまま「一覧だけの画面」として自然に落ちる
- トレードオフ: モックの「現在の内容」ブロックは実装されない。現在本文はタイムライン（P-04）で読める位置にあり、履歴画面から戻る導線もあるので到達不能にはならないが、モックとの見た目の差分としては残る
- トレードオフ: 「最新版との差分をすぐ見る」導線が既定では無く、読者が2版を選ぶ操作を1回挟む。差分の既定選択（最新2版）を将来足す余地は残る

---

## ADR-004: P-05 の戻る導線はページ内に置き、AppShell のヘッダーを変えない

### Context

モックのヘッダーは「戻る矢印 ＋ `memo`（`--font-brand`）」で、グローバルナビ画面のヘッダー（ブランドロゴ＋メニュー）と別形である。実装の `AppShell`（`apps/web/app/components/layout/AppShell/index.tsx`）は `_app.tsx` の `component` に固定で入っており、表示内容を pathname から導いている。戻るボタン付きヘッダーを足すには、AppShell に「詳細画面モード」を渡す仕組み（ルートコンテキスト経由など）を新設し、全ルートに影響する構造変更になる。加えて `--font-brand` はトークン実装（`apps/web/app/styles/tokens.css`）に存在せず、ブランド表記は SVG に outline 済みである。

### Decision

**AppShell は触らず、戻る導線と見出しを P-05 のページ本体の先頭に置く。** 戻る矢印（`TextLink to="/"`）＋見出し `メモの履歴` をルートコンポーネントに直接描き、ストリーミングされるフラグメントの外に出す。

外に出すのは意図的で、スケルトン表示中と「メモが見つかりません」表示のどちらでも戻る導線が最初のペイントから画面にあるようにするためである。

### Consequences

- 良い点: 本スライスの変更が P-05 に閉じ、既存5画面のヘッダー挙動に影響しない
- 良い点: 読み込み中・不在時でも常に戻れる（モックのヘッダー配置と機能的には同じ）
- トレードオフ: 見出しの位置がシート内になるためモックのヘッダーとは視覚的に一段ずれる。詳細画面が増えた時点（#7 のゴミ箱詳細、#5 のドキュメント等）で AppShell 側に戻るヘッダーを入れる判断をまとめてやり直すのが妥当
- トレードオフ: `AppShell` の `<h1>` は `NAV_ITEMS` に一致しないパスで `fog` のままなので、P-05 のアクセシブルな見出し階層は `h1: fog` → `h2: メモの履歴` になる。`<title>` は `routeHead` で `メモの履歴` を出しているので、タブ・OG 側は正しい

---

## ADR-005: 「判定通過後 save までの割り込み競合」はリポジトリ層のテストで固定する

### Context

`TC-editMemo-018` と `TC-rollbackMemo-014` は「version 一致判定の通過後、save までの間に他の書き込みが割り込む（レア）」→ `ConflictError("OPTIMISTIC_LOCK_FAILURE")` を要求する。

しかし実装では、読み取り（`findById`）・判定・`save` がすべて同じ `UnitOfWorkProvider.run` のコールバック内、つまり単一の `transactionSync` の中で走る。コールバックは同期であることが型で強制されており（CLAUDE.md「Unit of Work」）、`await` を挟めない以上、ユースケース経由でこの窓を開くことは**できない**。ユースケースの統合テストからこの行を再現しようとすると、実装をわざと壊すか、テスト専用の割り込み口を実装側に作るほかない。

### Decision

**OCC の契約は `MemoRepository.save` の統合テストで固定する。** `findById` で取ったトークンを保持したまま2回 `save` を呼び、2回目が `ConflictError("OPTIMISTIC_LOCK_FAILURE")` になり、かつ1回目の本文が残っていることを確認する（`packages/core/src/adapters/cloudflare/stores/__tests__/memoRepository.integration.test.ts`）。ユースケース側には対応するテストを置かず、その理由をテストの JSDoc に書く。

トークンをトランザクションを跨いで持ち越せるのは直接呼び出しだけであり、それがまさにこのガードが守っている状況である。

### Consequences

- 良い点: 「0 行更新は `ConflictError` になり、アプリ層でリトライされない」という AC-5 の後半が、実際に赤くなるテストで固定される
- 良い点: 実装に検証専用の割り込み口を作らずに済む（作れば `transactionSync` の同期契約そのものを緩めることになる）
- トレードオフ: TC 行の文面（「ユースケースがその競合を受け取る」）と、テストが置かれた層が一致しない。**現在の分担（ドメイン遷移と UoW が DO の中）が変わり、読み取りと save が別トランザクションに分かれた場合には、ユースケース層のテストを足し直す必要がある**

---

## ADR-006: no-op で projection が再実行されないことは番兵値で測る

### Context

`TC-editMemo-004` / `TC-rollbackMemo-003` は「no-op ではインデックスエントリも作り直されない」を要求する。

素直な検証は「操作前後で `search_entries` の行が同じであること」だが、これは検出力を持たない。`upsertSearchEntry` は既存エントリに対して rowid を保ち、同じ本文・同じ timestamp を書き戻すので、**projection を無条件に再実行しても行は完全に一致する**。実際、no-op 分岐で `save` を呼ぶ変異を入れても、行比較のアサーションは緑のままだった（`version` と `memo_revisions` の件数も動かないので、そちらも検出しない）。

### Decision

**projection が所有する列（`search_entries.body`）にテストから番兵値を書き込み、操作後もそれが残っていることを確認する。** 再実行されればメモ本文で上書きされるので、番兵の生存が「projection は走らなかった」の直接の証拠になる。ヘルパーは `packages/core/src/application/memo/__tests__/helpers.ts` の `markSearchEntry` / `PROJECTION_MARK`。

### Consequences

- 良い点: no-op 分岐で `save` を呼ぶ変異が実際に赤くなることを確認済み（検出力がある）
- 良い点: 「発行された SQL 文の形」ではなく観測可能な状態を見る、という本 Issue の方針を崩さない
- トレードオフ: テストが `search_entries` のスキーマ（`body` 列が projection の書き込み先であること）に依存する。projection の実装が列構成を変えたらこのヘルパーも直す必要がある
- トレードオフ: 番兵を書いた時点で `search_fts` と `search_entries` は一時的に不整合になる。同じテスト内で全文検索の結果を見ないことが前提であり、そのことをヘルパーの JSDoc に書いてある

---

## ADR-007: リビジョン一覧はモックと逆の昇順で描く

### Context

`spec/design/pages/memo-history.html:741,757` の `revision-list` は `12:31 PM` → `12:30 PM` の降順で、P-04 のタイムラインも新しい順である。一方 `spec/pages/index.md#P-05` は並び順を規定していない。実装はユースケースの返す昇順（古い順）のまま描いており、モックとは逆になっている。

### Decision

**リビジョン一覧は昇順（古い順）で描く。**

理由は ADR-003 と噛み合うかどうかにある。ADR-003 で「1回目の選択＝比較元＝ロールバック対象」と決めた以上、読者が上から順に選ぶ動作がロールバック対象として妥当な版を指すのは昇順のときだけである。降順にすると上から順に選んだ1回目が最新版になり、「最新の内容に戻す」という無意味なロールバックが既定の動線になってしまう。

### Consequences

- 良い点: 上から順に2つ選ぶという素直な操作が、そのまま「古い版に戻す」という意図に一致する
- トレードオフ: 履歴が伸びると直近の変更が下に来るので、最新付近を見たいときはスクロールが要る

---

## ADR-008: 編集結果は型で判別ユニオンにするが、`spec/usecases/memo.md` の出力DTO表は変えない

### Context

レビュー R1 で backend と frontend が同一原因を別々に挙げた（W-001 / W-007）。`EditMemoOutput` が `result: "saved" | "unchanged" | "conflict"` と `conflict: ConflictView | null` の**直積**で、「`conflict` のときのみ非 null」という不変条件を JSDoc の散文だけが持っていた。呼び出し側（`MemoEntry`）は `result.result === "conflict" && result.conflict !== null` で穴を埋めており、その `false` 枝がそのまま保存成功の表示へ落ちる — 他者の本文を自分の保存成功として見せる経路が型で塞がれていなかった。

型を判別ユニオンに締めるのは CLAUDE.md「Make illegal states unrepresentable at the type level before falling back to runtime checks」から一意に出る。争点は**その変更に合わせて `spec/usecases/memo.md:207-213` の出力DTO表も union の記述へ寄せるか**だった。

### Decision

**型（`EditMemoRpcView` / `EditMemoOutput`）は判別ユニオンにする。`spec/usecases/memo.md` は変更しない。**

`X | null（"..." のときのみ非 null）` は memo 固有の書き方ではなく、**ハウス記法である**: `spec/usecases/knowledge.md:369` に同型の `conflict`、`spec/usecases/identity.md:430` に同型の `revokedAt` がある。memo だけ union 表記へ寄せると、同じ契約の形が spec の中で2通りになる。

そして表の内容は union 化の前後で**変わっていない** — フィールドも、`conflict` が非 null になる条件も同じで、変わったのはその条件を散文で持つか型で持つかだけである。spec が持つのは Issue をまたぐ決定（境界・用語・ルール・契約）であって、その契約を実装側でどこまで型に落とすかは spec の持ち分ではない。したがってこれは spec-revise を要する変更ではない。

### Consequences

- 良い点: 「`conflict` 枝以外に `conflict` は存在しない」が型で語られ、呼び出し側の実行時チェックと落下パスが消える。narrow の反転で `TS2339` が出ることを確認済み（core の型 → server function → クライアントまで効いている）
- 良い点: 3ファイルにまたがるハウス記法が割れない
- トレードオフ: spec の表を読んだだけでは union であることが分からず、型を見に行く必要がある。ただし表の記述は誤りではなく、より緩い記述であるにとどまる
- **`spec/usecases/knowledge.md#editDocument` を実装するスライスは同じ選択に出会う。** そこでも型は union、spec は据え置きに揃えること（片方だけ表を変えると、まさにこの ADR が避けた「同じ契約の形が2通り」を作る）
