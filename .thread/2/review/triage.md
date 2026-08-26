# 指摘台帳 — Issue #2 / PR #88

判定は `fix`（コード・テスト・挙動に触る修正）/ `fix-editorial`（コメント・ドキュメントの文言のみ）/ `wont-fix`（直さない）/ `defer`（別 Issue で対応）。
照合キーは Key（ファイル＋シンボル＋問題カテゴリ）。指摘 ID はラウンドごとに振り直されるため照合に使わない。

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `adapters/cloudflare/stores/memoRepository.ts:findTimelineAround/アンカー着地位置` | R1 | fix | 日付ジャンプ経路は targetMemoId=null でスクロールが発火せず、指定日より新しい24件が上端に来る（AC-4 未達） | 0 |
| `apps/web/app/components/timeline/TimelineFeed/index.tsx:TimelineFeed/フォールバック未実装` | R1 | fix | trashed / notFound で通常タイムラインへ引き直さず空リスト表示。通知文と画面が矛盾（AC-5 未達） | 0 |
| `apps/web/app/components/timeline/TimelineBoard/index.tsx:sentinel effect/無限リトライ` | R1 | fix | loading が effect 依存に入り失敗のたび observer 再武装。閉じたリトライループで手動リトライが押せない | 0 |
| `adapters/cloudflare/stores/memoRepository.ts:resolveAnchor/アンカー解決規則` | R1 | fix | spec とポート JSDoc が要求する「指定日の先頭位置（無ければ最近接）」の日単位規則が脱落。keyword も渡していない（W-001 と W-012 を統合） | 0 |
| `domain/memo/ports/memoRepository.ts:findById/契約テスト欠落` | R1 | fix | 呼び出し元・テストとも0件で「active のみ / trashed は null」の保証が未検証 | 0 |
| `domain/memo/entity.ts:MemoRevision.reconstruct/未使用・未検証` | R1 | fix | 参照0件かつ対応テスト無し。削除ではなく RehydrationError の1ケース追加で他の遷移メソッドと揃える | 0 |
| `application/memo/postMemo.ts:PostMemoInput/識別子の二重表現` | R1 | fix | userId と actor.userId が独立で後者は DO 側で黙って破棄。不一致が型で表現可能な状態 | 0 |
| `domain/memo/valueObject.ts:MemoBody.maxLength/未使用の公開API` | R1 | fix | 参照0件。spec が要求するのは create / equals のみで、auth 側の先例とも整合しないため内部定数に留める | 0 |
| `application/memo/__tests__/helpers.ts:seedTimeline/JSDoc不一致` | R1 | fix-editorial | 「one millisecond apart」が実装と食い違う。JSDoc 行のみで閉じる（W-006 と W-009 を統合） | 0 |
| `apps/web/app/components/timeline/schema.ts:TimelineSearch/3状態の排他表現` | R1 | fix | URL 3状態が独立 optional で、seed と loadMore の母集団が食い違いカーソルの連続性が崩れる（W-007 と W-019 を統合） | 0 |
| `application/memo/__tests__/jumpToDate.integration.test.ts:TC-jumpToDate-003/004/005/アサーション不足` | R1 | fix | items.length > 0 のみで「最も近い」規則を検証していない。常に最新を返す実装に退行しても緑 | 0 |
| `apps/web/app/components/timeline/TimelineBoard/index.tsx:PAGE_SIZE/既定ページサイズの重複` | R1 | fix | 初期ページと追加読み込みが別リテラルで偶然一致。重複に理由がない | 0 |
| `adapters/cloudflare/stores/__tests__/:EXPLAIN QUERY PLAN/索引プラン未固定` | R1 | fix | schema/plan.ts の JSDoc が名前突き合わせでは退行を捕まえられないと明文化し既存2本の先例がある。DESC 2列の部分索引＋行値比較は最も壊れやすい | 0 |
| `adapters/cloudflare/search/projection.ts:writeEntry/素のError` | R1 | fix | CodedError でないため mapDbError の外から呼ぶ経路で素の Error が RPC 入口まで抜ける（adapter→application の翻訳規約の穴） | 0 |
| `adapters/cloudflare/stores/memoRepository.ts:mapDbError/DataIntegrityError未検証` | R1 | fix | ポートが宣言する SystemError(DataIntegrityError) の3分岐がテスト0件。分岐順の前提が壊れても型でも lint でも捕まらない | 0 |
| `adapters/cloudflare/schema/userData.ts:USER_DATA_TABLES/用途制限の未記載` | R1 | fix-editorial | 名簿にシャドー4本を載せた判断自体は妥当。「観測突き合わせ専用」の一文を JSDoc に足すだけで閉じる | 0 |
| `apps/web/app/components/timeline/TimelineFeed/index.tsx:requireUserId/guard外` | R1 | fix | 既存先例は guardStreamedRender の中で呼ぶ。現状は redaction とログを迂回する経路が1本残る | 0 |
| `apps/web/app/components/timeline/TimelineBoard/index.tsx:draft/再レンダー範囲` | R1 | fix | draft が controlled でリスト所有者にあり、MemoEntry 未 memo 化のため打鍵ごとに全件が parseMemoBody を通る | 0 |
| `apps/web/app/routes/_app/index.tsx:renderTimeline/inputValidator` | R1 | fix | 他の全 server function は validateInput を通す。ここだけ生 parse で不正 body が 422 でなく 500 になる。/_serverFn から直接到達可能 | 0 |
| `apps/web/app/components/timeline/TimelineBoard/index.tsx:jumpTo/keyword脱落` | R1 | fix | jumpTo が search を置き換えるため keyword が消える。ADR-007 は併存を否定しておらず、JumpToDateInput.keyword の配線が呼び出し元を失う | 0 |
| `apps/web/app/components/timeline/TimelineBoard/index.tsx:日付入力/onChange遷移` | R1 | fix | 未完成入力（空値）で jumpTo("") が走り「最新へ戻る」と同じ遷移になる。再マウントで焦点も飛ぶ | 0 |
| `apps/web/app/components/timeline/TimelineBoard/index.tsx:addPending/絞り込み中の楽観挿入` | R1 | fix | 投稿欄は filtering / positioned でも押せるのに addPending がビューを見ず、属さないリストの先頭に出て黙って消える | 0 |
| `apps/web/app/components/timeline/TimelineBoard/index.tsx:snapshot再ベース/読み込み済みページ破棄` | R1 | fix | 再ベース条件が snapshot !== seed のみで invalidate 後も loaded を必ず捨てる。深くスクロール後に投稿すると 50 件まで縮む | 0 |
| `apps/web/app/components/timeline/TimelineBoard/index.tsx:遷移中フィードバック` | R1 | fix | pendingComponent: () => null かつ Suspense マウント済みで、絞り込み・ジャンプ確定から新リスト到着まで画面が無反応 | 0 |
| `apps/web/app/components/timeline/TimelineBoard/index.tsx:groupByDay/テスト欠落` | R1 | fix | 「ページ境界が1日の途中でも見出しが割れない」保証が島の非公開関数にあり検証不能。状態分岐もテスト無し | 0 |
| `apps/web/app/presentation/errorDisplay.ts:renderBusinessMessage/memoコード未訳` | R1 | fix | transport 上限 20,000 のため 10,001〜20,000 は必ずドメインで倒れ、英語メッセージが全面日本語の画面に出る | 0 |
| `.thread/2/adr.md:投稿欄アイコン配置/乖離未記録` | R1 | fix-editorial | 送信ボタン右配置・音声入力の非実装を ADR-007 / ADR-008 のどちらも覆っていない。UI は変えず記録だけ足す | 0 |

