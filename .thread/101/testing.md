# 動作確認計画 — Issue #101: DocumentBody のコードポイント上限を行サイズ上限と両立する値に下げる

**Issue:** #101
**作成日:** 2026-08-30

---

**この Issue の受け入れ基準は 17 本あるが、ブラウザで観測できるのは 4 本だけである。** AC-1 / AC-7 / AC-8 は「ユーザーが打った本文がどこで・どの文言で落ちるか」なので実機で見る。AC-12 の前提（新上限を超える行が存在しない）が成り立つ範囲での読み取り経路も実機で1度通す。残りは spec の記述・JSDoc・grep・テストの red / green であり、ブラウザに持ち込んでも同じ判定を二重に行うだけなので `api` として**実行コマンドと期待出力**の形で書く。

**変更と無関係な既存機能の総ざらいは本計画に含めない。** 回帰は `pnpm test`（確認項目 12）の担当である。

---

## 確認環境

このIssueの変更を確認するために必要な手順のみ記載（プロジェクト全体のセットアップは省略）。

**コマンドはすべてリポジトリルートで実行する。**

### ローカル DO 状態のリセット（ブラウザ項目の前に1回だけ）

```bash
rm -rf apps/web/.wrangler/state
```

**これは省略できない。** 本 Issue は上限を 1,000,000 → 400,000 へ**下げる**変更で、読み取り経路（`toDocument` → `Document.reconstruct` → `DocumentBody.create`）も同じ上限を通る。旧上限で作った 400,000 超の本文がローカル DO に残っていると、ドキュメント詳細もトピック詳細も `SystemError(DataIntegrityError)` で落ち、それは実装の誤りではなく ADR-006 が前提として置いた状態（「そのような行は存在しない」）が検証環境で破れているだけである。捨ててから始めることでその紛れを消す。専用のマイグレーションコマンドは存在しない（DO は lazy migration で、README.md「There is nothing to run, locally or in production」）。

### 検証環境の起動

```bash
pnpm dev            # = dev:cf（vite dev --config vite.config.cloudflare.ts、workerd）→ http://localhost:3000
```

ビルド出力側でも見る場合:

```bash
pnpm build
pnpm preview        # vite preview --config vite.config.cloudflare.ts（起動ログに出る URL）
```

**`pnpm start` は使わない。** README.md に現状 boot しない旨が明記されている（Issue #73）。

### テストデータの用意

**シードスクリプトはこのリポジトリに存在しない。** ブラウザ項目の前提は UI から作る。

1. `http://localhost:3000/signup` でアカウントを作り、ログインする
2. ログイン後のタイムライン（`/`）で、画面下部の入力欄（`placeholder="メモを入力…"` / `aria-label="メモを入力（Ctrl+Enter / ⌘+Enter で投稿）"`）に `出典用メモ` と入力し、`Ctrl+Enter`（macOS は `⌘+Enter`）を押す（右の投稿ボタン `aria-label="メモを投稿"` でも同じ）。タイムラインの先頭に `出典用メモ` が並ぶことを確認する
3. `/topics` を開き、「新しいトピック」の名前欄に `上限確認` と入力して作成する
4. 作成した `上限確認` を開き、「新しいドキュメント」を選ぶ（`/topics/{topicId}/documents/new`）

**手順2 は省略できない。** 確認項目 2 の出典添付がこのメモを使う。出典ピッカーは `searchSourceMemosFn` → `getTimeline` を叩くだけなので（`apps/web/app/components/documentEdit/DocumentEditorBoard/action.ts`）、メモが 0 件のアカウントでは `該当するメモがありません` しか出ず、選べる行が存在しない。`rm -rf apps/web/.wrangler/state` → 新規 signup から始める以上、メモはここで作る以外に生まれない。

**巨大な本文はキーボードでも通常のコピー＆ペーストでも入れられない**（40 万文字のクリップボード経由の貼り付けは OS とブラウザに依存して失敗する）。**DevTools の Console から React の制御下にある `<textarea>` へ直接流し込む。** 以下を「本文注入スニペット」と呼び、各項目で `BODY` の式だけを差し替えて使う。

```js
// 新しいドキュメント画面（/topics/{topicId}/documents/new）を開いた状態で実行する
const BODY = "𠮷".repeat(400000);          // ← 項目ごとに差し替える

const ta = document.querySelector('textarea[aria-label^="本文"]');
const setValue = Object.getOwnPropertyDescriptor(
  HTMLTextAreaElement.prototype, "value",
).set;
setValue.call(ta, BODY);                    // maxLength は「ユーザー入力」だけを縛るので、
ta.dispatchEvent(new Event("input", { bubbles: true }));  // 代入は切り詰められない
console.log({
  maxLength: ta.maxLength,                  // textarea の天井
  codeUnits: ta.value.length,               // UTF-16 単位で React が保持している長さ
  codePoints: [...ta.value].length,         // コードポイント数（ドメインが数える単位）
});
```

