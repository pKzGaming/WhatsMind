import { errorFromResponse, ProviderRequestError } from './providerError';
import { relationshipLabel, type ChatMessage, type ProviderId, type RelationshipId } from './types';
import { formatStamp } from './format';

const ENDPOINTS = {
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  openai: 'https://api.openai.com/v1/chat/completions',
} as const;

const TEXT_MODELS = {
  groq: 'openai/gpt-oss-120b',
  openai: 'gpt-4o-mini',
} as const;

const VISION_MODELS = {
  groq: 'qwen/qwen3.8-27b',
  openai: 'gpt-4o-mini',
} as const;

type TextPart = { type: 'text'; text: string };
type ImagePart = { type: 'image_url'; image_url: { url: string } };
type ContentPart = TextPart | ImagePart;

export type ApiMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
};

const RELATIONSHIP_GUIDE: Record<RelationshipId, string> = {
  dating: 'Ihr steht in der Kennenlernphase. Der Ton soll behutsam und respektvoll sein und nicht zu vertraut wirken.',
  partner: 'Ihr seid ein Paar. Der Ton darf vertraut sein und bleibt aufmerksam für den Steckbrief.',
  friends: 'Ihr seid gute Freunde. Der Ton darf nah und unkompliziert sein.',
  family: 'Ihr seid Familie. Der Ton darf vertraut sein und soll die familiäre Nähe berücksichtigen.',
  acquaintance: 'Ihr seid Bekannte oder Kollegen. Der Ton soll höflich bleiben und etwas Abstand halten.',
  unspecified: 'Der Beziehungsstatus ist nicht näher angegeben. Leite die Nähe nur aus dem Steckbrief ab und bleib im Zweifel zurückhaltend.',
};

export function personSystemPrompt(context: string, relationship: RelationshipId = 'unspecified'): string {
  const status = relationshipLabel(relationship);
  const lines = [
    'Du antwortest auf Deutsch. Sei klar, hilfreich und achte auf den Ton der Unterhaltung.',
    `Beziehungsstatus: ${status}. ${RELATIONSHIP_GUIDE[relationship]} Richte Antwortvorschläge und den einfühlsamen Tonfall-Check an dieser Nähe aus.`,
  ];
  const extra = context.trim();
  if (extra) {
    lines.push(`Weiterer Personen-Kontext und Regeln, die du bei jeder Antwort und jeder Screenshot-Analyse beachten musst:\n${extra}`);
  }
  return lines.join('\n\n');
}

const TONE_CHECK =
  'Einfühlsamer Tonfall-Check: Wenn im Personen-Kontext sensible Themen stehen (zum Beispiel Depression, Borderline, Überforderung, Angst, Krise, Trauer oder Ähnliches) und ein eigener Antwort-Entwurf geschickt wird oder um eine Antwort gebeten wird, prüfe zuerst, ob diese Formulierung in der Situation ungewollt druckvoll, vorwurfsvoll oder missverständlich wirken könnte. Berücksichtige dabei, wie nah ihr euch laut Beziehungsstatus steht: In einer Kennenlernphase ist der Ton behutsamer, in einer festen Beziehung, Freundschaft oder Familie darf er vertrauter sein. Falls die Formulierung heikel wirkt, gib zuerst einen kurzen, konstruktiven Hinweis und schlage direkt danach eine behutsamere Alternative vor. Falls die Formulierung passt, antworte ohne diesen Hinweis.';

export function chatSystemPrompt(
  context: string,
  writingStyle: string,
  useOwnStyle: boolean,
  relationship: RelationshipId = 'unspecified',
): string {
  const style = writingStyle.trim();
  let styleBlock: string;
  if (!useOwnStyle) {
    styleBlock =
      'Der persönliche Schreibstil ist für diese Antwort ausgeschaltet. Antworte neutral in deinem eigenen Standard-Stil. Übernimm nicht Wortwahl, Emojis, Begrüßungen oder den Satzbau aus dem Chatverlauf. Der Personen-Kontext und der einfühlsame Tonfall-Check bleiben gültig.';
  } else if (style) {
    styleBlock = `Persönlicher Schreibstil, den du übernehmen sollst. Formuliere die Antwort so, als hätte die Person sie selbst geschrieben. Halte dich an Wortwahl, Tonfall, Emojis, Begrüßungen und Satzlänge:\n${style}\nWenn du eine behutsamere Alternative vorschlägst, schreibe auch diese im persönlichen Schreibstil.`;
  } else {
    styleBlock =
      'Es ist noch kein persönlicher Schreibstil hinterlegt. Antworte natürlich auf Deutsch, ohne einen Privatstil zu erfinden. Der Personen-Kontext und der einfühlsame Tonfall-Check bleiben gültig.';
  }
  return `${personSystemPrompt(context, relationship)}\n\n${TONE_CHECK}\n\n${styleBlock}`;
}

export function historyAsText(messages: ChatMessage[]): string {
  return messages
    .filter((message) => message.role !== 'note')
    .map((message) => {
      const who = message.role === 'user' ? 'Nutzer' : 'Assistent';
      const lines = [`[${formatStamp(message.createdAt)}] ${who}: ${message.text}`.trim()];
      if (message.imagePath) {
        lines.push(
          message.imageDescription
            ? `Screenshot: ${message.imageDescription}`
            : 'Screenshot ohne Textbeschreibung',
        );
      }
      return lines.join('\n');
    })
    .join('\n\n');
}

