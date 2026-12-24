/** Focus a verbatim citation without burying it in a long command or capture. */
export function citationWindow(text: string, quote: string, context = 56) {
  const at = quote.length ? text.indexOf(quote) : -1;
  if (at < 0) return undefined;
  const afterQuote = at + quote.length;
  // Don't pull unrelated lines into the focal excerpt. Any omitted text remains in the capture below.
  const lineStart = at > 0 ? text.lastIndexOf("\n", at - 1) + 1 : 0;
  const nextLine = text.indexOf("\n", afterQuote);
  const lineEnd = nextLine === -1 ? text.length : nextLine;
  const start = Math.max(lineStart, at - context);
  const end = Math.min(lineEnd, afterQuote + context);
  return { before: text.slice(start, at), quote, after: text.slice(afterQuote, end),
    trimmedBefore: start > lineStart, trimmedAfter: end < lineEnd };
}