タイトル欄は空だとクライアント側で弾かれて送信されないので、**必ずタイトルを先に入力する**（各項目の手順に含めてある）。

### デプロイ方法

なし（検証環境のみで確認できる）。

---

## 確認項目

### 1. 400,000 コードポイント（4 バイト/コードポイント）の本文が実機で保存でき、読み返せる

- **対応する受け入れ基準:** AC-1
- **検証手段:** browser
- **目的:** 新上限ちょうどの本文が、最悪ケースの文字（`𠮷` = U+20BB7、UTF-8 で 4 バイト）でも実際の Durable Object へ書き込め、`SystemError` にならないことを確認する。**これが Issue #101 が消そうとしている失敗の形そのものであり**、統合テスト（確認項目 4）が仮に縮退形を採った場合は、実 DO への書き込みを見る唯一の観測点になる
- **手順:**
  1. `rm -rf apps/web/.wrangler/state` → `pnpm dev` → ログイン → トピック `上限確認` の「新しいドキュメント」を開く（確認環境「テストデータの用意」）
  2. タイトル欄に `上限ちょうど` と入力する
  3. DevTools Console で本文注入スニペットを `const BODY = "𠮷".repeat(400000);` のまま実行する
  4. Console の出力を読む
  5. 「保存」ボタンを押す
- **期待結果:**
  - 手順4 の出力が `{ maxLength: 1600000, codeUnits: 800000, codePoints: 400000 }`（実装側の変化を捕まえるのは `maxLength` の行だけ。`codeUnits` / `codePoints` は注入した値の読み返しなので、注入が成立したことのサニティチェックにとどまる）
  - 手順5 で `/documents/{documentId}` へ遷移し、ドキュメント詳細が本文つきで表示される
  - `role="alert"` のエラーバナーが一度も出ない（特に「システムエラーが発生しました」が出ない）
  - DevTools Network の `_serverFn` への POST が 200 を返す
- **確認ポイント:** 遷移先の詳細画面は**書いた行を読み返している**ので、書き込みだけでなく `Document.reconstruct` → `DocumentBody.create` の再検証も同時に通っている。1.6 MB の本文なので保存にも詳細の描画にも数秒かかりうるが、**遅いことは不合格ではない** — 見るのはエラーバナーの不在と 200 である。`maxLength` が `4000000` のままなら AC-8 の変更（`schema.ts`）が入っていない

### 2. 400,001 コードポイントが新しい文言で拒否され、入力が保持される

- **対応する受け入れ基準:** AC-1 / AC-7
- **検証手段:** browser
- **目的:** ドメイン上限の超過が `BusinessRuleError` として画面に出て、その文言が新しい値（400,000）になっていることを確認する。`errorDisplay.ts` はリテラルのままなので、実装漏れがあればここで旧文言が見える
- **手順:**
  1. 確認項目 1 の続きで、トピック `上限確認` の「新しいドキュメント」を再度開く
  2. タイトル欄（`aria-label="タイトル"`）に `上限超過` と入力する
  3. 「出典を追加」を押す。ピッカーは開いた時点でキーワード空のまま検索が走るので、確認環境「テストデータの用意」の手順2 で投稿した `出典用メモ` が候補行に出る。その行の「追加」を押す（ボタンの表示が `追加済み` に変わる）
  4. 「閉じる」を押してピッカーをたたみ、「出典」の一覧に `出典用メモ` が1件並んでいることを確認する（手順8 の保持確認に使う）
  5. DevTools Console で本文注入スニペットを `const BODY = "あ".repeat(400001);` に差し替えて実行する
  6. Console の出力が `{ maxLength: 1600000, codeUnits: 400001, codePoints: 400001 }` であることを確認する
  7. 「保存」を押す
  8. 画面をスクロールしてフォーム下部のエラーバナーを読み、タイトル欄・本文欄・「出典」一覧の状態を確認する
- **期待結果:**
  - 保存されず `/documents/...` へ遷移しない（URL は `/topics/{topicId}/documents/new` のまま）
  - フォーム下部の `role="alert"` バナーに **`本文は400,000文字以内で入力してください`** が表示され、フォーカスがそのバナーに移る
  - タイトル `上限超過`・本文（400,001 文字）・「出典」の `出典用メモ` 1件がすべて残っており、そのまま再送できる
