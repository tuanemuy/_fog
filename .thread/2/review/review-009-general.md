# General Review（スコープラウンド・Phase 4 戻り / ラウンド9）

**対象:** `apps/web/app/presentation/errorDisplay.ts` / `apps/web/app/presentation/__tests__/errorDisplay.test.ts`

差分の取得: `git diff --no-renames HEAD~1 HEAD -- apps/web/app/presentation/errorDisplay.ts apps/web/app/presentation/__tests__/errorDisplay.test.ts`（1回のみ）

## Blockers

なし

## Warnings

なし

## 修正の検証結果

### 1. `asSerializedError` の判定の安全性 — 正しい

判定は `kind` の存在だけに依存していない。`errorResponse.ts:245-272` は `kind` が
`SERIALIZED_ERROR_KINDS`（8種の allow-list）のメンバーであること、`code` が `string | null`、
`message` が `string`、`retryable` が `boolean | undefined` であることを全部検査し、
さらに `validation` では `fieldErrors` を `rebuildFieldErrors` で再構築する。返すのは入力の参照
ではなく **既知キーだけから組み直した新しいオブジェクト**なので、余計なキーが表示層へ乗って
こない。

掴んではいけないものを掴まないことも確認した。

- `Error` — `kind` を持たないので `null`。
- `CodedError`（およびその全サブクラス） — 判別子は `serializedKind` であって `kind` ではない
  （`packages/core/src/lib/error.ts:61`、`domain/error.ts:15`、`application/errors.ts:114` ほか）。
  よって `asSerializedError` は `null` を返し、従来どおり `extractSerializedError` →
  `serializeError` → `toSerialized()` の経路に落ちる。
- `AppServerError` — 自身は `kind` を持たず `serialized` を持つ（`errorResponse.ts:154-166`）。
  `null` になり、`extractSerializedError` の remnant 段が従来どおり拾う。

`toDisplayError` の順序（`asSerializedError` を先に見る）が既存の挙動を変えるのは、
「トップレベルに正当な `kind` を持ち **かつ** `serialized` remnant も持つ値」がある場合だけだが、
そのような値をこのリポジトリは throw しない。TanStack の `notFound()` / `redirect()` も
`isNotFound` / `isRedirect` であって `kind` ではない。

**外部入力由来の値がこの経路に入る余地について。** `displayError` / `sanitizeRouteError` は
表示専用で、戻り値は文言 1 本だけである。ここが決めるものに status も redaction もサーバーログも
含まれない（それらは `errorResponseMiddleware` / `redactForClient` / `httpStatusFor` 側にある）。
仮に偽造ペイロードがここへ届いても、影響は「その利用者自身の画面に出る文言」に閉じる。
なお `renderErrorMessage`（`errorDisplay.ts:82-106`）は `system` / `unknown` の `message` を
一切描画せず固定文言に潰すので、未 redaction の値がこの関数に入っても内部情報は出ない。
`business` / `validation` は `message` にフォールバックするが、これは `redactForClient` が
意図的に素通しする種別であり、本修正で新たに広がった露出ではない。

### 2. `extractSerializedError` の invariant — 正しい（広げていない）

`errorResponse.ts:325-349` の JSDoc が置いている invariant は「**thrown value の形が外部入力に
由来しない**」で、その理由は remnant 段が読む `kind` が HTTP status・redaction の実行有無・
`system` / `unknown` のサーバーログを決めるからである。本修正は `extractSerializedError` にも
`asSerializedError` にも手を入れておらず、`toClientError` / `errorResponseMiddleware` の経路も
触っていない。追加されたのは **表示層の入口で先に一段構造検査を挟む**ことだけで、
status / redaction / ログの確定点は transport 境界のまま動いていない。

`asSerializedError` は元々 `appServerErrorAdapter` の inbound leg でも公開利用されており
（JSDoc に「これは transport 境界であって 3 点目の検証点ではない」と明記）、本修正の使い方も
同じ性格（既に境界を通過した値の構造検査）なので、CLAUDE.md「Input validation」の 2 点原則にも
反しない。

