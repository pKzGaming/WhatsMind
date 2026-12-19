import { stripCheckBlock } from './chatCheck';
import { ageFromBirthDate, eventDates, normalizeBirthDate, stripLeadingDate } from './dates';
import { createId, formatStamp } from './format';
import { errorFromResponse, isContextLimitError, ProviderRequestError } from './providerError';
import { activeLocale, languageName, tf } from './i18n';
import { loadSettings } from './settingsStore';
import {
  needsTranslation,
  type AudioLanguageSetting,
  type OutputLanguageSetting,
  type SpeechLanguageId,
} from './languages';
import {
  entryKey,
  normalizeBackgrounds,
  normalizeChildren,
  normalizeEntries,
  normalizeFatherRelation,
  normalizeEvents,
  messageImagePaths,
  type BackgroundId,
  type ChatMessage,
  type ChildEntry,
  type EventDraft,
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

const GROQ_FALLBACK_MODEL = 'llama-3.3-70b-versatile';
const GROQ_HISTORY_LIMIT = 12;
const OLDER_IMAGE = '[Älteres Bild]';
const GEMINI_MODEL = 'gemini-3.5-flash-lite';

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

const WEEKDAYS_DE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function calendarDayLabel(date: Date, english: boolean): string {
  const weekdays = english ? WEEKDAYS_EN : WEEKDAYS_DE;
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${weekdays[date.getDay()]}, ${day}.${month}.${date.getFullYear()}`;
}

function currentMomentLabel(now: Date, english: boolean): string {
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const day = calendarDayLabel(now, english);
  return english ? `${day}, ${hours}:${minutes}` : `${day}, ${hours}:${minutes} Uhr`;
}

const TIME_CHECK_DE =
  'WICHTIG ZUR ZEITLICHEN EINORDNUNG: Achte bei hochgeladenen Chat-Screenshots (auf die Uhrzeiten in den Sprechblasen sowie Datums-Banner wie \'Heute\', \'Gestern\' oder ein Datum) und bei importierten WhatsApp-Nachrichten auf die Zeitstempel und vergleiche sie mit dem aktuellen Zeitpunkt oben.\n- WICHTIGE AUSNAHME (Kontext-Screenshots): Wenn der Nutzer ein älteres Bild nur als Hintergrund-Info schickt (z. B. erkennbar an seinem Begleittext wie \'Das hat sie früher geschrieben\' oder weil im Chat direkt davor bereits aktuellere Nachrichten von heute vorliegen), behandle es nur als Vorgeschichte – gehe NICHT fälschlicherweise davon aus, dass ihr aktuell keinen Kontakt habt.\n- Nur wenn die ALLERLETZTE aktuelle Nachricht im Gespräch tatsächlich schon viele Stunden oder Tage zurückliegt, passe deinen Tonfall und deine Antwortvorschläge entspannt an diesen zeitlichen Abstand und die aktuelle Tageszeit an.';

const TIME_CHECK_EN =
  'IMPORTANT FOR PLACING MESSAGES IN TIME: On uploaded chat screenshots, watch the times in the bubbles and date banners such as "Today", "Yesterday" or a date, and on imported WhatsApp messages watch the timestamps, and compare them with the current moment above.\n- IMPORTANT EXCEPTION (context screenshots): If the user sends an older image only as background information (for example recognizable from accompanying text such as "She wrote this earlier", or because more recent messages from today already appear directly before it in the chat), treat it only as backstory. Do NOT wrongly assume that you currently have no contact.\n- Only if the VERY LAST current message in the conversation is actually many hours or days old, adapt your tone and reply suggestions calmly to that gap and to the current time of day.';

function calendarPrompt(english: boolean): string {
  const now = new Date();
  const start = new Date(now);
  start.setHours(12, 0, 0, 0);
  const days: string[] = [];
  for (let offset = 0; offset < 14; offset += 1) {
    const date = new Date(start);
    date.setDate(start.getDate() + offset);
    days.push(calendarDayLabel(date, english));
  }
  const [today, ...upcoming] = days;
  const moment = currentMomentLabel(now, english);
  if (english) {
    return `Current date: ${today}. Upcoming days: ${upcoming.join('; ')}. Read weekdays and dates from this overview. Do not estimate them.\nCurrent moment: ${moment}.\n${TIME_CHECK_EN}`;
  }
  return `Aktuelles Datum: ${today}. Kommende Tage: ${upcoming.join('; ')}. Lies Wochentage und Daten aus dieser Übersicht ab und schätze sie nicht.\nAktueller Zeitpunkt: ${moment}.\n${TIME_CHECK_DE}`;
}

function bulletLines(entries: ProfileEntry[]): string {
  return normalizeEntries(entries)
    .map((entry) => `- ${entry.text}`)
    .join('\n');
}

function eventLines(entries: ProfileEntry[]): string {
  return normalizeEvents(entries)
    .map((entry) => {
      const stamp = entry.date ? `${entry.date}${entry.isoDate ? ` (${entry.isoDate})` : ''}: ` : '';
      return `- ${stamp}${entry.text}`;
    })
    .join('\n');
}

function ageLabel(age: number, english: boolean): string {
  if (english) return age === 1 ? '1 year' : `${age} years`;
  return age === 1 ? '1 Jahr' : `${age} Jahre`;
}

function userBirthLine(birthDate: string, english: boolean): string {
  const normalized = normalizeBirthDate(birthDate);
  const age = ageFromBirthDate(normalized);
  if (!normalized || age == null) {
    return english ? 'Birth date of the user: not specified.' : 'Geburtsdatum des Nutzers: nicht angegeben.';
  }
  return english
    ? `Birth date of the user: ${normalized}, current age: ${ageLabel(age, true)}.`
    : `Geburtsdatum des Nutzers: ${normalized}, aktuelles Alter: ${ageLabel(age, false)}.`;
}

function fatherRelationText(relation: ChildEntry['fatherRelation'], english: boolean): string {
  if (relation === 'partner') return english ? 'current partner' : 'Aktueller Partner';
  if (relation === 'user') return english ? 'Me / user' : 'Ich / Nutzer';
  return english ? 'ex-partner / separated – NOT together anymore!' : 'Ex-Partner / getrennt – NICHT mehr zusammen!';
}

function personDetailLines(
  birthDate: string,
  children: ChildEntry[],
  english: boolean,
  relationship: RelationshipId,
): string[] {
  const normalized = normalizeBirthDate(birthDate);
  const age = ageFromBirthDate(normalized);
  const lines = [
    normalized && age != null
      ? english
        ? `Birth date of the person: ${normalized}, current age: ${ageLabel(age, true)}.`
        : `Geburtsdatum der Person: ${normalized}, aktuelles Alter: ${ageLabel(age, false)}.`
      : english
        ? 'Birth date of the person: not specified.'
        : 'Geburtsdatum der Person: nicht angegeben.',
  ];
  const kids = normalizeChildren(children);
  if (!kids.length) {
    lines.push(english ? 'Children of the person: none entered.' : 'Kinder der Person: keine eingetragen.');
    return lines;
  }
  const rows = kids.map((child) => {
    const name = child.name || (english ? 'Child' : 'Kind');
    const childAge = ageFromBirthDate(child.birthDate);
    const ageText =
      childAge != null
        ? ageLabel(childAge, english)
        : child.age || (english ? 'age not specified' : 'Alter nicht angegeben');
    const born = child.birthDate ? (english ? `, born ${child.birthDate}` : `, geboren ${child.birthDate}`) : '';
    const relation = normalizeFatherRelation(child.fatherRelation);
    const father =
      child.fatherName ||
      (relation === 'user' ? (english ? 'Me / user' : 'Ich / Nutzer') : english ? 'not specified' : 'nicht angegeben');
    return english
      ? `- Child: ${name} (age ${ageText}${born}), father: ${father} (${fatherRelationText(relation, true)})`
      : `- Kind: ${name} (Alter ${ageText}${born}), Vater: ${father} (${fatherRelationText(relation, false)})`;
  });
  lines.push(`${english ? 'Children of the person' : 'Kinder der Person'}:\n${rows.join('\n')}`);
  if (english) {
    lines.push(
      'If a father is marked "ex-partner / separated", the person and that father are definitely NOT together anymore, even if the chat talks a lot about the father or shared topics about the child. If the person is in the getting-to-know phase or single, the same applies: they are not together, unless that child is explicitly marked "current partner" or "Me / user".',
    );
  } else {
    lines.push(
      'Wenn beim Vater „Ex-Partner / getrennt“ steht, sind die Person und dieser Vater definitiv NICHT mehr zusammen, selbst wenn im Chat viel über den Vater oder gemeinsame Kindesthemen gesprochen wird. Wenn die Person in der Kennenlernphase oder Single ist, gilt dasselbe: Die beiden sind nicht zusammen, außer beim Kind steht ausdrücklich „Aktueller Partner“ oder „Ich / Nutzer“.',
    );
  }
  if (relationship === 'dating') {
    lines.push(
      english
        ? 'The person is in the getting-to-know phase or single.'
        : 'Die Person ist in der Kennenlernphase bzw. Single.',
    );
  }
  return lines;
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
  birthDate = '',
  children: ChildEntry[] = [],
): string {
  if (replyLanguage !== 'de') {
    return englishPersonPrompt(context, relationship, backgrounds, facts, events, replyLanguage, birthDate, children);
  }
  const selected = normalizeBackgrounds(backgrounds);
  const savedFacts = normalizeEntries(facts);
  const savedEvents = normalizeEvents(events);
  const lines = [
    'Du antwortest auf Deutsch. Sei klar, hilfreich und achte auf den Ton der Unterhaltung.',
    `Heutiges Datum: ${todayLabel(false)}. Nutze es, um Termine zeitlich einzuordnen. Vergangene Termine behandelst du als erledigt, kommende Termine berücksichtigst du aktiv.`,
    `Beziehungsstatus: ${DE_RELATIONSHIP[relationship]}. ${RELATIONSHIP_GUIDE[relationship]} Richte Antwortvorschläge und den einfühlsamen Tonfall-Check an dieser Nähe aus.`,
    ...personDetailLines(birthDate, children, false, relationship),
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
      ? `Termine und Ereignisse, chronologisch vom ältesten zum neuesten Datum:\n${eventLines(savedEvents)}`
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
  birthDate: string,
  children: ChildEntry[],
): string {
  const selected = normalizeBackgrounds(backgrounds);
  const savedFacts = normalizeEntries(facts);
  const savedEvents = normalizeEvents(events);
  const language = languageName(replyLanguage, 'en');
  const lines = [
    `Reply only in ${language}. Be clear, helpful and pay attention to the tone of the conversation.`,
    `Today's date: ${todayLabel(true)}. Use it to place appointments in time. Treat past appointments as done and actively keep upcoming ones in mind.`,
    `Relationship status: ${EN_RELATIONSHIP[relationship]}. ${EN_RELATIONSHIP_GUIDE[relationship]} Match reply suggestions and the tone check to this closeness.`,
    ...personDetailLines(birthDate, children, true, relationship),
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
    savedEvents.length
      ? `Appointments and events, chronological from the oldest to the newest date:\n${eventLines(savedEvents)}`
      : 'Appointments and events: none.',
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

const CHAT_QUALITY_DE =
  'Bei hochgeladenen WhatsApp-Screenshots sind Sprechblasen auf der RECHTEN Seite (meist grün/smaragdgrün) IMMER Nachrichten vom Nutzer selbst, und Sprechblasen auf der LINKEN Seite (meist dunkelgrau/weiß) IMMER Nachrichten vom Gesprächspartner. Verwechsle niemals Sender und Empfänger.\n\nWenn der Nutzer einen Screenshot oder eine Nachricht schickt, beschreibe NICHT umständlich, was auf dem Bild zu sehen ist, sondern komm direkt auf den Punkt. Wenn du Antwortvorschläge formulierst, schreibe sie wie echte, natürliche WhatsApp-Nachrichten (kurz, authentisch, ohne geschwollene KI-Floskeln oder unnötige Anführungszeichen), damit der Nutzer sie sofort 1:1 kopieren kann.\n\nWenn du eine konkrete WhatsApp-Nachricht zum Versenden vorschlägst, setze genau diese Nachricht zwischen die Marker [VORSCHLAG] und [/VORSCHLAG], ohne zusätzliche Anführungszeichen.\n\nStelle JEDER Antwort intern einen kurzen Selbstprüfungs-Block in den Tags <check>...</check> voran. Prüfe darin in 3–4 kurzen Stichpunkten:\n- Wer hat welche Nachricht geschrieben (Rechts = Nutzer, Links = Gesprächspartner; Ex-Partner/Kindesvater nicht mit aktuellem Partner verwechseln)?\n- Wie ist der zeitliche Abstand zwischen der letzten Nachricht und der aktuellen Uhrzeit?\n- Welche Fakten, Termine oder besonderen Hintergründe aus dem Steckbrief sind hier wichtig?\n- Ergibt meine geplante Antwort im Gesamtzusammenhang wirklich Sinn und trifft sie den richtigen Ton?\nErst NACH </check> schreibst du die eigentliche, durchdachte Antwort, inklusive [VORSCHLAG]...[/VORSCHLAG], falls du eine Nachricht vorschlägst.\n\nWenn der Nutzer gleichzeitig Chat-Screenshots und transkribierte Sprachmemos in einer Nachricht sendet, ordne den Inhalt der Sprachmemos anhand des Gesprächsflusses und der Uhrzeiten sinnvoll in den Verlauf der Screenshots ein.';

const CHAT_QUALITY_EN =
  'On uploaded WhatsApp screenshots, bubbles on the RIGHT side (usually green/emerald) are ALWAYS messages from the user, and bubbles on the LEFT side (usually dark gray/white) are ALWAYS messages from the conversation partner. Never mix up sender and recipient.\n\nWhen the user sends a screenshot or a message, do NOT describe at length what is visible in the image. Get straight to the point. When you write reply suggestions, write them like real, natural WhatsApp messages (short, authentic, without inflated AI phrases or unnecessary quotation marks), so the user can copy them immediately as they are.\n\nWhen you suggest a concrete WhatsApp message to send, put exactly that message between the markers [VORSCHLAG] and [/VORSCHLAG], without extra quotation marks.\n\nBefore EVERY reply, internally prepend a short self-check block in the tags <check>...</check>. Check these points in 3–4 short bullets:\n- Who wrote which message (right = user, left = conversation partner; do not confuse an ex-partner or the child’s father with the current partner)?\n- What is the time gap between the last message and the current time?\n- Which facts, appointments or particular backgrounds from the profile matter here?\n- Does my planned reply really make sense in the full context and hit the right tone?\nOnly AFTER </check> write the actual, considered reply, including [VORSCHLAG]...[/VORSCHLAG] if you suggest a message.\n\nIf the user sends chat screenshots and transcribed voice memos in the same message, place the voice-memo content into the screenshot conversation by following the flow of the chat and the timestamps.';

export function chatSystemPrompt(
  context: string,
  writingStyle: string,
  useOwnStyle: boolean,
  relationship: RelationshipId = 'unspecified',
  backgrounds: BackgroundId[] = [],
  facts: ProfileEntry[] = [],
  events: ProfileEntry[] = [],
  replyLanguage: SpeechLanguageId = 'de',
  birthDate = '',
  children: ChildEntry[] = [],
): string {
  const style = writingStyle.trim();
  const profile = personSystemPrompt(context, relationship, backgrounds, facts, events, replyLanguage, birthDate, children);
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
    return `${profile}\n\n${EN_TONE_CHECK}\n\n${CHAT_QUALITY_EN}\n\n${styleBlock}`;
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
  return `${profile}\n\n${TONE_CHECK}\n\n${CHAT_QUALITY_DE}\n\n${styleBlock}`;
}

export function historyAsText(messages: ChatMessage[]): string {
  return messages
    .filter((message) => message.role !== 'note')
    .map((message) => {
      const english = activeLocale() === 'en';
      const who = message.role === 'user' ? (english ? 'User' : 'Nutzer') : english ? 'Assistant' : 'Assistent';
      const lines = [`[${formatStamp(message.createdAt)}] ${who}: ${message.text}`.trim()];
      if (messageImagePaths(message).length) {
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
    partnerName: options.personName,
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

function identityPrompt(
  profileName: string,
  whatsappName: string,
  partnerName: string | undefined,
  english: boolean,
  birthDate: string,
): string {
  const name = profileName.trim() || (english ? 'not specified' : 'nicht angegeben');
  const whatsapp = whatsappName.trim() || (english ? 'not specified' : 'nicht angegeben');
  const partner = partnerName?.trim() || (english ? 'not specified' : 'nicht angegeben');
  const birth = userBirthLine(birthDate, english);
  if (english) {
    return `The user is named ${name} and writes in WhatsApp under the display name '${whatsapp}'. The conversation partner in the chat is ${partner}. ${birth} Distinguish precisely between statements and nicknames of the user and those of the conversation partner. If the user calls the partner "Minou", that is a nickname for the partner and not the other way around. Facts and appointments about the partner must not be assigned to the user, and the reverse is also true.`;
  }
  return `Der Nutzer heißt ${name} und schreibt in WhatsApp unter dem Anzeigenamen '${whatsapp}'. Der Gesprächspartner im Chat ist ${partner}. ${birth} Unterscheide genau zwischen Aussagen und Spitznamen des Nutzers und denen des Gesprächspartners. Wenn der Nutzer den Gesprächspartner „Minou“ nennt, ist das ein Kosename für den Gesprächspartner und nicht umgekehrt. Fakten und Termine des Gesprächspartners gehören nicht zum Nutzer, und umgekehrt.`;
}

function replaceOlderImages(message: ApiMessage): ApiMessage {
  if (typeof message.content === 'string') return message;
  return {
    role: message.role,
    content: message.content.map((part) => (part.type === 'image_url' ? { type: 'text', text: OLDER_IMAGE } : part)),
  };
}

function limitGroqMessages(messages: ApiMessage[]): ApiMessage[] {
  const system = messages.filter((message) => message.role === 'system');
  const rest = messages.filter((message) => message.role !== 'system');
  if (!rest.length) return messages;
  const current = rest[rest.length - 1];
  const history = rest.slice(0, -1).slice(-GROQ_HISTORY_LIMIT).map(replaceOlderImages);
  return [...system, ...history, current];
}

function geminiParts(content: ApiMessage['content']): { text?: string; inlineData?: { mimeType: string; data: string } }[] {
  if (typeof content === 'string') return [{ text: content }];
  const parts: { text?: string; inlineData?: { mimeType: string; data: string } }[] = [];
  for (const part of content) {
    if (part.type === 'text') {
      parts.push({ text: part.text });
      continue;
    }
    const match = /^data:([^;]+);base64,(.+)$/.exec(part.image_url.url);
    if (match) parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
  }
  return parts.length ? parts : [{ text: '' }];
}

async function completeGemini(options: {
  apiKey: string;
  messages: ApiMessage[];
  temperature?: number;
  maxTokens?: number;
}): Promise<string> {
  const system = options.messages
    .filter((message) => message.role === 'system')
    .map((message) => (typeof message.content === 'string' ? message.content : message.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n')))
    .filter(Boolean)
    .join('\n\n');
  const contents = options.messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: geminiParts(message.content),
    }));
  let response: Response;
  try {
    response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(options.apiKey)}`,
      {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
          contents,
          generationConfig: {
            ...(options.temperature == null ? {} : { temperature: options.temperature }),
            ...(options.maxTokens == null ? {} : { maxOutputTokens: options.maxTokens }),
          },
        }),
      },
    );
  } catch {
    throw new ProviderRequestError(tf('error.offline'), null);
  }
  if (!response.ok) throw await errorFromResponse(response);
  let data: { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  try {
    data = (await response.json()) as typeof data;
  } catch {
    throw new ProviderRequestError(tf('error.unreadable'), response.status);
  }
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((part) => part.text?.trim() ?? '')
    .filter(Boolean)
    .join('\n')
    .trim();
  if (!text) throw new ProviderRequestError(tf('error.empty'), response.status);
  return text;
}

async function postChatCompletions(options: {
  provider: 'groq' | 'openai';
  apiKey: string;
  model: string;
  messages: ApiMessage[];
  temperature?: number;
  maxTokens?: number;
}): Promise<Response> {
  try {
    return await fetch(ENDPOINTS[options.provider], {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: options.model,
        messages: options.messages,
        ...(options.temperature == null ? {} : { temperature: options.temperature }),
        ...(options.maxTokens == null ? {} : { max_tokens: options.maxTokens }),
      }),
    });
  } catch {
    throw new ProviderRequestError(tf('error.offline'), null);
  }
}

export async function completeChat(options: {
  provider: ProviderId;
  apiKey: string;
  messages: ApiMessage[];
  vision: boolean;
  temperature?: number;
  partnerName?: string;
  maxTokens?: number;
}): Promise<string> {
  const settings = await loadSettings().catch(() => null);
  const english = activeLocale() === 'en';
  const identity = identityPrompt(
    settings?.profileName ?? '',
    settings?.whatsappName ?? '',
    options.partnerName,
    english,
    settings?.profileBirthDate ?? '',
  );
  let messages: ApiMessage[] = [
    { role: 'system', content: `${calendarPrompt(english)}\n\n${identity}` },
    ...options.messages,
  ];
  if (options.provider === 'gemini') {
    return completeGemini({
      apiKey: options.apiKey,
      messages,
      temperature: options.temperature,
      maxTokens: options.maxTokens,
    });
  }

  if (options.provider === 'groq') messages = limitGroqMessages(messages);
  const model = options.vision ? VISION_MODELS[options.provider] : TEXT_MODELS[options.provider];
  let response = await postChatCompletions({
    provider: options.provider,
    apiKey: options.apiKey,
    model,
    messages,
    temperature: options.temperature,
    maxTokens: options.maxTokens,
  });

  if (!response.ok && options.provider === 'groq' && response.status === 429) {
    const fallbackMessages = messages.map((message, index) =>
      index === messages.length - 1 ? message : replaceOlderImages(message),
    );
    const current = fallbackMessages[fallbackMessages.length - 1];
    if (current && typeof current.content !== 'string') {
      fallbackMessages[fallbackMessages.length - 1] = replaceOlderImages(current);
    }
    response = await postChatCompletions({
      provider: 'groq',
      apiKey: options.apiKey,
      model: GROQ_FALLBACK_MODEL,
      messages: fallbackMessages,
      temperature: options.temperature,
      maxTokens: options.maxTokens,
    });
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
  birthDate?: string;
  children?: ChildEntry[];
  messages: ChatMessage[];
  provider: ProviderId;
  apiKey: string;
  replyLanguage?: SpeechLanguageId;
  partnerName?: string;
}): Promise<string> {
  const replyLanguage = options.replyLanguage ?? 'de';
  const profile = personSystemPrompt(
    options.context,
    options.relationship,
    options.backgrounds ?? [],
    options.facts ?? [],
    options.events ?? [],
    replyLanguage,
    options.birthDate ?? '',
    options.children ?? [],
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
      partnerName: options.partnerName,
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
        partnerName: options.partnerName,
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
    partnerName: options.partnerName,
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
  birthDate?: string;
  children?: ChildEntry[];
  history: ChatMessage[];
  text: string;
  imageBase64s: string[];
  includesVoiceMemos?: boolean;
  writingStyle: string;
  useOwnStyle: boolean;
  replyLanguage?: SpeechLanguageId;
  provider?: ProviderId;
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
        options.birthDate ?? '',
        options.children ?? [],
      ),
    },
  ];

  const history =
    options.provider === 'groq'
      ? options.history.filter((message) => message.role !== 'note').slice(-GROQ_HISTORY_LIMIT)
      : options.history;
  for (const message of history) {
    if (message.role === 'note') continue;
    let text = (message.role === 'assistant' ? stripCheckBlock(message.text) : message.text).trim();
    if (message.role === 'user' && messageImagePaths(message).length) {
      text =
        options.provider === 'groq'
          ? `${text}\n\n${OLDER_IMAGE}`.trim()
          : message.imageDescription
            ? `${text}\n\n[${english ? 'Saved screenshot description' : 'Gespeicherte Beschreibung des Screenshots'}: ${stripCheckBlock(message.imageDescription)}]`.trim()
            : text;
    } else if (message.role === 'user' && message.imageDescription) {
      text = `${text}\n\n[${english ? 'Saved screenshot description' : 'Gespeicherte Beschreibung des Screenshots'}: ${stripCheckBlock(message.imageDescription)}]`.trim();
    }
    if (!text) continue;
    messages.push({ role: message.role, content: text });
  }

  if (options.imageBase64s.length) {
    const question = options.text.trim();
    const many = options.imageBase64s.length > 1;
    const voiceHint = options.includesVoiceMemos
      ? english
        ? 'The text also contains transcribed voice memos. Place them into the screenshot conversation by following the chat flow and the timestamps.'
        : 'Der Text enthält außerdem transkribierte Sprachmemos. Ordne sie anhand des Gesprächsflusses und der Uhrzeiten in den Verlauf der Screenshots ein.'
      : '';
    const instruction = question
      ? english
        ? `${question}\n\nRead the screenshots in this order, keep sender and recipient apart, and answer directly. The person context also applies to the images.${voiceHint ? `\n${voiceHint}` : ''}`
        : `${question}\n\nLies die Screenshots in dieser Reihenfolge, unterscheide Sender und Empfänger und antworte direkt. Der Personen-Kontext gilt auch für die Bilder.${voiceHint ? `\n${voiceHint}` : ''}`
      : english
        ? many
          ? 'Read these screenshots in order, keep sender and recipient apart, and answer directly in relation to the person context.'
          : 'Read this screenshot, keep sender and recipient apart, and answer directly in relation to the person context.'
        : many
          ? 'Lies diese Screenshots der Reihe nach, unterscheide Sender und Empfänger und antworte direkt mit Bezug auf den Personen-Kontext.'
          : 'Lies diesen Screenshot, unterscheide Sender und Empfänger und antworte direkt mit Bezug auf den Personen-Kontext.';
    messages.push({
      role: 'user',
      content: [
        { type: 'text', text: instruction },
        ...options.imageBase64s.map((image) => ({
          type: 'image_url' as const,
          image_url: { url: `data:image/jpeg;base64,${image}` },
        })),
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

export function mergeEvents(current: ProfileEntry[], incoming: Array<EventDraft | string>): ProfileEntry[] {
  const next = normalizeEvents(current);
  let added = false;
  for (const raw of incoming) {
    const draft = typeof raw === 'string' ? eventDraftFromUnknown(raw) : eventDraftFromUnknown(raw);
    if (!draft) continue;
    const key = entryKey(`${draft.isoDate}|${draft.text}`);
    const existing = next.find((entry) => entryKey(`${entry.isoDate ?? ''}|${entry.text}`) === key);
    if (existing) {
      if (!existing.isoDate && draft.isoDate) {
        existing.date = draft.date;
        existing.isoDate = draft.isoDate;
        added = true;
      }
      continue;
    }
    next.push({ id: createId(), text: draft.text, date: draft.date, isoDate: draft.isoDate });
    added = true;
  }
  return added ? normalizeEvents(next) : normalizeEvents(current);
}

function eventDraftFromUnknown(value: unknown): EventDraft | null {
  let text = '';
  let date = '';
  let isoDate = '';
  if (typeof value === 'string') {
    text = value.replace(/\s+/g, ' ').trim();
  } else if (value && typeof value === 'object') {
    const record = value as { text?: unknown; description?: unknown; date?: unknown; isoDate?: unknown };
    const rawText = typeof record.text === 'string' ? record.text : typeof record.description === 'string' ? record.description : '';
    text = rawText.replace(/\s+/g, ' ').trim();
    date = typeof record.date === 'string' ? record.date.trim() : '';
    isoDate = typeof record.isoDate === 'string' ? record.isoDate.trim() : '';
  }
  if (!text || text.length > 280) return null;
  const dates = eventDates(date, isoDate, text);
  return { text: dates.date ? stripLeadingDate(text) : text, date: dates.date, isoDate: dates.isoDate };
}

function cleanEventItems(value: unknown): EventDraft[] {
  if (!Array.isArray(value)) return [];
  const items: EventDraft[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const draft = eventDraftFromUnknown(item);
    if (!draft) continue;
    const key = entryKey(`${draft.isoDate}|${draft.text}`);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(draft);
  }
  return items.slice(0, 20);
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

function parseMemoryPayload(raw: string): { facts: string[]; events: EventDraft[] } {
  const cleaned = raw.replace(/```json|```/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error(tf('error.noFacts'));
  }
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as { facts?: unknown; events?: unknown };
    return { facts: cleanMemoryItems(parsed.facts), events: cleanEventItems(parsed.events) };
  } catch {
    throw new Error(tf('error.noFacts'));
  }
}

function memoryPrompt(
  facts: ProfileEntry[],
  events: ProfileEntry[],
  replyLanguage: SpeechLanguageId,
  birthDate: string,
  children: ChildEntry[],
  relationship: RelationshipId,
): string {
  const english = replyLanguage !== 'de';
  const knownFacts = bulletLines(facts) || (english ? '- none' : '- keine');
  const knownEvents = eventLines(events) || (english ? '- none' : '- keine');
  const details = personDetailLines(birthDate, children, english, relationship).join('\n');
  if (english) {
    const language = languageName(replyLanguage, 'en');
    return [
      `Today's date: ${todayLabel(true)}.`,
      details,
      'You read a chat and add to the other person’s profile.',
      `Write every new fact and event in ${language}.`,
      'Reply only with JSON in this form:',
      '{"facts":["lasting info"],"events":[{"date":"TT.MM.JJJJ","isoDate":"YYYY-MM-DD","text":"appointment or plan"}]}',
      'facts are lasting information about the person, for example preferences, triggers, boundaries, habits or important life circumstances.',
      'events are time-related appointments, plans and events. For every event always include the exact date as date in TT.MM.JJJJ and isoDate in YYYY-MM-DD. Read the weekday and date from the calendar overview. Do not estimate them.',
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
    details,
    'Du liest einen Chat und ergänzt den Steckbrief der anderen Person.',
    'Antworte ausschließlich mit JSON in dieser Form:',
    '{"facts":["dauerhafte Info"],"events":[{"date":"TT.MM.JJJJ","isoDate":"YYYY-MM-DD","text":"Termin oder Plan"}]}',
    'facts sind dauerhafte Infos zur Person, zum Beispiel Vorlieben, Trigger, Grenzen, Gewohnheiten oder wichtige Lebensumstände.',
    'events sind zeitbezogene Termine, Pläne und Ereignisse. Liefere bei jedem Termin immer das exakte Datum als date im Format TT.MM.JJJJ und als isoDate im Format YYYY-MM-DD. Lies Wochentag und Datum aus der Kalender-Übersicht ab und schätze sie nicht.',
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
  birthDate?: string;
  children?: ChildEntry[];
  relationship?: RelationshipId;
  replyLanguage?: SpeechLanguageId;
  partnerName?: string;
}): Promise<{ facts: string[]; events: EventDraft[] }> {
  const text = await completeChat({
    provider: options.provider,
    apiKey: options.apiKey,
    vision: false,
    partnerName: options.partnerName,
    messages: [
      {
        role: 'system',
        content: memoryPrompt(
          options.facts,
          options.events,
          options.replyLanguage ?? 'de',
          options.birthDate ?? '',
          options.children ?? [],
          options.relationship ?? 'unspecified',
        ),
      },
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
  birthDate?: string;
  children?: ChildEntry[];
  facts?: ProfileEntry[];
  events?: ProfileEntry[];
  relationship?: RelationshipId;
}): Promise<{ summary: string; facts: string[]; events: EventDraft[] }> {
  try {
    return await requestWhatsAppImport(options);
  } catch (caught) {
    if (!isContextLimitError(caught) || options.shorterHistory === options.history) throw caught;
    return requestWhatsAppImport({ ...options, history: options.shorterHistory });
  }
}

async function requestWhatsAppImport(options: {
  provider: ProviderId;
  apiKey: string;
  personName: string;
  history: string;
  birthDate?: string;
  children?: ChildEntry[];
  facts?: ProfileEntry[];
  events?: ProfileEntry[];
  relationship?: RelationshipId;
}): Promise<{ summary: string; facts: string[]; events: EventDraft[] }> {
  const { provider, apiKey, personName, history } = options;
  const english = activeLocale() !== 'de';
  const name = personName.trim() || (english ? 'the other person' : 'die andere Person');
  const details = personDetailLines(
    options.birthDate ?? '',
    options.children ?? [],
    english,
    options.relationship ?? 'unspecified',
  ).join('\n');
  const knownFacts = bulletLines(options.facts ?? []) || (english ? '- none' : '- keine');
  const knownEvents = eventLines(options.events ?? []) || (english ? '- none' : '- keine');
  const instruction = english
    ? [
        `You read a WhatsApp export with ${name}.`,
        details,
        `Facts already saved:\n${knownFacts}`,
        `Appointments already saved:\n${knownEvents}`,
        'Reply only with JSON in this form:',
        '{"summary":"current situation","facts":["lasting info"],"events":[{"date":"TT.MM.JJJJ","isoDate":"YYYY-MM-DD","text":"appointment or plan"}]}',
        'summary describes the current situation, the topics and the mood in a few precise sentences. Write it in English.',
        'facts are lasting information about this person. events are time-related appointments, plans and events.',
        'For every event always include the exact date as date in TT.MM.JJJJ and isoDate in YYYY-MM-DD. Read the weekday and date from the calendar overview. Do not estimate them.',
        'Use only information that actually appears in the export. Do not invent messages, facts or plans.',
        'No markdown and no explanation.',
      ].join('\n')
    : [
        `Du liest einen WhatsApp-Export mit ${name}.`,
        details,
        `Bereits gespeicherte Fakten:\n${knownFacts}`,
        `Bereits gespeicherte Termine:\n${knownEvents}`,
        'Antworte ausschließlich mit JSON in dieser Form:',
        '{"summary":"aktuelle Lage","facts":["dauerhafte Info"],"events":[{"date":"TT.MM.JJJJ","isoDate":"YYYY-MM-DD","text":"Termin oder Plan"}]}',
        'summary beschreibt in wenigen präzisen Sätzen die aktuelle Gesprächslage, die Themen und die Stimmung. Schreibe sie auf Deutsch.',
        'facts sind dauerhafte Infos zu dieser Person. events sind zeitbezogene Termine, Pläne und Ereignisse.',
        'Liefere bei jedem Termin immer das exakte Datum als date im Format TT.MM.JJJJ und als isoDate im Format YYYY-MM-DD. Lies Wochentag und Datum aus der Kalender-Übersicht ab und schätze sie nicht.',
        'Übernimm nur Infos, die im Export tatsächlich vorkommen. Erfinde keine Nachrichten, Fakten oder Pläne.',
        'Kein Markdown und kein Erklärungstext.',
      ].join('\n');
  const text = await completeChat({
    provider,
    apiKey,
    vision: false,
    partnerName: personName,
    messages: [
      { role: 'system', content: instruction },
      { role: 'user', content: history || (english ? 'No messages.' : 'Keine Nachrichten.') },
    ],
  });
  return parseImportPayload(text);
}

function parseImportPayload(raw: string): { summary: string; facts: string[]; events: EventDraft[] } {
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
      events: cleanEventItems(parsed.events),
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
  birthDate?: string;
  children?: ChildEntry[];
  relationship?: RelationshipId;
  replyLanguage?: SpeechLanguageId;
  partnerName?: string;
}): Promise<{ facts: string[]; events: EventDraft[] }> {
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
  const events: EventDraft[] = [];
  for (let index = 0; index < meaningful.length; index += 15) {
    const found = await requestMemories({
      ...options,
      messages: meaningful.slice(index, index + 15),
      facts: mergeEntries(options.facts, facts),
      events: mergeEvents(options.events, events),
    });
    facts.push(...found.facts);
    events.push(...found.events);
  }
  return { facts, events };
}
