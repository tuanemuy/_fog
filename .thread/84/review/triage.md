# PR レビュー 指摘台帳 — Issue #84 / PR #86

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `rowRunner.ts:claimRows/JSDoc帰属` | R1 | fix | `claimCandidatesQuery` を JSDoc と宣言のあいだへ差し込み `claimRows` の doc が空（両観点が TS checker で実測。AC-13 未達） | 0 |
| `.thread/84/plan.md:P-001/追跡漏れ` | R1 | fix | plan.md P-001 が課した spec 側整備 Issue を起票（#87）し、成果物から辿れる状態にする | 0 |
| `rowRunner.integration.test.ts:next_run_at/アサーション強度` | R1 | fix | 部分一致が SEARCH 行全部の連結に掛かり期待索引名の行に限定されていない（AC-3） | 0 |
| `rowRunner.integration.test.ts:10-11/断定の射程` | R1 | fix | 「only」が無限定で、実測では `IN ('pending')` 綴りなら再武装側も赤・改名なら `schema.integration.test.ts` が赤 | 0 |
| `docs/runtime_cloudflare.md:907/未改訂の派生記述` | R1 | fix | 「proportional to the backlog」が3行上の `:904`「`runnable ∧ due` に比例」より強い形で残る | 0 |
| `schema/plan.ts:実測マトリクス/ドキュメント複製` | R1 | wont-fix | 3箇所とも実測で真であり射程と読者が異なる（DDL の直上 / 自ファイルの限界表明 / 運用者向け）。正本1＋参照2は検証済みの重複を、移動・改名で静かに壊れる散文参照へ置き換えることになる。ADR-006 / AC-9 の per-site 是正を覆す新事実なし | 0 |

| `rowRunner.integration.test.ts:14-16/断定の帰属` | R2 | fix | 「削除・改名では本テストは赤にならない」が実測で偽（両観点＋方針フェーズが独立に DO プールで4通り実測、すべて赤）。1周目の修正で入れた断定 | 0 |
| `rowRunner.ts:RowTableDescriptor/JSDoc の射程` | R2 | fix | 補間されるのは `table` / `keyColumn` / `leasedStatus` の3つだけで、`completedStatus` / `failedStatus` はバインド。射程過大が ADR-002 の担保を弱める | 0 |
| `docs/runtime_cloudflare.md:439/射程の広げすぎ` | R2 | fix | `next_run_at IS NOT NULL` を削除して実測すると claim 側は2ケースとも緑 — 「deleted redundant term」は claim に掛からない | 0 |
| `rowRunner.ts:191-193/1表ぶんの述語` | R2 | fix | 2表共有の JSDoc が述語を `jobs` の実体で書いており `outbox_events` について字面が偽 | 0 |
| `schema.integration.test.ts:51-58/案内の追随漏れ` | R2 | wont-fix | 段落の主語が "the Alarm's four-way minimum" に限定され、2本目を置いても偽にならない（ADR-006 基準3）。差分外の1ファイル拡大に見合わない。据え置き判定は ADR-006 の判定表に残す | 0 |
| `schema/plan.ts:実測マトリクス/ドキュメント複製` | R1 | wont-fix | （R2: 再指摘なし。判定継承） | 0 |

| `docs/runtime_cloudflare.md:439/未実測の断定` | R3 | fix | 「each of those two changes turns both assertions red」が索引を限定せず `*_lease_idx` について偽（両観点＋方針フェーズが独立に実測）。2周目の修正で入れた断定 | 0 |
| `rowRunner.integration.test.ts:95-100/コメントの事実誤り` | R3 | fix | 「`USE TEMP B-TREE FOR ORDER BY` の行に列名が出る」が PR 自身の記録出力でも成立しない | 0 |
| `docs/runtime_cloudflare.md:441/行番号参照` | R3 | fix | 参照 `:88-96` が説明対象の部分一致実装を含まない。行番号ごと落とした | 0 |
| `rowRunner.integration.test.ts:21-25/断定の射程` | R3 | fix | 「shared ground too」が直後の自分の1例目（`= 'pending'` は claim 側だけ赤）と食い違う | 0 |
| `docs/runtime_cloudflare.md:441-443/規則の自己反証` | R4 | fix | ADR-009 の規則文が2行上の散文の断定によって偽になっている（導入コミット内で規則が破れた）。射程は `:457` の Limits にも及ぶ | 0 |
| `.thread/84/progress.md:441の帰属/記録欠落` | R4 | fix | 表へ吸収する新セルの実測記録を残す義務（ADR-003 / ADR-009「セルは実測に1対1」） | 0 |
| `rowRunner.integration.test.ts:11-13/断定の非対称` | R4 | fix | 「only」直後に名指しする2種は表で両列 red なのに、他3種だけ共検知を明記していて非対称 | 0 |

