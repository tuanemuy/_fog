# 実装手順 — Issue #101

## 設計

### ドメインモデルへの影響

`DocumentBody` の不変条件を **「空文字を許容、400,000 コードポイント以内」** に変える。変わるのは境界値だけで、**不変条件の本数も、検証の位置も、エラーコードも変えない** — オーナーが3択から「コードポイント上限を下げる」を選んだのは、まさに「上限の定義が1つのままで済む」ためである。

新しい値の根拠（詳細な積み上げは `.thread/101/research.md`、恒久的な記録は `spec/database/index.md#documents`）:

```
予算            2,000,000 バイト（「2 MB」の decimal / binary が確定しないため小さい側）
本文以外の最大   約 2,149 バイト（documents 約 979 / document_revisions 約 2,149 のうち大きい側）
逆算            (2,000,000 − 2,149) ÷ 4 = 499,462 コードポイント
採用値          400,000 コードポイント（キリのよい値。天井の約 80%）
最悪バイト数     400,000 × 4 + 2,149 = 1,602,149 = 予算の 80.1%
```

同じ本文が入る行は `documents` / `document_revisions` / `search_entries` の 3 つで、**拘束するのは本文以外が最も重い `document_revisions`**（`title` 800 + `change_reason` 800 + `actor_client_name` 400 + ID 群）。上限は 3 行すべてに同じ形で効くが、`search_entries` は NFKC 正規化後の値を持つため保証の外に置く（下記「既存ドキュメントへの影響」）。

**この上限は書き込みだけでなく読み取りにも効く。** `Document.reconstruct`（`packages/core/src/domain/knowledge/entity.ts:418`）が `DocumentBody.create(input.body)` を通すので、上限を下げると新上限を超える既存行は `SELECT` した時点で落ちる。既存行の扱いは ADR-006 が判断を持ち、実装側では VO の JSDoc に限界を1文置く（ステップ 11）。

`MemoBody` は **10,000 のまま変えない**。下げる理由がなく、余裕があることは確認済み（ADR-004）。定義の一貫性は `spec/database/index.md#documents` の予算への参照1文で取る（バイト計算は再掲しない — 逆算表の置き場は1箇所という ADR-005 の分担）。

**上限の「定義」は1箇所にし、他の数字は独立のまま残してテストでピン留めする。** 現状は `valueObject.ts` の private 定数・`schema.ts` の DoS 天井・`schema.test.ts` のリテラル・`errorDisplay.ts` の文言の4つが手作業でしか同期しておらず、**ドメイン定数だけを動かして red になるテストは1つも無い**。定義を `DOCUMENT_BODY_MAX_CODE_POINTS` という named export に1本化し、`schema.ts` と `errorDisplay.ts` はリテラルのまま残して、両者の乖離をテスト側のピンが落とす形にする（ADR-007。導出にすると比較の両辺が同じ定数から来て恒真になり、DoS 天井もドメイン上限の従属変数になる）。

### ユースケース / アプリケーションロジック

**変更なし。** `createDocument` / `editDocument`（未実装）はいずれも `DocumentBody.create` を通すだけで、上限値を知らない。`spec/usecases/knowledge.md` が上限値を引用している 2 箇所は、引用先が動いたことによる追随であって、ロジックの変更ではない。

### アダプター / 永続化 / 外部連携

**スキーマ変更・マイグレーションは無い。** DDL に長さ CHECK は無く（長さの検証は VO の持ち分）、本文は bind parameter で渡っているので「100 KB/文」の制限にも当たらない。

**ただし「既存行に影響が無い」わけではない。** 行を返す経路は `toDocument`（`documentRepository.ts:138`）→ `Document.reconstruct` → `DocumentBody.create` を通り、`readActiveByTopics`（:195）/ `findById` → `toActiveDocument`（:441 / :157）/ `findByIdIncludingTrashed`（:454）/ `listByIdsIncludingTrashed`（:477）が全部そこを通る。新上限を超える行があると、読みが `BusinessRuleError` → `RehydrationError` → `mapDbError`（:74）→ `SystemError(DataIntegrityError)` になり、**詳細も一覧も、`docs_updated_idx` が支えるエクスポートの全件読みも落ちる**。

**射程は読みだけではない。** `hardDeleteTrashItem` / `emptyTrash` / `purge-trash` ジョブは消去の直前に `findByIdIncludingTrashed` で OCC トークン付きの対象を取り直すので（`spec/usecases/trash.md` L255 / L295 / L342）、上限超過の行は**捨てることもできない**。**ただしこれは `spec/usecases/trash.md` が定める経路であって、これら3つのユースケースは `packages/core/src/application/` に未実装である**（`findByIdIncludingTrashed` は実在し `toDocument` を通るので、主張そのものは spec 上の経路として成立する）。`spec/database/index.md`「物理境界」が挙げる2つの復旧導線が両方塞がる。データ移行は行わず、「そのような行は存在しない」という前提を置いて閉じる — 前提・根拠・根拠の強度の限界・前提が破れたときに壊れるもの・検知手段・直し方は **ADR-006** が持つ。

`documentRepository.ts` の JSDoc が「reads and re-validates **up to a megabyte per row**」と書いている箇所は、新上限の最悪バイト数（約 1.6 MB）を名指しする形に直す（ステップ 14）。この JSDoc は再検証が起きることを述べている唯一のコード内記述でもあるので、**削除経路も同じ条件であること**を1句足す。

