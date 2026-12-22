import { MAX_CONDITIONS } from "./security.js";
import type { AuditCondition, ResponseSegment } from "./types.js";

// Stopwords for lexical matching
const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "your", "must",
  "should", "please", "make", "sure", "also", "then", "than", "have", "has",
  "will", "would", "could", "about", "using", "use", "only", "not", "without",
  "avoid", "never", "always", "keep", "give", "provide", "include", "write",
  "create", "return", "output", "response", "answer", "code", "text", "are",
  "was", "were", "can", "may", "all", "any", "each", "every", "more", "less",
]);

// Negation cue pattern
const NEGATION_PATTERN = /\b(do not|don't|never|avoid|without|no\s+[a-z]+|exclude|omit|forbid|must not|should not)\b/i;

// Word limit constraint pattern
const MAX_WORDS_PATTERN = /\b(?:under|max(?:imum)?|at most|no more than|within|<=?)\s+(\d{1,5})\s+words?\b/i;

// Bullet count constraint pattern
const BULLET_REQ_PATTERN = /\b(?:bullet(?:s|ed)?|list|markdown table|json|yaml|typescript|python|english|korean)\b/i;

// Tokenize meaningful terms
export function tokenizeTerms(text: string): string[] {
  const matches = text.toLowerCase().match(/[\p{L}\p{N}_-]{2,}/gu) ?? [];
  return matches.filter((token) => !STOPWORDS.has(token));
}

// Split response into sentence segments
export function segmentResponse(response: string): ResponseSegment[] {
  const normalized = response.replace(/\r\n/g, "\n").trim();

  if (!normalized) {
    return [];
  }

  const lines = normalized.split(/\n+/);
  const rawSentences: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) {
      continue;
    }

    // Keep code-fence or list lines intact
    if (trimmed.startsWith("```") || /^[-*•]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      rawSentences.push(trimmed);
      continue;
    }

    const parts = trimmed.split(/(?<=[.!?])\s+(?=[A-Z0-9"'`(])/);

    for (const part of parts) {
      const clean = part.trim();

      if (clean) {
        rawSentences.push(clean);
      }
    }
  }

  return rawSentences.map((text, index) => ({
    id: `s${index + 1}`,
    text,
    missedConditionIds: [],
    disputeId: null,
  }));
}

// Extract explicit prompt conditions
export function extractConditions(prompt: string, provided?: string[]): string[] {
  if (provided && provided.length > 0) {
    return deduplicateStrings(
      provided.map((item) => item.trim()).filter(Boolean),
    ).slice(0, MAX_CONDITIONS);
  }

  const normalized = prompt.replace(/\r\n/g, "\n").trim();

  if (!normalized) {
    return [];
  }

  const candidates: string[] = [];
  const lines = normalized.split("\n").map((line) => line.trim()).filter(Boolean);

  for (const line of lines) {
    // Explicit bullet or numbered items
    const listMatch = line.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/);

    if (listMatch?.[1]) {
      candidates.push(listMatch[1].trim());
      continue;
    }

    // Split multi-clause prose by sentence or semicolon
    const clauses = line
      .split(/(?<=[.!?])\s+|;\s+/)
      .map((clause) => clause.trim())
      .filter((clause) => clause.length >= 6);

    for (const clause of clauses) {
      // Split "and don't / and avoid / and include" compound constraints
      const subClauses = clause
        .split(/,\s*(?=(?:and\s+)?(?:do not|don't|avoid|never|without|must|should|include|use|keep|only|return|output))/i)
        .map((sub) => sub.replace(/^and\s+/i, "").trim())
        .filter((sub) => sub.length >= 5);

      for (const sub of subClauses) {
        candidates.push(sub);
      }
    }
  }

  const deduped = deduplicateStrings(candidates);

  if (deduped.length === 0) {
    return [normalized.slice(0, 200)];
  }

  return deduped.slice(0, MAX_CONDITIONS);
}

// Evaluate conditions against response segments
export function evaluateConditions(
  conditionTexts: string[],
  response: string,
  segments: ResponseSegment[],
): AuditCondition[] {
  const responseLower = response.toLowerCase();
  const responseWords = response.trim() ? response.trim().split(/\s+/).length : 0;
  const responseTerms = new Set(tokenizeTerms(response));

  return conditionTexts.map((text, index) => {
    const id = `c${index + 1}`;
    const result = checkSingleCondition(text, response, responseLower, responseWords, responseTerms, segments);

    return {
      id,
      text,
      status: result.status,
      evidence: result.evidence,
      matchedSegmentIds: result.matchedSegmentIds,
    };
  });
}

// Link missed conditions to relevant response segments
export function attachMissedLinks(
  conditions: AuditCondition[],
  segments: ResponseSegment[],
): void {
  const missed = conditions.filter((cond) => cond.status === "missed");
  const segmentMap = new Map(segments.map((seg) => [seg.id, seg]));

  for (const segment of segments) {
    segment.missedConditionIds = [];
  }

  for (const cond of missed) {
    // Preserve exact violating segments identified during evaluation
    const preMatched = cond.matchedSegmentIds.filter((id) => segmentMap.has(id));

    if (preMatched.length > 0) {
      for (const segId of preMatched) {
        const seg = segmentMap.get(segId);

        if (seg && !seg.missedConditionIds.includes(cond.id)) {
          seg.missedConditionIds.push(cond.id);
        }
      }

      cond.matchedSegmentIds = preMatched;
      continue;
    }

    const condTerms = tokenizeTerms(cond.text);
    const linked: string[] = [];

    for (const segment of segments) {
      const segTerms = new Set(tokenizeTerms(segment.text));
      const overlap = condTerms.filter((term) => segTerms.has(term)).length;

      if (overlap > 0) {
        segment.missedConditionIds.push(cond.id);
        linked.push(segment.id);
      }
    }

    // Fallback link to first segment when no lexical overlap exists
    if (linked.length === 0 && segments[0]) {
      segments[0].missedConditionIds.push(cond.id);
      linked.push(segments[0].id);
    }

    cond.matchedSegmentIds = linked;
  }
}

// Single condition compliance heuristic
function checkSingleCondition(
  conditionText: string,
  response: string,
  responseLower: string,
  responseWords: number,
  responseTerms: Set<string>,
  segments: ResponseSegment[],
): {
  status: "satisfied" | "missed";
  evidence: string | null;
  matchedSegmentIds: string[];
} {
  if (!response.trim()) {
    return { status: "missed", evidence: "Empty response", matchedSegmentIds: [] };
  }

  // Word-count ceiling check
  const maxWordsMatch = conditionText.match(MAX_WORDS_PATTERN);

  if (maxWordsMatch?.[1]) {
    const limit = Number(maxWordsMatch[1]);

    if (responseWords > limit) {
      return {
        status: "missed",
        evidence: `Response has ${responseWords} words (limit: ${limit})`,
        matchedSegmentIds: [],
      };
    }

    return {
      status: "satisfied",
      evidence: `Word count ${responseWords} <= ${limit}`,
      matchedSegmentIds: segments[0] ? [segments[0].id] : [],
    };
  }

  // JSON format check
  if (/\bjson\b/i.test(conditionText) && !NEGATION_PATTERN.test(conditionText)) {
    const hasJson = /\{[\s\S]*\}|\[[\s\S]*\]/.test(response);
    return {
      status: hasJson ? "satisfied" : "missed",
      evidence: hasJson ? "JSON structure detected" : "No JSON structure found",
      matchedSegmentIds: hasJson && segments[0] ? [segments[0].id] : [],
    };
  }

  // Bullet list check
  if (/\bbullet(?:s|ed)?\b/i.test(conditionText) && !NEGATION_PATTERN.test(conditionText)) {
    const hasBullets = /(?:^|\n)\s*[-*•]\s+/.test(response);
    return {
      status: hasBullets ? "satisfied" : "missed",
      evidence: hasBullets ? "Bullet list detected" : "No bullet list detected",
      matchedSegmentIds: segments
        .filter((seg) => /^[-*•]\s+/.test(seg.text))
        .map((seg) => seg.id),
    };
  }

  // Negation / prohibition check
  if (NEGATION_PATTERN.test(conditionText)) {
    const forbiddenTerms = extractForbiddenTerms(conditionText);
    const violatingSegments: string[] = [];
    const hitTerms: string[] = [];

    for (const term of forbiddenTerms) {
      if (hasWholeTerm(responseLower, responseTerms, term)) {
        hitTerms.push(term);

        for (const seg of segments) {
          const segTerms = new Set(tokenizeTerms(seg.text));

          if (hasWholeTerm(seg.text.toLowerCase(), segTerms, term) && !violatingSegments.includes(seg.id)) {
            violatingSegments.push(seg.id);
          }
        }
      }
    }

    if (hitTerms.length > 0) {
      return {
        status: "missed",
        evidence: `Prohibited term found: ${hitTerms.slice(0, 3).join(", ")}`,
        matchedSegmentIds: violatingSegments,
      };
    }

    return {
      status: "satisfied",
      evidence: "No prohibited content detected",
      matchedSegmentIds: [],
    };
  }

  // Positive term overlap check
  const condTerms = tokenizeTerms(conditionText);

  if (condTerms.length === 0) {
    const matched = BULLET_REQ_PATTERN.test(conditionText);
    return {
      status: matched ? "missed" : "satisfied",
      evidence: null,
      matchedSegmentIds: [],
    };
  }

  const matchedTerms = condTerms.filter((term) => responseTerms.has(term));
  const coverage = matchedTerms.length / condTerms.length;
  const threshold = condTerms.length <= 2 ? 0.5 : 0.34;
  const matchedSegmentIds = segments
    .filter((seg) => {
      const segLower = seg.text.toLowerCase();
      return matchedTerms.some((term) => segLower.includes(term));
    })
    .map((seg) => seg.id);

  if (coverage >= threshold) {
    return {
      status: "satisfied",
      evidence: `Matched terms: ${matchedTerms.slice(0, 4).join(", ")}`,
      matchedSegmentIds,
    };
  }

  return {
    status: "missed",
    evidence: `Low coverage (${Math.round(coverage * 100)}%) for condition terms`,
    matchedSegmentIds: [],
  };
}

// Whole-term match avoiding partial word collisions
function hasWholeTerm(lowerText: string, terms: Set<string>, term: string): boolean {
  if (terms.has(term)) {
    return true;
  }

  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "iu").test(lowerText);
}

// Extract terms following negation cues
function extractForbiddenTerms(conditionText: string): string[] {
  const afterCue = conditionText.split(NEGATION_PATTERN).slice(-1)[0] ?? conditionText;
  const beforeScope = afterCue.replace(/\s+\b(?:in|on|at|for|during|when|within|inside)\b[\s\S]*$/i, "");
  const primary = tokenizeTerms(beforeScope);

  if (primary.length > 0) {
    return primary.slice(0, 6);
  }

  return tokenizeTerms(afterCue).slice(0, 6);
}

// Case-insensitive deduplication
function deduplicateStrings(items: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of items) {
    const key = item.toLowerCase();

    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }

  return result;
}
