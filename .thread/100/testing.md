# 動作確認計画 — Issue #100: [整備] フロントエンドに DOM テスト基盤を入れ、分岐の描画結果を検証できるようにする

**Issue:** #100
**作成日:** 2026-08-30

---

**本 Issue は production コードを1行も変更しない**（plan.md スコープ「含まれないもの」）。変更されるのは vitest の設定・テストファイル・devDependencies・`docs/` の3ファイルだけで、利用者から観測できる挙動は1つも変わらない。したがって**アプリを起動してブラウザで見る確認項目は無い**。描画分岐の検証は jsdom 上の DOM テストそのものが担うので、確認はすべて実在確認済みのコマンドの出力で機械的に判定する形で書く。

---

## 確認環境

このIssueの変更を確認するために必要な手順のみ記載（プロジェクト全体のセットアップは省略）。

**コマンドはすべてリポジトリルート（`/Users/hikaru/github.com/tuanemuy/fog/.claude/worktrees/bridge-cse_01EwAEASXbyygHrXuCM6jCJo`）で実行する。**

```bash
# 依存とロックファイル
pnpm install                     # 依存追加後のロック更新（steps.md ステップ1）
pnpm install --frozen-lockfile   # CI と同じ検査（.github/workflows/ci.yml L31/L62/L85）
pnpm list -r --depth 0           # 各パッケージの直接依存の一覧

# テスト
pnpm test                        # = pnpm test:unit && pnpm test:integration
pnpm test:unit                   # = vitest run（ルート設定）
pnpm test:unit --project dom     # projects 化後、dom プロジェクトだけを走らせる
pnpm test:unit <パス>            # ファイル / パス絞り込み
pnpm test:integration            # = pnpm test:integration:cf（Workers プール）

# 実行対象ファイルの列挙
pnpm exec vitest list --filesOnly
pnpm exec vitest list --filesOnly --project unit
pnpm exec vitest list --filesOnly --project dom
pnpm exec vitest list --filesOnly --config <path>

# 静的ゲート
pnpm typecheck                   # tsgo && pnpm -r typecheck
pnpm lint                        # biome lint
pnpm lint:fix                    # biome check --write
pnpm format                      # biome format --write
pnpm format:check                # biome format

# 差分・テキストの確認
git grep -n <pattern> -- <paths>
git diff $(git merge-base main HEAD) -- <path>
git status --porcelain
```

実在確認の出典:

- ルート `package.json` の `scripts` — `test` / `test:unit` / `test:integration` / `test:integration:cf` / `typecheck` / `lint` / `lint:fix` / `format` / `format:check`（全項目に目を通した。`dev` / `build` / `start` / `preview` / `db:*` / `deploy:*` / `cf:*` は本 Issue の確認では使わない）。
- `apps/web/package.json` の `scripts` — テスト系のスクリプトは存在しない（テストはルートの vitest が `apps/web` と `packages/core` の両方を跨いで走る）。
- `README.md`「Development commands」 — `pnpm test` / `pnpm test:unit` / `pnpm test:integration` と静的ゲートの一覧。
- `docs/test.md`「Commands」表 — `pnpm test` / `pnpm test:unit` / `pnpm test:integration` / `pnpm test:unit packages/core/src/domain/identity`（パス絞り込み）。
- `vitest.config.ts`（現行・分割前）、`vitest.config.integration.ts`（`projects: ["vitest.config.d1.ts", "vitest.config.do.ts"]`）。
- `.github/workflows/ci.yml` — `pnpm install --frozen-lockfile` → `pnpm typecheck` → `pnpm test:unit` / `pnpm test:integration`。

**本計画の作成時に実測して確認した事実**（実装時の期待値の基準）:

- `pnpm exec vitest list --filesOnly` の出力は **63 ファイル**（分割前・projects 化前）。
- `pnpm exec vitest list --filesOnly --config vitest.config.integration.ts --project d1` は各行に `[d1] ` を前置する → **projects モードでは `[<project名>] ` が付く**（plan.md AC-1 が要求する正規化 `sed -E 's/^\[[^]]+\] //'` の根拠）。
- `vitest list --help` に `--project <name>` と `--filesOnly` が存在する。
- `pnpm test:unit --reporter=dot packages/core/src/domain/identity` が `Test Files 4 passed (4) / Tests 97 passed (97)` で通る → **pnpm はフラグもパスも `vitest run` へそのまま渡す**（`pnpm test:unit --project dom` が成立する前提）。
- `git grep -n "environment" -- 'vitest.config*.ts'` は現状 `vitest.config.ts:13: environment: "node",` の1件のみ（AC-2 の分割後の期待値を測る基準線）。