### UI / プレゼンテーション

- `errorDisplay.ts` の `DocumentBodyTooLong` の文言を新しい値に合わせる。**文言はリテラルのまま**にし（同じ関数に並ぶ他の上限文言と流儀を割らない）、ドメイン定数との乖離は `errorDisplay.test.ts` が期待文言を定数から組むことで落とす（ADR-007）
- transport 境界の DoS 上限 `DOCUMENT_BODY_MAX_LENGTH` は 1,600,000 にする。この境界は「業務上の上限を再掲しない」設計（`schema.ts` の JSDoc）を守るためにドメイン上限より必ず大きく、かつ UTF-16 code unit で数えるので非 BMP 文字 1 個 = 2 単位ぶんの余裕が要る。**不変条件は「ドメイン上限の 2 倍を上回る」であり、4 倍はそこに積んだ現在の余裕にすぎない** — JSDoc をこの区別が読める形に直し、テストは両方（完全一致のピンと不等式）を固定する。**値はリテラルのまま**にする（導出にすると DoS 予算がドメイン上限の従属変数になり、ピンも恒真になる。ADR-007）
- **同じ定数を `DocumentEditorBoard/index.tsx:377` が `<textarea maxLength>` に渡している。** 天井が下がるとユーザーに見える入力上限も下がるが、最悪ケース（400,001 コードポイントの非 BMP 文字 = 800,002 UTF-16 単位）でも 1,600,000 の半分に収まるので、ドメイン超過が `BusinessRuleError` として現れる経路は保たれる。**変更は不要で、確認だけを影響範囲に載せる**（ステップ 15 / AC-8）
- **文字数カウンタは追加しない。** 現行の編集画面にカウンタは無く、上限値が動くだけでは必要にならない（スコープ外）

### 既存ドキュメントへの影響

- `spec/database/index.md`「物理境界」 — **「2 MB」を 2,000,000 バイトと読む**という単位解釈の置き場所。同じ「2 MB/行」は `outbox_events.payload`（L546 / L589）と `jobs.payload` も参照しているので、テーブル横断の解釈としてファイル共通の節に置く（ADR-001 / ADR-005）。**同じ節の復旧導線の保証文（L22）には限界1句を添える** — ADR-006 が「両方塞がる」と名指ししている保証はここにあり、限界は保証と同じ場所に並べる（ステップ 3-2 / AC-5）
- `spec/adr/007-…`（新規）+ `spec/index.md` の ADR 一覧 — **「再水和は保存済みの行を再検証するので、不変条件を締める変更は破壊的である」という Issue をまたぐ決定の恒久の置き場所**。`spec/` と JSDoc はここを指し、`.thread/101/adr.md` は指さない（ステップ 19 / ADR-010）
- `spec/database/index.md#documents` — **算出根拠の置き場所**。本文以外の積み上げ・逆算・採用値・保証の限界（`search_entries` は外）と、ADR-006 の前提1文をここに書く
- `spec/database/index.md#search_entries` — `body` 列の制約欄に、**この列が上限の保証の外である旨への参照1句**（ADR-003）。逆算も倍率も再掲しない。この節は自ら「この表の物理形を決めるのは本ファイルである」と宣言しており、保証されない側の物理形の正本から限界へ辿る導線がここにしか置けない
- `spec/domains/knowledge.md#DocumentBody` — 上限値。導出は書かず、`spec/database/index.md#documents` を根拠として指す（domains は「ビジネスルール」、database は「物理形」という分担）
- `spec/domains/memo.md#MemoBody` — 値は変えず、**参照1文だけ**（バイト計算は再掲しない）
- `spec/usecases/knowledge.md` / `spec/testcases/knowledge/*.md` / `spec/inventory/*.md` — 数字の追随
- `spec/manual-tests/document.md` — TC-39 の手順と事前準備のテストデータ生成コマンド。**直さないと Phase 4 の動作検証が正しい実装を FAIL にする**

## 実装ステップ

### 1. 残余を先に起票して Issue 番号を確定させる

- **対象ファイル:** なし（`gh issue create` × 2）
- **変更内容:** 以降のステップが限界の1文に埋める番号を先に作る。**2本に分ける**（ADR-008）
  1. 「検索 projection の行が NFKC 正規化による膨張で 2 MB を超えうる」 — 本文に書くこと: (a) `normalizeForIndex` の NFKC で 1 コードポイントが最大 18 コードポイント（バイトで約 11 倍）に展開すること、(b) したがってコードポイント上限では原理的に押さえられず、#101 の 400,000 は `documents` / `document_revisions` にしか効かないこと、(c) 予備が吸収できるのは他の予備用途を使っていない場合で約 1.24 倍までであること、(d) 塞ぐなら projection 側で正規化後の本文を切り詰めるのが筋（索引本文の長さはアダプターの裁量）であること
  2. 「`search_entries.source_ids` に MCP 経路の上限がない」 — 人間 UI は `SOURCE_MEMO_IDS_MAX = 100` で切っているが transport 境界のガードが人間 UI にしかない、という別系統の設計漏れとして起票する
- **理由:** 番号を消費する側（ステップ 4 / 11）が番号を作る側より後になるよう並べ替えた。CLAUDE.md「閉じない gap は docs ではなく issue tracker」。射程が二重の Issue はどちらか片方を塞いだ時点で閉じられなくなるので分ける

### 2. 統合テストの実行可能性と逆算の前提を先に測る（spike）