### 3. `sanitizeRouteError` にも通した判断 — 妥当（既存責務を壊していない）

理由づけは成立する。片方だけ冪等にすると、ルートのエラー境界が抽出済みペイロードを受け取った
瞬間に同型のバグ（全 `kind` が `unknown` へ潰れる）が戻る。`toDisplayError` を「表示層の入口」
として 1 か所に置き、両方の入口を通す形が最小の一貫解である。

既存責務の後退もない。

- `console.error` の分岐（DEV は error 本体、prod は文字列のみ）は差分の外で無変更
  （`errorDisplay.ts:132-136`）。
- redaction は元々 `sanitizeRouteError` の責務ではない（`redactForClient` は transport 境界）。
  上の 1 で書いたとおり `renderErrorMessage` が `system` / `unknown` の `message` を描画しない
  ため、未 redaction 値が来ても文言経由の漏れは起きない。
- 変わるのは「トップレベルが正当な `SerializedError` ペイロードだった場合に種別文言が出る」点
  だけで、これは修正の目的そのものである。

### 4. 追加された3件のテストの実効性 — 正しい（実効的）

- `it.each` の 2 件は `extractSerializedError(new AppServerError(...))` の**戻り値**（= UI が
  state に保持するのと同じ形）を `displayError` に渡しており、観測された不具合の再現形そのもの。
- 「ドメイン規則から画面文言まで」の 1 件は、`MemoBody.create("あ".repeat(10_001))` の実物の
  throw（`packages/core/src/domain/memo/valueObject.ts:47-50`、`BODY_MAX_LENGTH = 10_000` /
  `MemoErrorCode.BodyTooLong`）を catch し、`serializeError` → `redactForClient` →
  `AppServerError` → `extractSerializedError` → `displayError` を実物で通している。モック・
  ハードコードしたペイロードは経路に入っていない。`MemoBody.create` が throw しなくなれば
  `thrown` が `undefined` になり `unknown` へ落ちて赤になるので、偽陽性の逃げ道もない。
- **修正を戻すと赤になることを実測で確認した。** `errorDisplay.ts` の 2 か所を
  `renderErrorMessage(extractSerializedError(error))` に戻して同ファイルを実行すると
  `3 failed | 21 passed`、元に戻すと `24 passed`（作業ツリーは元へ復元済み・`git status` clean）。

## その他の確認

- **`instanceof` によるエラー判定** — 差分内に無し。`asSerializedError` / `extractSerializedError`
  はいずれも構造的ガードで、`lint/no-instanceof-error.grit` に抵触しない。
- **新しいエラークラス** — 追加なし。`lint/banList.test.ts` の更新は不要。
- **経緯・弁明のコメント** — 残っていない。`toDisplayError` の JSDoc とテストのコメントはいずれも
  「なぜこの形か（保持済みペイロードは throw ではない／各半分は別所で固定されている）」を書いた
  WHY コメントで、レビュー指摘への応答や修正履歴の記述は含まれない。
- **AC-7** — `npx biome check`（対象2ファイル）クリーン、`pnpm --filter @repo/web typecheck`
  クリーン、対象テストファイル 24 件 green。

## カバレッジ

- 確認: `apps/web/app/presentation/errorDisplay.ts`,
  `apps/web/app/presentation/__tests__/errorDisplay.test.ts`
- 参照（判断材料・差分外）: `apps/web/app/presentation/errorResponse.ts`,
  `packages/core/src/lib/error.ts`, `packages/core/src/domain/error.ts`,
  `packages/core/src/application/errors.ts`,
  `packages/core/src/domain/memo/valueObject.ts`,
  `apps/web/app/components/timeline/TimelineBoard/index.tsx`,
  `apps/web/app/components/settings/LogoutButton/index.tsx`,
  `apps/web/app/routes/__root.tsx`, `apps/web/app/routes/_app.tsx`
- スキップ: `.thread/2/manual-test/`, `.thread/2/testing.md` — コードではなく観測記録・期待値の
  訂正であり、本ラウンドのレビュー対象外
