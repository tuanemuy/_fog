# 実装計画 — Issue #101: DocumentBody の 1,000,000 コードポイント上限が DO SQLite の 2 MB 行制限と両立しない

**Issue:** #101
**作成日:** 2026-08-30
**規模:** 通常
**実装方針:** steps.md

---

## 目的

`DocumentBody` の上限を、最悪ケース（1 コードポイント 4 バイト）でも DO SQLite の 1 行 2 MB に収まる **400,000 コードポイント**へ下げ、その算出根拠を spec に併記して、**`documents` / `document_revisions` の行について**上限内の入力が `SystemError(DatabaseError)` になる経路を消す。

**この目的が保証しないもの（限界）**: 同じトランザクションで書かれる `search_entries` の行は NFKC 正規化後の本文を持つため、コードポイント上限では原理的に押さえられず、この経路は残る（AC-5 / ADR-003。別 Issue で追う）。

## 受け入れ基準

| # | 基準（検証可能な形で） | 由来 | 対応ステップ |
|---|---|---|---|
| AC-1 | `DocumentBody.create` が 400,000 コードポイントを受理し、400,001 で `BusinessRuleError(DocumentBodyTooLong)` を投げる | オーナー方針「コードポイント上限を下げる」 | 11, 12 |
| AC-2 | 4 バイト/コードポイントの文字（例: `𠮷`）を 400,000 個並べた本文が、実 DO SQLite（Miniflare）への `createDocument` で `documents` / `document_revisions` / `search_entries` の 3 行とも書き込めることが統合テストで確認できる。**ただし `search_entries` の行が通るのはこの入力が NFKC で展開しないからであって、この行の保証ではない**（AC-5）ことがテスト側のコメントに書かれている。**縮退形**: ステップ 2 の spike で代替 (ii) を採った場合この基準は `search_entries` / `document_revisions` の行の確認を失い、(iii) を採った場合は「実 DO SQLite に入る」という確認そのものを失って根拠が spec のバイト予算だけになる。**どちらを採ったかと、それによって落ちた保証をテスト側のコメントに明記する**（ADR-009）。なお**測定 1 の行が入らない**という結果は代替へ逃げず、拒否原因の切り分けを経てから行き先を決める（同 ADR の分岐 (0)）。**測定 2 の拒否は逆算を裏づける正の結果であり、この分岐の起動条件ではない** | Issue「上限内の入力でも `SystemError(DatabaseError)` になる」／`document_revisions` 側にも効くことの確認 | 2, 13 |
| AC-3 | `spec/domains/knowledge.md#DocumentBody` の上限が 400,000 コードポイントになっている | Issue「やること」 | 5 |
| AC-4 | `spec/database/index.md` に、行の列構成から積み上げたバイト予算（本文以外の最大バイト数・逆算・採用値・予備の使い道）が書かれ、`documents` / `document_revisions` の `body` 列の記述が 400,000 を指している。**「2 MB」を 2,000,000 バイトと読む解釈は `### documents` の中ではなくファイル共通の「物理境界」に置かれ、同じファイル内の他の 2 MB 記述（`outbox_events.payload` の L546 / L589）にも同じ解釈が及ぶことが読み取れる** | オーナーコメント「根拠を spec に併記する」 | 3, 4 |
| AC-5 | この上限が保証するのは `documents` / `document_revisions` の行であること（`search_entries` の NFKC 正規化後の行は保証の外）が **4 箇所**に書かれている — `spec/database/index.md#documents` の予算の節（限界の1文）、`DocumentBody` の JSDoc（限界の1文）、`spec/database/index.md#search_entries` の `body` 列（保証の外である旨への参照1句）、**`spec/database/index.md`「物理境界」の復旧導線の保証文（「読みと削除は通る」に添える限界1句。保証と限界が同じ場所に並ぶ）**。**Issue 番号を持つのは `DocumentBody` の JSDoc の1文だけで、spec 側の3箇所は `spec/index.md` の「`spec/` は Issue 番号を持たない」に従い脱番号化して書く**（`#{...}` のプレースホルダはどこにも残っていない。ADR-011）。あわせて `search_entries.source_ids` の上限欠如も**別 Issue** として起票され、その番号が確定している | CLAUDE.md「限界をそれ自身の1文で述べる」／「閉じられない gap は issue tracker に出す」 | 1, 3, 4, 11 |
| AC-6 | `spec/testcases/knowledge/createDocument.md` の TC-008 / TC-009 が 400,000 / 400,001 になっている。`editDocument.md` TC-012 と `editDocumentByAi.md` TC-017 / TC-018 も同様 | Issue「やること」 | 8 |
| AC-7 | `apps/web/app/presentation/errorDisplay.ts` の `DocumentBodyTooLong` の文言が「本文は400,000文字以内で入力してください」になっている | Issue「やること」 | 17 |
| AC-8 | transport 境界の `DOCUMENT_BODY_MAX_LENGTH`（`apps/web/app/components/document/schema.ts`）が **リテラル `1_600_000`** であり、`schema.test.ts` が (i) ドメイン定数の 4 倍であること（完全一致のピン）と (ii) ドメイン定数の 2 倍を**上回る**こと（`schema.ts` の JSDoc が述べる不変条件）の 2 本で固定している。`schema.ts` の JSDoc が「2 倍を上回る」を不変条件、「4 倍」を現在の余裕として書き分けている。加えて `DocumentEditorBoard` の `<textarea maxLength>` が新しい天井（1,600,000）になっても、**ドメイン上限超過の本文（400,001 コードポイントの非 BMP 文字 = 800,002 UTF-16 単位）が入力でき `BusinessRuleError` に到達する** | 影響範囲（既存テストが数値関係を固定している）／同じ定数の UI 側の消費者 | 15 |
| AC-9 | `MemoBody` は値を変えず、`spec/domains/memo.md#MemoBody` に行サイズ上限に対する余裕を確認済みである旨の**参照1文**（バイト計算の再掲ではない）が入っている | Issue「MemoBody にも同じ検討が要るか確認する」 | 6 |
| AC-10 | **（不在側）** リポジトリ全体に古い数字・古い目安の残存が無い。検索語は `1[,_]?000[,_]?00[01]`（`+1` 側を含む）/ `100万` / `4[,_]?000[,_]?000` / `700[,_]?000` / `megabyte` / `Issue #101` / `#{`。**除外はこの4つのみ** — (1) `packages/core/src/application/delivery/__tests__/tuning.test.ts:57` の `publishedRetentionMs`、(2) `packages/core/src/application/identity/__tests__/loginWithPassword.test.ts:172` の `NOW_MS`、(3) `packages/core/src/adapters/webcrypto/__tests__/encoding.test.ts:131` の2進リテラル `0b1000_0000`（上限と無関係。`1[,_]?000[,_]?00[01]` に誤ヒットする）、(4) `.thread/` 配下。**`megabyte` については加えて `multi-megabyte`（transport スキーマ群の定型句。`document` / `topics` / `timeline` / `auth` の `schema.ts` とその 2 テスト）と生成物 `apps/web/worker-configuration.d.ts` を除外する** | 影響範囲の取りこぼし防止 | 7, 9, 10, 11, 12, 14, 15, 16, 17, 18 |
| AC-11 | `pnpm typecheck && pnpm lint:fix && pnpm format` と `pnpm test` が通る | プロジェクト規約 | 18 |
| AC-12 | 上限の引き下げが**読み取り経路と削除経路の両方に対して破壊的である**こと（`Document.reconstruct` が本文を `DocumentBody.create` に通し、ゴミ箱からのハードデリートも `findByIdIncludingTrashed` 経由で同じ経路を通る）が ADR-006 に記録され、「新上限を超える既存行は存在しない」という前提・その根拠・**根拠の強度の限界**・前提が破れたときに壊れるものが併記されている。加えて (a) 前提の1文が `spec/database/index.md#documents` の予算の節に置かれ、(b) `DocumentBody` の JSDoc に「上限を下げることは保存済みの行に対して破壊的である」という事実の1文と、**前提が破れたことの検知手段**（本文長に起因する `SystemError(DataIntegrityError)` が読み取り／削除経路から出たら再水和での再検証の緩和が要る）が入っており、(c) **spec と JSDoc がその直し方の正本として指すのは `.thread/101/adr.md` ではなく `spec/domains/index.md`「再水和の再検証」（Issue をまたぐ恒久の置き場）である**（ADR-010 → ADR-013 で置き場所を `spec/adr/007` から差し替え） | オーナーコメント2（`Document.reconstruct` が読み取り時に本文を再検証する件） | 4, 11, 19 |
| AC-13 | `DocumentBody` の JSDoc から `700,000` と `Issue #101 tracks restating the maximum in bytes` が消え、(a) 400,000 が 2 MB 行制限からの逆算であること（根拠は `spec/database/index.md#documents`）、(b) `search_entries` が保証の外であること（新 Issue 番号つき）が書かれている | Issue「`valueObject.ts` の限界 JSDoc を実態に合わせる」 | 11 |
| AC-14 | 上限の**定義**が 1 箇所（`packages/core/src/domain/knowledge/valueObject.ts` の named export `DOCUMENT_BODY_MAX_CODE_POINTS`）にあり、**そこだけを別の値に変えると `schema.test.ts` の 4 倍ピンと `errorDisplay.test.ts` の期待文言が red になる**（値を上下どちらに動かしても `valueObject.test.ts` の 400,000 受理 / 400,001 拒否も red になる。red が出る場所はこの3ファイル）。transport 天井と表示文言はリテラルのまま残っているので、この 2 本のアサーションは恒真にならない。**ただしピンが落とすのは `schema.ts` / `errorDisplay.ts` の乖離だけであり、spec と JSDoc に散る数字は本 Issue の後も手作業でしか同期しない**（ステップ 18 の grep は今回限りの一回性の確認で、恒久のガードではない。ADR-007 の限界） | 数字の二重管理（現状は 4 箇所が手作業でしか同期せず、ドメイン定数だけを動かして red になるテストがゼロ） | 11, 12, 15, 17 |
| AC-15 | **（存在側）** 新しい数字が実際に入っている — `spec/usecases/knowledge.md`（入力表と `listDocumentRevisions` の理由づけ）/ `spec/inventory/domain.md` L97 / `spec/inventory/test.md` L276・L277・L331 / `spec/manual-tests/document.md`（テストデータ生成コマンドと TC-39 の見出し・目的・前提・手順）/ `apps/web/.../DocumentEditorBoard/action.ts` の JSDoc が 400,000（境界の拒否側は 400,001）を指し、`documentRepository.ts` の再検証コストの目安が新上限の最悪バイト数（約 1.6 MB）を指している | AC-10 が不在しか見ないため（該当文を削除しても AC-10 は green になる） | 7, 9, 10, 14, 16 |
| AC-16 | **spike の測定 2 / 3 の結果が文字で残っている** — (a) `.thread/101/adr.md` の ADR-001 に「Miniflare が行サイズ上限を強制するか」と、強制する場合の閾値（2,000,000 側か 2,097,152 側か）が追記されている。(b) さらに**強制すると分かった場合**は、`spec/database/index.md`「物理境界」の単位解釈の1文が実測値に差し替わっている（強制しないと分かった場合は、同じ1文に「実測では強制されないため安全側の解釈を採る」旨が添えられている）。**いずれの結果でも採用値 400,000 は動かない**（ADR-009） | 唯一の実測点（plan.md のリスク「Miniflare が本番と同じ行サイズ上限を強制するとは限らない」の決着）。破棄前提のコードなので、結果が文字で残らないと実施の痕跡がゼロになる | 2, 3 |
| AC-17 | 「再水和は保存済みの行を全 VO で再検証するので、不変条件を締める変更は保存済みの行の**読み取りと削除の両方**に対して破壊的である」という **Issue をまたぐ規則が `spec/domains/index.md`「共通の横断事項」に「再水和の再検証」の1項として置かれている**（`spec/adr/` は新設しない運用なので ADR にはしない。ADR-013）。この記述は `spec/index.md` の規則どおり Issue 番号を持たず、経緯を持たない絶対的な仕様として現在形で書かれ、検知 signal（本文長に起因する `SystemError(DataIntegrityError)`）と直し方（再水和での再検証の緩和）を持つ。`spec/database/index.md` と `DocumentBody` の JSDoc はこの節を指し、**`.thread/101/adr.md` を正本として指す記述はプロダクションコードにも spec にも残っていない** | arch-risk S-002（`.thread` は凍結時に消える足場で、恒久ドキュメントの参照先にできない）。ADR-010 → ADR-013 | 4, 11, 19 |