- **対象ファイル:** `packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts`（使い捨てのケースを一時的に足す。**全部破棄前提**）
- **変更内容:** 現行の上限（1,000,000）のまま、次の3つを測る（ADR-009）
  1. `"𠮷".repeat(400_000)`（JS 文字列 800,000 code unit / UTF-8 1.6 MB）を `createDocument` に通し、**(a) 通ること、(b) 実行時間とメモリが CI で許容範囲に収まること**。`search_entries` と `search_fts`（`tokenize='trigram'`）が非 BMP 文字でどう振る舞うかは spec 側も「裏付けは実測」としか書いていないので（`spec/database/index.md:835`）、ここで実測する
  2. **予算超の行が拒否されるか** — 同じ経路で 2.2 MB 相当の本文（`"𠮷".repeat(550_000)`）を1本書き、プラットフォームが拒否するか通すかを見る
  3. 2 が拒否なら**閾値が 2,000,000 側か 2,097,152 側か**を二分で詰める（数回の試行で決まる）
- **判断（この順に評価する）:**
  - **(0) 発動するのは「測定 1 の行（`"𠮷".repeat(400_000)`）が入らなかった」ときだけである。** **測定 2 の拒否はこの分岐の起動条件ではない** — 測定 2 は「予算超の行が拒否されるか」を見にいく測定であり、拒否は逆算を裏づける**正の結果**で、採用値 400,000 は動かさない（下の「2 / 3 の結果」）
  - **(0-1) 測定 1 が拒否されたら、まず原因を切り分ける。** 失敗した文が `documents` / `document_revisions` / `search_entries` のどの INSERT かと、プラットフォームが返したエラーメッセージを記録する。行き先は原因ごとに違う
    - **(a) `documents` / `document_revisions` の行サイズ超過** — ADR-001 の単位解釈・ADR-002 の逆算の前提が外れた合図。**値の再決定が正しい行き先**である。spec のステップ 3-10 が数字を書き込む前に ADR-002 を改訂し、新しい採用値を確定させてから先へ進む（**「値は動かさない」という前提を解除するのはこの場合だけ**）
    - **(b) `search_entries` の行が先に落ちた** — ADR-003 が射程外に置いた側であり、コードポイント上限をいくら下げても NFKC 膨張は塞がらない。値の再決定ではなく**ステップ 1-1 の Issue の射程**の問題なので、その扱い（本 Issue の前提が崩れるかどうか）を先に決める
    - **(c) 行サイズとは別の制限に当たった**（100 KB/文・bind 値の長さなど。「本文は bind parameter なので 100 KB/文 には当たらない」はこの spike で初めて検証される仮説である）— **本 Issue の逆算の枠組みそのものが違う**ので、計画を止めてオーナーに戻す。妥当な値が桁で変わる（25,000 コードポイント相当）ため、ADR-002 の「予備 20%」の議論では受け止められない
  - (0) に該当せず 1 が重すぎるだけの場合に限り、(i) 別の 4 バイト文字に替える、(ii) projection を挟まない経路で行サイズだけを固定する、(iii) ケースを integration から外して行サイズの assertion に絞る、を順に検討する。**いずれを採ったかと、それによって AC-2 が保証しなくなるもの**をステップ 13 のコメントに残す
  - 2 / 3 の結果は文字で残す（**AC-16**）。残す先は2つで、**どちらの結果でも (a) は必ず書く** — (a) `.thread/101/adr.md` の ADR-001 に「強制するか」と（するなら）閾値を追記する、(b) **強制すると分かった場合**は `spec/database/index.md`「物理境界」の単位解釈の1文（ステップ 3）を実測値に差し替える／**強制しないと分かった場合**は同じ1文に「実測では強制されないため安全側の解釈を採る」旨を添える。**強制しないと分かれば** plan.md の「テストは二次的な網」が実測で裏づけられ、AC-2 の意味が「ドメインが受理し書き込み経路が完走する」ことに確定する。いずれの場合も**採用値 400,000 は動かさない**（2,097,152 側だったとしても増えるのは余裕だけである）。`.thread/` は凍結時に消える足場なので、恒久に残すべき実測値は (b) の spec 側が持つ（ADR-010）
- **理由:** 1.6 MB 本文 × 3 行 + FTS5 は現行テスト（`"a".repeat(1_000_000)` = トークン `aaa` 1種）より重い。後半のステップを積んでから空振りすると全部が人質になる。同時に、この spike は逆算の前提に対する**この計画で唯一の実測点**でもあるので、既に 1.6 MB を書いているついでに 2 / 3 を測る（追加コストは1〜数ケース、破棄前提なので後始末も要らない）

### 3. `spec/database/index.md` の「物理境界」に 2 MB の単位解釈を置く