- **確認ポイント:** 文言が `本文は1,000,000文字以内で入力してください` なら AC-7 の更新漏れ。`本文が長すぎます`（transport 側の zod メッセージ）が出た場合は AC-8 の天井を下げすぎており、ドメイン超過が `BusinessRuleError` に到達しなくなっている — **この2つの取り違えが本項目の主眼である**

### 3. 非 BMP のドメイン超過本文（800,002 UTF-16 単位）が transport 天井を通ってドメインまで届く

- **対応する受け入れ基準:** AC-8
- **検証手段:** browser
- **目的:** 天井を 1,600,000 UTF-16 単位へ下げたあとも、最悪ケース（400,001 コードポイントの非 BMP 文字 = 800,002 UTF-16 単位）が transport で弾かれずドメインへ届き、`BusinessRuleError` として返ることを確認する。`schema.ts` の JSDoc が述べる不変条件（天井 >= (ドメイン上限 + 1) × 2 = 800,002）が実機で成り立っているかを見る唯一の項目。天井を下げすぎた実装はここで transport 側の文言に化ける
- **手順:**
  1. トピック `上限確認` の「新しいドキュメント」を開き、タイトル欄に `非BMP超過` と入力する
  2. DevTools Console で本文注入スニペットを `const BODY = "𠮷".repeat(400001);` に差し替えて実行する
  3. Console の出力が `codePoints: 400001` / `codeUnits: 800002` であることを確認する。これは**注入が成立したことのサニティチェック**であって合格条件ではない — `maxLength` はユーザー入力（タイプ／貼り付け）しか縛らず、スニペットの `value` setter 直叩きは縛らないので、この2値は「切り詰められていないこと」の証拠にならない。値が食い違ったら `BODY` の差し替えを間違えているので手順2 をやり直す
  4. 「保存」を押す
  5. 画面をスクロールしてフォーム下部の `role="alert"` バナーを読む
- **期待結果（合格条件はこの1点）:**
  - 手順5 のバナーが **`本文は400,000文字以内で入力してください`**（ドメインの `BusinessRuleError` の文言）であり、**`本文が長すぎます`**（transport の zod 文言）ではない
- **確認ポイント:** `本文が長すぎます` が出たら `schema.ts` の `.max()` を下げすぎており、800,002 単位がドメインへ届く前に transport で落ちている（不変条件 `1,600,000 >= (400,000 + 1) × 2` の違反）。**`<textarea maxLength>` が天井として効いているかは本項目では観測できない** — 属性値そのものは確認項目 1 の `maxLength: 1600000` の読み出しが、定数どうしの関係は `apps/web/app/components/document/__tests__/schema.test.ts` の「4 倍ピン」と「不変条件ピン」（確認項目 12 の `pnpm test` に含まれる）が押さえる

### 4. 統合テストで最悪バイトの本文が実 DO SQLite の3行に入る

- **対応する受け入れ基準:** AC-2
- **検証手段:** api
- **目的:** `𠮷`（4 バイト/コードポイント）× 400,000 の本文が `documents` / `document_revisions` / `search_entries` の3行として1トランザクションで入ること、そして `search_entries` の assertion に「この入力に限って通るのであってこの行の保証ではない」というコメントが付いていることを確認する
- **手順:**
  1. 統合テストを単体で走らせる

     ```bash
     pnpm test:integration:cf packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts
     ```
  2. 400,000 側と 400,001 側のケースがテスト名として実行されていることを出力で確認する
  3. 保証の限界がコメントで残っていることを確認する

     ```bash
     git grep -n 'search_entries' -- packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts
     ```
- **期待結果:**
  - 手順1 が exit 0、failed 0、skipped 0
  - 手順2 でテスト名に `400,000` と `400,001` が現れる（`1,000,000` / `1,000,001` は現れない）
  - 手順3 が 1 件以上ヒットし、`search_entries` の assertion とその限界コメントの両方が出力に含まれる
- **確認ポイント:** **ステップ 2 の spike が縮退形 (i)/(ii)/(iii) を採った場合**、テストのコメントに「どの代替を採ったか」と「それによって落ちた保証」が明記されていること（(ii) なら `search_entries` / `document_revisions` の行の確認、(iii) なら実 DO SQLite に入るという確認そのもの）。縮退形を採ったときは手順3 のヒットが 0 件になりうるが、**その場合はコメントで落ちた保証が名指しされていることが合格条件**であり、`確認項目 1` が実 DO への書き込みを見る唯一の観測点になる