R1: 新規 6 / fix 5 / fix-editorial 0 / wont-fix 1 / defer 0 / 継承 0（方針フェーズ: 実施）
fix内訳: adapter 3 / docs 2
R2: 新規 5 / fix 4 / fix-editorial 0 / wont-fix 1 / defer 0 / 継承 0（方針フェーズ: 実施）
fix内訳: adapter 3 / docs 1
R3: 新規 4 / fix 4 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 実施）
fix内訳: adapter 2 / docs 2
R3 の構造的対処: 7.2 の検知性質を「索引 × 変更の種類」の表のセルとしてのみ述べる形へ移した（ADR-009）。索引を限定しない散文の断定が3ラウンド連続で偽になったループを断つため。
R4: 新規 3 / fix 3 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 実施）
fix内訳: adapter 1 / docs 2
R4 の裁定: ADR-009 の規則の射程は runbook 7.2 に限る（コード側コメントへ広げると R1 で wont-fix にした「正本1＋参照2」の再来になる）。両列 green の行も表に載せる（ガードが何を検知しないかは運用者に必要な事実）。
| `rowRunner.integration.test.ts:92-101/検知力の欠落` | R5 | fix | 補助条件の部分一致が下限（`IS NOT NULL` 由来）だけで満たされ、due の上限脱落を検知していなかった。docs 12.5 が名指しした保証を支えていない。照合語を `next_run_at<` へ狭めた | 0 |
| `docs/runtime_cloudflare.md:451/照合語の引用` | R5 | fix-editorial | 上記の狭めに伴い表のセルが引用する綴りが古くなった（判定は不変） | 0 |

R5: 新規 2 / fix 1 / fix-editorial 1 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 省略 — 新規は独立した1件で fix、追随1件は綴りの同期）
fix内訳: adapter 1 / docs 0→休止
| `Limits:検知しているのは索引名だけ/断定の非限定` | R6 | fix | 3本目の `next_run_at<` アサーションは索引**制約**を見ており「索引名だけ」は実測で偽。6箇所の負の全称を削除（うち2箇所は真だが形式で落とした） | 0 |
| `rowRunner.integration.test.ts:100-105/SEARCH 行スコープの理由` | R6 | fix | 「wider match なら通る」が偽（`next_run_at<` はプラン全体にも現れない）。ブロード照合時代の残骸 | 0 |
| `rowRunner.integration.test.ts:90/not.toContain("SCAN") の形骸化` | R6 | wont-fix | AC-3 が要求しており、単独赤になれないのは構造的（単表・副問合せ無しの文では access 行が1本）。守っているのは検知力ではなく失敗メッセージの明示性。「単独赤の変異は無い」と書き足すと5件目の負の全称になるため、事実は progress.md に記録した | 0 |
| `schema/plan.ts:実測マトリクス/ドキュメント複製` | R1 | fix | **判定を反転。** R1 の前提「3箇所とも実測で真」が R5 の狭めで崩れ、同一断定が同時に偽になった。是正形は R1 が否定した「正本1＋参照2」ではなく「コード側で検知範囲を述べるのをやめる」（ADR-010） | 1 |

R6: 新規 3 / fix 2 / fix-editorial 0 / wont-fix 1 / defer 0 / 継承 0（方針フェーズ: 実施）+ R1 判定の反転 1（`schema/plan.ts:実測マトリクス/ドキュメント複製` を wont-fix → fix）
fix内訳: adapter 3 / docs 0→休止（R5 で fix ゼロ。R6 の docs 側の変更は adapter 観点の指摘 B-001 の射程として行ったもの）
R6 の構造的対処: 「ガードの検知範囲についての負の全称」を1クラスとして特定し、コード側コメントの8箇所から物理的に削除した（ADR-010）。生息地を 7.2 の表だけに絞る。6ラウンド連続で偽になったのはすべてこのクラスで、肯定形の per-index セルは一度も偽になっていない。
R6 の裁定: 冒頭コメントに残った `the only thing that detects …` は「変更の種類の分類」に対する断定＝(b) なので削除。跡地に置いた対象のみの1文（"This measures the plan of …"）は ADR-010 が許す (a) の形で、後続文の係り先を保つため残す。
| `ADR-010:規則と実装の食い違い` | R7 | fix | 規則側を精密化して閉じる（方向 B）。偽と判定された8件のうち7件が負の全称・1件が索引非限定の散文で、**per-index セル形式が偽になった実績は0件**。ADR-010 の Context と Consequences は元から負の全称に限定されており、Decision の1文だけが自 ADR 内の外れ値だった＝緩和ではなく自己整合の回復。新 Decision は「1つ以上の 7.2 セルに解決できる文だけ書いてよい。クラス量化は書かない」という1文単位で判定可能な述語 | 0 |
| `両EQPテスト:削除の副作用/指示語の宙吊り` | R7 | fix | 「cannot carry that on its own」の先行詞が R6 の削除で消えた。指示語を名指しへ置換 | 0 |
| `.thread/84/adr.md:ADR-009 と ADR-010 の矛盾` | R7 | fix | ADR-009 末尾の免除の本体（自ファイルの射程を自分の文で述べる）は方向 B と両立するので残し、「負の全称に限り ADR-010 が上書きする」1行を両側に置く | 0 |
| `rowRunner.integration.test.ts:15-20/セル未対応の検知断定` | R7 | fix | 突き合わせで検出。索引の削除・改名について「このテストも赤になる」と検知結果を述べているが、その変更種別が 7.2 に行を持たず ADR-010 (3) を満たしていなかった。**閉じ方は「コメントから落とす」ではなく「7.2 に行を足す」を採った** — 断定は R2 の実測と一致していて偽ではなく、実測はあるがセルになっていないだけなので、落とすより足すほうが情報が増える。削除・改名の2行を独立に実測して追加（両行とも再武装=赤 / claim=赤）。判別式 (2) は、改名を「改名一般」ではなく実測に使った綴り `*_runnable_v2` として行に書くことで満たした | 0 |

