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
        if (request.method !== "POST" || request.url !== "/api/ai/chat") {
          response.statusCode = 404;
          response.end(JSON.stringify({ error: "Not found" }));
          return;
        }
        let body = "";
        for await (const chunk of request) {
          body += chunk;
          if (body.length > 12_000_000) throw new Error("送信データが大きすぎます。");
        }
        const input = JSON.parse(body) as { message?: string; context?: string; previousMessages?: unknown };
        if (!input.message?.trim()) throw new Error("質問を入力してください。");
        const previousMessages = Array.isArray(input.previousMessages)
          ? input.previousMessages.slice(-4)
              .filter((item): item is { role: "user" | "assistant"; content: string } =>
                (item?.role === "user" || item?.role === "assistant") && typeof item.content === "string")
              .map(({ role, content }) => ({ role, content: content.slice(0, 360) }))
          : [];
        const prompt = `あなたはAQUMAの水槽管理相談アシスタントです。原因を断定せず、確認事項と安全な対応候補を簡潔な日本語で答えてください。魚の病気の確定診断や危険な薬剤指示はしないでください。\n水槽情報・記録:\n${(input.context ?? "").slice(0, 7000)}\n質問:\n${input.message.slice(0, 2500)}`;
        const result = await fetch(`${ollama}/api/chat`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model, stream: false, options: { num_ctx: 4096, num_predict: 700 }, messages: [...previousMessages, { role: "user", content: prompt }] }),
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

const devPort = 5173;

export default defineConfig(({ command, mode }) => {
  const { CODESPACE_NAME, GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN } = process.env;
  const codespacesHostname =
    CODESPACE_NAME && GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
      ? `${CODESPACE_NAME}-${devPort}.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`
      : undefined;

  return {
    base: "./",
    plugins: [react(), ...(command === "serve" && mode === "ollama" ? [localAi] : [])],
    server: {
      port: devPort,
      strictPort: Boolean(codespacesHostname),
      allowedHosts: codespacesHostname ? [codespacesHostname] : [],
    },
  };
});
