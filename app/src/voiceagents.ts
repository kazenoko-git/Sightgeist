/* The optional paid call engine: Sarvam Voice Agents (Samvaad), through Sarvam's official browser SDK.
 * The agent is made once in Sarvam's dashboard (indus.sarvam.ai/samvaad); its org, workspace and app
 * ids go in Sightgeist's Settings. At the start of a call Sightgeist hands it what it knows about the
 * user and the recent chat (agent variables); the call's transcript joins the chat afterwards. */

import { ConversationAgent, BrowserAudioInterface, InteractionType } from "@sarvam/voice-agents-sdk/browser";

export type VaIds = { org_id: string; workspace_id: string; app_id: string };

export function vaIds(): VaIds | null {
  try {
    const ids = JSON.parse(localStorage.getItem("vaIds") || "null");
    return ids?.org_id && ids?.workspace_id && ids?.app_id ? ids : null;
  } catch { return null; }
}

export async function startVoiceAgent(key: string, ids: VaIds, context: string,
                                      onLine: (role: "user" | "assistant", text: string) => void,
                                      onEnd: () => void): Promise<() => Promise<void>> {
  const agent = new ConversationAgent({
    apiKey: key,
    platform: "browser",
    config: {
      user_identifier_type: "custom",
      user_identifier: "sightgeist-desktop",
      ...ids,
      interaction_type: InteractionType.CALL,
      input_sample_rate: 16000,
      output_sample_rate: 16000,
      agent_variables: { sightgeist_context: context.slice(0, 4000) },
    },
    audioInterface: new BrowserAudioInterface(),
    transcriptCallback: async (m: { role: unknown; content?: string }) => {
      const text = (m.content || "").trim();
      if (text) onLine(String(m.role).toLowerCase() === "user" ? "user" : "assistant", text);
    },
    endCallback: async () => onEnd(),
  } as any);
  await agent.start();
  await agent.waitForConnect(10);
  return async () => { await agent.stop(); };
}
