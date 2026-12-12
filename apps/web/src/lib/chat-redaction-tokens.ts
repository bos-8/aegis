export function splitRedactionTokens(text: string) {
  return text.split(/(\[[A-Z_]{1,40}_\d{1,6}\])/g).filter(Boolean).map(value => ({
    text: value, token: /^\[[A-Z_]{1,40}_\d{1,6}\]$/.test(value) ? value : null,
  }));
}
