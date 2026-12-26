# ukkey3 Explorer (`explorer.ukkey3.space`) — Multi-Coin Dark Cyber Edition

**1 回 `git clone` ＋ `npm install` し、`coins/*.json` にコインごとの設定ファイルを置くだけ** で、**UkkeyCoin (`:8888`)**・**KotaX Core (`:8889`)** をはじめ複数のブロックチェーン・エクスプローラーを一括起動・一括 cron 同期できるマルチコイン統合版ブロックエクスプローラーです（`team-exor/eiquidus v1.103.0` / BSD 3-Clause ベース）。

プールの `ukkey3-nomp` と同じ運用感（`coins/*.json` で `"enabled": true/false` を切り替え）で管理でき、以下がすべて標準で組み込まれています：
- **Dark Cyber デザイン**（`ukkey3 Pool` 統一テーマ `public/css/custom.scss` ＋ Chart.js v4 暗色対応 `public/js/custom.js`）
- **マルチコイン一括ランナー & 同期オーケストレーター**（`scripts/multi.js`：ポート／DB 重複防止、コイン別 PID ロック分離、コイン名必須の安全 DB リセット）
- **Dash Core v24 (DIP3) ＆ Dash 0.13 両対応マスターノードパーサー**（`lib/database.js`）
- **ポータルトップ画面**（`portal/`）および **Nginx 設定**（`nginx/explorer.ukkey3.space.conf`）

> **セキュリティ注意**: `coins/*.json` および `settings.json` は `.gitignore` で除外されています。MongoDB / RPC パスワード等の実認証情報はリポジトリにコミットしないでください。

---

## 新しいサーバーでのセットアップ（1 回 clone で完結）

### 1. クローンと依存インストール（Node.js v24 推奨）
```bash
git clone https://github.com/ukkeyHG/ukkey3-explorer.git /root/ukkey3-explorer
cd /root/ukkey3-explorer
npm install --omit=dev
```

### 2. `coins/` に有効化したいコインの設定ファイルを作成
テンプレート（`coins/examples/*.json`）をコピーして、各コインの MongoDB・RPC 認証情報とポートを設定します：
```bash
cp coins/examples/ukkey.json coins/ukkey.json   # 例: port 8888, db: explorerdb
cp coins/examples/kotax.json coins/kotax.json   # 例: port 8889, db: kotaxexplorerdb
vi coins/ukkey.json
vi coins/kotax.json
```
※ MongoDB の各コイン用ユーザーには `readWrite` と `dbAdmin`（`Decimal128` マイグレーション用）ロールを付与してください。

設定が正しく認識されているか確認（パスワードは表示されません）：
```bash
npm run coins
```

### 3. 一括起動（有効な全コインを同時起動）
```bash
npm start
```
これ 1 コマンドで Dark Cyber CSS のコンパイル、各コインの DB 初期化（`prestart`）、および `"enabled": true` な全コインの Web サーバー（`:8888`, `:8889` ...）が一括起動します。
※ デフォルトは省メモリのため 1 コインあたり 1 ワーカーで起動します。複数ワーカーにしたい場合は `EIQUIDUS_WORKERS=2 npm start` で変更可能です。

### 4. `crontab` の設定（1 セットで全コインを自動同期）
```cron
PATH=/root/.nvm/versions/node/v24.24.0/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
*/2 * * * * cd /root/ukkey3-explorer && npm run sync-blocks > /dev/null 2>&1
7   * * * * cd /root/ukkey3-explorer && npm run sync-peers > /dev/null 2>&1
*/5 * * * * cd /root/ukkey3-explorer && npm run sync-masternodes > /dev/null 2>&1
```
※ コインごとに PID ロックファイル（`tmp/<coin>/*.pid`）が独立しているため、同期処理がコイン間で衝突することはありません。

---

## 既存サーバーの UkkeyCoin Explorer (`/root/explorer`) からの移行・一本化手順

すでに `explorerdb`（MongoDB）に同期済みの UkkeyCoin データを **再同期なしでそのまま引き継いで** `/root/ukkey3-explorer` へ一本化できます：