## ラウンドブロック

R1: 新規 27 / fix 23 / fix-editorial 4 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 実施）

fix内訳: domain 5 / usecase 3 / infrastructure 5 / frontend 14

（指摘30件を重複統合して27 Key。W-001＝W-012、W-006＝W-009、W-007＝W-019）

## R2 の指摘

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `timeline/schema.ts:timelineViewKey/repo-hygiene` | R2 | fix | 生 NUL 3箇所でファイルが binary 判定になり、トランスポート境界の定義がレビュー不能（メインで od -c / file により実在確認） | 0 |
| `timeline/TimelineBoard/index.tsx:composer/複数行入力` | R2 | fix | PAGE-timeline-001「Markdown軽装飾整形」と S-TL-02 エッジケース・TC-05 手順1 が複数行入力を前提とし `<input type="text">` では到達不能。ADR-009 は左右配置と音声入力のみを覆う | 0 |
| `timeline/memoText.tsx:parseMemoBody/コードブロック未対応` | R2 | fix | PAGE-timeline-001 が Markdown 軽装飾整形を要求し TC-05 手順2 が「記号が生テキストで見えない」を明記。postMemo の「構造の解釈はしない」は保存側の規定で表示を免責しない | 0 |
| `stores/memoRepository.ts:resolveAnchor/フォールバック最近接の非対称` | R2 | fix | 古い側の距離が必ず ≥ DAY_MS、新しい側は ≥ 0 のため隣接日が両側にあると例外なく新しい側。spec「前後で最も近い」と不一致 | 0 |
| `stores/memoRepository.ts:resolveAnchor/24時間窓の境界テスト欠落` | R2 | fix | 既存テストは同日08:00と翌日00:30のみで `<`→`<=` の取り違えを検出できない | 0 |
| `application/memo/jumpToDate.ts:JumpToDateInput.date/呼び出し規約の未記載` | R2 | fix-editorial | 「日の終端を渡す」規約が公開入口の JSDoc に無い。挙動変更不要 | 0 |
| `application/memo/__tests__/jumpToDate.integration.test.ts:TC-003/コメントの数値相違` | R2 | fix-editorial | `endOfDay(2)-dayOf(1)` は `2*DAY-1`。コメントが実測と逆 | 0 |
| `application/memo/__tests__/getTimeline.integration.test.ts:limit境界/test-coverage` | R2 | fix | フィクスチャ3件で Math.min(limit,3) 期待のため上限100・既定50が実効未検証 | 0 |
| `application/memo/__tests__/jumpToDate.integration.test.ts:endOfDay合成経路/test-coverage` | R2 | fix | AC-4 の中心が endOfDay×resolveAnchor の未検証な継ぎ目に乗る | 0 |
| `application/memo/postMemo.ts + userDataDurableObject.ts:spec-drift` | R2 | defer | spec の持ち分（共通事項の now 解決点・入力DTO表）の変更は spec-revise の領分で plan.md のスコープ外。**Issue #89** で追跡 | 0 |
| `search/__tests__/projection.integration.test.ts:hits/test-effectiveness` | R2 | fix | `hits()` が join 経由のため孤児 FTS 項目を構造的に観測できず、削除経路で projection の保証が空振り | 0 |
| `userDataDurableObject.ts:readTimelineAroundDate/dateMs 未検証` | R2 | fix | 他3入口が VO 再構築や assertTimelineLimit を通すなか dateMs だけ new Date() へ素通し。NaN が静かに0件になる | 0 |
| `schema/userData.ts:memo_revisions PK/test-coverage` | R2 | fix | 「履歴線形性の最終防衛線」を守るテストも型も無い | 0 |
| `timeline/TimelineBoard/index.tsx:scrolledTo/state-model` | R2 | fix | useRef が島の寿命ぶん持続し、戻るで同一アンカーへ再訪するとスクロールしない（AC-5 が半分だけ成立） | 0 |
| `timeline/TimelineBoard/index.tsx:loadError/方向の欠落` | R2 | fix | retryLoad が無条件で loadMore("older")。newer の失敗が older センチネルまで武装解除する | 0 |
| `timeline/TimelineBoard/index.tsx:formState.error/描画位置` | R2 | fix | 投稿欄は下端 fixed・エラーはリスト最上部で、P-04「投稿失敗」状態が視覚的に届かない | 0 |
| `timeline/format.ts:selectTimelineBody/date+キーワード無しの空状態` | R2 | fix | case "date" が keyword を見ず常に noMatch。P-04 が別状態として列挙する「空」と「絞り込み結果0件」を取り違える | 0 |
| `timeline/format.ts:mergeTimelineItems/連続性検査の欠落` | R2 | fix | seed と既読が重ならない再読で穴が恒久化する。判定は id 集合の交差1つで閉じる | 0 |
| `timeline/TimelineBoard/index.tsx:useOptimistic/楽観行の寿命` | R2 | fix | ローダーが未 await の RSC promise を転送するため invalidate 解決と seed 到着に隙がある | 0 |
| `timeline/TimelineBoard/index.tsx:newer-load/上方向スクロール駆動の不在` | R2 | fix-editorial | **メイン判断**: `spec/pages/index.md#P-04` の機能一覧は「無限スクロールで過去分を読み込み」に限定され、上方向スクロール駆動を要求するのは TC-07 手順2 の1行だけ。正典である画面仕様が勝ち、上方向スクロール駆動の追加は P-04 への spec-revise が必要でスコープ超え。継続手段が両方向にあれば満たすと判定し ADR 記録で閉じる | 0 |
| `timeline/format.ts:DAY_LABEL/年の欠落` | R2 | fix | P-04・S-TL-02 の例が「2026年7月20日」、TC-03 の期待も同形の見出し | 0 |
| `timeline/TimelineBoard/index.tsx:jumpTo/範囲外日付` | R2 | fix | jumpTo が長さ0のみ弾くため6桁年が URL に載り、ビューは head・DateField はその値を表示し続ける | 0 |

