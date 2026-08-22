# 既出判定（薄いビュー）— PR #72 / Issue #51

以下は判定済みの指摘。**再指摘しても判定は継承される**ので、同じ Key の指摘は挙げないこと。

| Key | 判定 | 追跡先 |
|---|---|---|
| `application/di/serverCloudflare.ts:MailSender/console固定` | wont-fix | ADR-004（#51 は dev アダプターまで。本番 provider は #12） |
| `spec/database/index.md:索引定義の是正` | defer | Phase 5 で spec 側 Issue を起票（#38 の件数上限決定の材料） |
| `apps/web/package.json:14/AC-15 pnpm start` | defer | ADR-022（#51 以前からの事象）。Phase 5 で起票 |
| `adapters/cloudflare/payloadDigest.ts:canonicalPayloadDigest/schema-intent` | wont-fix | ADR-013（正規形が `operations` に残ることは Consequences で受け済み。同期ハッシュも選択肢(2)で却下） |
| `apps/web/package.json:14/AC-15 wrangler をソース entry に直接走らせる形（dev / deploy 双方）` | defer | ADR-022。dry-run で deploy 側にも同じ根と確認。Phase 5 で起票 |
| `apps/web/wrangler.{staging,production}.toml.tpl:29/未確定の #NN` | wont-fix | 意図的なプレースホルダ。Phase 5 で実番号へ置換 |
| `CLAUDE.md:117/docs` | wont-fix | 本スキルでは CLAUDE.md を書き換えない。Phase 7 で提案としてユーザーへ |
