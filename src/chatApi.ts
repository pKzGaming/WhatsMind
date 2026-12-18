import { createId, formatStamp } from './format';
import { errorFromResponse, isContextLimitError, ProviderRequestError } from './providerError';
import {
  backgroundLabel,
  entryKey,
  normalizeBackgrounds,
  normalizeEntries,
  relationshipLabel,
  type BackgroundId,
  type ChatMessage,
  type ProfileEntry,
  type ProviderId,
  type RelationshipId,
} from './types';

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

const BACKGROUND_GUIDE: Record<BackgroundId, string> = {
  depression: 'Die Person kann antriebslos sein. Vermeide Druck und fordere keine schnellen Reaktionen ein.',
  borderline: 'Gefühle können stark schwanken. Bleib ruhig, klar und nicht vorwurfsvoll.',
  adhd: 'Die Person ist schnell überreizt. Halte Nachrichten kurz und stelle nicht mehrere Anforderungen auf einmal.',
  anxiety: 'Die Person ist schnell verunsichert. Formuliere eindeutig und ohne versteckten Vorwurf.',
  highlySensitive: 'Die Person braucht viel Rückzug. Dränge nicht zu sofortiger Nähe oder langen Gesprächen.',
  burnout: 'Die Person ist aktuell stark überlastet. Halte den Ton entlastend und vermeide zusätzliche Aufgaben.',
  abandonment: 'Die Person braucht viel Bestätigung. Sei verlässlich und eindeutig, ohne zu übertreiben.',
  autism: 'Die Person braucht klare, direkte Worte. Vermeide Ironie, Andeutungen und mehrdeutige Formulierungen.',
};