### 検証環境の起動

**不要（コマンド実行のみで確認できる）。** production コードを変更しないため `pnpm dev` / `pnpm preview` / `pnpm start` は使わない。DOM プロジェクトは jsdom 上で動き、Miniflare も D1 も Durable Object も使わない（steps.md「アダプター / 永続化 / 外部連携: なし」）。ローカル DO 状態（`apps/web/.wrangler/state`）の破棄も不要。

### デプロイ方法

**なし。** 本 Issue の成果物はテスト基盤・テスト・ドキュメントのみで、ステージング / 本番へ反映すべき挙動の変更が無い。反映先は CI だけで、`.github/workflows/ci.yml` が PR 上で `pnpm install --frozen-lockfile` → `pnpm typecheck` → `pnpm test:unit` / `pnpm test:integration` を走らせる（確認項目11 でローカルに同じものを通す）。

---

## 確認項目

### 1. projects 化で既存 unit テストの実行対象ファイル集合が動かないこと

- **対応する受け入れ基準:** AC-1
- **検証手段:** api
- **目的:** `vitest.config.ts` を unit / dom の2プロジェクトに割ったことで、既存の `*.test.ts` が1本も落ちたり増えたりしていないこと（最も静かに壊れる失敗）を、ファイル一覧の差分で確かめる。
- **手順:**
  1. 分割前のスナップショットを取り直す（作業中に控えていなくてもここで再取得できる）:

     ```sh
     git show $(git merge-base main HEAD):vitest.config.ts > vitest.config.before.ts
     pnpm exec vitest list --filesOnly --config vitest.config.before.ts \
       --exclude '**/*.dom.test.{ts,tsx}' \
       | sed -E 's/^\[[^]]+\] //' | sort > /tmp/vitest-files-before.txt
     rm vitest.config.before.ts && git status --porcelain   # 一時ファイルを残さない
     wc -l < /tmp/vitest-files-before.txt
     ```

     `--exclude` は必須。旧設定の exclude には `*.dom.test.{ts,tsx}` が無く、現在のワーキングツリーには新設の DOM テスト4本が実在するので、付けずに列挙すると「分割前」の集合にその4本が混入して期待結果が3つとも反転する（CLI の `--exclude` は config の exclude に加算される）。一時設定を**リポジトリルートに置く**のも必須で、`/tmp` に置くと列挙結果は同じでも vitest が `UNRESOLVED_IMPORT` 警告を吐く。

     この取り直しは*現在の*ワーキングツリーを旧設定で選び直すものなので、本 PR がテストファイルを**削除**していた場合それは差分に現れない。削除の有無は `git diff --name-status $(git merge-base main HEAD)..HEAD` で別に見る（本 PR に削除は無いことを確認済み）。
  2. 分割後の unit プロジェクトの集合を取り、突合する:

     ```sh
     pnpm exec vitest list --filesOnly --project unit \
       | sed -E 's/^\[[^]]+\] //' | sort > /tmp/vitest-files-unit-after.txt
     diff /tmp/vitest-files-before.txt /tmp/vitest-files-unit-after.txt
     ```
  3. 全プロジェクトの集合を取り、突合する:

     ```sh
     pnpm exec vitest list --filesOnly | sed -E 's/^\[[^]]+\] //' | sort > /tmp/vitest-files-all-after.txt
     diff /tmp/vitest-files-before.txt /tmp/vitest-files-all-after.txt
     ```
  4. パス絞り込みが従来どおり効くことを確かめる:

     ```sh
     pnpm test:unit packages/core/src/domain/identity
     ```
- **期待結果:**
  - 手順1 の `wc -l` が **63**（本計画作成時の実測値）。
  - 手順2 の `diff` の出力が**空**、終了コード 0。
  - 手順3 の `diff` の出力が**追加4行のみ**（`> apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx` / `documentFeed.dom.test.tsx` / `documentNotFound.dom.test.tsx` / `> apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx`）。削除行（`<`）が1行も無いこと。
  - 手順4 が `Test Files 4 passed (4) / Tests 97 passed (97)` で緑（分割前の実測と同じ）。
- **確認ポイント:** 正規化（`sed -E 's/^\[[^]]+\] //'`）を落とすと 63 行全部が差分になるので、素の `diff` の結果を見て「壊れた」と判断しない。逆に正規化した上で差分が出たら、それは本物の集合変化。

### 2. jsdom プロジェクトが1つだけで、allow-list と exclude が仕様どおりであること