- **対象ファイル:** `spec/database/index.md`
- **変更内容:**
  1. 「物理境界」の節（10 GB 上限を述べている箇所の並び）に、**本ファイルを通じて「2 MB/行」「100 KB/文」は decimal（2,000,000 / 100,000 バイト）として読む**旨と、その理由（Cloudflare の公開ドキュメントも `CLAUDE.md` も単位を明示していないため安全側に倒す）を書く。`outbox_events.payload` の L546 / L589 が言う「2 MB/行」も同じ解釈である、と1句添える。**ステップ 2 の測定 2 / 3 の結果をこの1文に反映する**（強制すると分かったなら「確定できないので安全側」を実測値に差し替え、強制しないと分かったならその旨を添える。AC-16-(b)）
  2. **同じ節の末尾にある復旧導線の保証文**（L22 の「逼迫時は書き込みだけが失敗し読みと削除は通るので、導線は『ゴミ箱を空にする / エクスポートして削除する』が生きる」）に、**限界1句**を添える — 「ただしこれは保存済みの行が現行の不変条件を満たすことを前提にする。VO の上限を下げた後に残った超過行は読みでも削除でも `SystemError(DataIntegrityError)` になり、この2つの導線が両方塞がる（`### documents`「本文上限のバイト予算」）」。**逆算も前提の全文もここには再掲しない**（ADR-005 の分担）
- **理由:** 1 は、単位の読み方がテーブル横断の解釈なので `### documents` の中に閉じ込めないため（ADR-001 / ADR-005）。同一ファイル内で解釈が割れるのを防ぐ。2 は、ADR-006 が「両方塞がる」と名指ししている保証の文がまさにここにあり、限界が2ノード離れた別の節にしかない状態は CLAUDE.md「保証には限界を**それ自身の1文で**併記」に反するため。この計画が `search_entries` に対して自ら採った作法（ステップ 4-4: 保証されない側の正本に参照1句）とも揃う（AC-5 の4箇所目）

### 4. `spec/database/index.md` に算出根拠・限界・前提を書く

- **対象ファイル:** `spec/database/index.md`
- **変更内容:**
  1. `documents` の `body` 列の制約を「NOT NULL。空文字可・**400,000 文字以下**は VO で検証」に変える
  2. `document_revisions` の `body` 列に「当時の本文の全文スナップショット。**`documents.body` と同じ 400,000 文字上限が効く**」を足す
  3. `### documents` の末尾に「本文上限のバイト予算」という小節を新設し、次を書く — (a) 本文以外の最大バイト数の内訳表（`documents` 約 979 / `document_revisions` 約 2,149。予算の値そのものはステップ 3 の共通解釈を指す）、(b) 逆算 `(2,000,000 − 2,149) ÷ 4 = 499,462` と採用値 400,000、(c) 残す約 20% の予備が何のためかと、**それらが同じ予備を食い合う**こと（ADR-002）、(d) **限界を独立した1文で** — 「この上限が保証するのは `documents` と `document_revisions` の行である。`search_entries.body` は NFKC 正規化後の値なので、1 コードポイントが最大 18 コードポイントへ展開する入力ではこの逆算が成り立たない。**この行を押さえる手当ては検索 projection 側の切り詰めであり、別途決定する**」、(e) **前提を独立した1文で** — 「この値を**下げる**変更は保存済みの行に対して破壊的である（読み取りも削除も `DocumentBody.create` を通る）。400,000 への引き下げは『それを超える行を持つ Durable Object が存在しない』という前提の上に立っており、**破れたときの直し方は `spec/adr/007` が持つ**」
  4. `### search_entries` の `body` 列の制約欄（または節末）に、**限界への参照1句**を足す — 「この列は NFKC 正規化後の値を持つため、`### documents` の『本文上限のバイト予算』が与える行サイズの保証の外である」。逆算も倍率もここには書かない（ADR-003 / ADR-005）
- **spec 側は脱番号化して書く（ADR-011）:** `spec/index.md` は「`spec/` は Issue 番号を持たない — 追跡の座標は Issue トラッカーと `docs/` が持ち、`spec/` はあるべき姿だけを現在形で述べる。委任先は『運用設計が定める』のように脱番号化した形で書く」と宣言しており、実際に spec 配下に Issue 番号は1件も無い（確認済み。`#1` 等のヒットはリビジョン番号）。したがって (d) と 4 に**ステップ 1-1 の Issue 番号は埋めない**。番号を持つのは `DocumentBody` の JSDoc（ステップ 11-3(b)）だけである
- **理由:** オーナーコメントの「根拠を spec に併記する」。CLAUDE.md の「保証には限界をそれ自身の1文で述べる」を (d) が満たす。(e) は ADR-006 の判断が `.thread/` にしか無いと、次に上限を動かす人（最初に読むのはこの節である）へ届かないため（AC-12）。参照先を `.thread/101/adr.md` ではなく `spec/adr/007`（ステップ 19）にするのは、`.thread/` が凍結時に消える足場であり、恒久ドキュメントの参照先にできないため（ADR-010 / AC-17）。4 は、限界文が「保証する側」の節にしか無いと、保証されない側の物理形の正本から辿れないため（AC-5）

### 19. 再水和の破壊性を `spec/adr/` に恒久 ADR として立てる

> **実行順はここ（ステップ 4 の前）。番号は追記順で 19 とし、既存の番号は振り直さない。** ステップ 4-3(e) と ステップ 11-3(d) がこの ADR を参照先として指すので、先に存在している必要がある。

