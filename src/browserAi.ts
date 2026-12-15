import type { AquariumRecord, ChatMessage, Tank } from "./types";

export const modelDownloadStatus = "AIモデルをダウンロードしています…";

const modelId = "Qwen2.5-0.5B-Instruct-q4f32_1-MLC";
let engine: Awaited<ReturnType<typeof import("@mlc-ai/web-llm").CreateMLCEngine>> | undefined;

export async function answerWithBrowserAi(
  tank: Tank,
  records: AquariumRecord[],
  memory: string,
  history: ChatMessage[],
  setStatus: (status: string) => void,
) {
  if (!navigator.gpu) {
    throw new Error("AI相談にはWebGPU対応のブラウザーと端末が必要です。");
  }

  if (!engine) {
    setStatus("AIモデルを準備しています…");
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      throw new Error("WebGPUを利用できません。対応ブラウザーとグラフィック設定を確認してください。");
    }
    try {
      const { CreateMLCEngine, hasModelInCache } = await import("@mlc-ai/web-llm");
      if (!(await hasModelInCache(modelId))) {
        setStatus(modelDownloadStatus);
      }
      engine = await CreateMLCEngine(modelId, {
        initProgressCallback: ({ progress, text }) => {
          const percent = Math.min(100, Math.max(0, Math.floor(progress * 100)));
          if (text.startsWith("Fetching param cache")) {
            setStatus(`${modelDownloadStatus} ${percent}%`);
          } else if (text.startsWith("Loading model from cache")) {
            setStatus(`保存済みのAIモデルを読み込んでいます… ${percent}%`);
          } else if (text.startsWith("Loading GPU shader modules")) {
            setStatus(`GPUを準備しています… ${percent}%`);
          }
        },
      });
    } catch (error) {
      console.warn("AQUMA model initialization failed", error);
      throw new Error("AIモデルを読み込めませんでした。通信状態と端末の空き容量を確認してください。");
    }
  }

  const { name, volume, livestock, plants, equipment } = tank;
  const measurements = records
    .filter(({ kind }) => kind === "measurement")
    .slice(0, 8)
    .map(({ date, temperature, ph, ammonia, nitrite, nitrate }) =>
      ({ date, temperature, ph, ammonia, nitrite, nitrate }));
  const recentNotes = records
    .filter(({ kind }) => kind !== "measurement")
    .slice(0, 6)
    .map(({ date, kind, title, detail }) => ({ date, kind, title, detail: detail.slice(0, 100) }));
  const context = JSON.stringify({
    name, volume, livestock, plants, equipment, measurements, recentNotes, memory: memory.slice(0, 450),
  }).slice(0, 2400);

  setStatus("回答を作成しています…");
  const result = await engine.chat.completions.create({
    messages: [
      {
        role: "system",
        content: "あなたはAQUMAの水槽管理相談アシスタントです。簡潔な日本語で答えてください。水質の数値は記録された値だけを使い、記録不足ならそう伝えてください。病気の確定診断や薬剤の投与量の指示は避け、安全に観察・確認できることを提案してください。\n水槽の記録:\n" + context,
      },
      ...history.slice(-5).map(({ role, text }) => ({ role, content: text.slice(0, 360) })),
    ],
    max_tokens: 350,
    temperature: 0.3,
  });
  const answer = result.choices[0]?.message.content?.trim();
  if (!answer) throw new Error("AIから回答を受け取れませんでした。もう一度お試しください。");
  return answer;
}

export async function analyzeRecordPhoto(
  photo: string,
  setStatus: (status: string) => void,
  signal: AbortSignal,
) {
  if (!navigator.gpu) throw new Error("写真解析にはWebGPU対応のブラウザーと端末が必要です。");

  const { CreateMLCEngine } = await import("@mlc-ai/web-llm");
  signal.throwIfAborted();
  const engine = await CreateMLCEngine("Phi-3.5-vision-instruct-q4f16_1-MLC", {
    initProgressCallback: ({ progress }) => {
      if (!signal.aborted) setStatus(`画像解析モデルを準備しています… ${Math.floor(progress * 100)}%`);
    },
  });
  const interrupt = () => { void engine.interruptGenerate().catch(() => undefined); };
  signal.addEventListener("abort", interrupt, { once: true });

  try {
    signal.throwIfAborted();
    setStatus("写真を解析しています…");
    const result = await engine.chat.completions.create({
      messages: [{
        role: "user",
        content: [
          { type: "image_url", image_url: { url: photo } },
          { type: "text", text: "水槽管理の観察記録用に、この写真で実際に確認できるものと様子だけを、日本語で簡潔に2〜3文にまとめてください。写真から分からない作業、測定値、病気、生体の種類は推測しないでください。確認できることがなければその旨を書いてください。見出しや前置きは不要です。" },
        ],
      }],
      temperature: 0.2,
      max_tokens: 180,
    });
    signal.throwIfAborted();
    const text = result.choices[0]?.message.content?.trim();
    if (!text) throw new Error("写真から下書きを作成できませんでした。");
    return text;
  } finally {
    signal.removeEventListener("abort", interrupt);
    await engine.unload().catch(() => undefined);
  }
}
