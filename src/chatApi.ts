import { createId, formatStamp } from './format';
import { errorFromResponse, isContextLimitError, ProviderRequestError } from './providerError';
import { activeLocale, languageName, tf } from './i18n';
import {
  needsTranslation,
  type AudioLanguageSetting,
  type OutputLanguageSetting,
  type SpeechLanguageId,
} from './languages';
import {
  entryKey,
  normalizeBackgrounds,
  normalizeEntries,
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

function todayLabel(english: boolean): string {
  return new Intl.DateTimeFormat(english ? 'en-US' : 'de-DE', {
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

const EN_RELATIONSHIP_GUIDE: Record<RelationshipId, string> = {
  dating: 'You are still getting to know each other. Keep the tone careful and respectful, not overly familiar.',
  partner: 'You are a couple. The tone may be familiar and should stay attentive to the profile.',
  friends: 'You are good friends. The tone may be close and uncomplicated.',
  family: 'You are family. The tone may be familiar and should respect that closeness.',
  acquaintance: 'You are acquaintances or colleagues. Stay polite and keep a little distance.',
  unspecified: 'The relationship is not specified. Infer closeness only from the profile and stay cautious when unsure.',
};

const EN_BACKGROUND_GUIDE: Record<BackgroundId, string> = {
  depression: 'The person may have low energy. Avoid pressure and do not demand a quick reaction.',
  borderline: 'Feelings can swing strongly. Stay calm, clear and not accusing.',
  adhd: 'The person gets overwhelmed quickly. Keep messages short and do not stack several demands.',
  anxiety: 'The person gets unsettled quickly. Be unambiguous and avoid hidden blame.',
  highlySensitive: 'The person needs a lot of space. Do not push for immediate closeness or long conversations.',
  burnout: 'The person is currently overloaded. Keep the tone relieving and avoid extra tasks.',
  abandonment: 'The person needs reassurance. Be reliable and clear without exaggerating.',
  autism: 'The person needs clear, direct words. Avoid irony, hints and ambiguous phrasing.',
};

const DE_RELATIONSHIP: Record<RelationshipId, string> = {
  dating: 'Kennenlernphase / Dating',
  partner: 'In einer Beziehung / Partner',
  friends: 'Gute Freunde / Freundschaft',
  family: 'Familie',
  acquaintance: 'Bekanntschaft / Kollege',
  unspecified: 'Sonstiges / Keine Angabe',
};

const EN_RELATIONSHIP: Record<RelationshipId, string> = {
  dating: 'Getting to know each other / dating',
  partner: 'In a relationship / partner',
  friends: 'Good friends',
  family: 'Family',
  acquaintance: 'Acquaintance / colleague',
  unspecified: 'Other / not specified',
};

const DE_BACKGROUND: Record<BackgroundId, string> = {
  depression: 'Depression / Antriebslosigkeit',
  borderline: 'Borderline / Starke Gefühlsschwankungen',
  adhd: 'ADHS / Schnell überreizt',
  anxiety: 'Angststörung / Schnell verunsichert',
  highlySensitive: 'Hochsensibel / Braucht viel Rückzug',
  burnout: 'Burnout / Aktuell stark überlastet',
  abandonment: 'Verlustangst / Braucht viel Bestätigung',
  autism: 'Autismus-Spektrum / Braucht klare, direkte Worte',
};

const EN_BACKGROUND: Record<BackgroundId, string> = {
  depression: 'Depression / low energy',
  borderline: 'Borderline / strong mood swings',
  adhd: 'ADHD / overwhelmed quickly',
  anxiety: 'Anxiety / unsettled quickly',
  highlySensitive: 'Highly sensitive / needs a lot of space',
  burnout: 'Burnout / currently overloaded',
  abandonment: 'Fear of abandonment / needs reassurance',
  autism: 'Autism spectrum / needs clear, direct words',
};

const EN_TONE_CHECK =
  'Empathetic tone check: If the person context mentions sensitive topics (for example depression, borderline, overwhelm, anxiety, crisis, grief or similar) and the user sends their own draft or asks for a reply, first check whether that wording could unintentionally sound pressuring, accusing or easy to misunderstand. Take the relationship into account: early on, be more careful; in a relationship, friendship or family the tone may be closer. If the wording is risky, give a short constructive note first and then a gentler alternative. If it fits, answer without that note.';

export function personSystemPrompt(
  context: string,
  relationship: RelationshipId = 'unspecified',
  backgrounds: BackgroundId[] = [],
  facts: ProfileEntry[] = [],
  events: ProfileEntry[] = [],
  replyLanguage: SpeechLanguageId = 'de',
): string {
  if (replyLanguage !== 'de') return englishPersonPrompt(context, relationship, backgrounds, facts, events, replyLanguage);
  const selected = normalizeBackgrounds(backgrounds);
  const savedFacts = normalizeEntries(facts);
  const savedEvents = normalizeEntries(events);
  const lines = [
    'Du antwortest auf Deutsch. Sei klar, hilfreich und achte auf den Ton der Unterhaltung.',
    `Heutiges Datum: ${todayLabel(false)}. Nutze es, um Termine zeitlich einzuordnen. Vergangene Termine behandelst du als erledigt, kommende Termine berücksichtigst du aktiv.`,
    `Beziehungsstatus: ${DE_RELATIONSHIP[relationship]}. ${RELATIONSHIP_GUIDE[relationship]} Richte Antwortvorschläge und den einfühlsamen Tonfall-Check an dieser Nähe aus.`,
  ];
  if (selected.length === 0) {
    lines.push('Besondere Hintergründe und Bedürfnisse: keine angegeben.');
  } else {
    const details = selected
      .map((id) => `- ${DE_BACKGROUND[id]}. ${BACKGROUND_GUIDE[id]}`)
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

function englishPersonPrompt(
  context: string,
  relationship: RelationshipId,
  backgrounds: BackgroundId[],
  facts: ProfileEntry[],
  events: ProfileEntry[],
  replyLanguage: SpeechLanguageId,
): string {
  const selected = normalizeBackgrounds(backgrounds);
  const savedFacts = normalizeEntries(facts);
  const savedEvents = normalizeEntries(events);
  const language = languageName(replyLanguage, 'en');
  const lines = [
    `Reply only in ${language}. Be clear, helpful and pay attention to the tone of the conversation.`,
    `Today's date: ${todayLabel(true)}. Use it to place appointments in time. Treat past appointments as done and actively keep upcoming ones in mind.`,
    `Relationship status: ${EN_RELATIONSHIP[relationship]}. ${EN_RELATIONSHIP_GUIDE[relationship]} Match reply suggestions and the tone check to this closeness.`,
  ];
  if (selected.length === 0) {
    lines.push('Particular backgrounds and needs: none given.');
  } else {
    const details = selected.map((id) => `- ${EN_BACKGROUND[id]}. ${EN_BACKGROUND_GUIDE[id]}`).join('\n');
    lines.push(`Particular backgrounds and needs you must consider in every reply:\n${details}`);
  }
  lines.push(
    savedFacts.length
      ? `Lasting facts about the person:\n${bulletLines(savedFacts)}`
      : 'Lasting facts about the person: none.',
  );
  lines.push(
    savedEvents.length ? `Appointments and events:\n${bulletLines(savedEvents)}` : 'Appointments and events: none.',
  );
  const notes = context.trim();
  lines.push(
    notes
      ? `Profile notes you must consider in every reply and every screenshot analysis:\n${notes}`
      : 'Profile notes: none.',
  );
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
  replyLanguage: SpeechLanguageId = 'de',
): string {
  const style = writingStyle.trim();
  const profile = personSystemPrompt(context, relationship, backgrounds, facts, events, replyLanguage);
  if (replyLanguage !== 'de') {
    const language = languageName(replyLanguage, 'en');
    let styleBlock: string;
    if (!useOwnStyle) {
      styleBlock =
        'The personal writing style is off for this reply. Answer neutrally in your own standard style. Do not copy wording, emoji, greetings or sentence shape from the chat history. The person context and the tone check still apply.';
    } else if (style) {
      styleBlock = `Personal writing style you should adopt. Write the reply as if the person had written it. Follow wording, tone, emoji, greetings and sentence length:\n${style}\nIf you suggest a gentler alternative, write that in the personal style too.`;
    } else {
      styleBlock = `No personal writing style is saved yet. Answer naturally in ${language} and do not invent a private style. The person context and the tone check still apply.`;
    }
    return `${profile}\n\n${EN_TONE_CHECK}\n\n${styleBlock}`;
  }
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
  return `${profile}\n\n${TONE_CHECK}\n\n${styleBlock}`;
}

export function historyAsText(messages: ChatMessage[]): string {
  return messages
    .filter((message) => message.role !== 'note')
    .map((message) => {
      const english = activeLocale() === 'en';
      const who = message.role === 'user' ? (english ? 'User' : 'Nutzer') : english ? 'Assistant' : 'Assistent';
      const lines = [`[${formatStamp(message.createdAt)}] ${who}: ${message.text}`.trim()];
      if (message.imagePath) {
        lines.push(
          message.imageDescription
            ? `Screenshot: ${message.imageDescription}`
            : english
              ? 'Screenshot without a text description'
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

const CORRECTION_DE =
  'Du bist ein intelligenter Korrektur-Assistent für Sprachnachrichten-Transkripte. Deine Aufgabe ist es, akustische Verhörer von Whisper anhand des Satzzusammenhangs und des Klangs aktiv in das sinnvoll gemeinte Wort zu korrigieren (z. B. wenn ein Wort im Kontext keinen Sinn ergibt, aber ähnlich klingt wie das logische Wort), falsch geschriebene Eigennamen zu berichtigen sowie saubere Zeichensetzung und Absätze einzufügen.\nWICHTIGE REGELN:\n1. Nutze den Satzzusammenhang aktiv, um verhörte Wörter sinnvoll zu reparieren – aber erfinde keine neuen Sätze oder zusätzlichen Informationen hinzu.\n2. Erhalte den natürlichen Schreibstil, die Umgangssprache und die genaue Aussage der Person.\n3. Setze nur dann ein \'[?]\' hinter ein Wort, wenn eine Stelle völlig zusammenhanglos ist und absolut kein Sinn erkennbar ist.\n4. Gib ausschließlich den korrigierten Text ohne Einleitung oder Kommentar zurück.';

const CORRECTION_EN =
  'You are an intelligent correction assistant for voice-message transcripts. Correct Whisper\'s acoustic mishearings from the sentence context and the sound into the word that was actually meant (for example when a word makes no sense in context but sounds like the logical word), fix misspelled proper names, and insert clean punctuation and paragraphs.\nIMPORTANT RULES:\n1. Use the sentence context actively to repair misheard words, but do not invent new sentences or extra information.\n2. Keep the person\'s natural style, colloquial language and exact meaning.\n3. Put a \'[?]\' after a word only when a passage is completely incoherent and no meaning can be recognized at all.\n4. Return only the corrected text, with no introduction and no comment.';

export async function proofreadTranscript(options: {
  provider: ProviderId;
  apiKey: string;
  text: string;
  audioLanguage: AudioLanguageSetting;
  detected: SpeechLanguageId | null;
  outputLanguage: OutputLanguageSetting;
  personName?: string;
}): Promise<string> {
  const source = options.detected ?? (options.audioLanguage === 'auto' ? null : options.audioLanguage);
  const translating = needsTranslation(options.audioLanguage, options.detected, options.outputLanguage);
  const target = translating && options.outputLanguage !== 'original' ? options.outputLanguage : source;
  const german = target === 'de' || (target == null && activeLocale() === 'de');
  const lines = [german ? CORRECTION_DE : CORRECTION_EN];
  const name = options.personName?.trim();
  if (name) {
    lines.push(
      german
        ? `Der Name der Person lautet „${name}“. Nutze ihn als Rechtschreib-Referenz für Eigennamen.`
        : `The person's name is "${name}". Use it as the spelling reference for proper names.`,
    );
  }
  if (translating && options.outputLanguage !== 'original') {
    const language = languageName(options.outputLanguage, german ? 'de' : 'en');
    lines.push(
      german
        ? `Übersetze den korrigierten Text außerdem natürlich und sinngetreu auf ${language}. Gib nur diese Übersetzung zurück.`
        : `Also translate the corrected text naturally and faithfully into ${language}. Return only that translation.`,
    );
  } else if (!german) {
    lines.push(
      target
        ? `Return the corrected text only in ${languageName(target, 'en')}. Do not translate it into another language.`
        : 'Keep the original language of the transcript. Do not translate it.',
    );
  }
  const reply = await completeChat({
    provider: options.provider,
    apiKey: options.apiKey,
    vision: false,
    temperature: 0.2,
    messages: [
      { role: 'system', content: lines.join('\n\n') },
      { role: 'user', content: options.text },
    ],
  });
  return reply.trim() || options.text;
}

export async function translateTranscript(options: {
  provider: ProviderId;
  apiKey: string;
  text: string;
  target: SpeechLanguageId;
}): Promise<string> {
  const locale = activeLocale();
  const language = languageName(options.target, locale);
  const instruction =
    locale === 'en'
      ? `Translate the transcript naturally and faithfully into ${language}. Output only the translation, without quotation marks and without an explanation. Keep names, times and tone. If the text is already in ${language}, return it unchanged.`
      : `Übersetze den Transkript-Text natürlich und originalgetreu auf ${language}. Gib nur die Übersetzung aus, ohne Anführungszeichen und ohne Erklärung. Behalte Namen, Zeitangaben und den Tonfall bei. Wenn der Text bereits auf ${language} ist, gib ihn unverändert zurück.`;
  const reply = await completeChat({
    provider: options.provider,
    apiKey: options.apiKey,
    vision: false,
    messages: [
      {
        role: 'system',
        content: instruction,
      },
      { role: 'user', content: options.text },
    ],
  });
  return reply.trim() || options.text;
}

export async function completeChat(options: {
  provider: ProviderId;
  apiKey: string;
  messages: ApiMessage[];
  vision: boolean;
  temperature?: number;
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
        ...(options.temperature == null ? {} : { temperature: options.temperature }),
      }),
    });
  } catch {
    throw new ProviderRequestError(
      tf('error.offline'),
      null,
    );
  }

  if (!response.ok) throw await errorFromResponse(response);

  let data: { choices?: { message?: { content?: unknown; reasoning?: unknown } }[] };
  try {
    data = (await response.json()) as typeof data;
  } catch {
    throw new ProviderRequestError(tf('error.unreadable'), response.status);
  }

  const text = messageText(data.choices?.[0]?.message ?? {});
  if (!text) {
    throw new ProviderRequestError(tf('error.empty'), response.status);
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
  replyLanguage?: SpeechLanguageId;
}): Promise<string> {
  const replyLanguage = options.replyLanguage ?? 'de';
  const profile = personSystemPrompt(
    options.context,
    options.relationship,
    options.backgrounds ?? [],
    options.facts ?? [],
    options.events ?? [],
    replyLanguage,
  );
  const english = replyLanguage !== 'de';
  const language = languageName(replyLanguage, english ? 'en' : 'de');
  const fullSummary = english
    ? `Summarize the chat so far precisely as bullet points in ${language}. Keep names, facts, agreements, tasks, mood and screenshot contents. Output only the bullet points.`
    : 'Fasse den bisherigen Chatverlauf präzise in Stichpunkten auf Deutsch zusammen. Bewahre Namen, Fakten, Absprachen, Aufgaben, Stimmung und die Inhalte der Screenshots. Gib nur die Stichpunkte aus.';
  const chunkSummary = english
    ? `Summarize this chat excerpt in ${language} in 3 to 5 bullet points. Output only the bullet points.`
    : 'Fasse diesen Chat-Ausschnitt auf Deutsch in 3 bis 5 Stichpunkten zusammen. Gib nur die Stichpunkte aus.';
  const finalSummary = english
    ? `Combine the partial summaries into one precise overall summary in ${language} as bullet points. Keep names, facts, agreements, tasks, mood and screenshot contents. Output only the bullet points.`
    : 'Fasse die folgenden Teil-Zusammenfassungen zu einer präzisen Gesamt-Zusammenfassung in Stichpunkten auf Deutsch zusammen. Bewahre Namen, Fakten, Absprachen, Aufgaben, Stimmung und Screenshot-Inhalte. Gib nur die Stichpunkte aus.';
  const emptyHistory = english ? 'No text history.' : 'Kein Textverlauf.';
  const emptyChunk = english ? 'No text.' : 'Kein Text.';
  const meaningful = options.messages.filter((message) => message.role !== 'note');
  if (meaningful.length <= 15) {
    return completeChat({
      provider: options.provider,
      apiKey: options.apiKey,
      vision: false,
      messages: [
        {
          role: 'system',
          content: `${profile}\n\n${fullSummary}`,
        },
        { role: 'user', content: historyAsText(meaningful) || emptyHistory },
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
            content: `${profile}\n\n${chunkSummary}`,
          },
          { role: 'user', content: historyAsText(chunk) || emptyChunk },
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
        content: `${profile}\n\n${finalSummary}`,
      },
      {
        role: 'user',
        content: partials.map((part, index) => `${english ? 'Part' : 'Teil'} ${index + 1}:\n${part}`).join('\n\n'),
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
  replyLanguage?: SpeechLanguageId;
}): ApiMessage[] {
  const replyLanguage = options.replyLanguage ?? 'de';
  const english = replyLanguage !== 'de';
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
        replyLanguage,
      ),
    },
  ];

  for (const message of options.history) {
    if (message.role === 'note') continue;
    let text = message.text.trim();
    if (message.role === 'user' && message.imageDescription) {
      text = `${text}\n\n[${english ? 'Saved screenshot description' : 'Gespeicherte Beschreibung des Screenshots'}: ${message.imageDescription}]`.trim();
    }
    if (!text) continue;
    messages.push({ role: message.role, content: text });
  }

  if (options.imageBase64) {
    const question = options.text.trim();
    const instruction = question
      ? english
        ? `${question}\n\nFirst briefly describe what is visible in the image, then answer. The person context also applies to the image.`
        : `${question}\n\nBeschreibe zuerst knapp, was auf dem Bild zu sehen ist, und antworte danach. Der Personen-Kontext gilt auch für das Bild.`
      : english
        ? `Describe this screenshot precisely in ${languageName(replyLanguage, 'en')} and relate it to the person context.`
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
    throw new Error(tf('error.noFacts'));
  }
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as { facts?: unknown; events?: unknown };
    return { facts: cleanMemoryItems(parsed.facts), events: cleanMemoryItems(parsed.events) };
  } catch {
    throw new Error(tf('error.noFacts'));
  }
}

function memoryPrompt(facts: ProfileEntry[], events: ProfileEntry[], replyLanguage: SpeechLanguageId): string {
  const english = replyLanguage !== 'de';
  const knownFacts = bulletLines(facts) || (english ? '- none' : '- keine');
  const knownEvents = bulletLines(events) || (english ? '- none' : '- keine');
  if (english) {
    const language = languageName(replyLanguage, 'en');
    return [
      `Today's date: ${todayLabel(true)}.`,
      'You read a chat and add to the other person’s profile.',
      `Write every new fact and event in ${language}.`,
      'Reply only with JSON in this form:',
      '{"facts":["lasting info"],"events":["time-related appointment or plan"]}',
      'facts are lasting information about the person, for example preferences, triggers, boundaries, habits or important life circumstances.',
      'events are time-related appointments, plans and events. Include the date or weekday when the chat mentions it.',
      'Include only information that actually appears in the chat.',
      'Do not create duplicates and do not merely rephrase existing entries. Do not delete existing entries.',
      'If nothing new is recognizable, return empty lists.',
      'No markdown and no explanation.',
      `Facts already saved:\n${knownFacts}`,
      `Appointments already saved:\n${knownEvents}`,
    ].join('\n');
  }
  return [
    `Heutiges Datum: ${todayLabel(false)}.`,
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
  replyLanguage?: SpeechLanguageId;
}): Promise<{ facts: string[]; events: string[] }> {
  const text = await completeChat({
    provider: options.provider,
    apiKey: options.apiKey,
    vision: false,
    messages: [
      { role: 'system', content: memoryPrompt(options.facts, options.events, options.replyLanguage ?? 'de') },
      { role: 'user', content: historyAsText(options.messages) || (options.replyLanguage && options.replyLanguage !== 'de' ? 'No text history.' : 'Kein Textverlauf.') },
    ],
  });
  return parseMemoryPayload(text);
}

export async function summarizeWhatsAppExport(options: {
  provider: ProviderId;
  apiKey: string;
  personName: string;
  history: string;
  shorterHistory: string;
}): Promise<{ summary: string; facts: string[]; events: string[] }> {
  try {
    return await requestWhatsAppImport(options.provider, options.apiKey, options.personName, options.history);
  } catch (caught) {
    if (!isContextLimitError(caught) || options.shorterHistory === options.history) throw caught;
    return requestWhatsAppImport(options.provider, options.apiKey, options.personName, options.shorterHistory);
  }
}

async function requestWhatsAppImport(
  provider: ProviderId,
  apiKey: string,
  personName: string,
  history: string,
): Promise<{ summary: string; facts: string[]; events: string[] }> {
  const english = activeLocale() !== 'de';
  const name = personName.trim() || (english ? 'the other person' : 'die andere Person');
  const instruction = english
    ? [
        `You read a WhatsApp export with ${name}.`,
        'Reply only with JSON in this form:',
        '{"summary":"current situation","facts":["lasting info"],"events":["appointment or plan"]}',
        'summary describes the current situation, the topics and the mood in a few precise sentences. Write it in English.',
        'facts are lasting information about this person. events are time-related appointments, plans and events.',
        'Use only information that actually appears in the export. Do not invent messages, facts or plans.',
        'No markdown and no explanation.',
      ].join('\n')
    : [
        `Du liest einen WhatsApp-Export mit ${name}.`,
        'Antworte ausschließlich mit JSON in dieser Form:',
        '{"summary":"aktuelle Lage","facts":["dauerhafte Info"],"events":["Termin oder Plan"]}',
        'summary beschreibt in wenigen präzisen Sätzen die aktuelle Gesprächslage, die Themen und die Stimmung. Schreibe sie auf Deutsch.',
        'facts sind dauerhafte Infos zu dieser Person. events sind zeitbezogene Termine, Pläne und Ereignisse.',
        'Übernimm nur Infos, die im Export tatsächlich vorkommen. Erfinde keine Nachrichten, Fakten oder Pläne.',
        'Kein Markdown und kein Erklärungstext.',
      ].join('\n');
  const text = await completeChat({
    provider,
    apiKey,
    vision: false,
    messages: [
      { role: 'system', content: instruction },
      { role: 'user', content: history || (english ? 'No messages.' : 'Keine Nachrichten.') },
    ],
  });
  return parseImportPayload(text);
}

function parseImportPayload(raw: string): { summary: string; facts: string[]; events: string[] } {
  const cleaned = raw.replace(/```json|```/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error(tf('import.failed'));
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as {
      summary?: unknown;
      facts?: unknown;
      events?: unknown;
    };
    const summary = typeof parsed.summary === 'string' ? parsed.summary.replace(/\s+/g, ' ').trim() : '';
    if (!summary) throw new Error(tf('import.failed'));
    return {
      summary,
      facts: cleanMemoryItems(parsed.facts),
      events: cleanMemoryItems(parsed.events),
    };
  } catch (caught) {
    if (caught instanceof Error && caught.message === tf('import.failed')) throw caught;
    throw new Error(tf('import.failed'));
  }
}

export async function extractProfileMemories(options: {
  provider: ProviderId;
  apiKey: string;
  messages: ChatMessage[];
  facts: ProfileEntry[];
  events: ProfileEntry[];
  replyLanguage?: SpeechLanguageId;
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