- **対応する受け入れ基準:** AC-2
- **検証手段:** api
- **目的:** jsdom が `packages/core` の純ロジックテストへ波及していないこと、DOM テストの suffix が `{ts,tsx}` の両方で扱われていること（`.tsx` だけを見ると JSX 無しの DOM テストが node へ誤配される）を、設定ファイルのテキストと列挙で確かめる。
- **手順:**
  1. `git grep -n 'environment' -- 'vitest.config*.ts'`
  2. `git grep -n 'dom.test' -- 'vitest.config*.ts'`
  3. `pnpm exec vitest list --filesOnly --project dom`
  4. `pnpm exec vitest list --filesOnly --project unit | grep 'dom.test' ; echo "exit=$?"`
- **期待結果:**
  - 手順1: `environment` を持つ行は2件だけ — `vitest.config.unit.ts` の `environment: "node"` と `vitest.config.dom.ts` の `environment: "jsdom"`。`jsdom` は後者1件のみ。
  - 手順2: `vitest.config.dom.ts` の `include` が `"apps/web/app/**/__tests__/*.dom.test.{ts,tsx}"`、`vitest.config.unit.ts` の `exclude` が `"**/*.dom.test.{ts,tsx}"` を含む（どちらも `{ts,tsx}` で、`.tsx` 単独になっていない）。
  - 手順3: 新設の4ファイルだけが `[dom] ` 前置つきで列挙される。
  - 手順4: 一致行なし（`exit=1`）— unit 側に `.dom.test.*` が1本も混じっていない。
- **確認ポイント:** `vitest.config.ts`（ルート）が `projects` の列挙だけになっており、`environment` や `include` を自前で持っていないこと。projects モードではルートの `test` オプションは各プロジェクトに届かない。

### 3. 追加依存が3つに収まり、setupFiles / vite プラグインが増えていないこと

- **対応する受け入れ基準:** AC-3
- **検証手段:** api
- **目的:** DOM 基盤の導入コストが `jsdom` / `@testing-library/react` / `@testing-library/dom` の3つに収まっていること、React 19 と peer が噛み合うバージョン下限が守られていること、ロックファイルが CI で通る状態に更新されていることを確かめる。
- **手順:**
  1. `git diff $(git merge-base main HEAD) -- package.json apps/web/package.json`
  2. `pnpm list -r --depth 0 | grep -E 'jsdom|@testing-library'`
  3. `git grep -n 'setupFiles\|plugins' -- vitest.config.ts vitest.config.unit.ts vitest.config.dom.ts ; echo "exit=$?"`
  4. `pnpm install --frozen-lockfile`
- **期待結果:**
  - 手順1: 追加行は3つだけ — ルート `devDependencies` に `jsdom`、`apps/web` の `devDependencies` に `@testing-library/react`（`^16.1.0` 以上）と `@testing-library/dom`（`^10.0.0`）。`@testing-library/jest-dom` / `@testing-library/user-event` の追加が無く、`@vitejs/plugin-react` の位置づけも変わっていない（`apps/web` の既存 devDependency のまま）。
  - 手順2: 解決後の実バージョンが `@testing-library/react` は 16.1.0 以上の 16.x、`@testing-library/dom` は 10.x、`jsdom` はルート側に1件。
  - 手順3: 一致行なし（`exit=1`）— unit / dom / ルートのどの設定にも `setupFiles` も `plugins` も無い。`vitest.config.d1.ts` / `vitest.config.do.ts` の既存の `setupFiles` / `plugins` は本 Issue の対象外で、据え置きが正しい（AC-3 が言っているのは「DOM プロジェクトに足していない」であり、grep をこの3ファイルに絞るのはそのため）。
  - 手順4: `Lockfile is up to date` 相当で成功終了（`ERR_PNPM_OUTDATED_LOCKFILE` が出ない）。
- **確認ポイント:** `@testing-library/react` が 16.0.x に落ちていないこと（16.0.1 の `peerDependencies.react` は `^18.0.0` のみで、本リポジトリの react 19.2 系と peer 不一致になる）。手順4 は CI が `--frozen-lockfile` を使うので必須。

### 4. `DocumentBoard` の削除済み出典メモの描画分岐

- **対応する受け入れ基準:** AC-4
- **検証手段:** api
- **目的:** `deleted: true` のメモが「削除済みのメモ」として**非リンク**で描かれ、その行にスニペットが漏れないこと、`deleted: false` のメモが `memoId` を含む `/` 始まりの `href` を持つアンカーになることを、実際の DOM に対して主張できていることを確かめる。
- **手順:**
  1. `pnpm test:unit --project dom --reporter=verbose apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx`
  2. `cat apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx`
