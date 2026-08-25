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