### 5. ドメイン定数だけを動かすと 3 ファイルが red になる

- **対応する受け入れ基準:** AC-14
- **検証手段:** api
- **目的:** 「定義は1箇所、他はリテラルのまま、乖離はテストが落とす」という AC-14 の性質が実際に成立していること — すなわち `DOCUMENT_BODY_MAX_CODE_POINTS` だけを書き換えると `valueObject.test.ts` / `schema.test.ts` / `errorDisplay.test.ts` の3本が red になり、恒真になっていないことを確認する
- **手順:**
  1. まず現状が green であることを確認する

     ```bash
     pnpm test:unit packages/core/src/domain/knowledge/__tests__/valueObject.test.ts
     pnpm test:unit apps/web/app/components/document/__tests__/schema.test.ts
     pnpm test:unit apps/web/app/presentation/__tests__/errorDisplay.test.ts
     ```
  2. `packages/core/src/domain/knowledge/valueObject.ts` をエディタで開き、`DOCUMENT_BODY_MAX_CODE_POINTS = 400_000` の値を `400_001` に書き換えて保存する（**他は一切触らない**）
  3. 手順1 の3コマンドを再度実行する
  4. 手順2 の書き換えを戻す（`400_001` → `400_000`）
  5. 戻っていることを確認する

     ```bash
     git status --porcelain packages/core/src/domain/knowledge/valueObject.ts
     ```
- **期待結果:**
  - 手順1: 3コマンドすべて exit 0
  - 手順3: **3コマンドすべてが exit 1（failed ≥ 1）**。内訳は `valueObject.test.ts` = 400,000 受理 / 400,001 拒否の境界、`schema.test.ts` = 4 倍の完全一致ピン、`errorDisplay.test.ts` = ドメイン定数から組んだ期待文言
  - 手順5: **出力が空**（作業ツリーが元に戻っている）
- **確認ポイント:** 手順3 で1本でも green のままなら、そのファイルのピンが恒真になっている（両辺を同じ定数から導出してしまっている）。`schema.ts` / `errorDisplay.ts` は**リテラルのまま**であることが red の成立条件なので、それらを定数からの導出に変えていないかを併せて見る

### 6. 新しい数字が spec とコードに実際に入っている（存在側）

- **対応する受け入れ基準:** AC-3 / AC-6 / AC-9 / AC-15
- **検証手段:** api
- **目的:** AC-10 の grep は不在しか見ないので、該当文を削除しただけでも green になる。新しい値が実際に書かれていることを別に確認する
- **手順:**
  1. 400,000 / 400,001 の存在を一括で見る

     ```bash
     git grep -n '400[,_]\?00[01]' -- spec packages apps
     ```
  2. `MemoBody` の参照1文（値は変えない）を見る

     ```bash
     git grep -n 'database/index.md.*本文上限のバイト予算' -- spec/domains/memo.md
     git grep -n '40,000\|40_000' -- spec/domains/memo.md
     ```
  3. アダプター JSDoc の新しい目安を見る

     ```bash
     git grep -n '1\.6 MB\|1,602,149' -- packages/core/src/adapters/cloudflare/stores/documentRepository.ts
     git grep -n 'findByIdIncludingTrashed' -- packages/core/src/adapters/cloudflare/stores/documentRepository.ts
     ```
- **期待結果:**
  - 手順1 の出力に、少なくとも次の全ファイルが1件以上現れる — `spec/domains/knowledge.md`（AC-3）/ `spec/database/index.md`（`documents` と `document_revisions` の `body` 列 + 予算の節）/ `spec/usecases/knowledge.md`（入力表と `listDocumentRevisions`）/ `spec/testcases/knowledge/createDocument.md` / `spec/testcases/knowledge/editDocument.md` / `spec/testcases/knowledge/editDocumentByAi.md`（AC-6）/ `spec/inventory/domain.md` / `spec/inventory/test.md`（3行）/ `spec/manual-tests/document.md`（テストデータ生成コマンドと TC-39）/ `packages/core/src/domain/knowledge/valueObject.ts` / `apps/web/app/presentation/errorDisplay.ts` / `apps/web/app/components/documentEdit/DocumentEditorBoard/action.ts`（AC-15）
  - 手順2: 1本目が1件ヒット（`MemoBody` の上限長の1文が `database/index.md`「本文上限のバイト予算」の逆算を参照している。参照はリンク表記なので、表記の揺れに強いようファイル名と節名の組で見る）、**2本目はヒットなし**（バイト計算を再掲していない）
  - 手順3: 1本目が1件以上ヒット、2本目のヒット行に「`spec/usecases/trash.md` が定める経路。ユースケースは未実装」の趣旨が含まれる