- **期待結果:**
  - 手順1 が緑で、テスト名に削除済み側と生存側の**両方**が現れる。
  - 手順2 のファイル内に次がすべて存在する:
    - 「削除済みのメモ」を持つ要素の `closest("a")` が `null` である主張。
    - 生存側の `closest("a")` の `href` が `/` 始まりかつ `memoId=<id>` を含む主張。
    - 削除済みの行に閉じたスコープ（`closest("li")` 等）でスニペット文字列が無いことの主張。
    - **同じスニペット文字列**を生存側で `getByText` により肯定形で1度拾う主張（空振り防止）。2件のフィクスチャに同じ文字列が与えられていること。
- **確認ポイント:** 「出ない」の主張が、削除済み行に閉じたスコープではなくドキュメント全体に対して書かれていないか。全体スコープだと生存側の同一文字列と衝突して意味が反転する。スナップショットが使われていないこと。

### 5. `DocumentBoard` の出典0件 / 1件の分岐

- **対応する受け入れ基準:** AC-5
- **検証手段:** api
- **目的:** `sourceMemos: []` のとき `aria-label="元になったメモ"` の region も「出典」見出しも描かれず、1件渡すと両方描かれることを確かめる（領域が「空」ではなく「不在」になる、という `DocumentBoard` の JSDoc の主張の描画側）。
- **手順:**
  1. `pnpm test:unit --project dom --reporter=verbose apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx`
  2. `git grep -n '元になったメモ\|出典' -- apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx`
- **期待結果:**
  - 手順1 が緑。
  - 手順2 の出力に、0件時の `queryByRole("region", { name: "元になったメモ" })` が `null` である主張と「出典」見出しが `null` である主張、および1件時に**両方**が描かれる主張が、同じファイル内で対になって現れる。
- **確認ポイント:** 0件側だけを書いて1件側を書かないと「常に描かない」バグが緑のまま通る。両側が揃っていること。

### 6. `DocumentFeed` の不在 / 正常 / 不在以外の失敗の3分岐

- **対応する受け入れ基準:** AC-6
- **検証手段:** api
- **目的:** `NotFoundError` が「ドキュメントが見つかりませんでした」＋ `/topics` リンクの描画に接続していること、正常系がタイトルを描くこと、そして storage 失敗（`SystemError`）が不在として描かれず `DocumentFeed` 自体が reject することを確かめる。
- **手順:**
  1. `pnpm test:unit --project dom --reporter=verbose apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx`
  2. `cat apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx`
- **期待結果:**
  - 手順1 が緑で、3分岐に対応するテストがそれぞれ現れる。標準出力に `Server function failed (logger unavailable)` のノイズが出ない（フェイクコンテナが `logger` を持っている証拠）。
  - 手順2 のファイル内に次がすべて存在する:
    - `vi.mock` は3種類だけ（`@repo/core/application/di/containerStore` / `@/presentation/currentUser` / `getDocument`・`listDocumentSourceMemos`・`getTopic` の usecase モジュール）。冒頭コメントに「差し替えているのはこの3種類だけ」と `react.cache` が render 外では素通しである旨の2文がある。
    - 正常系に `expect(getDocument).toHaveBeenCalledWith(expect.objectContaining({ input: { userId, documentId } }))` 相当の1行。
    - 失敗系で投げられた値を `.then(() => { throw ... }, (e: unknown) => e)` で捕まえてから、`isAppServerError(thrown)` と `thrown.serialized.kind === "system"` で主張している。
    - フェイクコンテナの `logger.error` が **1回**呼ばれたことの主張。
    - `serialized.code === null` を**主張していない**こと、および redaction の権威が `apps/web/app/presentation/__tests__/errorResponseMiddleware.test.ts` にある旨を指す1行コメントが隣にあること。
    - `instanceof` が1つも書かれていない（`git grep -n 'instanceof' -- apps/web/app/components/document/__tests__/documentFeed.dom.test.tsx` が空）。
- **確認ポイント:** `rejects.toThrow()` から投げられた値を取ろうとしていないか（vitest 4 では `undefined` になる）。正常系で `DocumentNotFound` の文言が**出ない**ことまで主張しているか — これが無いと「常に不在扱いする」バグが緑のまま通る。

### 7. `MemoEntry` の削除済みドキュメント表示の分岐

- **対応する受け入れ基準:** AC-7
- **検証手段:** api
- **目的:** `isTrashed: true` の出典ドキュメントが「削除済みのドキュメント」として非リンクで描かれタイトルが漏れないこと、`isTrashed: false` が `href="/documents/<id>"` のアンカーになること、`sourceDocuments: []` でどちらも描かれないことを確かめる。
- **手順:**
  1. `pnpm test:unit --project dom --reporter=verbose apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx`
  2. `cat apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx`