- **対象ファイル:** `spec/adr/007-rehydration-revalidates-stored-rows.md`（新規）/ `spec/index.md`（ADR 一覧に1行）
- **変更内容:**
  1. 既存の `spec/adr/*.md` と同じ体裁（`# ADR-007 …` / ステータス / コンテキスト / 決定 / 検討した代替案 / 影響）で1本書く。番号は `spec/index.md` の一覧が持つ最大値の次（現行は 001-004 / 006 なので **007**）
  2. 中身は **Issue に依存しない恒久の性質**に限る — (a) `Document.reconstruct` をはじめとする再水和は保存済みの行を全 VO に通し直す、(b) したがって**不変条件を締める変更は保存済みの行に対して破壊的で、読み取りだけでなく削除導線も落ちる**（削除は消去直前に対象を取り直すため）、(c) 締める変更を入れる側は「超過する行が存在しない」ことを確認するか、再水和の再検証を緩める、(d) 前提が破れたことの signal は当該 VO の不変条件違反に起因する `SystemError(DataIntegrityError)`、(e) 検討した代替案として「移行ジョブで切り詰める」は容量逼迫時に走らない（復旧経路は書き込みなしで動く必要がある）ので不採用
  3. **`spec/index.md` の「ADR」表に1行足す**（一覧に載らない ADR は `spec/` の索引から辿れない）
  4. **書かないもの:** Issue 番号（`spec/index.md` の規則。ADR-011）、`#101` 時点の未配備という点在的な前提とその根拠（配備状況は時間で変わる事実なので、恒久 ADR ではなく `.thread/101/adr.md` の ADR-006 が持つ）、逆算表・採用値（`spec/database/index.md` の分担。ADR-005）
- **理由:** ADR-006 の中身のうち「不変条件を締めることは保存済みの行に対して破壊的である／正しい直し方は再水和の再検証を緩めることである」は **Issue をまたぐ決定**で、次にどの VO を締める人にも同じ形で効く。`.thread/101/adr.md` は Issue が閉じれば凍結・消滅する足場であり、`spec/` からも JSDoc からも正本として指せない（`spec/` からの `.thread` 参照は前例ゼロ、`spec/adr/` という恒久の置き場が既にある）。ADR-010 / AC-17

### 5. `DocumentBody` の不変条件を spec で 400,000 にする

- **対象ファイル:** `spec/domains/knowledge.md`
- **変更内容:** `### DocumentBody` のバリデーション行を「空文字を許容（書きかけのドキュメントは正当な状態）、**400,000 文字以内**」に変える。続けて1行、「この値は DO SQLite の 1 行 2 MB から逆算した上限であり、**算出根拠は `spec/database/index.md#documents` が正本**」という参照を足す
- **理由:** 上限値はビジネスルールなので domains 側が正本。ただし導出は物理形の話なので database 側に置き、二重説明を作らない

### 6. `MemoBody` に確認済みの参照1文を足す

- **対象ファイル:** `spec/domains/memo.md`
- **変更内容:** `### MemoBody` の上限長の項に、値は変えないまま「DO SQLite の 1 行 2 MB に対して余裕があることは `spec/database/index.md#documents` の予算で確認済み」という**参照1文だけ**を足す。バイト計算（`10,000 × 4 = 40,000`）は書かない
- **理由:** Issue の「`MemoBody` にも同じ検討が要るか確認する」への答えを定義の側に残す。ただし `spec/domains/` から `spec/database/index.md` を指す既存の例（`trash.md:249` / `search.md:228`）はいずれも参照であって導出の再掲ではなく、逆算表の置き場を1箇所に保つ ADR-005 の効能を壊さない

### 7. `spec/usecases/knowledge.md` の引用を追随させる

- **対象ファイル:** `spec/usecases/knowledge.md`
- **変更内容:** `createDocument` の入力表（L297 の `body` の欄）と `listDocumentRevisions` の説明文（L593「`DocumentBody` は最大 1,000,000 文字であり…」）の数字を 400,000 にする
- **理由:** 後者は「一覧に全文を含めない」理由づけなので、数字が動いても論旨は変わらない（400,000 × リビジョン数でも非現実的）

### 8. testcases の境界値を更新する

- **対象ファイル:** `spec/testcases/knowledge/createDocument.md` / `editDocument.md` / `editDocumentByAi.md`
- **変更内容:** TC-createDocument-008（1,000,000 → 400,000）/ 009（1,000,001 → 400,001）、TC-editDocument-012、TC-editDocumentByAi-017 / 018 の数字を差し替える
- **理由:** Issue が更新対象に挙げている。`editDocument` / `editDocumentByAi` は未実装ユースケースなので spec の更新だけで閉じる

### 9. `spec/inventory/` の台帳を更新する

- **対象ファイル:** `spec/inventory/domain.md`（L97）/ `spec/inventory/test.md`（**L276 / L277 / L331**）
- **変更内容:** DOM-knowledge-008 の判定基準、**TC-createDocument-008（L276「本文 1,000,000 文字境界」）**・TC-createDocument-009（L277）・TC-editDocument-012（L331）の行の数字を差し替える
- **理由:** 台帳は実装完了判定に使われるので、古い数字が残ると次のスライスが誤った基準で PASS 判定する。L276 は AC-6 が名指ししている TC-008 の台帳側の対であり、ステップ 18 の grep が最後に拾うとしても、列挙側で落としておく理由がない（`spec/inventory/test.md` の TC-editDocumentByAi-017 / 018 の行は数字を持たないので追加不要であることは確認済み）

### 10. 手動テスト手順を更新する

- **対象ファイル:** `spec/manual-tests/document.md`
- **変更内容:** 「テストデータ」の生成コマンド（L34）を 400,000 / 400,001 文字に、TC-39 の見出し・目的・前提・手順（L520-530）の数字をすべて 400,000 / 400,001 にする
- **理由:** stale な手順書は動作検証フェーズで正しい実装を FAIL 判定にする

