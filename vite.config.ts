import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const localAi = {
  name: "aquma-local-ollama",
  configureServer(server: import("vite").ViteDevServer) {
    server.middlewares.use(async (request, response, next) => {
      if (!request.url?.startsWith("/api/ai/")) return next();
      response.setHeader("Content-Type", "application/json; charset=utf-8");
      response.setHeader("Cache-Control", "no-store");
      const model = process.env.AQUMA_OLLAMA_MODEL || "qwen3-vl:2b";
      const ollama = process.env.OLLAMA_HOST || "http://127.0.0.1:11434";
      try {
        if (request.method === "GET" && request.url === "/api/ai/status") {
          const result = await fetch(`${ollama}/api/tags`);
          const payload = await result.json() as { models?: Array<{ name: string }> };
          response.statusCode = result.ok ? 200 : 503;
          response.end(JSON.stringify({ connected: result.ok, model, available: payload.models?.map((item) => item.name) ?? [] }));
          return;
        }
        if (request.method !== "POST" || !["/api/ai/analyze-tank", "/api/ai/chat"].includes(request.url)) {
          response.statusCode = 404;
          response.end(JSON.stringify({ error: "Not found" }));
          return;
        }
        let body = "";
        for await (const chunk of request) {
          body += chunk;
          if (body.length > 12_000_000) throw new Error("送信データが大きすぎます。");
        }
        const input = JSON.parse(body) as { image?: string; message?: string; context?: string };
        let prompt: string;
        let images: string[] | undefined;
        if (request.url === "/api/ai/analyze-tank") {
          if (!input.image?.startsWith("data:image/")) throw new Error("水槽写真を選択してください。");
          images = [input.image.split(",", 2)[1] ?? ""];
          prompt = "あなたは水槽登録の入力補助です。写真に実際に見えるものだけを日本語でJSON候補にしてください。病気診断は禁止。写真だけでは正確に判断できない項目は推測せず空文字にします。水槽の寸法・容量、フィルターの方式や型番、ヒーター設定、魚の正確な匹数、添加剤（バクテリア剤・カルキ抜き等）の商品名や使用状況は写真から決して推測しないでください。形式: {\"style\":\"forest|river|ocean\",\"livestock\":\"写真で確認できる生体の候補。匹数は推測しない\",\"plants\":\"写真で確認できる水草の候補\",\"equipment\":\"見えている機材の候補。種類を断定しない\",\"description\":\"確認が必要なことを短く記載\"}. 不明な項目は空文字。JSON以外は出力しない。";
        } else {
          if (!input.message?.trim()) throw new Error("質問を入力してください。");
          prompt = `あなたはAQUMAの水槽管理相談アシスタントです。原因を断定せず、確認事項と安全な対応候補を簡潔な日本語で答えてください。魚の病気の確定診断や危険な薬剤指示はしないでください。\n水槽情報・記録:\n${(input.context ?? "").slice(0, 7000)}\n質問:\n${input.message.slice(0, 2500)}`;
        }
        const result = await fetch(`${ollama}/api/chat`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model, stream: false, format: request.url === "/api/ai/analyze-tank" ? "json" : undefined, options: { num_ctx: 4096, num_predict: request.url === "/api/ai/analyze-tank" ? 350 : 700 }, messages: [{ role: "user", content: prompt, ...(images ? { images } : {}) }] }),
        });
        const payload = await result.json() as { message?: { content?: string }; error?: string };
        if (!result.ok) throw new Error(payload.error || "AIに接続できません。起動状態を確認してください。");
        response.end(JSON.stringify({ text: payload.message?.content ?? "" }));
      } catch (error) {
        response.statusCode = 503;
        response.end(JSON.stringify({ error: error instanceof Error ? error.message : "AIを利用できません。" }));
      }
    });
  },
};

export default defineConfig({ plugins: [react(), localAi] });