- **期待結果:**
  - 手順1 が緑。
  - 手順2 のファイル内に次がすべて存在する:
    - 生存側の `closest("a")` の `href` が `/documents/<documentId>` である主張。
    - 「削除済みのドキュメント」を持つ要素の `closest("a")` が `null` である主張。
    - 2件の `SourceDocumentView` に**同じ `title` 文字列**が与えられ、生存側で `getByText` により肯定形で1度拾ったうえで、削除済みの行に閉じたスコープでその文字列が無いことを主張している。
    - `sourceDocuments: []` でどちらのテキストも描かれない主張。
    - `SourceDocumentLinks` を直接 import せず `MemoEntry` ごと描いている。
- **確認ポイント:** `./action`（サーバー関数）のモックが足されていないこと。足されていたらモジュール評価が素で通るという前提が崩れているサインなので、原因を確かめる。

### 8. jsdom 基盤のスモークと `DocumentFeed` のモジュールグラフ評価

- **対応する受け入れ基準:** AC-6（描画側の下敷き）
- **検証手段:** api
- **目的:** `renderWithRouter` 経由の描画が jsdom 環境で成立し、`@tanstack/react-start` / `@repo/core` を含むモジュールグラフが web transform mode でも評価できることを、本テストとは独立に確かめる（落ちたとき原因が基盤側かテスト側かを切り分けられる状態を残す）。
- **手順:**
  1. `pnpm test:unit --project dom --reporter=verbose apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx`
  2. `pnpm exec vitest list --filesOnly --project dom`
  3. `pnpm exec vitest list --filesOnly | grep renderWithRouter ; echo "exit=$?"`
- **期待結果:**
  - 手順1 が緑で、「ドキュメントが見つかりませんでした」と `/topics` アンカーの主張に加え、`await import("@/components/document/DocumentFeed")` が解決できることの1テストが通る。
  - 手順2 に4ファイルが `[dom] ` 前置つきで列挙される。
  - 手順3 は一致なし（`exit=1`）— 共有ハーネス `apps/web/app/components/__tests__/renderWithRouter.tsx` は `*.dom.test.{ts,tsx}` に一致せず、どのプロジェクトにもテストとして拾われない。
- **確認ポイント:** `vitest.config.dom.ts` に `resolve.conditions` / `test.server.deps.inline` の逃げが足された場合は、AC-3 を壊していないか（プラグイン追加になっていないか）もあわせて見る。`renderWithRouter.tsx` に不要なキャストや `biome-ignore` が先回りで入っていないこと（型が通るなら入れない、が plan.md の指示）。

### 9. `docs/test.md` の DOM 節と `CLAUDE.md` からの到達経路

- **対応する受け入れ基準:** AC-8
- **検証手段:** api
- **目的:** 以後のレビューで「描画分岐に実効テストが無い」を指摘できる根拠が、規範・命名（allow-list の根つき）・限界の3点セットで `docs/test.md` に着地し、`CLAUDE.md` から1本の経路で辿れることを確かめる。
- **手順:**
  1. `git diff $(git merge-base main HEAD) -- docs/test.md`
  2. `git grep -n 'apps/web/app/\*\*/__tests__/' -- docs/test.md`
  3. `git grep -n 'pnpm test:unit --project dom' -- docs/test.md`
  4. `git grep -n 'dom.test' -- docs/test.md`
  5. `git diff $(git merge-base main HEAD) -- docs/frontend_implementation_example.md`
  6. `git grep -n 'frontend_implementation_example' -- CLAUDE.md`