- **確認ポイント:** `spec/inventory/test.md` は L276 / L277 / L331 の**3行すべて**。1行でも旧数字のまま残ると、次のスライスが誤った基準で PASS 判定する。`spec/manual-tests/document.md` は L34 のテストデータ生成コマンドと TC-39 の見出し・目的・前提・手順の**両方**

### 7. バイト予算・単位解釈・保証の限界 4 箇所が spec に入っている

- **対応する受け入れ基準:** AC-4 / AC-5
- **検証手段:** api
- **目的:** 400,000 という値の根拠（本文以外の積み上げ・逆算・採用値・予備）と、その保証の限界（`search_entries` は外）が spec の正しい場所に置かれていることを確認する
- **手順:**
  1. 単位解釈が `### documents` の中ではなくファイル共通の「物理境界」にあることを見る

     ```bash
     git grep -n '2,000,000' -- spec/database/index.md
     ```
  2. 逆算と採用値を見る

     ```bash
     git grep -n '499,462\|2,149' -- spec/database/index.md
     ```
  3. 限界 4 箇所を見る

     ```bash
     git grep -n 'NFKC' -- spec/database/index.md
     git grep -n 'DataIntegrityError' -- spec/database/index.md
     git grep -n 'search_entries' -- packages/core/src/domain/knowledge/valueObject.ts
     ```
- **期待結果:**
  - 手順1: **「物理境界」の節**（`## 共通方針` より前、10 GB 上限を述べている箇所の並び）に 2,000,000 の1文があり、その文が `outbox_events.payload` の「2 MB/行」にも同じ解釈が及ぶ旨を含む
  - 手順2: `### documents` 配下の「本文上限のバイト予算」小節に1件以上ヒットする
  - 手順3: 1本目が `### documents` の予算の節（限界の1文）と `### search_entries` の `body` 列（参照1句）の**両方**を含む。2本目が「物理境界」の復旧導線の保証文（`ゴミ箱を空にする / エクスポートして削除する` を含む行の近傍）に限界1句として現れる。3本目が `DocumentBody` の JSDoc に1件以上ヒットし、その行または近傍に新 Issue の番号（`#` + 数字）がある
- **確認ポイント:** **限界は保証と同じ場所に並んでいること**が眼目である。復旧導線の保証文（「読みと削除は通る」）とその限界が 2 ノード離れた別の節にしかない状態は AC-5 を満たさない。逆に `### search_entries` 側に逆算や倍率が再掲されていたら置き場の分担（ADR-005）が壊れている

### 8. `DocumentBody` の JSDoc が実態と検知手段を述べている

- **対応する受け入れ基準:** AC-12 / AC-13
- **検証手段:** api
- **目的:** PR #99 が置いた defer 記述（`700,000` / `Issue #101 tracks…`）が消え、代わりに (a) 逆算の根拠、(b) `search_entries` が保証の外、(c) 読み取りと削除に効くこと、(d) 前提が破れたときの検知手段が入っていることを確認する
- **手順:**
  1. 古い記述の不在を見る

     ```bash
     git grep -n '700[,_]\?000\|Issue #101' -- packages/core/src/domain/knowledge/valueObject.ts
     ```
  2. 新しい 4 点を見る

     ```bash
     git grep -n 'spec/database/index.md#documents\|search_entries\|reconstruct\|DataIntegrityError\|spec/domains/index.md' -- packages/core/src/domain/knowledge/valueObject.ts
     ```
  3. `spec/database/index.md` 側の前提1文を見る

     ```bash
     git grep -n '再水和の再検証' -- spec/database/index.md
     ```
- **期待結果:**
  - 手順1: **ヒットなし**
  - 手順2: `spec/database/index.md#documents`（(a)）/ `search_entries`（(b)）/ `reconstruct` または削除経路への言及（(c)）/ `DataIntegrityError` と `spec/domains/index.md`（(d)）がすべて1件以上ヒットする
  - 手順3: 2件ヒットし、うち1件が `### documents` の予算の節の**前提**の文である（前提が破れたときの signal と直し方の正本として `spec/domains/index.md`「再水和の再検証」を指している）。もう1件は「物理境界」の 10 GB の文（超過行が読みも削除も塞ぐ旨）。参照はリンク表記（`[domains/index.md](../domains/index.md)「再水和の再検証」`）なので、表記の揺れに強いよう節の名前で見る
