export function stripCheckBlock(text: string): string {
  const withoutClosed = text.replace(/<check\b[^>]*>[\s\S]*?<\/check>/gi, '');
  const withoutOpen = /<\/check>/i.test(withoutClosed)
    ? withoutClosed
    : withoutClosed.replace(/<check\b[^>]*>/gi, '');
  return withoutOpen.replace(/<\/?check>/gi, '').trim();
}

export function visibleChatReply(text: string): string {
  return stripCheckBlock(text) || text.replace(/<\/?check>/gi, '').trim();
}