## スコープ

### 含まれないもの

- **バイト長基準の上限・二重の上限**の導入 — オーナーが3択から「コードポイント上限を下げる」を選択済み。再検討しない
- **`search_entries` の NFKC 正規化による行の膨張**の解消 — 本 Issue の変更で悪化はしない（1,000,000 → 400,000 で理論上の最悪も 1/2.5 になる）が、コードポイント上限では原理的に押さえられない。塞ぐなら検索 projection 側で正規化後の本文を切り詰める話であり、別 Issue に出す（ステップ 1）
- **新上限を超える既存行のデータ移行・救済** — 移行ジョブは書き込みを要し、「容量逼迫時でも読みと DELETE は通る＝復旧経路は書き込みなしで動く」（CLAUDE.md「Storage limits」）を満たせない。しかも該当する行は**削除経路も同じ再検証を通る**ので、その状態では移行以前に捨てることもできない。そのような行が存在しないという前提を置いて閉じる（ADR-006）
- **`#92` / `#98` のポート契約リファクタ** — オーナー指示により別 PR
- **`editDocument` / `editDocumentByAi` ユースケースの実装** — 未実装。spec のテストケースの数字だけ更新する
- **`documents` / `document_revisions` DDL への長さ CHECK の追加** — 長さの検証は VO の持ち分（CLAUDE.md「Input validation」）で、DB 側に二重に置かない現行の設計を維持する
- **編集画面への文字数カウンタ表示** — 現行 UI にカウンタは無く、上限の値が変わるだけでは必要にならない