R7: 新規 4 / fix 4 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 実施）
fix内訳: adapter 3 / docs 1（7.2 の表に実測行を3つ追加。docs 側の fix は R5 以来）
R7 の突き合わせ: 規則（ADR-009 / ADR-010）と実在の記述を1文・1セルずつ対にして照合した（コード側4ブロック49文 + 7.2 散文23文 + 7.2 の表60セル = 132件）。判別式の対象は16文で、**許可16 / 禁止0 = 不一致ゼロ**（上記1件を閉じた後）。7.2 の60セルは未実測ゼロ、散文に索引非限定の検知断定ゼロ。7.2 へ足した3行は「claim の `SELECT` が leased status をバインドへ戻す」（再武装=緑 / claim=赤。`rowRunner.ts:196-198` の解決先）と、上記の削除・改名の2行である（実測は `.thread/84/progress.md` レビュー7周目の2節）。
R7 の裁定: 方向 (B) を採用。「規則をコードに合わせて緩める」形に見えるが、(i) R1→R6 の反転原因は負の全称であってマトリクスではない、(ii) ADR-010 の Context/Consequences は元から負の全称限定、(iii) 禁じるべき本質は真偽ではなく検証可能性（(index, 綴り) に解決できない文は原理的に測れない）— の3点で後退ではないと判定した。R6 のコミットメッセージ「8箇所から物理的に落とす」は履歴で訂正できないため、ADR-010 の追記に「その文は負の全称についてのみ真」と記録する。

R8: 新規 0 / fix 0 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 省略 — 指摘ゼロ）
fix内訳: adapter 0→完了候補 / docs 休止（R5 以降）
R8 は adapter 観点が DO プール上で変異9パターンを走らせ、EQP アサーション3本の検知力と docs 記述の一致を独立に確認したうえでの指摘ゼロ。休止観点があるため、次ラウンドは General Review 1体の確認ラウンドとする。

| `.thread/84/testing.md:確認項目/期待値の追随漏れ` | R9 | fix-editorial | 8ラウンドのレビューでコードが変わり、grep の期待件数・検索語・レポーター指定が最終状態と食い違って偽の赤を出す状態だった。全15 `api` 項目を実行して期待値を実測へ揃えた（修正 diff は testing.md の行に閉じる） | 0 |

R9: 新規 2 / fix 0 / fix-editorial 2 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 省略 — 新規2件が独立・同一ファイル内の期待値訂正で fix-editorial）
fix内訳: general 0（fix ゼロ）/ adapter 休止 / docs 休止
R9 は休止観点を含む確認ラウンド（General Review 1体）。**受け入れ基準 AC-1〜AC-13 の 13件すべてが満たされていることを1件ずつ検証**し、Blocker ゼロ。`fix` ゼロのラウンドを観測したのでレビューループ完了。

## 完了宣言

R9: 新規 2 / fix 0 / fix-editorial 2 / wont-fix 0 / defer 0 / 継承 0
→ **APPROVED**（`fix` ゼロ。`fix-editorial` 2件は適用済みで品質ゲート緑）

- 全9ラウンド。初回ブロッカー 3件（重複を畳んで 2件）
- 見送り: wont-fix 2件（`schema.integration.test.ts:51-58/案内の追随漏れ`、`rowRunner.integration.test.ts:90/not.toContain("SCAN") の形骸化`）/ defer 0件
- R1 の wont-fix 1件（`schema/plan.ts:実測マトリクス/ドキュメント複製`）は R6 で前提が崩れ fix に反転済み
- 起票: #87（`spec/testcases/async/outboxDelivery.md` の同型の断定。plan.md の未解決事項 P-001 の引き継ぎ先）
