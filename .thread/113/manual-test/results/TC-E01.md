# TC-E01: 存在しないトピック ID で新規作成画面に直アクセスする

**結果**: PASS
**対応する受け入れ基準**: AC-8（不在側）
**セッション**: verify-tc-e01

## 実行ログ

| # | 操作 | 期待結果 | 実際の結果 | 判定 |
|---|------|---------|-----------|------|
| 1 | `/topics/nonexistent-topic-113/documents/new` に直アクセス | 通常のページ描画（500 系に化けない） | HTTP `200` / `content-type: text/html`。エラー画面ではない | PASS |
| 2 | 文言と「保存」ボタンの有無を確認 | `トピックが見つかりませんでした` / `削除されたか、URL が正しくない可能性があります。` / `トピック一覧へ戻る`（href=`/topics`）。保存ボタンなし。見出しと戻り矢印は残る | `innerText` に3文言すべて出現。`トピック一覧へ戻る` の href=`/topics`。「保存」を含む button は **0個**。`heading "新しいドキュメント" [level=2]` と `link "トピックへ戻る"` は描画されている | PASS |
| 3 | 「トピック一覧へ戻る」を選ぶ | `/topics` に遷移 | `location.href` = `http://localhost:3000/topics`、`heading "トピック" [level=1]` と `link "読書ノート 1 件のドキュメント"` | PASS |

## 観測した画面文言（全量）

```
タイムライン
トピック
検索
ゴミ箱
設定
fog
新しいドキュメント

トピックが見つかりませんでした

削除されたか、URL が正しくない可能性があります。

トピック一覧へ戻る

-
TanStack Router
```

## その他の観測

- console に error レベルのログなし（vite の接続ログと React DevTools の案内のみ）
- **ゴミ箱内トピック側は本項目の対象外**（トピック削除の UI 導線が無く `/trash` はプレースホルダのため、ブラウザで再現不可）。担保先は `getTopicName.integration.test.ts` の `raises NotFoundError for a topic in the trash`
