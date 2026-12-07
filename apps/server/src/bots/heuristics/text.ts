import { sanitizeText } from '@trickit/shared';
import { STOP_WORDS } from './lexicon.js';

export function capitalizeFirst(text: string): string {
  if (!text) {
    return text;
  }
  return text[0]!.toUpperCase() + text.slice(1);
}

export function indefiniteArticle(phrase: string): 'a' | 'an' {
  const firstWord = phrase.trim().split(/[\s-]+/)[0]?.toLowerCase() ?? '';
  if (!firstWord) {
    return 'a';
  }
  if (/^(?:hour|honest|honor|honour|heir|herb)/.test(firstWord)) {
    return 'an';
  }
  if (/^(?:uni|use|usu|utop|eu|one|once|ukulele|uran|uber)/.test(firstWord)) {
    return 'a';
  }
  return /^[aeiou]/.test(firstWord) ? 'an' : 'a';
}

export function withArticle(phrase: string): string {
  return `${indefiniteArticle(phrase)} ${phrase}`;
}

export function withCapitalizedArticle(phrase: string): string {
  return `${capitalizeFirst(indefiniteArticle(phrase))} ${phrase}`;
}

export function normalizeClueForDedup(clue: string): string {
  const base = sanitizeText(clue).toLowerCase();
  if (!base) {
    return '';
  }
  const stripped = base
    .replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped || base;
}

export function normalizeUsedClues(usedClues: readonly string[]): Set<string> {
  const used = new Set<string>();
  for (const clue of usedClues) {
    const cleaned = normalizeClueForDedup(clue);
    if (cleaned.length > 0) {
      used.add(cleaned);
    }
  }
  return used;
}

export function lightStem(rawWord: string): string {
  let word = rawWord.toLowerCase().trim();
  if (word.length <= 3) {
    return word;
  }

  if (word.endsWith('iness') && word.length > 6) {
    word = `${word.slice(0, -5)}y`;
  } else if (word.endsWith('ies') && word.length > 4) {
    word = `${word.slice(0, -3)}y`;
  } else if (word.endsWith('ied') && word.length > 4) {
    word = `${word.slice(0, -3)}y`;
  } else if (word.endsWith('ves') && word.length > 4) {
    word = `${word.slice(0, -3)}f`;
  } else if (word.endsWith('ing') && word.length > 5) {
    word = word.slice(0, -3);
    if (word.length >= 4 && word[word.length - 1] === word[word.length - 2]) {
      word = word.slice(0, -1);
    }
  } else if (word.endsWith('ness') && word.length > 6) {
    word = word.slice(0, -4);
  } else if (word.endsWith('ment') && word.length > 6) {
    word = word.slice(0, -4);
  } else if (word.endsWith('less') && word.length > 6) {
    word = word.slice(0, -4);
  } else if (word.endsWith('ful') && word.length > 5) {
    word = word.slice(0, -3);
  } else if (word.endsWith('ous') && word.length > 5) {
    word = word.slice(0, -3);
  } else if (word.endsWith('ive') && word.length > 5) {
    word = word.slice(0, -3);
  } else if (word.endsWith('ly') && word.length > 4) {
    word = word.slice(0, -2);
  } else if (word.endsWith('ed') && word.length > 4) {
    word = word.slice(0, -2);
    if (word.length >= 4 && word[word.length - 1] === word[word.length - 2]) {
      word = word.slice(0, -1);
    }
  } else if (word.endsWith('er') && word.length > 4) {
    word = word.slice(0, -2);
  } else if (word.endsWith('es') && word.length > 4) {
    word = word.slice(0, -2);
  } else if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) {
    word = word.slice(0, -1);
  }

  if (word.endsWith('i') && word.length > 3) {
    word = `${word.slice(0, -1)}y`;
  }
  if (word.endsWith('e') && word.length > 4) {
    word = word.slice(0, -1);
  }
  return word;
}

export function tokenizeAndStem(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  if (!cleaned) {
    return [];
  }

  const tokens: string[] = [];
  for (const part of cleaned.split(/\s+/)) {
    if (part.length < 2 || STOP_WORDS.has(part)) {
      continue;
    }
    const stemmed = lightStem(part);
    if (stemmed.length >= 2 && !STOP_WORDS.has(stemmed)) {
      tokens.push(stemmed);
    }
  }
  return tokens;
}

export function hasRepeatedContentWord(clue: string): boolean {
  const words = clue
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/);
  const seen = new Set<string>();
  for (const w of words) {
    if (w.length < 4 || STOP_WORDS.has(w)) {
      continue;
    }
    const stem = lightStem(w);
    if (seen.has(stem)) {
      return true;
    }
    seen.add(stem);
  }
  return false;
}