R2: 新規 22 / fix 17 / fix-editorial 4 / wont-fix 0 / defer 1 / 継承 0（方針フェーズ: 実施）

fix内訳: domain 2 / usecase 2 / infrastructure 3 / frontend 10

（R1 台帳の27 Key と完全一致するものは0件。`resolveAnchor` / `jumpTo` / `schema.ts` は同ファイル・同シンボルだが問題カテゴリが別のため新規審議）

## R3 の指摘

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `stores/memoRepository.ts:resolveAnchor + timeline/format.ts:dayJumpAnchor/半開窓下端の1msオフバイワン` | R3 | fix | 窓は `(at-DAY_MS, at]` で下端は窓の外なのに古い側を `windowStart - posted_at` で測るため真の距離より 1ms 小さく、「等距離なら新しい側」が到達不能。R2 Key（古い側が DAY_MS 丸ごと負担）は修正済みで別欠陥 | 0 |
| `timeline/schema.ts:MEMO_BODY_MAX_LENGTH/validation-boundary` | R3 | fix | `z.string().max()` は UTF-16 単位、ドメインはコードポイント。非 BMP の 10,001 CP が transport で倒れ BusinessRuleError に届かない | 0 |
| `stores/memoRepository.ts:findTimelineAround/端アンカーの予算配分` | R3 | fix | 固定配分は spec 違反ではない（TC は件数を要求しない）ので挙動は変えず、JSDoc に Limit を併記＋件数テスト1件（CLAUDE.md「限界を併記 or テスト」） | 0 |
| `__tests__/jumpToDate.integration.test.ts:TC-014/limit検査順の未固定` | R3 | fix | seed 付きのため `assertTimelineLimit` が早期 return より後ろへ動いても緑。showMemoInTimeline / getTimeline は塞いでおり jumpToDate だけ非対称 | 0 |
| `application/memo/jumpToDate.ts + rpc.ts:ADR参照/doc-reference` | R3 | fix-editorial | `spec/adr/006-memo-fulltext-update.md` が実在し番号衝突。既存作法（`.thread/N/adr.md ADR-0XX`）へ揃える | 0 |
| `search/projection.ts:module-JSDoc/docs-accuracy` | R3 | fix-editorial | sqlite3 で実測: 本体行が旧値なら通常 DELETE でも索引は正しく消える（本体行を先に消した場合のみ孤児）。無条件断定は誤り。**spec/database/index.md の同文言は Issue #89 へ defer** | 0 |
| `application/memo/__tests__/helpers.ts:searchIndexHits/test-effectiveness` | R3 | fix | join probe は孤児 FTS 項目を構造的に隠す。JSDoc も同 PR 内の記述と正反対。search_fts 書き込みだけが外へ出る分割リグレッションを検出できない | 0 |
| `stores/memoRepository.ts:timelineSideStatement/docs-accuracy` | R3 | fix-editorial | 「literal は部分索引の述語に合わせるため」の断定を、同 PR のテストコメントの実測（バインドでも当たった）が否定している | 0 |
| `docs/runtime_cloudflare.md:365/docs-staleness` | R3 | fix-editorial | 「EXPLAIN QUERY PLAN テストは2本」の閉じた列挙が本 PR の3本目追加で陳腐化 | 0 |
| `__tests__/durableObject.integration.test.ts:809-812/docs-accuracy` | R3 | fix-editorial | 「dateMs が唯一の非 VO 入力」は誤り（limit / keyword / direction も非 VO）。理由を「静かに空ページへ倒れるか否か」へ言い換える | 0 |
| `MemoEntry/index.tsx:38/memoElementId の二重定義` | R3 | fix | 要素 id を `memoElementId()` を通さず自前テンプレートで生成。日付見出しは `dayElementId` を通しており片肺。壊れても例外は上がらずスクロールだけ黙って止まる | 0 |
| `TimelineBoard/index.tsx:677/スペーサー高さの非追従` | R3 | fix | コンポーザーは fixed ＋ max-h-[30vh] まで伸びるのにスペーサーは h-[130px] 固定。長い下書き中は最後のメモが隠れスクロールでも出せない | 0 |
| `TimelineBoard/index.tsx:518-530/keyword入力の再マウント` | R3 | fix | 同ファイルの `DateField` が JSDoc で逆の作法を明記済み。同一ファイル内に相反する2作法が並ぶ | 0 |
| `TimelineBoard/index.tsx:rebaseList/appendPage/テスト欠落` | R3 | fix | カーソル生存と重複除去という「穴・重複が生まれる箇所そのもの」が島内の非 export でテスト0件 | 0 |
| `routes/_app/index.tsx:31-35/staleTime の DEV 分岐` | R3 | fix-editorial | 挙動は正しい（`__root.tsx` と `docs/frontend_implementation_example.md` の家の作法）。欠けているのはコメントに理由が無い点のみ | 0 |
| `TimelineBoard/index.tsx:draft/再レンダー範囲` | R3 | fix（継承） | **R1 台帳と Key 完全一致**。R1 の fix（MemoEntry の memo 化・groups の useMemo）で決着済みにつき再審議しない | 1 |