```bash
# 1. リポジトリ取得＆インストール
git clone https://github.com/ukkeyHG/ukkey3-explorer.git /root/ukkey3-explorer
cd /root/ukkey3-explorer
npm install --omit=dev

# 2. 既存 UkkeyCoin の設定とロゴを引き継ぎ（DB・RPC パスワードは一切変更されません）
cp /root/explorer/settings.json coins/ukkey.json
cp /root/explorer/public/img/logo.png public/img/coins/ukkey/logo.png 2>/dev/null || true
cp /root/explorer/public/img/header-logo.png public/img/coins/ukkey/header-logo.png 2>/dev/null || true
cp /root/explorer/public/img/page-title-img.png public/img/coins/ukkey/page-title-img.png 2>/dev/null || true

# 3. 既存 settings.json の見た目・チャート配色だけを Dark Cyber 化（初回 .bak_darkcyber 自動保存）
npm run apply-theme -- ./coins/ukkey.json

# 4. KotaX 用設定を追加
cp coins/examples/kotax.json coins/kotax.json
vi coins/kotax.json   # kotaxexplorerdb・kotaxd RPC 情報を設定

# 5. 設定確認（ポート重複・DB 重複がないことをチェック）
npm run coins

# 6. 旧 /root/explorer を停止したうえで、一本化した ukkey3-explorer を起動！
npm start
```
※ 既存 `coins/ukkey.json` 内のロゴパスをコイン別ディレクトリ（`/img/coins/ukkey/...`）に向けると、他のコインとロゴ画像が完全に分離されます。

---

## 3 コイン目以降の追加方法

1. `public/img/coins/<coin>/` にロゴ画像（`logo.png`, `header-logo.png`, `page-title-img.png`）を配置
2. `cp coins/examples/kotax.json coins/<coin>.json` で新しい設定を作成し、固有の `webserver.port`（例: `8890`）と `dbsettings.database`・RPC 情報を設定
3. `ukkey3-explorer` を再起動（`crontab` の追加は不要。自動で同期対象に加わります！）
4. 必要に応じて `portal/index.html` にカードと `nginx/explorer.ukkey3.space.conf` にショートカットを追加

---

## よく使うコマンド一覧

| コマンド | 動作 |
| :--- | :--- |
| `npm run coins` | 検出された全コインの一覧・有効状態・ポート・DB 名を表示 |
| `npm start` | `"enabled": true` の全コインを初期化＆同時起動 |
| `npm start -- kotax` | `kotax` のみを個別起動 |
| `npm run sync-blocks` | 有効な全コインのブロックを順次同期 |
| `npm run sync-blocks -- kotax` | `kotax` のみブロック同期 |
| `npm run sync-peers` | 有効な全コインのピア一覧を同期 |
| `npm run sync-masternodes` | 有効な全コインのマスターノード一覧を同期 |
| `npm run check-blocks -- kotax` | 指定コインのブロック整合性チェック |
| `npm run create-backup -- kotax` | 指定コインの MongoDB バックアップ作成（`backups/kotax-...bak`） |
| `npm run delete-database -- kotax` | **指定コインの DB のみ初期化**（コイン名未指定時は安全ロックで中止） |
| `npm run apply-theme -- ./coins/ukkey.json` | 既存 `settings.json` 相当のファイルを Dark Cyber 配色に自動変換 |

---

## ポータルトップ画面（Nginx `80`/`443`）の配置

```bash
sudo mkdir -p /var/www/explorer-portal
sudo cp -a /root/ukkey3-explorer/portal/* /var/www/explorer-portal/
sudo cp /root/ukkey3-explorer/nginx/explorer.ukkey3.space.conf /etc/nginx/sites-available/explorer.ukkey3.space
sudo ln -sf /etc/nginx/sites-available/explorer.ukkey3.space /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# HTTPS 化する場合（任意・推奨）:
# sudo certbot --nginx -d explorer.ukkey3.space
```

---

## ブロックチェーン初期化時のリセット手順（KotaX のみ）
マルチコイン構成でも、コイン名を指定することで **UkkeyCoin の `explorerdb` には一切触れず** KotaX 側だけを真っ白に初期化できます：
```bash
cd /root/ukkey3-explorer
# 1. 新しいジェネシスブロックがある場合は coins/kotax.json の block_page.genesis_block を更新
# 2. kotaxexplorerdb のみ初期化して Block 0 から再同期
npm run delete-database -- kotax
npm run prestart -- kotax
npm run sync-blocks -- kotax
```

---

## License
Based on [team-exor/eiquidus](https://github.com/team-exor/eiquidus) (`v1.103.0`), distributed under the BSD 3-Clause License (see [LICENSE](LICENSE)).
