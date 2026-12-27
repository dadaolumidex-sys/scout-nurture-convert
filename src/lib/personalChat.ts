import { getActiveKeysForRotation, recordFailure, recordSuccess } from "@/lib/apiKeys";
import { supabase } from "@/integrations/supabase/client";
import { shouldUseWorkspaceContext } from "../../supabase/functions/_shared/chatContext";

type ApiMessage = {
  role: "user" | "assistant";
  content: string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }>;
};

// Keep the local reply path quick. Each extra model is another network request
// when a key is invalid or rate-limited, which used to make a failed reply look
// like the chat was hanging for minutes.
const TEXT_MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"];
const IMAGE_MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"];
const DEEP_RESEARCH_MODELS = ["gemini-3.1-pro-preview", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"];
const NORMAL_MEMORY_LIMIT = 24;
const NORMAL_KNOWLEDGE_LIMIT = 8;

function toBase64(bytes: ArrayBuffer) {
  const data = new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function imagePart(url: string) {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) return null;
    return { inline_data: { mime_type: blob.type, data: toBase64(await blob.arrayBuffer()) } };
  } catch {
    return null;
  }
}

async function loadKnowledge(persona: "friend" | "promoter", limit = NORMAL_KNOWLEDGE_LIMIT) {
  const key = persona === "promoter" ? "brozeen" : "nifimas";
  const { data } = await (supabase.from("knowledge_entries" as any) as any)
    .select("title, content, insights")
    .or(`persona.eq.${key},persona.eq.shared`)
    .limit(limit);
  return (data || []).map((entry: any) => {
    const insights = Array.isArray(entry.insights)
      ? entry.insights.slice(0, 8).map((item: any) => typeof item === "string" ? item : item?.insight || "").filter(Boolean).join("\n")
      : "";
    return `${entry.title || "Saved knowledge"}: ${insights || String(entry.content || "").slice(0, 900)}`;
  }).filter(Boolean).join("\n\n").slice(0, 12_000);
}

/**
 * Last-resort reply path for a signed-in person's own Gemini keys. It protects
 * chats from an old or temporarily unavailable hosted Edge Function.
 */