## リスクと注意点

- **上限の引き下げは既存行の読み取りに対して破壊的である。** 読み取り経路は `toDocument` → `Document.reconstruct` → `DocumentBody.create` を通るので（`documentRepository.ts:138` / `entity.ts:418`）、新上限を超える行は `SELECT` した時点で `SystemError(DataIntegrityError)` になり、詳細も一覧も、`docs_updated_idx` が支えるエクスポートの全件読みも落ちる。しかもそれは「ユーザーに直せない `SystemError`」という**本 Issue が消そうとしている失敗の形そのもの**である。移行はせず前提を置いて閉じる — 前提・根拠・根拠の強度の限界・前提が破れたときの直し方は ADR-006
- **破壊の射程は読みで終わらず、ゴミ箱からの削除導線も落ちる。** `hardDeleteTrashItem` / `emptyTrash` / `purge-trash` ジョブは消去の直前に `findByIdIncludingTrashed` で OCC トークン付きの対象を取り直し、その実装が同じ `toDocument` を通る（**`spec/usecases/trash.md` が定める経路であって、これらのユースケースは未実装である**。`findByIdIncludingTrashed` は実在し `toDocument` を通るので主張自体は成立する）。`spec/database/index.md`「物理境界」が保証する2つの復旧導線（ゴミ箱を空にする / エクスポートして削除する）が**両方とも**塞がるので、この前提が破れた影響は容量逼迫時に最も重くなる。**その保証の文に限界1句を添える作業をステップ 3 に置く**（AC-5）
- **前提が破れたことに気づく手段は signal 1つだけである。** テストでも型でも固定できないので、固定するのは壊れ方の見分け方に留まる — 本文長に起因する `SystemError(DataIntegrityError)`（"A stored document row violates its invariants"）が読み取りまたは削除の経路から出たら、必要なのは値の再調整ではなく ADR-006 の (b)（再水和での再検証を緩める）である。この1文を `DocumentBody` の JSDoc に置く
- **`search_entries` の NFKC 膨張は塞がらない。** 1 コードポイントが最大 18 コードポイント（バイトでは約 11 倍）に展開しうるため、400,000 コードポイントの本文でも検索 projection 行だけが 2 MB を超える経路が残る。予備の約 400 KB が 1.24 倍まで吸収するのは**予備の他の用途（単位の読み違い・将来の列追加）を使っていない場合に限る**。spec に限界を書き、別 Issue で追う
- **`search_entries.source_ids` に上限がない。** 人間 UI は 100 件で切っているが MCP 経路の上限は spec にない。上の NFKC の件とは別系統の設計漏れなので**別々の Issue として起票する**（射程が二重だとどちらか片方を塞いだ時点で閉じられなくなる）
- **AC-2 の統合テストは重い。** `"𠮷".repeat(400_000)` は JS 文字列 800,000 code unit（UTF-8 で 1.6 MB）で、`documents` / `document_revisions` / `search_entries` の 3 行と `tokenize='trigram'` の FTS5 に 1 トランザクションで入る。現行テスト（`"a".repeat(1_000_000)` = トークン `aaa` 1 種）より重く、workerd の trigram tokenizer が非 BMP 文字でどう振る舞うかは spec も「裏付けは実測」としか書いていない。**ステップ 2 で先に実測**し、駄目なら代替に切り替えられるようにする
- **Miniflare が本番と同じ行サイズ上限を強制するとは限らない。** AC-2 の統合テストが green でも、それは「ドメインが受理し書き込み経路が完走する」ことの確認までかもしれない。バイト予算の算出（spec 側の根拠）が一次的な保証であり、テストは二次的な網である。**この未決はステップ 2 の spike で決着させる** — 予算超の行を1本足すだけで、強制の有無と（強制するなら）閾値が decimal 側か binary 側かが測れる（ADR-009）
- **transport 上限を下げると既存の下書きが弾かれうる。** `DOCUMENT_BODY_MAX_LENGTH` は 4,000,000 → 1,600,000 になる。この境界は DoS ガードであり、超過は「本文が長すぎます」という transport 側の文言になる。ドメイン上限（400,000）を超えた本文の正しい失敗は `BusinessRuleError` 側なので、**transport 上限がドメイン上限を UTF-16 code unit 換算で下回らないこと**をピン留めテストで確認する
- **同じ定数を UI が `maxLength` に使っているので、この変更はユーザーに見える入力上限の変更でもある。** `DocumentEditorBoard/index.tsx:377` が `<textarea maxLength={DOCUMENT_BODY_MAX_LENGTH}>` に渡しており、ブラウザが 1,600,000 UTF-16 単位で貼り付けを打ち切るようになる。算術上は問題ない — 最悪ケース（400,001 コードポイントの非 BMP 文字 = 800,002 単位）でも天井の半分に収まるので、ドメイン超過が `BusinessRuleError` として現れる経路は保たれる。**その確認を AC-8 に置く**（変更は不要で、確認だけで済む）
- **既存テストは数字の乖離を検知しない。** `schema.test.ts:80` の `DOMAIN_BODY_MAX_CODE_POINTS` はその場のリテラルで、ピン留めは `4_000_000 === 1_000_000 * 4` を自己完結で確かめているだけ。`errorDisplay.test.ts:249` の `message: "Document body exceeds maximum length (1000000)"` は手書きフィクスチャで、表示関数は `code` しか見ない。`:476` の `DocumentBody.create("あ".repeat(1_000_001))` と `entity.test.ts:275` は 400,000 に下げても throw し続ける。**ドメイン定数だけを動かして red になるテストは現状ゼロ**なので、乖離を落とす作業（AC-14）を実装に含める。**ただし「4 箇所を 1 箇所に畳む」は解にならない** — 両辺を同じ定数から導出するとアサーションが恒真になって検知力がゼロのままになり、加えて DoS 天井がドメイン上限の従属変数になる。定義は 1 本にし、他は独立の数字として残してテストでピン留めする（ADR-007）
- **手動テスト手順（`spec/manual-tests/document.md` TC-39）を直さないと、動作検証フェーズが正しい実装を FAIL 判定にする。** 事前準備のテストデータ生成コマンドも 400,000 に直す
- **数字の残存が最大の取りこぼし要因。** spec の台帳（`spec/inventory/`）・usecases の理由づけ文・フロントの JSDoc コメントにまで 1,000,000 が散っている。`+1` 側（`1,000,001`）と PR #99 が JSDoc に置いた `700,000` は当初の検索語では拾えず、`entity.test.ts:275` が全ステップから漏れていた。ステップ 18 の grep 語は AC-10 と同じものを使う