- **期待結果:**
  - 手順1 の差分に「Test layer classification」配下の **DOM (`pnpm test:unit`)** 節が新設され、次がすべて含まれる:
    - (a) 対象境界 — `"use client"` 島 / props の純関数であるサーバーコンポーネント / `await` して要素を取り出したデータ取得 leaf を描き、ルート・loader・Flight・ハイドレーション・CSS は描かない。
    - (b) 命名が **allow-list の根と同じ行**で `apps/web/app/**/__tests__/<target>.dom.test.{ts,tsx}` と書かれている（根を省いた `**/__tests__/...` 形ではない）。手順2 がその行を1件以上拾う。
    - (c) この根の外に置いたファイルはどこでも走らないこと、別ディレクトリに置くときは同じ変更で `vitest.config.dom.ts` の `include` を足すこと。
    - (d) 規範が**肯定形で1文** — 「描画分岐を追加・変更したときは DOM テストを添える」が Aim / Limit とは別立ての項目として置かれている。
    - (e) 限界3つ — (d) を機械的に強制するものは無くレビューの規律であること／覆われている分岐は本節が挙げる4ファイルがすべてであること／`renderWithRouter` が production の `validateSearch`・search シリアライズを再現しないこと。**加えて、不在分岐で覆っているのは `DocumentFeed` の catch 経路だけで、ルート loader の `isDisplayableDocumentId` 判定→描画の接続は手動テストのままであること。**
    - (g) Unit 節に node プロジェクトが `*.dom.test.{ts,tsx}` も落とす旨、Fake policy に「DOM テストの `vi.mock` は `packages/core/src/application/__tests__/fakes/` の roster に入らない」の1文、Commands 表に `pnpm test:unit --project dom` の行。
  - 手順3 が Commands 表の行を1件拾う（**この行が落ちると「dom だけを走らせる方法」が公開の使い方として残らない**）。
  - 手順4 が Unit 節・DOM 節・Real DB test policy 節の該当箇所を拾う。
  - 手順5 の差分で、preamble「What this repository actually ships」（`docs/frontend_implementation_example.md` L5 付近）の箇条書きに DOM テストの1行が加わり、`apps/web/app/components/**/__tests__/*.dom.test.tsx` と `renderWithRouter.tsx` を挙げ、規律の本文として `docs/test.md` の DOM 節を指している（規律そのものは複製されていない）。
  - 手順6 が `CLAUDE.md` の「Which patterns have a shipped reference implementation ... preamble of `docs/frontend_implementation_example.md`」の行を拾い、**`CLAUDE.md` → preamble → `docs/test.md` の DOM 節**の経路が閉じている。
- **確認ポイント:** (d) の規範が Limit と混ざって書かれていないか。混ざると限界だけが残って規範が落ち、AC-8 (d) の指す先が無くなる。`CLAUDE.md` の Frontend 節末尾には DOM テスト層への直接のポインタが1行だけあり（規範 + `--project dom` + `docs/test.md` の DOM 節）、覆う範囲や限界の複製になっていないこと — この1行は plan.md の「実装後にユーザーへ提案すること」をユーザーが採用した結果で、本 Issue の実装ステップ由来ではない。

### 10. `docs/test.md` の Coverage 節と stale な設定ファイル参照

- **対応する受け入れ基準:** AC-9, AC-11
- **検証手段:** api
- **目的:** Coverage 節の更新が Frontend の1行に留まり（規律を2つの権威に分けない）、設定分割で stale になる `vitest.config.ts` 参照3箇所が新構成と一致していることを確かめる。
- **手順:**
  1. `git diff $(git merge-base main HEAD) -- docs/test.md | grep -A2 -B2 'Frontend\|Coverage'`
  2. `git grep -n 'Conform' -- docs/ ; echo "exit=$?"`
  3. `git grep -n 'vitest.config' -- docs/test.md`
- **期待結果:**
  - 手順1: Coverage 節の変更は **Frontend の箇条書き1行だけ**。その1行は「描画分岐は DOM テストで守る（→ DOM 節）／それ以外は手動テスト」という **DOM 節への参照**に留まり、覆われている分岐の一覧や限界を複製していない。「Coverage numbers are not enforced」「**Domain**」「**Application + Adapter (integration)**」の各行は無変更。
  - 手順2: `docs/test.md` に `Conform` の残存なし（他ファイルに元から無ければ全体で `exit=1`）。
  - 手順3: Unit 節 Speed の行（変更前 L12）と Real DB test policy の行（変更前 L51）が `vitest.config.unit.ts` を指しており、`vitest.config.ts` を unit 設定として指す記述が残っていない。Timeout / flakiness 節（変更前 L64）に、分割後はルート `vitest.config.ts` も列挙だけで `test` オプションが各プロジェクトに届かない旨の1文が加わっている。`vitest.config.integration.ts` / `vitest.config.d1.ts` / `vitest.config.do.ts` への既存参照は据え置き。
- **確認ポイント:** Coverage 節に DOM 節の内容が複製されていないか。複製されると次の Issue で片方だけ更新されて食い違う。

### 11. リポジトリ標準ゲートの通過

- **対応する受け入れ基準:** AC-10
- **検証手段:** api
- **目的:** 型・lint・format・全テストが clean であること（CI と同じ判定）を確かめる。
- **手順:**
  1. `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test`