R3: 新規 15 / fix 9 / fix-editorial 6 / wont-fix 0 / defer 0 / 継承 1（方針フェーズ: 実施）

fix内訳: domain 2 / usecase 2 / infrastructure 3 / frontend 8

補足: `spec/database/index.md` の FTS5 記述の誤り（W-006 の spec 側）は **Issue #89 へコメントで合流**（同じ「spec が実装・実測に追いついていない」テーマのため新規起票せず束ねた）。
また R3 修正後に残っていた「フロント側 `dayJumpAnchor` の真の等距離ケースが未固定」を追加委譲で埋めた（`listShape.test.ts` に1件。`+1` 無しの実装で赤になることを確認済み）。

## R4 の指摘

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `__tests__/jumpToDate.integration.test.ts + listShape.test.ts:equidistant/test-accuracy` | R4 | fix-editorial | 「等距離」を名乗るテストが R3 の `+1` 補正後は 1ms ずれており、タイブレーク分岐を通っていない（真の等距離は隣のテストが押さえている）。名前と検証内容を一致させる | 0 |
| `.thread/2/progress.md:staleness` | R4 | fix-editorial | 反映済みレビューの列挙が R2 で止まり R3 が抜けている | 0 |
| `__tests__/jumpToDate + showMemoInTimeline.integration.test.ts:limit100/test-coverage` | R4 | fix | `limit: 100` の上限テストが3件フィクスチャのままで予算配分に頭打ちが入っても緑。getTimeline だけ R3 で塞がれており非対称 | 0 |
| `stores/memoRepository.ts:timelineSideStatement/jsdoc-partial-index` | R4 | fix-editorial | R3 の訂正が振れすぎた。実測ではバインド版が部分索引に当たるのは束縛値が `'active'` のときだけで、値なし prepare・別値では SCAN + TEMP B-TREE へ落ちる | 0 |
| `spec/database/index.md:search_fts/delete-claim` | R3 | wont-fix（→ defer #89） | **R3 で Issue #89 へ defer 済み**（#89 にコメント追記済みをメインが確認）。レビュアーが「未追記」と書いたのは、メインが `triage-keys.md` にこの Key を載せ忘れたため。R4 で `triage-keys.md` へ追加し再指摘を止める | 1 |
| `TimelineBoard/index.tsx + schema.ts:keyword上限/リテラル重複` | R4 | fix | `maxLength={200}` が `keywordField.max(200)` と独立リテラル。ずれると `.catch(undefined)` で絞り込みが静かに脱落する | 0 |