function messageText(message: { content?: unknown; reasoning?: unknown }): string {
  const { content, reasoning } = message;
  if (typeof content === 'string' && content.trim()) return content.trim();
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') {
          return part.text;
        }
        return '';
      })
      .join('\n')
      .trim();
    if (joined) return joined;
  }
  if (typeof reasoning === 'string' && reasoning.trim()) return reasoning.trim();
  return '';
}

export async function completeChat(options: {
  provider: ProviderId;
  apiKey: string;
  messages: ApiMessage[];
  vision: boolean;
}): Promise<string> {
  const model = options.vision ? VISION_MODELS[options.provider] : TEXT_MODELS[options.provider];
  let response: Response;
  try {
    response = await fetch(ENDPOINTS[options.provider], {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: options.messages,
      }),
    });
  } catch {
    throw new ProviderRequestError(
      'Keine Verbindung zum Dienst. Prüfe deine Internetverbindung.',
      null,
    );
  }

  if (!response.ok) throw await errorFromResponse(response);

  let data: { choices?: { message?: { content?: unknown; reasoning?: unknown } }[] };
  try {
    data = (await response.json()) as typeof data;
  } catch {
    throw new ProviderRequestError('Die Antwort des Dienstes konnte nicht gelesen werden.', response.status);
  }

  const text = messageText(data.choices?.[0]?.message ?? {});
  if (!text) {
    throw new ProviderRequestError('Die Antwort enthielt keinen Text.', response.status);
  }
  return text;
}

export async function summarizeConversation(options: {
  context: string;
  relationship: RelationshipId;
  messages: ChatMessage[];
  provider: ProviderId;
  apiKey: string;
}): Promise<string> {
  const meaningful = options.messages.filter((message) => message.role !== 'note');
  if (meaningful.length <= 15) {
    return completeChat({
      provider: options.provider,
      apiKey: options.apiKey,
      vision: false,
      messages: [
        {
          role: 'system',
          content: `${personSystemPrompt(options.context, options.relationship)}\n\nFasse den bisherigen Chatverlauf präzise in Stichpunkten auf Deutsch zusammen. Bewahre Namen, Fakten, Absprachen, Aufgaben, Stimmung und die Inhalte der Screenshots. Gib nur die Stichpunkte aus.`,
        },
        { role: 'user', content: historyAsText(meaningful) || 'Kein Textverlauf.' },
      ],
    });
  }

  const partials: string[] = [];
  for (let index = 0; index < meaningful.length; index += 15) {
    const chunk = meaningful.slice(index, index + 15);
    partials.push(
      await completeChat({
        provider: options.provider,
        apiKey: options.apiKey,
        vision: false,
        messages: [
          {
            role: 'system',
            content: `${personSystemPrompt(options.context, options.relationship)}\n\nFasse diesen Chat-Ausschnitt auf Deutsch in 3 bis 5 Stichpunkten zusammen. Gib nur die Stichpunkte aus.`,
          },
          { role: 'user', content: historyAsText(chunk) || 'Kein Text.' },
        ],
      }),
    );
  }

  return completeChat({
    provider: options.provider,
    apiKey: options.apiKey,
    vision: false,
    messages: [
      {
        role: 'system',
        content: `${personSystemPrompt(options.context, options.relationship)}\n\nFasse die folgenden Teil-Zusammenfassungen zu einer präzisen Gesamt-Zusammenfassung in Stichpunkten auf Deutsch zusammen. Bewahre Namen, Fakten, Absprachen, Aufgaben, Stimmung und Screenshot-Inhalte. Gib nur die Stichpunkte aus.`,
      },
      {
        role: 'user',
        content: partials.map((part, index) => `Teil ${index + 1}:\n${part}`).join('\n\n'),
      },
    ],
  });
}

export function buildChatRequest(options: {
  context: string;
  relationship: RelationshipId;
  history: ChatMessage[];
  text: string;
  imageBase64: string | null;
  writingStyle: string;
  useOwnStyle: boolean;
}): ApiMessage[] {
  const messages: ApiMessage[] = [
    {
      role: 'system',
      content: chatSystemPrompt(options.context, options.writingStyle, options.useOwnStyle, options.relationship),
    },
  ];

  for (const message of options.history) {
    if (message.role === 'note') continue;
    let text = message.text.trim();
    if (message.role === 'user' && message.imageDescription) {
      text = `${text}\n\n[Gespeicherte Beschreibung des Screenshots: ${message.imageDescription}]`.trim();
    }
    if (!text) continue;
    messages.push({ role: message.role, content: text });
  }

  if (options.imageBase64) {
    const question = options.text.trim();
    const instruction = question
      ? `${question}\n\nBeschreibe zuerst knapp, was auf dem Bild zu sehen ist, und antworte danach. Der Personen-Kontext gilt auch für das Bild.`
      : 'Beschreibe diesen Screenshot genau auf Deutsch und gehe auf den Personen-Kontext ein.';
    messages.push({
      role: 'user',
      content: [
        { type: 'text', text: instruction },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${options.imageBase64}` } },
      ],
    });
  } else if (options.text.trim()) {
    messages.push({ role: 'user', content: options.text.trim() });
  }

  return messages;
}