### 11. `DocumentBody` の実装を 400,000 にし、上限の定義を1箇所に置く

- **対象ファイル:** `packages/core/src/domain/knowledge/valueObject.ts`
- **変更内容:**
  1. `DOCUMENT_BODY_MAX_LENGTH` を **`DOCUMENT_BODY_MAX_CODE_POINTS` に改名**し、値を `400_000` にする。改名は (a) `apps/web` 側の `DOCUMENT_BODY_MAX_LENGTH`（transport の DoS 天井）と同名衝突しなくなるので取り込み側の別名付けが要らなくなり、同じ値が2つの名前で呼ばれる状態が消えること、(b)「UTF-16 code unit ではなくコードポイントで数える」という本 Issue の要点が定義の場所で読めること、による（ADR-007）。`create` が投げるメッセージ（`` `Document body exceeds maximum length (${...})` ``）はテンプレート由来なので自動的に `(400000)` になる
  2. 同定数を **named export** にする（ADR-007）。export する理由 —「テストがピン留めするための値であり、`.max()` に流用して業務上の上限を transport 側に再掲するためのものではない。業務上の検証は `DocumentBody.create` の持ち分である」— を JSDoc に1文添える。**プロダクションコードでこの定数を import するものは無く、import するのは `schema.test.ts` / `errorDisplay.test.ts` の2本だけ**である
  3. `DocumentBody` の JSDoc の「Limit:」段落を書き替える。PR #99 が置いた「コードポイント上限が行サイズ上限を保証しない」「around **700,000** code points of three-byte text」「**Issue #101** tracks restating the maximum in bytes」を削り、代わりに次の4点を書く — **(a)** この値が 2 MB 行制限からの逆算であること（根拠は `spec/database/index.md#documents`）、**(b)** 残る限界として `search_entries` は NFKC 正規化後の本文を持つのでこの逆算の外にあること（ステップ 1-1 の Issue 番号つき）、**(c)** この上限は書き込みだけでなく**読み取りと削除**にも効き（`Document.reconstruct` が本文を作り直し、ゴミ箱からのハードデリートも同じ経路を通る）、値を下げることは保存済みの行に対して破壊的であること、**(d)** その**検知手段** — 本文長に起因する `SystemError(DataIntegrityError)` が読み取りまたは削除の経路から出たら、それは「新上限を超える行は存在しない」という前提が破れた合図であり、必要なのは値の再調整ではなく再水和での再検証の緩和であること（**指す先は `spec/adr/007`**。`.thread/101/adr.md` は指さない — 凍結時に消える足場である。ADR-010）
- **理由:** 不変条件の実装。JSDoc は「あるべきルール」ではなく「今の保証とその限界」を述べる場所であり、defer が解けたので中身が入れ替わる。(c)(d) は ADR-006 の前提が破れたときに何が起きるか・どう気づくかをコード側に残す2文で、この前提には test も type も掛けられない以上、これが唯一の手当てになる（AC-12）

### 12. ドメインの単体テストを更新する

- **対象ファイル:** `packages/core/src/domain/knowledge/__tests__/valueObject.test.ts`（L209-213）/ `packages/core/src/domain/knowledge/__tests__/entity.test.ts`（L275）
- **変更内容:**
  1. `DocumentBody` の境界テストを 400,000 受理 / 400,001 拒否に。テスト名も合わせる。現行どおり 3 バイト文字（`あ`）で書く
  2. `entity.test.ts:275` の `["an over-long body", { body: "あ".repeat(1_000_001) }]` を `400_001` にする。**このテストは上限を下げても throw し続けるので green のまま古い数字が残る**（毎回 100 万文字を確保するコストも残る）
- **理由:** コードポイントで数えていること（UTF-16 code unit ではない）を示し続ける。2 はどのステップからも漏れていた取りこぼし

### 13. 統合テストで「最悪バイトの本文が実際に保存できる」ことを固定する

- **対象ファイル:** `packages/core/src/application/knowledge/__tests__/createDocument.integration.test.ts`
- **変更内容:**
  1. TC-008 のケースを、`"a".repeat(1_000_000)`（1 バイト文字）から **`"𠮷".repeat(400_000)`（U+20BB7、UTF-8 で 4 バイト）** に置き換える。JS の文字列長は 800,000（サロゲートペア）なので、長さの assertion はコードポイント数で確認する。**ステップ 2 で代替 (i)/(ii)/(iii) を採った場合はそちらの形にし、採った代替と「それによって AC-2 が保証しなくなるもの」をコメントに明記する**（(ii) なら `search_entries` / `document_revisions` の行の確認、(iii) なら実 DO SQLite に入るという確認そのもの）
  2. `documents` の行に加えて **`document_revisions` の行**、および **`search_entries` の行**が入っていることを確認する assertion を足す。`search_entries` の assertion には「`𠮷` は NFKC で展開しないのでこの入力に限って通る。`search_entries` の行サイズはこの上限の保証の外である（ステップ 1-1 の Issue）」というコメントを付ける
  3. 現行コメント（「3 バイト文字なら同じ長さでプラットフォーム側が落ちる」）を、**「最悪ケースの 4 バイト/コードポイントで書いても行が 2 MB に収まることを、この上限の逆算に対する網として固定する」**に書き替える
  4. TC-009 の拒否ケース（L339-341）を 400,001 にする