- **期待結果:** 4つとも非ゼロ終了せず完走する。`pnpm test` は `pnpm test:unit`（unit + dom プロジェクト、既存 63 本 + 新設4本 = 67 ファイル）と `pnpm test:integration`（d1 + durable-objects）の両方が全数 pass。`biome format` / `biome lint` が診断 0 件。
- **確認ポイント:** `pnpm lint:fix` / `pnpm format`（書き込み側）ではなく検査側で通していること。`apps/web` の `tsgo` が `@testing-library/*` の型を解決できていること（`pnpm-workspace.yaml` の `publicHoistPattern` は `@types/*` のみで、`@testing-library/*` は自前の型を同梱する前提）。

---

## エッジケース・異常系

### 1. 分岐を反転させると DOM テストが赤くなること（空振りしていないことの実証）

- **検証手段:** api
- **目的:** AC-4 / AC-7 の「出ない」の主張がクエリの綴り違いで常に通る空振りになっていないことを、production の分岐を1回反転させて確かめる。plan.md のテスト方針が「肯定側でも1度拾う」に**加えて**求めている確認。
- **手順:**
  1. `apps/web/app/components/document/format.ts` L38 付近の削除済み判定を反転する（`deleted` の条件を `!deleted` にする、など1文字の反転）。
  2. `pnpm test:unit --project dom apps/web/app/components/document/__tests__/documentBoard.dom.test.tsx`
  3. `git checkout -- apps/web/app/components/document/format.ts`
  4. `apps/web/app/components/timeline/format.ts` L325 付近の `isTrashed` 判定を同様に反転する。
  5. `pnpm test:unit --project dom apps/web/app/components/timeline/__tests__/memoEntry.dom.test.tsx`
  6. `git checkout -- apps/web/app/components/timeline/format.ts`
  7. `git status --porcelain apps/web/app/components/document/format.ts apps/web/app/components/timeline/format.ts`
- **期待結果:** 手順2 と手順5 がそれぞれ**赤**になり、**少なくとも1本のテストが落ちる**。手順7 の出力が**空**（production コードが元に戻っている）。
- **確認ポイント:** 反転しても緑のままなら、そのテストは分岐を主張していない。手順3 / 手順6 の revert を忘れないこと — 本 Issue は production コードを変更しない。

### 2. allow-list の根の外に置いた `*.dom.test.*` はどこでも走らないこと

- **検証手段:** api
- **目的:** AC-8 (c) が `docs/test.md` に書く「この根の外に置いたファイルはどこでも走らない」という主張が、実際の設定でそのとおりであることを確かめる（この穴を知らずに置くと、テストが1本も走らないまま緑になる）。
- **手順:**
  1. 根の外に空のテストを置く: `printf 'import { expect, it } from "vitest";\nit("x", () => { expect(1).toBe(1); });\n' > packages/core/src/domain/identity/__tests__/tmp.dom.test.ts`
  2. `pnpm exec vitest list --filesOnly | grep tmp.dom.test ; echo "exit=$?"`
  3. `rm packages/core/src/domain/identity/__tests__/tmp.dom.test.ts`
  4. 根の内側（JSX 無しの `.ts`）に同じものを置く: `printf 'import { expect, it } from "vitest";\nit("x", () => { expect(document).toBeDefined(); });\n' > apps/web/app/components/__tests__/tmp.dom.test.ts`
  5. `pnpm exec vitest list --filesOnly | grep tmp.dom.test`
  6. `rm apps/web/app/components/__tests__/tmp.dom.test.ts && git status --porcelain`
- **期待結果:**
  - 手順2: 一致なし（`exit=1`）— unit の exclude で落ち、dom の include にも入らない。
  - 手順5: `[dom] apps/web/app/components/__tests__/tmp.dom.test.ts` の**1行のみ**（`[unit] ` 側には現れない）。`.ts` 拡張子でも dom プロジェクトに配られる＝ AC-2 の `{ts,tsx}` が効いている。
  - 手順6: `git status --porcelain` が空（一時ファイルが残っていない）。
- **確認ポイント:** 手順5 で `[unit] ` 前置の行が出たら、node 環境へ誤配される（`document is not defined` という原因を指さない失敗になる）状態。`vitest.config.unit.ts` の exclude が `.tsx` だけになっていないか確かめる。

### 3. `pnpm test:unit --project dom` が dom プロジェクトだけを走らせること

- **検証手段:** api
- **目的:** AC-8 (g) が Commands 表に載せる公開の使い方が実際に成立することを確かめる（表に書いたのに動かない状態を防ぐ）。
- **手順:**
  1. `pnpm test:unit --project dom`
  2. `pnpm test:unit --project unit`