- **確認ポイント:** (d) の正本が `.thread/101/adr.md` ではなく `spec/domains/index.md` であること。`.thread/` は凍結時に消える足場で、恒久ドキュメントの参照先にできない（確認項目 9 の grep が同じことを別角度から見る）

### 9. 「再水和の再検証」が `spec/domains/index.md` にあり、`spec/adr/` を増やしておらず、`.thread/101` を指す記述がない

- **対応する受け入れ基準:** AC-17
- **検証手段:** api
- **目的:** 「再水和は保存済みの行を再検証するので、不変条件を締める変更は破壊的である」という Issue をまたぐ規則が `spec/domains/index.md`「共通の横断事項」に絶対仕様として1項あり、`spec/adr/` は 001〜006 のまま増えておらず、Issue 番号も経緯も持たないことを確認する（`spec/adr/` を新設しない運用。ADR-013）
- **手順:**
  1. 置き場所と、ADR を増やしていないことを見る

     ```bash
     git grep -n '再水和の再検証' -- spec/domains/index.md
     ls spec/adr
     ```
  2. その項に signal と直し方があることを見る

     ```bash
     git grep -n 'DataIntegrityError' -- spec/domains/index.md
     ```
  3. 脱番号化と、経緯を持ち込んでいないことを見る

     ```bash
     git grep -n '#[0-9]\|検討した代替案\|不採用\|ステータス' -- spec/domains/index.md
     ```
  4. 凍結される足場を正本として指していないことを見る

     ```bash
     git grep -n '\.thread/101' -- spec packages apps
     ```
- **期待結果:**
  - 手順1: `spec/domains/index.md` の「共通の横断事項」に `**再水和の再検証**` の項が1件。`spec/adr` の一覧は `001`〜`004` / `006` の5本のままで、`007` は存在しない
  - 手順2: 1件以上（検知 signal が書かれている）
  - 手順3: **ヒットなし**（Issue 番号も ADR 形式の見出し・検討の経緯も持たない）
  - 手順4: **ヒットなし**
- **確認ポイント:** 規則は現在形の仕様として書かれていること — 逆算表・採用値・「`#101` 時点の未配備」といった点在的な前提や、検討の経緯がここに持ち込まれていないこと（それらは `spec/database/index.md` と `.thread/101/adr.md` の分担）

### 10. spike の測定結果が文字で残っている

- **対応する受け入れ基準:** AC-16
- **検証手段:** api
- **目的:** ステップ 2 の spike は破棄前提のコードなので、結果が文字で残らないと実施の痕跡がゼロになる。「Miniflare が行サイズ上限を強制するか」と、強制するならその閾値（2,000,000 側か 2,097,152 側か）が2箇所に反映されていることを確認する
- **手順:**
  1. `.thread/101/adr.md` の ADR-001 への追記を見る

     ```bash
     git grep -n '2,097,152\|強制' -- .thread/101/adr.md
     ```
  2. spec 側の1文を見る

     ```bash
     git grep -n '2,000,000\|2,097,152\|実測' -- spec/database/index.md
     ```
- **期待結果:**
  - 手順1: ADR-001 の節に、**強制するかどうかの結論**が書かれた行が1件以上ある。強制する場合は閾値（`2,000,000` か `2,097,152`）が同時に書かれている
  - 手順2: 「物理境界」の単位解釈の1文が、手順1 の結論と整合している — **強制する**と分かった場合は実測値に差し替わっている（「確定できないので安全側」という記述が残っていない）、**強制しない**と分かった場合は同じ1文に「実測では強制されないため安全側の解釈を採る」旨が添えられている
  - どちらの結果でも、確認項目 6 が見る採用値は **400,000 のまま**である
- **確認ポイント:** 結論が (a) `.thread/101/adr.md` にしかなく spec 側に何も反映されていない状態は不合格（`.thread/` は凍結時に消える）。逆に採用値が 400,000 以外に動いていたら、それは spike の測定 1 が拒否された分岐 (0-1)(a) を通ったということなので、**ADR-002 の改訂が先に入っているか**を確認し、入っていなければ本計画の他の項目の期待値（400,000 / 400,001）をすべて新しい値へ読み替える必要がある

### 11. 古い数字と古い目安が1件も残っていない（不在側）