- **理由:** CLAUDE.md「保証にはテストか型を付ける」。2 の `search_entries` は AC-2 が名指ししているのに現行案の assertion から漏れていた。コメントが無いと「400,000 なら検索 projection も安全」という誤読を残す

### 14. アダプターの JSDoc を実態に合わせる

- **対象ファイル:** `packages/core/src/adapters/cloudflare/stores/documentRepository.ts`（L107-112）
- **変更内容:**
  1. 「a topic listing that only prints titles still reads and re-validates **up to a megabyte per row**」の目安を、新上限の最悪バイト数（400,000 コードポイント = 最悪約 **1.6 MB**）を数字で名指しする形に書き替える。**`a megabyte` という表現は残さない** — ステップ 18 の grep 語に `megabyte` を足して、この箇所が確実に拾われるようにする
  2. 同じ段落に、`listByIdsIncludingTrashed` と並べて **`findByIdIncludingTrashed` も同じ条件であり、ゴミ箱からのハードデリートがその経路を通る**ことを1句足す。**その1句には「（`spec/usecases/trash.md` が定める経路。ユースケースは未実装）」を含める** — `hardDeleteTrashItem` / `emptyTrash` / `purge-trash` は `packages/core/src/application/` に存在しないので、これが無いと実装者が呼び出し元を探して見つからず止まる
- **理由:** 元の記述は数字を持たないので、当初案ではステップ 18 の grep に掛からず、AC-10（不在の grep）でも検証できない実質の孤児ステップだった。数字を入れて検索語 `megabyte` を足すことで、不在側（AC-10）と存在側（AC-15）の両方から検証できるようになる。この JSDoc は再検証が起きることを述べている唯一のコード内記述でもあり、2 は ADR-006 の射程（削除導線も落ちる）をコード側に残す1句

### 15. transport 境界の DoS 天井を下げ、乖離をテストでピン留めする

- **対象ファイル:** `apps/web/app/components/document/schema.ts`（L8-25）/ `apps/web/app/components/document/__tests__/schema.test.ts`（L80 / L94）/ `apps/web/app/components/documentEdit/DocumentEditorBoard/index.tsx`（L377。**確認のみ・変更なし**）
- **変更内容:**
  1. `schema.ts` の `DOCUMENT_BODY_MAX_LENGTH` を `4_000_000` から **`1_600_000`（リテラルのまま）** にする。**導出にはしない**（ADR-007）。JSDoc を2箇所直す — 「200 / 1,000,000 code points」を「200 / 400,000 code points」に、そして「They are set past twice the domain's bound because `.max()` counts UTF-16 code units」の段落に**不変条件と現在値の区別**を書き足す（不変条件は「ドメイン上限の 2 倍を上回ること」、4 倍はそこに積んだ現在の余裕であって規則ではない）
  2. `schema.test.ts` の `const DOMAIN_BODY_MAX_CODE_POINTS = 1_000_000;`（その場のリテラル）を **`DOCUMENT_BODY_MAX_CODE_POINTS` のドメインからの import に置き換える**（ステップ 11 で改名済みなので別名は不要）。アサーションは2本にする
     - 既存の「4 倍関係」を**完全一致のピン**として残す（`expect(DOCUMENT_BODY_MAX_LENGTH).toBe(DOCUMENT_BODY_MAX_CODE_POINTS * 4)`）。`schema.ts` 側がリテラルなので恒真にならず、どちらの数字が動いても red になる
     - **JSDoc が述べる不変条件そのもの**を1本足す（`expect(DOCUMENT_BODY_MAX_LENGTH).toBeGreaterThan(DOCUMENT_BODY_MAX_CODE_POINTS * 2)`）。将来 4 倍を別の余裕に変える決定が来たとき、残すべきはこちらである
     - 「ドメイン超過の本文が transport を通り抜ける」テストは形を変えず、リテラルを import 済み定数に差し替えるだけにする
  3. `DocumentEditorBoard/index.tsx:377` の `<textarea maxLength={DOCUMENT_BODY_MAX_LENGTH}>` は**変更しない**。天井が 1,600,000 に下がってもドメイン上限超過の最悪ケース（400,001 コードポイントの非 BMP 文字 = 800,002 UTF-16 単位）はその半分に収まり、`BusinessRuleError` へ到達する経路が保たれることを確認して閉じる
- **理由:** 現状はリテラル同士の自己完結した比較なので、**ドメイン定数だけが動いても green のまま**になる（`4_000_000 === 1_000_000 * 4` を確かめているだけ）。ただし両辺を導出にすると今度は恒真になって検知力がゼロのまま残り、さらに DoS 予算がドメイン上限の従属変数になる。片辺をリテラルで残すのが乖離検知と天井の独立性を両立する唯一の形である（ADR-007）。transport が縛るのは依然 DoS 天井であって業務上の上限ではなく、定数を読むのはテストだけなので、CLAUDE.md「Input validation」の2点主義は保たれる。3 は、同じ定数の消費者が UI に居るため — 変更は不要だが、確認せずに数字を割ると「ユーザーに見える入力上限が黙って変わる」ことになる

### 16. 作成画面の JSDoc コメントを追随させる

- **対象ファイル:** `apps/web/app/components/documentEdit/DocumentEditorBoard/action.ts`（L27）
- **変更内容:** `createDocumentFn` の JSDoc「up to 1,000,000 code points」を 400,000 にする
- **理由:** 「戻りは id だけ」の理由づけに使っている数字なので、古いままだと根拠が読めない

### 17. エラー文言を更新する