R4: 新規 5 / fix 2 / fix-editorial 3 / wont-fix 1 / defer 0 / 継承 1（**方針フェーズ: 省略** — Blocker ゼロ・7件・いずれも判定が一意に決まるためメインが直接仕分けた）

fix内訳: domain 1 / usecase 1 / infrastructure 1 / frontend 2

## R5 の指摘

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `TimelineBoard/index.tsx:loadMore/ビュー切替中の応答混入` | R5 | fix | 飛行中の追加読み込みの応答がビュー切替後のリストへ無条件に取り込まれ、絞り込み結果に非該当メモが並び、カーソルが別母集団のものに書き換わって欠落が生じる | 0 |

R5: 新規 1 / fix 1 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（**方針フェーズ: 省略** — 新規1件・独立・fix 系のため review-loop.md の省略条件に該当）

fix内訳: domain 0→休止 / usecase 0→休止 / infrastructure 0→休止 / frontend 1（継続）

網羅性の確認: TC カバレッジ 67/67、P-04 機能 7/7・状態 6/6 成立。

## R6 の指摘（Frontend のみ。他3観点は R5 の fix ゼロにより休止）

| Key | 初出 | 判定 | 理由（一行） | 再指摘 |
|---|---|---|---|---|
| `listState.ts:appendPage/ABA` | R6 | fix | ビューキー・ガードが A→B→A を通し、`staleTime: Infinity` でキャッシュされたルートを往復すると飛行中だった応答が素通りしてリスト途中が欠落する | 0 |