- **対応する受け入れ基準:** AC-10
- **検証手段:** api
- **目的:** 数字の残存がこの Issue の最大の取りこぼし要因である。台帳・手動テスト・JSDoc にまで散った旧値がすべて消えていることを確認する。5本目・8本目は**数字を英語で書いた目安**（`megabyte` / `a million characters`）を拾う枠で、数字パターンの grep がどれも当たらない死角を塞ぐ
- **手順:** 次の 8 本を順に実行する（`.thread/` は対象パスに含めないことで除外される）

  ```bash
  git grep -n '\(^\|[^0-9bx_]\)1[,_]\?000[,_]\?00[01]' -- spec packages apps docs
  git grep -n '100万' -- spec packages apps docs
  git grep -n '4[,_]\?000[,_]\?000' -- spec packages apps docs
  git grep -n '700[,_]\?000' -- spec packages apps docs
  git grep -n 'megabyte' -- spec packages apps docs
  git grep -n 'Issue #101' -- spec packages apps docs
  git grep -n '#{' -- spec packages apps docs
  git grep -n 'million' -- spec packages apps docs
  ```

  **`git grep` は追跡ファイルしか見ない。** 未追跡の生成物（`apps/web/worker-configuration.d.ts` など）はどの本の出力にも現れないので、期待出力にも挙げていない。
- **期待結果:**
  - 1本目: 出力が **`packages/core/src/application/delivery/__tests__/tuning.test.ts:57`（`publishedRetentionMs: 1_000_000`）の1行だけ**。パターンの先頭境界 `[^0-9bx_]` が除外対象 (2)（`loginWithPassword.test.ts` の `NOW_MS = 1_700_000_000_000`）と (3)（`encoding.test.ts` の `0b1000_0000`）を弾くので、この2件は出力に現れない
  - 2本目 / 3本目 / 6本目 / 7本目: **ヒットなし**
  - 4本目: 出力が **`packages/core/src/application/identity/__tests__/loginWithPassword.test.ts:172`（`NOW_MS`）の1行だけ**（`valueObject.ts:214` の `700,000` が消えている）
  - 5本目: 出力が `multi-megabyte` の定型句 **6 行だけ** — `apps/web/app/components/{auth,document,timeline,topics}/schema.ts` の 4 行と、`auth` / `document` のテスト 2 本（`__tests__/schema.test.ts`）の計 6 行。`documentRepository.ts` の `up to a megabyte per row` が消えている
  - 8本目: 出力が **`packages/core/src/adapters/webcrypto/__tests__/pbkdf2PasswordHasher.test.ts:225`（PBKDF2 の `ten million iterations`）の1行だけ**。これは反復回数の話で本文長とは無関係な既存の記述である。`apps/web/app/components/documentEdit/DocumentEditorBoard/index.tsx` の `A document runs to a million characters` が消えている
- **確認ポイント:** 1本目のパターンを先頭境界なしの `1[,_]\?000[,_]\?00[01]` で実行する場合は、除外対象が (1)(2)(3) の3件になる。**どちらで実行しても除外リストの内容は同じでなければならない** — 出力に上記以外のファイルが1つでも現れたら、それが取りこぼしである。行番号は他の単位の差分で前後しうるので、**照合するのはファイルと件数と文言**であって行番号ではない

### 12. 品質ゲートと自動テスト全体が通る

- **対応する受け入れ基準:** AC-11
- **検証手段:** api
- **目的:** 型・lint・format・テストの4つが実装後の全ファイルで通ること、そして統合テストの実行件数が減っていないことを確認する
- **手順:**
  1. ```bash
     pnpm typecheck
     pnpm lint:fix
     pnpm format
     ```
  2. 書き込みなしで取り直す

     ```bash
     pnpm lint
     pnpm format:check
     ```
  3. ```bash
     pnpm test
     ```
- **期待結果:** 手順1〜3 のすべてのコマンドが exit 0。`pnpm test` の failed 0 / skipped 0
- **確認ポイント:** `pnpm typecheck` は root の `tsgo` と `pnpm -r typecheck` の2段なので出力を最後まで見る。`DOCUMENT_BODY_MAX_LENGTH` → `DOCUMENT_BODY_MAX_CODE_POINTS` の改名は import 側（`schema.test.ts` / `errorDisplay.test.ts`）を巻き込むので、**型エラーが出るとしたらここ**である。`pnpm test` の実行件数が確認項目 4 / 5 の単体実行と食い違わないこと

---

## エッジケース・異常系

### 13. 新上限ちょうどの行が読み取り経路と一覧経路で落ちない

