export function asksAboutAvailability(raw) {
  const text = String(raw ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return /\b(?:stock|inventario|disponibilidad|disponibles?|agotad[oa]s?|(?:cuant[oa]s?)\s+(?:unidades\s+)?(?:tienen|quedan|hay|les quedan)|les queda|lo tienen|la tienen)\b/.test(text);
}

export function needsManualReview(type, raw) {
  const text = String(raw ?? '').trim();
  return !text || !['text', 'interactive', 'button'].includes(type) ||
    /^\[(?:unsupported|unknown|interactive|button)\]$/i.test(text) ||
    asksAboutAvailability(text);
}