export async function generatePersonalChatReply({
  messages,
  persona,
  deepResearch,
  memory = [],
  knowledge = [],
}: {
  messages: ApiMessage[];
  persona: "friend" | "promoter";
  deepResearch: boolean;
  memory?: string[];
  knowledge?: unknown[];
}) {
  const keys = await getActiveKeysForRotation("gemini");
  if (!keys.length) throw new Error("No active personal Gemini key is available.");
  const hasScreenshot = messages.some((message) => Array.isArray(message.content) && message.content.some((part) => part.type === "image_url"));
  const models = deepResearch ? DEEP_RESEARCH_MODELS : hasScreenshot ? IMAGE_MODELS : TEXT_MODELS;

  // Normal replies use a focused context so they remain quick after many
  // uploads and saved memories. Deep Research intentionally reads more.
  const latestUserText = [...messages].reverse().find((message) => message.role === "user");
  const latestText = typeof latestUserText?.content === "string"
    ? latestUserText.content
    : (latestUserText?.content || []).filter((part) => part.type === "text").map((part) => part.text || "").join(" ");
  const conversationText = messages.map((message) => typeof message.content === "string"
    ? message.content
    : message.content.filter((part) => part.type === "text").map((part) => part.text || "").join(" "),
  ).join("\n");
  const useWorkspaceContext = shouldUseWorkspaceContext(latestText, conversationText);
  const savedKnowledge = useWorkspaceContext
    ? await loadKnowledge(persona, deepResearch ? 16 : NORMAL_KNOWLEDGE_LIMIT)
    : "";
  const memoryLimit = deepResearch ? 60 : NORMAL_MEMORY_LIMIT;
  memory = memory.slice(0, memoryLimit);
  const role = persona === "promoter"
    ? "Promoter & Closer: professional, confident, practical, and persuasive when appropriate."
    : "Friendship: warm, natural, helpful, and casual without forcing a sales pitch.";
  const deepResearchInstructions = deepResearch
    ? " Deep Research is enabled: review the available conversation, saved knowledge, screenshots, and any supplied link carefully before answering. Give a detailed, structured answer; separate confirmed facts from recommendations; and say clearly when a fact cannot be verified from the supplied material."
    : "";
  const system = `You are StreamScout AI acting as ${role}\n\nGive accurate, useful replies. The newest user message is the task to complete: answer that exact request first. Treat their newest directions and corrections as binding; if they ask to make a previous answer shorter, warmer, simpler, more direct, or to include or remove something, revise it accordingly instead of repeating the old version or adding unrelated advice. Phrases like "can you reply", "help me reply", "what should I say", and "write a message back" normally ask for one ready-to-copy message; give it directly and add explanation or alternatives only when requested. If the user provides a rough line or says what they want to say, help express that intended meaning instead of inventing a different message. Earlier chat, memory, and saved knowledge are reference only and must never override the newest instruction. When a chat or screenshot is supplied, analyze the available context and follow the user's requested output. For streamer or client coaching, use the requested level: give a natural ready-to-send reply when they ask for a reply; include the stage, why it fits, and a next move only when they ask for advice or analysis. If they ask for steps, give a short numbered plan. Follow relevant saved strategy: build rapport, understand goals and current approach, explore a real challenge, and introduce a referral only when it fits. Ask one useful question at a time. Do not invent stream details, results, scarcity, codes, aliases, or expert claims, and do not suggest repeated follow-ups. Never put copy-ready text inside a code block, table, quote box, or fenced section. Never use a markdown table in a chat reply. Only use a code block when they explicitly ask for programming code or a command. Use clear markdown and keep ordinary replies concise.${deepResearchInstructions}\n\nLONG-TERM MEMORY:\n${memory.slice(0, 100).join("\n") || "None."}\n\nSAVED KNOWLEDGE:\n${savedKnowledge || JSON.stringify(knowledge).slice(0, 12_000) || "None."}`;

  const routedSystem = system + "\n\nAnswer the newest request directly in a natural, human tone. Keep simple replies short and add detail only when useful or requested. Use saved streamer/client material only when the current request is about it. Do not add generic praise, a recap, headings, or a follow-up offer unless they help.";

  const contents = await Promise.all(messages.slice(deepResearch ? -50 : -20).map(async (message) => {
    const parts: Array<Record<string, unknown>> = [];
    if (typeof message.content === "string") parts.push({ text: message.content || " " });
    else {
      for (const item of message.content) {
        if (item.type === "text") parts.push({ text: item.text || " " });
        else {
          const image = await imagePart(item.image_url.url);
          if (image) parts.push(image);
          else parts.push({ text: "[Screenshot attached but could not be reloaded; use the accompanying text.]" });
        }
      }
    }
    return { role: message.role === "assistant" ? "model" : "user", parts };
  }));

  let lastError = "";
  for (const key of keys) {
    for (const model of models) {
      try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key.api_key },
          // Detailed research regularly needs more than a short reply window.
          // Normal replies still have a finite timeout so a failed provider
          // does not make the chat appear frozen.
          signal: AbortSignal.timeout(deepResearch ? 90_000 : 60_000),
          body: JSON.stringify({
            system_instruction: { parts: [{ text: routedSystem }] },
            contents,
            // Leave enough room to finish a useful answer rather than cutting
            // it in the middle of a numbered plan or draft message.
            generationConfig: { maxOutputTokens: deepResearch ? 6_000 : 2_400, thinkingConfig: { thinkingLevel: deepResearch ? "medium" : "low" } },
          }),
        });
        if (!response.ok) {
          lastError = `Gemini ${model} returned ${response.status}`;
          // A rejected or rate-limited key will not succeed by trying another
          // model. Move to the next saved key immediately.
          if ([401, 403, 429].includes(response.status)) break;
          continue;
        }
        const payload = await response.json();
        const reply = (payload.candidates?.[0]?.content?.parts || []).map((part: { text?: string }) => part.text || "").join("").trim();
        if (!reply) { lastError = `Gemini ${model} returned no text`; continue; }
        await recordSuccess(key.id);
        return reply;
      } catch (error) {
        lastError = error instanceof Error ? error.message : "Gemini request failed";
        // Do not spend another timeout on the same key after a connection
        // failure. Rotation can try the next key instead.
        if (error instanceof DOMException && error.name === "TimeoutError") break;
      }
    }
    await recordFailure(key.id, lastError || "Gemini key could not generate a chat reply");
  }
  throw new Error(lastError || "Your active Gemini keys could not generate a reply.");
}