R6: 新規 1 / fix 1 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（**方針フェーズ: 省略** — 新規1件・独立・fix 系のため省略条件に該当）

fix内訳: domain 休止 / usecase 休止 / infrastructure 休止 / frontend 1（継続）

R5 修正の検証: `LoadError` のキー付き化と `setLoading` の前提はいずれも正しいと確認。`appendPage` のキーガードのみ ABA の穴が残っていた。

## R7 の指摘（Frontend のみ。他3観点は休止中）

指摘なし。

R7: 新規 0 / fix 0 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 不要 — 指摘ゼロ）

fix内訳: domain 休止 / usecase 休止 / infrastructure 休止 / frontend 0

R6 修正の検証: `epoch` が進む条件・上位集合のときに進めない判断・`loadMore` の依存配列、いずれも正しいと確認。
**アクティブ観点で fix ゼロ。休止中の観点があるため、次に General Review 1体の確認ラウンド（R8）を行う。**

## R8 の指摘（確認ラウンド — General Review 1体）

指摘なし。

R8: 新規 0 / fix 0 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 不要 — 指摘ゼロ）

fix内訳: general 0（休止した domain / usecase / infrastructure を横断で確認）

シナリオ: S-TL-01 / S-TL-02 / S-TL-03 いずれも UI から SQLite まで通しで成立。
受け入れ基準: AC-1〜AC-7 のうち充足 7/7。

## 完了

**確認ラウンド（R8）で fix ゼロを観測。レビューループ完了（APPROVED）。**

- 全8ラウンド。Blocker: R1 3件 / R2 3件 / R3 以降ゼロ。Warning: 27 → 19 → 16 → 7 → 1 → 1 → 0 → 0
- 台帳の総 Key 数: 72（fix 55 / fix-editorial 13 / wont-fix 1 / defer 2 / 継承 2）
- defer で起票・追記した Issue: **#89**（spec と実装・実測の食い違い2件を束ねた）
- wont-fix 1件: `timeline/TimelineBoard/index.tsx:newer-load/上方向スクロール駆動の不在`（ADR-014 で決着）

## R9 の指摘（スコープラウンド・Phase 4 戻り）

**対象:** `apps/web/app/presentation/errorDisplay.ts` / `apps/web/app/presentation/__tests__/errorDisplay.test.ts`

指摘なし。

R9: 新規 0 / fix 0 / fix-editorial 0 / wont-fix 0 / defer 0 / 継承 0（方針フェーズ: 不要 — 指摘ゼロ）

fix内訳: general 0（スコープラウンドのため全観点は起動しない。フルの fix ゼロは R8 で観測済み）

**スコープラウンドで fix ゼロ。APPROVED。再検証（Phase 4）へ進む。**