- **対象ファイル:** `apps/web/app/presentation/errorDisplay.ts`（L55-56）/ `apps/web/app/presentation/__tests__/errorDisplay.test.ts`（L249 / L251 / L476-477）
- **変更内容:**
  1. `KnowledgeErrorCode.DocumentBodyTooLong` の文言を **リテラルのまま**「本文は400,000文字以内で入力してください」に差し替える（ADR-007。導出にはしない）
  2. **なぜここだけリテラルのままなのか**が読めるよう、`renderBusinessMessage` に並ぶ同種の上限文言（メモ 10,000 / タイトル 200 / トピック名 100 / 説明 500 / 変更理由 200 / パスワード 8-128）と流儀を割らないためである旨を、この関数の JSDoc または直上のコメントに1文残す。**ピンを足すのは `DocumentBody` だけで、それは #101 の射程が `DocumentBody` だけだからである**ことも同じ1文に含める
  3. テスト側は 3 箇所を更新する — `kind: business` のケースの**手書きフィクスチャ** `message: "Document body exceeds maximum length (1000000)"` → `(400000)`、ドメイン例外から文言までを通すケースの `DocumentBody.create("あ".repeat(1_000_001))` → `400_001`、そして**期待文言 2 箇所（L251 / L477）をドメイン定数から組む**（`` `本文は${DOCUMENT_BODY_MAX_CODE_POINTS.toLocaleString("ja-JP")}文字以内で入力してください` ``）。`errorDisplay.ts` 側がリテラルなので、ドメイン定数だけを動かすとこの 2 本が red になる（AC-14）
- **理由:** Issue が更新対象に挙げている。テストの `message` は**手書きのフィクスチャ**であり表示関数は `code` しか見ないので、直さなくても green のまま古い数字が残る（当初「VO のメッセージ変更が自動的に検知される」としていたのは誤り）。文言そのものを定数から組む案を採らないのは、(a) 同じ関数に並ぶ他の上限文言だけが手書きのまま残って「なぜここだけ」が読めなくなり、(b) presentation のプロダクションコードがドメイン定数に実行時依存する読みづらさが残り、(c) 乖離検知はテスト側のピンで足りるからである（ADR-007）

### 18. 残存確認と品質ゲート

- **対象ファイル:** リポジトリ全体
- **変更内容:**
  1. **不在の確認（AC-10）** — 次の grep を `spec/` `packages/` `apps/` `docs/` に対して実行し、除外対象以外にヒットが無いことを確認する
     - `1[,_]\?000[,_]\?00[01]`（`1,000,000` / `1_000_000` / `1000000` と `+1` 側の `1,000,001` / `1_000_001` / `1000001` を同時に拾う）
     - `100万`
     - `4[,_]\?000[,_]\?000`
     - `700[,_]\?000`（PR #99 が JSDoc に置いた数字）
     - `megabyte`（ステップ 14。数字を持たない記述をこの語で拾う）
     - `Issue #101`（JSDoc の defer 記述）
     - `#{`（ステップ 11 に埋めるはずの Issue 番号のプレースホルダ残り。**spec 側は脱番号化するので埋める先は JSDoc だけである**。ADR-011）
     - `\.thread/101`（**恒久ドキュメント／プロダクションコードが凍結される足場を正本として指していないこと**。`spec/` と `packages/` / `apps/` に対して実行する。AC-17）
     - **除外対象（これで全数）:** (1) `packages/core/src/application/delivery/__tests__/tuning.test.ts:57` の `publishedRetentionMs: 1_000_000`、(2) `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts:172` の `NOW_MS = 1_700_000_000_000`、(3) **`packages/core/src/adapters/webcrypto/__tests__/encoding.test.ts:131` の2進リテラル `0b1000_0000`**（`1[,_]?000[,_]?00[01]` に誤ヒットする。上限とは無関係）、(4) `.thread/` 配下。**`megabyte` については加えて** `multi-megabyte` の定型句（`document` / `topics` / `timeline` / `auth` の `schema.ts` とその 2 テスト）と、生成物である `apps/web/worker-configuration.d.ts` を除外する
     - 誤ヒット (3) をパターン側で消したい場合は `(^|[^0-9bx_])1[,_]\?000[,_]\?00[01]` のように先頭境界を付ける（`0b` / `0x` 直後を弾く）。**どちらを採るにせよ AC-10 の除外リストと同じ内容にする**
  2. **存在の確認（AC-15 / AC-16 / AC-17）** — (a) ステップ 7 / 9 / 10 / 14 / 16 が触った箇所に新しい数字が実際に入っていることを目視で確認する（`400,000` / `400,001` / `1.6 MB`）。1 は不在しか見ないので、該当文を削除しただけでも green になる。(b) **ステップ 2 の測定 2 / 3 の結果**が ADR-001 と「物理境界」の1文に反映されていること。(c) **`spec/adr/007` が存在し、`spec/index.md` の ADR 一覧に載っていること**（ステップ 19）
  3. `pnpm typecheck && pnpm lint:fix && pnpm format`
  4. `pnpm test`
- **理由:** 数字の残存がこの Issue の最大の取りこぼし要因。台帳・手動テスト・JSDoc にまで散っている。`+1` 側と `700,000` は当初の検索語では拾えず、実際に `entity.test.ts:275` が全ステップから漏れていた。2 を分けたのは、不在の grep だけでは「消しただけ」と「正しく直した」が区別できないため
