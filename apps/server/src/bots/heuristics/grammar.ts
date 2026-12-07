import { sanitizeText } from '@trickit/shared';
import {
  ABSTRACT_NOUN_WORDS,
  GERUND_FOLLOWING_PARTICLES,
  IRREGULAR_PLURALS,
  NON_GERUND_ING_WORDS,
  NON_PLURAL_S_WORDS,
  PROPER_OR_SPECIAL_THEMES,
  SKIP_MOOD_WORDS,
  TRANSITIVE_GERUNDS,
  UNCOUNTABLE_OR_SKIP_KEYWORDS,
} from './lexicon.js';

export type ThemeKind = 'abstract' | 'countable' | 'plural' | 'gerund' | 'phrase';

const ADJECTIVE_LIKE_SUFFIX = /(?:ful|less|ous|ive|able|ible|ish|ic|ical|ed)$/;
const ABSTRACT_NOUN_SUFFIX = /(?:tion|sion|ment|ness|ity|ance|ence|ism|ship|hood|logy|dom|tude|sis)$/;
const NON_PLURAL_S_SUFFIX = /(?:ss|ness|less|ous|ics|sis|tus|pus|cus|mus|nus|rus|bus|gas)$/;
const CLAUSE_OR_PREP_PATTERN =
  /\b(?:in|of|on|at|to|for|from|with|without|over|under|into|onto|between|through|against|above|below|behind|beyond|amid|within|across|around|after|before|out|up|down|off|about|as|by|and|or|but|that|who|where|when|than|vs|versus|is|are|was|were|be|finds|runneth|glitters|makes|takes|goes|comes|stays|keeps|never|always|all|every|no|not|your|my|our|their|you|me|us|it|someone|nothing|everything|nowhere|somewhere|too|very)\b/i;

export function isPluralWord(rawWord: string): boolean {
  const word = rawWord.toLowerCase();
  if (IRREGULAR_PLURALS.has(word)) {
    return true;
  }
  if (word.length < 4 || !word.endsWith('s')) {
    return false;
  }
  if (NON_PLURAL_S_WORDS.has(word) || NON_PLURAL_S_SUFFIX.test(word)) {
    return false;
  }
  return true;
}

export function isAbstractNounWord(word: string): boolean {
  const lower = word.toLowerCase();
  return ABSTRACT_NOUN_WORDS.has(lower) || ABSTRACT_NOUN_SUFFIX.test(lower);
}

export function classifyTheme(rawTheme: string): { kind: ThemeKind; phrase: string } | null {
  const cleaned = sanitizeText(rawTheme)
    .replace(/[.!?,;:]+$/g, '')
    .trim()
    .toLowerCase();
  if (cleaned.length < 2) {
    return null;
  }

  const words = cleaned.split(/\s+/);
  const firstWord = words[0]!;
  const lastWord = words[words.length - 1]!;

  if (PROPER_OR_SPECIAL_THEMES.has(cleaned)) {
    return { kind: 'phrase', phrase: cleaned };
  }

  // Detect true gerund phrases (excluding participle-adjective + noun like "fleeting time")
  const firstIsIng =
    firstWord.length >= 5 &&
    firstWord.endsWith('ing') &&
    !NON_GERUND_ING_WORDS.has(firstWord);
  if (firstIsIng) {
    if (words.length === 1 && TRANSITIVE_GERUNDS.has(firstWord)) {
      return { kind: 'gerund', phrase: cleaned };
    }
    if (
      words.length === 2 &&
      (GERUND_FOLLOWING_PARTICLES.has(words[1]!) || TRANSITIVE_GERUNDS.has(firstWord))
    ) {
      return { kind: 'gerund', phrase: cleaned };
    }
    if (
      words.length >= 3 &&
      (CLAUSE_OR_PREP_PATTERN.test(cleaned) || TRANSITIVE_GERUNDS.has(firstWord))
    ) {
      return { kind: 'gerund', phrase: cleaned };
    }
  }

  if (
    words.length >= 3 ||
    /^(?:the|a|an)\s+/.test(cleaned) ||
    CLAUSE_OR_PREP_PATTERN.test(cleaned) ||
    cleaned.includes("'")
  ) {
    return { kind: 'phrase', phrase: cleaned };
  }

  if (isPluralWord(lastWord)) {
    return { kind: 'plural', phrase: cleaned };
  }

  if (isAbstractNounWord(lastWord)) {
    return { kind: 'abstract', phrase: cleaned };
  }

  if (ADJECTIVE_LIKE_SUFFIX.test(lastWord)) {
    return { kind: 'phrase', phrase: cleaned };
  }

  return { kind: 'countable', phrase: cleaned };
}

export function extractMoodAdjectives(rawMood: string): string[] {
  const cleaned = sanitizeText(rawMood).toLowerCase();
  if (!cleaned) {
    return [];
  }
  // Classic cards use comma-separated adjectives; Claydreams cards use space-separated "<adj> <noun>".
  if (cleaned.includes(',')) {
    return cleaned
      .split(',')
      .map((part) => part.trim())
      .filter((w) => /^[a-z]+(?:-[a-z]+)?$/.test(w) && w.length >= 3 && !SKIP_MOOD_WORDS.has(w));
  }
  const parts = cleaned.split(/\s+/).filter((w) => /^[a-z]+(?:-[a-z]+)?$/.test(w));
  const adjectives = parts.length >= 2 ? parts.slice(0, -1) : parts;
  return adjectives.filter((w) => w.length >= 3 && !SKIP_MOOD_WORDS.has(w));
}

export function extractConcreteKeywords(
  rawKeywords: readonly string[],
): { singular: string[]; plural: string[] } {
  const singular: string[] = [];
  const plural: string[] = [];

  // Slightly prefer secondary keywords (indices >= 1) so clues feel less literal
  const ordered = rawKeywords.length > 2 ? [...rawKeywords.slice(1), rawKeywords[0]!] : [...rawKeywords];

  for (const raw of ordered) {
    const cleaned = sanitizeText(raw)
      .replace(/[.!?,;:]+$/g, '')
      .trim()
      .toLowerCase();
    if (!cleaned || cleaned.length < 3 || cleaned.includes("'") || CLAUSE_OR_PREP_PATTERN.test(cleaned)) {
      continue;
    }
    const words = cleaned.split(/\s+/);
    if (words.length > 2) {
      continue;
    }
    const lastWord = words[words.length - 1]!;
    if (
      UNCOUNTABLE_OR_SKIP_KEYWORDS.has(lastWord) ||
      UNCOUNTABLE_OR_SKIP_KEYWORDS.has(cleaned) ||
      lastWord.endsWith('ing') ||
      ADJECTIVE_LIKE_SUFFIX.test(lastWord)
    ) {
      continue;
    }
    if (isPluralWord(lastWord)) {
      plural.push(cleaned);
    } else {
      singular.push(cleaned);
    }
  }

  return { singular, plural };
}
