# AQUMA
AquariumManagerの略。

## GitHub Codespacesで開発する

1. GitHubのリポジトリで **Code → Codespaces** を開き、自分のCodespaceをブラウザーで開くか、新しく作成します。
2. Codespacesのターミナルで `npm run dev` を実行します。依存関係はコンテナー作成時に `npm ci` でインストールされます。
3. **ポート** タブで **AQUMA（5173）** の **ブラウザーで開く** を選びます。転送URLはCodespaceごとに発行されます。非公開ポートを開くときは、Codespaceを作成したGitHubアカウントでログインしてください。

既存のCodespaceにこの設定を取り込んだ場合は、コマンドパレットで **Codespaces: Rebuild Container** を実行します。5173番が使用中と表示された場合は、既に起動しているAQUMAがあれば、そのポートを開いてください。

## 変更メモ

- 水槽登録は入力フォームから直接開始でき、水槽写真は添付してブラウザー内に保存できます。
- 水槽情報に幅・奥行き・高さ、必須の飼育生体情報（複数項目を追加可能）、機材・バクテリア剤・カルキ抜き・その他の水質調整剤を個別にチェックでき、商品名やメーカーを任意入力できる欄と追加式のその他機材を設け、プロフィール画面にも表示します。
- AI相談をデモ応答からOllama連携に切り替えました。水槽情報と直近の記録を相談時に渡し、応答をブラウザーの会話履歴に保存します。
- Vite開発サーバーにOllama中継API（接続状態、チャット）を追加し、ローカルAIの起動方法とデータ送信先をREADMEに記載しました。
- 企画書、要件定義、用語、データ項目、機能・非機能要件、制作手順の資料を `text/` に整理しました。従来のルート直下の制作手順書は `text/` に移動しました。

## AI相談を使う

`npm run dev` で起動し、水槽を選んで「AIに相談」から質問を送ります。初回はモデルの取得にインターネット接続が必要です。開発版と公開版のどちらも、WebGPU対応の端末とブラウザーで動作します。別端末から開発版を開く場合は、CodespacesのHTTPS転送URLなどを使用してください。

## Ollamaを使ったローカルAI（Codespaces試作）

`npm run dev:ollama` で起動すると、AI相談はCodespace内で起動したOllamaへ接続します。外部AIサービスのAPIキーは不要です。質問と水槽情報はGitHub Codespaceへ送られ、そこでモデル処理されます。

1. CodespaceのターミナルでOllamaをインストールします（公式手順: https://ollama.com/download）。
2. ターミナルAで `ollama serve` を起動したままにします。
3. AI相談で使うモデルを別のターミナルで取得します。 `ollama pull qwen3-vl:2b`
4. ターミナルBで `npm run dev:ollama` を実行します。
5. モデル名を変える場合は `AQUMA_OLLAMA_MODEL` を指定します。既定値は `qwen3-vl:2b` です。

AQUMAの開発サーバーが `/api/ai/chat` をOllamaのHTTP APIへ中継します。状態確認は `/api/ai/status` です。AI未起動・モデル未取得時はAI相談を利用できません。Ollamaモデルの応答は誤る可能性があるため、内容を確認してください。

この接続はVite開発用です。本番公開する場合は、Ollamaの実行場所・認証・アクセス制御を別途設計してください。

## GitHub Pagesで公開

GitHubのリポジトリで **Settings → Pages → Build and deployment → Source** を **GitHub Actions** に設定します。**Actions → Deploy to GitHub Pages** からワークフローを実行できます。設定後は `main` へのpushでも再公開されます。

同じ公開URLをスマホやPCで開けます。タイトル画面の「タップしてはじめる」から水槽一覧に進みます。水槽と記録はブラウザーごとに保存されます。別端末への同期はなく、ブラウザーのサイトデータを消すと記録も消えます。

公開版のAI相談はWebGPU対応ブラウザー内で実行します。初回の相談時に軽量なQwen2.5 0.5Bモデルをダウンロードします。以降はブラウザーに保存されたモデルを再利用します。APIキーは不要で、質問や水槽の記録は端末内で処理します。