## テスト方針

- **実行可能性と前提の先行確認（spike）**: 他のステップを積む前に、(1) `"𠮷".repeat(400_000)` が実 DO SQLite（Miniflare）へ 1 トランザクションで入ること・CI で許容できる実行時間とメモリに収まること、(2) 予算超の行（2.2 MB 相当）が拒否されるか、(3) 拒否されるならその閾値が 2,000,000 側か 2,097,152 側か、を測る。**(1) の行（`"𠮷".repeat(400_000)`）が入らない場合は代替へ逃げず、まず拒否原因を切り分ける** — 失敗した文が `documents` / `document_revisions` / `search_entries` のどの INSERT かとエラーメッセージを記録し、(a) `documents` / `document_revisions` の行サイズ超過なら ADR-001 の単位解釈と ADR-002 の採用値に戻って値を再決定、(b) `search_entries` が先に落ちたなら値の再決定ではなくステップ 1-1 の Issue の射程（コードポイント上限では塞がらない側）、(c) 行サイズとは別の制限（100 KB/文・bind 値の長さなど）なら逆算の枠組みそのものが違うので計画を止めてオーナーに戻す（ADR-009 の分岐 (0)）。**(2) の拒否は「拒否されるか」を見にいった測定の正の結果であり、この分岐の起動条件ではない**（採用値 400,000 は動かない）。重すぎるだけの場合に限り代替（別の 4 バイト文字にする／projection を挟まない経路で行サイズだけを固定する／integration から外す）へ切り替え、**どれを採ったかと落ちた保証をテストのコメントに残す**（AC-2 の縮退形）
- **単体（ドメイン）**: `packages/core/src/domain/knowledge/__tests__/valueObject.test.ts` の境界テストを 400,000 / 400,001 に更新する。現行どおり 3 バイト文字（`あ`）で書き、コードポイント数で切っていることを示す。`entity.test.ts:275` の `1_000_001` も 400,001 にする（**下げても throw し続けるので放置すると green のまま古い数字が残る**）
- **統合（実 DO SQLite）**: `createDocument.integration.test.ts` の TC-008 を、**4 バイト/コードポイントの文字（`𠮷` = U+20BB7）を 400,000 個**に置き換える。現行は `"a"`（1 バイト）で書かれていて乖離を避けて通っていたので、ここが AC-2 の主戦場になる。`documents` / `document_revisions` / `search_entries` の 3 行が入っていることを確認し、`search_entries` の assertion には「この入力に限って通るのであって、この行の保証ではない」というコメントを付ける
- **統合（拒否側）**: TC-009 を 400,001 に更新し、`BusinessRuleError(DocumentBodyTooLong)` でロールバックすることを維持する
- **transport 境界**: `apps/web/app/components/document/__tests__/schema.test.ts` の `DOMAIN_BODY_MAX_CODE_POINTS` をリテラルからドメイン定数の import に置き換える。**`schema.ts` 側はリテラルのまま残す**ので、「4 倍」の完全一致ピンが**初めてドメイン定数の乖離を落とす**テストになる（両辺を導出にすると恒真になって検知力が消える）。あわせて `schema.ts` の JSDoc が述べる不変条件そのもの（天井 > ドメイン上限 × 2）を独立したアサーションとして固定する
- **presentation**: `errorDisplay.test.ts` の 3 箇所（`kind: business` からの期待文言・手書きフィクスチャの `message` 文字列・ドメイン例外からの文言）を新しい値に更新する。**期待文言はドメイン定数から組む**ので、`errorDisplay.ts` のリテラルとの乖離がここで red になる
- **回帰**: `pnpm test`（unit + integration）全体を通す
