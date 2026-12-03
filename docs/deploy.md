# 公開と配信状況の確認（Cloudflare Workers）

サイトは Cloudflare Workers の1つの Worker（名前：`ren-homepage`）で公開する。役割は次の3つ。

| 役割 | 仕組み | 場所 |
| --- | --- | --- |
| サイトの配信 | Astro のビルド結果（`dist/`）を静的アセットとして配信 | `wrangler.jsonc` の `assets` |
| `/api/live` | KV に保存した配信状況を返す（60秒キャッシュ） | `worker/index.ts` |
| 配信状況の確認 | 3分おきの定期実行（Cron Trigger）で YouTube と Twitch を調べ、変わったときだけ KV に保存 | `worker/index.ts` の `scheduled` |

`/api/live` が返す内容：

```json
{ "live": true, "platform": "youtube", "url": "https://www.youtube.com/watch?v=…", "title": "配信タイトル" }
{ "live": false }
```

## 確認先の設定

`src/data/profile.yaml` から読む（Worker もこのファイルを使う）。

| 項目 | 内容 |
| --- | --- |
| `live_check.youtube_channel_id` | `UC` で始まるチャンネル ID。正しい形でなければ（空・ダミー）、SNS の YouTube の `id`（`@ren_kisaragi__`）からチャンネル ID を自動で調べて KV に保存する |
| `live_check.twitch_login` | Twitch のログイン名 |

両方で同時に配信中のときは YouTube を優先する。

## 必要な秘密情報（Worker のシークレット）

コードや GitHub には書かない。

| 名前 | 取得先 |
| --- | --- |
| `YOUTUBE_API_KEY` | Google Cloud コンソールでプロジェクトを作り、「YouTube Data API v3」を有効にして API キーを作る。キーの制限で「YouTube Data API v3」だけに絞る |
| `TWITCH_CLIENT_ID` | Twitch の開発者コンソール（dev.twitch.tv）でアプリを登録する（OAuth リダイレクト URL は `http://localhost` でよい、種類は「機密」） |
| `TWITCH_CLIENT_SECRET` | 上のアプリの「新しい秘密」で発行 |

どれかが未設定のときは、その配信先は「配信していない」扱いになる（エラーにはならない）。

登録はダッシュボード（Workers & Pages → `ren-homepage` → 設定 → 変数とシークレット）か、次のコマンドで行う。

```bash
npx wrangler secret put YOUTUBE_API_KEY
```

```bash
npx wrangler secret put TWITCH_CLIENT_ID
```

```bash
npx wrangler secret put TWITCH_CLIENT_SECRET
```

## 公開の手順

### GitHub 連携（push で自動デプロイ）

1. Cloudflare ダッシュボード → Workers & Pages → 作成 → 「Git リポジトリをインポート」で REN_HP を選ぶ
2. ビルドの設定
   - ビルドコマンド：`npm run build`
   - デプロイコマンド：`npx wrangler deploy`
3. 初回のデプロイで KV（`LIVE`）が自動で作られる
4. 上のシークレットを登録する

### 手元から公開する場合

```bash
npx wrangler login
```

```bash
npm run deploy
```

## 手元での確認

```bash
npm run worker:dev
```

- `dist/` を作り直してから Worker を起動する（http://localhost:8787）
- 定期実行は次の URL を開くと1回動く：http://localhost:8787/__scheduled
- API キーを試すときは `.dev.vars.example` を `.dev.vars` にコピーして値を入れる（Git には入れない）
- 配信中の見た目だけを確かめるときは、手元の KV に直接書き込む（`/api/live` は60秒キャッシュするので、反映まで最大1分かかる）

```bash
npx wrangler kv key put --binding LIVE --local status '{"live":true,"platform":"youtube","url":"https://www.youtube.com/"}'
```

- Astro の開発サーバー（`npm run dev`）には `/api/live` がないので常にオフライン。代わりに `?live=youtube` / `?live=twitch` で配信中の見た目を確認できる

## 無料枠の目安

| 項目 | 使う量 | 無料枠 |
| --- | --- | --- |
| YouTube Data API | 1回 1ユニット（初回だけチャンネル ID を調べるのに＋1）× 480回/日 ≒ 480 | 10,000/日 |
| KV の書き込み | 配信状況が変わったときと Twitch のトークン更新だけ（数回〜数十回/日） | 1,000/日 |
| KV の読み取り | 定期実行 約1,500/日（1回3件）＋ `/api/live`（独自ドメインではキャッシュが効く） | 100,000/日 |
| Worker の実行 | 定期実行 480/日 ＋ `/api/live` へのアクセス（静的ファイルは数えない） | 100,000/日 |

## 型の再生成

`wrangler.jsonc` を変えたら実行する。

```bash
npm run worker:types
```
