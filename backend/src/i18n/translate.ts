import { kk, kkTemplates } from './kk';

export type Lang = 'ru' | 'kk';

/** "kk", "kk-KZ", "kz" → kk; anything else is Russian, the source language. */
export function parseLang(value: unknown): Lang {
  const text = String(value ?? '').trim().toLowerCase();
  return text.startsWith('kk') || text.startsWith('kz') ? 'kk' : 'ru';
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const compiled = kkTemplates.map(([ru, target]) => ({
  pattern: new RegExp(`^${escape(ru).replace(/\\\{(\d+)\\\}/g, '([\\s\\S]+?)')}$`),
  order: [...ru.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1])),
  target,
}));

/**
 * Russian text as the person should read it. Unknown text stays Russian:
 * a message in the wrong language is better than no message.
 */
export function translate(text: string, lang: Lang): string {
  if (lang !== 'kk' || !text) return text;
  const exact = kk[text];
  if (exact) return exact;
  for (const { pattern, order, target } of compiled) {
    const match = text.match(pattern);
    if (!match) continue;
    const values: string[] = [];
    order.forEach((index, i) => {
      const value = match[i + 1];
      values[index] = kk[value] ?? value;
    });
    return target.replace(/\{(\d+)\}/g, (_, i) => values[Number(i)] ?? '');
  }
  return text;
}
