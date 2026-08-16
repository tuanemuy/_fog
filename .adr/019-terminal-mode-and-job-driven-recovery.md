# 019. 前進不能が確定した cross-DO saga は終端モードへ入って自ら回収し、operator の入口は再投入1本に統一する

## ステータス

承認済み

`.adr/013-do-local-outbox-and-alarm-relay.md` の第2項の次の2点を supersede する（**それ以外は有効である** — `outbox_events` を別表にする決定・共通化する規約4つ・揃える列・`quarantined` の恒久保持は動かない）。

- **「分離する規約は3つで全数である」という数**。`poison` を恒久保持にしたことで prune の対象集合が2表で対応し、値域の差から対象集合の差が導かれなくなったので、**分離する規約は2つになる**。
- **「`jobs` は終端2値（`done` / `poison`）の両方を消す」という事実の断定**。**消すのは `done` だけになる。**

## コンテキスト

cross-DO saga（新規登録 / SSO 連携 / 連携解除 / credential 変更 / 退会）の前進ジョブが前進不能に達したとき、`.adr/004` 以来の規則は「`terminal_reason` を残して `poison` にし、operator 経路へエスカレーションする」という一様な終端だけだった。この形は「認可はどの中間状態でも開かない」ことは満たすが、**残った中間状態（孤児写像・予約行・`change_state` が立った行）を誰も回収しない。**

回収を後から足すときに、独立した3つの障害があった。

1. **「前進を再試行しない」と決めたことを次の起動が読める形が無い。** `poison` は実行可能集合の外なので、`poison` に落ちた行は二度と起きない。一方、回収の段を実行するには起き続ける必要がある。しかも印の置き場として自然に見える `operations` 表は **User Data DO にしか無い**ので、Identity Directory bucket が所有する `resume-signup` / `resume-credential-change` では成立しない。
2. **operator が残渣を消す材料を持てない。** 残渣を消すエントリはすべて `callerToken` を必須ガードに持ち、その値を返す口は当該利用者の有効なセッションを要する経路だけである。`terminal_reason`・運用画面・メトリクスへ出すことは（出せば `operationId` との組み合わせで任意アカウントの写像を消せるので）禁じられている。
3. **一様な終端の記録が prune で消える。** `jobs` の prune は `done` と `poison` の両方を保持期間で削除する。残渣は恒久的に残るのに記録だけが消えるので、「黙って中間状態を残す」を選ばないという原則が prune によって破れる。

## 決定

- **前進不能が確定したジョブのうち、後始末の段が実在するものは、その場で `poison` にしない**（実在しないもの — 後始末を持たない `kind` と、巻き戻せない状態の行 — は従来どおりその場で `poison` になる。どの行に段が実在するかの正本は `spec/recovery/index.md`）。同じジョブ行の `terminal_reason` を**前倒しで書いて**（`status` は `pending` のまま、`attempt` を 0 に戻す）**終端モード**へ入れ、後始末（自動回収）の段を実行する。後始末が焼き切れるか材料を見失ったときに初めて `poison` へ落とす。**`status IN ('pending','running')` かつ `terminal_reason IS NOT NULL` が終端モードの定義であり、印と前進の駆動が同じ1行にある**ので、印だけが失われる／残るという非対称が構造的に生じない。列は既に両 DO クラスの `jobs` にあるので、`operations` 表の非対称も回避できる。
- **回収の入口は operator ではなくジョブ行である。** operator に開くのは `list-poisoned-jobs`（発見）と `requeue-poisoned-job`（再投入）の2本だけとし、**残渣を直接消すエントリを operator に開かない。** operator の仕事は「原因を解消してジョブを再投入する」ことであり、材料（`callerToken` / `locators` / `targetLocators`）は再投入されたジョブが自分で読む。これで `callerToken` を運用面へ出す必要が消える。
- **`jobs` の prune は `done` だけを消し、`poison` は恒久保持する。** 束縛の相手が設定値ではなく operator の反応時間なので、保持期間の不等式としては書けない（`outbox_events` の `quarantined` と同じ論拠）。帰結として prune の対象集合が2表で対応し、`jobs` と `outbox_events` の「分離する規約」は3つから2つになる。
- **User Data DO を実体化してよいのは登録 saga の phase 2（`initialize-account`）だけとし、migration ゲートの初期化分岐をそこへ限定する**（射程は User Data DO であり、Identity Directory bucket には掛けない — bucket 名は利用者入力から独立で有界だからである）**。** 回収が未初期化の User Data DO を呼びうる（phase 2 が一度も成功していない saga の終端）ため、この限定が無いと**回収そのものが空の DO を作る**。空 DO は写像を持たないので operator の bucket 走査からも到達できず、回収経路を設計しても対象を列挙できない。