function todayLabel(): string {
  return new Intl.DateTimeFormat('de-DE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
}

function bulletLines(entries: ProfileEntry[]): string {
  return normalizeEntries(entries)
    .map((entry) => `- ${entry.text}`)
    .join('\n');
}

export function personSystemPrompt(
  context: string,
  relationship: RelationshipId = 'unspecified',
  backgrounds: BackgroundId[] = [],
  facts: ProfileEntry[] = [],
  events: ProfileEntry[] = [],
): string {
  const status = relationshipLabel(relationship);
  const selected = normalizeBackgrounds(backgrounds);
  const savedFacts = normalizeEntries(facts);
  const savedEvents = normalizeEntries(events);
  const lines = [
    'Du antwortest auf Deutsch. Sei klar, hilfreich und achte auf den Ton der Unterhaltung.',
    `Heutiges Datum: ${todayLabel()}. Nutze es, um Termine zeitlich einzuordnen. Vergangene Termine behandelst du als erledigt, kommende Termine berücksichtigst du aktiv.`,
    `Beziehungsstatus: ${status}. ${RELATIONSHIP_GUIDE[relationship]} Richte Antwortvorschläge und den einfühlsamen Tonfall-Check an dieser Nähe aus.`,
  ];
  if (selected.length === 0) {
    lines.push('Besondere Hintergründe und Bedürfnisse: keine angegeben.');
  } else {
    const details = selected
      .map((id) => `- ${backgroundLabel(id)}. ${BACKGROUND_GUIDE[id]}`)
      .join('\n');
    lines.push(
      `Besondere Hintergründe und Bedürfnisse, die du bei jeder Antwort beachten musst:\n${details}`,
    );
  }
  lines.push(
    savedFacts.length
      ? `Wichtige Fakten zur Person, die dauerhaft gelten:\n${bulletLines(savedFacts)}`
      : 'Wichtige Fakten zur Person: keine.',
  );
  lines.push(
    savedEvents.length
      ? `Termine und Ereignisse:\n${bulletLines(savedEvents)}`
      : 'Termine und Ereignisse: keine.',
  );
  const notes = context.trim();
  if (notes) {
    lines.push(
      `Eigene Notizen zum Steckbrief, die du bei jeder Antwort und jeder Screenshot-Analyse beachten musst:\n${notes}`,
    );
  } else {
    lines.push('Eigene Notizen zum Steckbrief: keine.');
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
  backgrounds: BackgroundId[] = [],
  facts: ProfileEntry[] = [],
  events: ProfileEntry[] = [],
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
  return `${personSystemPrompt(context, relationship, backgrounds, facts, events)}\n\n${TONE_CHECK}\n\n${styleBlock}`;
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
  backgrounds?: BackgroundId[];
  facts?: ProfileEntry[];
  events?: ProfileEntry[];
  messages: ChatMessage[];
  provider: ProviderId;
  apiKey: string;
}): Promise<string> {
  const profile = personSystemPrompt(
    options.context,
    options.relationship,
    options.backgrounds ?? [],
    options.facts ?? [],
    options.events ?? [],
  );
  const meaningful = options.messages.filter((message) => message.role !== 'note');
  if (meaningful.length <= 15) {
    return completeChat({
      provider: options.provider,
      apiKey: options.apiKey,
      vision: false,
      messages: [
        {
          role: 'system',
          content: `${profile}\n\nFasse den bisherigen Chatverlauf präzise in Stichpunkten auf Deutsch zusammen. Bewahre Namen, Fakten, Absprachen, Aufgaben, Stimmung und die Inhalte der Screenshots. Gib nur die Stichpunkte aus.`,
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
            content: `${profile}\n\nFasse diesen Chat-Ausschnitt auf Deutsch in 3 bis 5 Stichpunkten zusammen. Gib nur die Stichpunkte aus.`,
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
        content: `${profile}\n\nFasse die folgenden Teil-Zusammenfassungen zu einer präzisen Gesamt-Zusammenfassung in Stichpunkten auf Deutsch zusammen. Bewahre Namen, Fakten, Absprachen, Aufgaben, Stimmung und Screenshot-Inhalte. Gib nur die Stichpunkte aus.`,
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
  backgrounds?: BackgroundId[];
  facts?: ProfileEntry[];
  events?: ProfileEntry[];
  history: ChatMessage[];
  text: string;
  imageBase64: string | null;
  writingStyle: string;
  useOwnStyle: boolean;
}): ApiMessage[] {
  const messages: ApiMessage[] = [
    {
      role: 'system',
      content: chatSystemPrompt(
        options.context,
        options.writingStyle,
        options.useOwnStyle,
        options.relationship,
        options.backgrounds ?? [],
        options.facts ?? [],
        options.events ?? [],
      ),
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

export function mergeEntries(current: ProfileEntry[], incoming: string[]): ProfileEntry[] {
  const next = normalizeEntries(current);
  const seen = new Set(next.map((entry) => entryKey(entry.text)));
  let added = false;
  for (const raw of incoming) {
    const text = raw.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const key = entryKey(text);
    if (seen.has(key)) continue;
    seen.add(key);
    next.push({ id: createId(), text });
    added = true;
  }
  return added ? next : normalizeEntries(current);
}

function cleanMemoryItems(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const items: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const text = item.replace(/\s+/g, ' ').trim();
    if (!text || text.length > 280) continue;
    const key = entryKey(text);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(text);
  }
  return items.slice(0, 20);
}

function parseMemoryPayload(raw: string): { facts: string[]; events: string[] } {
  const cleaned = raw.replace(/```json|```/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('Die KI-Antwort enthielt keine Faktenliste.');
  }
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as { facts?: unknown; events?: unknown };
    return { facts: cleanMemoryItems(parsed.facts), events: cleanMemoryItems(parsed.events) };
  } catch {
    throw new Error('Die KI-Antwort enthielt keine Faktenliste.');
  }
}

function memoryPrompt(facts: ProfileEntry[], events: ProfileEntry[]): string {
  const knownFacts = bulletLines(facts) || '- keine';
  const knownEvents = bulletLines(events) || '- keine';
  return [
    `Heutiges Datum: ${todayLabel()}.`,
    'Du liest einen Chat und ergänzt den Steckbrief der anderen Person.',
    'Antworte ausschließlich mit JSON in dieser Form:',
    '{"facts":["dauerhafte Info"],"events":["zeitbezogener Termin oder Plan"]}',
    'facts sind dauerhafte Infos zur Person, zum Beispiel Vorlieben, Trigger, Grenzen, Gewohnheiten oder wichtige Lebensumstände.',
    'events sind zeitbezogene Termine, Pläne und Ereignisse. Nenne Datum oder Wochentag, wenn sie im Chat stehen.',
    'Übernimm nur Infos, die im Chat tatsächlich vorkommen.',
    'Lege nichts doppelt an und formuliere bestehende Einträge nicht nur um. Lösche keine bestehenden Einträge.',
    'Wenn nichts Neues erkennbar ist, liefere leere Listen.',
    'Kein Markdown und kein Erklärungstext.',
    `Bereits gespeicherte Fakten:\n${knownFacts}`,
    `Bereits gespeicherte Termine:\n${knownEvents}`,
  ].join('\n');
}

async function requestMemories(options: {
  provider: ProviderId;
  apiKey: string;
  messages: ChatMessage[];
  facts: ProfileEntry[];
  events: ProfileEntry[];
}): Promise<{ facts: string[]; events: string[] }> {
  const text = await completeChat({
    provider: options.provider,
    apiKey: options.apiKey,
    vision: false,
    messages: [
      { role: 'system', content: memoryPrompt(options.facts, options.events) },
      { role: 'user', content: historyAsText(options.messages) || 'Kein Textverlauf.' },
    ],
  });
  return parseMemoryPayload(text);
}

export async function extractProfileMemories(options: {
  provider: ProviderId;
  apiKey: string;
  messages: ChatMessage[];
  facts: ProfileEntry[];
  events: ProfileEntry[];
}): Promise<{ facts: string[]; events: string[] }> {
  const meaningful = options.messages.filter((message) => message.role !== 'note');
  if (!meaningful.some((message) => message.text.trim() || message.imageDescription)) {
    return { facts: [], events: [] };
  }
  try {
    return await requestMemories({ ...options, messages: meaningful });
  } catch (caught) {
    if (!isContextLimitError(caught) || meaningful.length <= 15) throw caught;
  }

  const facts: string[] = [];
  const events: string[] = [];
  for (let index = 0; index < meaningful.length; index += 15) {
    const found = await requestMemories({
      ...options,
      messages: meaningful.slice(index, index + 15),
      facts: mergeEntries(options.facts, facts),
      events: mergeEntries(options.events, events),
    });
    facts.push(...found.facts);
    events.push(...found.events);
  }
  return { facts, events };
}
