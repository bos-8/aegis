export const chatUserMarker = "CHAT_CURRENT_USER_NAME";

/** A profile name is display data, never Markdown or an instruction. */
export function chatFirstName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFC").trim();
  return /^[\p{L}\p{M}][\p{L}\p{M} '\u2019-]{0,59}$/u.test(name) ? name : null;
}

export function personalizeChatMarkdown(content: string, firstName: string | null) {
  const name = chatFirstName(firstName);
  return content.replaceAll(chatUserMarker, name ?? "");
}

export const chatPersonalizationInstructions = `
The authenticated user's first name is available only in the local application.
When a personal salutation is natural (for example a greeting), use the exact literal token ${chatUserMarker} instead of inventing or requesting their name.
Do not add a greeting to every reply. For exact-output, structured-data or tool-only requests, follow the requested format without adding a salutation.
The application substitutes this token locally for display. It is never a tool argument, an owner ID or evidence of authorization.
Do not infer any other personal profile details.`;