段の順序・材料の寿命・`terminal_reason` の値域・RPC エントリの評価順序・不変条件・機械検証の正本は `spec/recovery/index.md` である。本 ADR は判断とその理由だけを記録する。

## 検討した代替案

**`poison` に落としたうえで、回収を別の `kind` の新しいジョブに担わせる** — 印の問題は消えるが、`jobs.kind` が増え（3種の回収ジョブ）、その投入点が「終端の瞬間」になるので `poison` へ落とすトランザクションが別の行を書くことになる。しかも新しいジョブは自分の材料の所在を payload で運ぶしかなく、材料は `callerToken` を含むので `jobs.payload` の衛生規則（PII と再利用可能な秘密を入れない）に正面から反する。棄却。

**`operations.phase` に終端値を足して印にする** — `operations` は User Data DO にしか無いので、Identity Directory bucket が所有する2種で成立しない。棄却。

**予約行 / mapping 行に印の列を足す** — `resume-link`（User Data DO 所有）に効かず、印の置き場が `kind` ごとに割れる。割れると回収の段を1つの形で書けなくなる。棄却。

**operator に残渣削除エントリを開き、`callerToken` を運用面へ渡す** — `operationId` は未認証経路のログへ出してよい値であり、`callerToken` も出れば binding 到達性とログ閲覧権限の組み合わせで任意の完了済みアカウントの写像を `status` 非依存に削除できる。#34 が明示的に禁じた経路をそのまま開くので棄却。

**`poison` の保持期間を長く取って prune を維持する** — 束縛の相手が operator の反応時間なので、どんな値を選んでも「消える窓」が残る。値の選択で閉じない性質を値で閉じようとする形なので棄却。

## 影響

- `jobs` の状態遷移に「`pending` かつ `terminal_reason` 非 NULL」という読みが1つ増え、ジョブ本体に段を選ぶ分岐が1つ増える。**その分岐の形と、どの `kind` / 状態が後始末の段を持つかは `spec/recovery/index.md` が持つ。**
- `poison` 行が自動で減らなくなる。10 GB に算入し、減らす手段は再投入と operator の明示削除の2つだけになる（`quarantined` と同じ運用制約）。**増加が有界であることは無条件では言えない** — 新規登録の起点は未認証なので、発信元単位のレート制限（transport 境界の責務）が無ければ `poison` を積める主体が存在する。限界の記載は `spec/recovery/index.md`。
- 予約 TTL の下限が上がる（右辺に後始末の総経過時間が加わる。式の正本は `spec/recovery/index.md`）。前進も後始末も焼き切れた saga が canonical をその分だけ長く握る。**新しい運用値は1つも足していない。**
- migration ゲートに分岐が1つ増え、初期化分岐だけが呼び出し元の業務書き込みと同じトランザクションで確定する。**副産物として、正しく署名された・存在しない `userId` のセッションが空の User Data DO を作る挙動（#37 のブラウザ検証で実測された）が構造的に消える。**
- operator 向けの RPC エントリが2本増える（`list-poisoned-jobs` / `requeue-poisoned-job`）。到達制御・監査・件数上限の実体は #38。