- **期待結果:** 手順1 の `Test Files` が **4**（新設分だけ）で全数 pass。手順2 の `Test Files` が **63** で全数 pass。両者の合計が `pnpm test:unit`（`--project` 無し）の 67 と一致する。
- **確認ポイント:** 手順1 が `No test files found` で非ゼロ終了する場合、`include` の allow-list かプロジェクト名（`test.name: "dom"`）が食い違っている。

### 4. jsdom 環境でモジュール解決が node 環境と食い違わないこと

- **検証手段:** api
- **目的:** vitest が jsdom を web transform mode として扱うため、`react` / `@tanstack/react-start` / `@tanstack/react-router` / `@repo/core` の解決が node プロジェクトと変わって落ちる可能性がある（plan.md リスク欄）。落ちた場合に原因が基盤側だと切り分けられることを確かめる。
- **手順:**
  1. `pnpm test:unit --project dom apps/web/app/components/document/__tests__/documentNotFound.dom.test.tsx`
  2. 落ちた場合: `git grep -n 'conditions\|deps' -- vitest.config.dom.ts`
- **期待結果:** 手順1 が緑。もし落ちた場合の逃げは `vitest.config.dom.ts` への `resolve.conditions` / `test.server.deps.inline` の明示に限られ、手順2 でその2つ以外（vite プラグイン追加など）が入っていないこと（AC-3 を壊さない）。
- **確認ポイント:** `"use client"` ディレクティブに対する esbuild の警告がテスト出力に出ていないか。出ている場合は `vitest.config.dom.ts` 側で握りつぶす（ビルドは通るのでノイズの問題）。

---

## 既存機能への影響確認

- **production コードの挙動** — 変更しないので影響なし。`git diff --name-only $(git merge-base main HEAD)` の出力が、`package.json` 2件 + `pnpm-lock.yaml` + `vitest.config.{ts,unit.ts,dom.ts}` + `vitest.config.d1.ts`（設定分割で stale になった冒頭コメントの1行修正のみ。production コードではない） + 新設テスト4件 + ハーネス1件 + `docs/test.md` + `docs/frontend_implementation_example.md` + `.thread/100/**`（本 Issue の作業記録そのもので、この確認手順書自身を含む。成果物ではない） + `CLAUDE.md`（Frontend 節への1行のポインタのみ。plan.md の「実装後にユーザーへ提案すること」をユーザーが採用したもので、実装ステップ由来ではない） に**限られている**ことを確認する。`apps/web/app/components/**` の非 `__tests__` ファイル、`apps/web/app/routes/**`、`packages/core/src/**`、`spec/**` が1件も現れないこと。
- **既存の unit テスト（63本）** — 確認項目1 の `diff` が空であること、および確認項目11 の `pnpm test` 全数 pass で確認する。実行対象集合と結果の両方を見る（集合が同じでも環境設定の移設ミスで結果が変わりうる）。
- **integration テスト（d1 / durable-objects）** — 実行を決める設定は無変更（`vitest.config.d1.ts` の差分は冒頭コメント1行だけで、`environment` / `include` / `setupFiles` / `plugins` は不変）。`git status --porcelain vitest.config.integration.ts vitest.config.d1.ts vitest.config.do.ts` が空であること（コミット済みなので空になる。ここは未コミットの取りこぼしを見る検査であって、無変更の証明ではない）、`git diff --name-only $(git merge-base main HEAD) -- vitest.config.integration.ts vitest.config.d1.ts vitest.config.do.ts` が `vitest.config.d1.ts` の1件だけであること、`pnpm test:integration` が全数 pass することで確認する。unit / dom の projects 化は integration 側の projects 構成に触れない。
- **CI** — `.github/workflows/ci.yml` は `pnpm install --frozen-lockfile` → `pnpm typecheck` → `pnpm test:unit` / `pnpm test:integration` を走らせる。ロック更新漏れは確認項目3 手順4、それ以外は確認項目11 でローカルに同じ判定を通す。ci.yml 自体の変更は不要（`pnpm test:unit` が dom プロジェクトも走らせるため、ジョブの追加はいらない）。
- **テスト実行時間** — jsdom の起動分と DOM テスト4ファイルぶん増える。`pnpm test:unit` の `Duration` を分割前後で見比べ、桁が変わるほど伸びていないことを確認する（閾値でのアサーションはしない — `docs/test.md`「No suite asserts on elapsed time」）。
- **`docs/test.md` の他の節** — Property-based policy / Fake policy の既存4フェイクの記述 / Real DB test policy の OCC・sentinel の記述は本 Issue の対象外。確認項目10 手順1 の差分にそれらが現れないことを確認する。