- **対応する受け入れ基準:** AC-1 / AC-12
- **検証手段:** browser
- **目的:** 上限の引き下げは読み取りに対しても効く（`Document.reconstruct` が本文を作り直す）。**境界ちょうどの行がその再検証を通る**ことを、詳細・一覧・全件読みの3経路で確認する。ADR-006 が置いた前提「新上限を超える行は存在しない」が成り立つ状態での正の確認であり、破れたときの signal（`SystemError(DataIntegrityError)`）がここで出ないことが合格条件
- **手順:**
  1. 確認項目 1 で作った `上限ちょうど` の詳細 URL（`/documents/{documentId}`）をブラウザで**リロード**する
  2. トピック詳細 `/topics/{topicId}` を開く（配下ドキュメントの一覧は本文つきで読み直される）
  3. `/topics` を開く（トピックごとのドキュメント数を描くために同じ経路を通る）
  4. `/trash` を開く
- **期待結果:** 手順1〜4 のいずれでも「システムエラーが発生しました」が表示されず、`上限ちょうど` が期待どおりの場所に現れる。DevTools Console に未処理のエラーが出ない
- **確認ポイント:** 手順2 が最も重い（一覧はタイトルしか描かないのに本文ごと読んで再検証する）。ここで `システムエラー` が出た場合、**確認環境の `rm -rf apps/web/.wrangler/state` を実行し忘れて旧上限の行が残っている**可能性を先に潰す。それでも出るなら本 Issue の実装側の問題である

### 14. transport 天井（1,600,000 UTF-16 単位）超過は transport 側の文言になる

- **対応する受け入れ基準:** AC-8
- **検証手段:** browser
- **目的:** DoS ガードの天井が実際に 1,600,000 へ下がっていること、そしてその超過が**ドメインの文言ではなく transport の文言**として現れることを確認する。確認項目 3 と対になり、2つの境界が正しい順序で並んでいることを示す
- **手順:**
  1. トピック `上限確認` の「新しいドキュメント」を開き、タイトル欄に `天井超過` と入力する
  2. DevTools Console で本文注入スニペットを `const BODY = "あ".repeat(1600001);` に差し替えて実行する
  3. Console の出力を確認する
  4. 「保存」を押す
- **期待結果:**
  - 手順3 の出力が `{ maxLength: 1600000, codeUnits: 1600001, codePoints: 1600001 }`（`maxLength` は貼り付けを縛るだけで、プログラムからの代入は切り詰めない）
  - 手順4 でエラーバナーに **`本文が長すぎます`**（transport の zod メッセージ）が表示される。`本文は400,000文字以内で入力してください` ではない
- **確認ポイント:** ここで**ドメイン側の文言が出たら天井が効いていない**（`schema.ts` の `.max()` が 1,600,000 になっていない）。逆に確認項目 3 で transport の文言が出たら天井が低すぎる。この2項目は**同じ境界を両側から挟む**ので、片方だけの合格では AC-8 を満たさない

---

## 既存機能への影響確認

- **ドキュメント作成画面の入力上限がユーザーに見える形で下がる**（`<textarea maxLength>` が 4,000,000 → 1,600,000 UTF-16 単位）。1,600,000 単位を超える貼り付けはブラウザが黙って切り詰めるようになる。確認方法は確認項目 3（天井の下側 — 800,002 単位が transport を通ってドメインへ届くこと）と確認項目 14（天井の上側 — 1,600,001 単位が transport で落ちること）の2つで、この2つ以外に UI 側の変更点はない（文字数カウンタは追加していない）。**貼り付けが実際に 1,600,000 単位で切り詰められる挙動そのものは本計画のどの項目でも観測しない** — 本文の注入がすべて `value` setter 直叩きで `maxLength` を迂回するため、属性値が `1600000` であることの読み出し（確認項目 1）までが実機で見られる範囲である
- **旧上限で保存済みのドキュメントは読み取りも削除もできなくなる**（`Document.reconstruct` の再検証を通るため。ADR-006 は「そのような行は存在しない」という前提を置いて閉じている）。検証環境では確認環境の `rm -rf apps/web/.wrangler/state` でこの状態を作らないようにする。**前提が破れたことの signal は本文長に起因する `SystemError(DataIntegrityError)` ただ1つ**で、確認項目 13 の手順1〜4 がその signal を拾う位置に置いてある
- **`errorDisplay.ts` の他の上限文言は変えていない**（メモ 10,000 / タイトル 200 / トピック名 100 / 説明 500 / 変更理由 200 / パスワード 8-128）。確認項目 11 の 1本目・2本目の grep がヒットなしであることが、それらを巻き込んで書き換えていないことの確認を兼ねる（`10,000` などは検索語に含まれないので、意図せず変えていれば確認項目 12 の `pnpm test` が落ちる）
