import { validateSessionId } from "./paths.js";

const DB_TRANSCRIPT_REF_PREFIX = "db:session:";

export type DbTranscriptRef = {
  sessionId: string;
};

export function createDbTranscriptRef(sessionId: string): string {
  return `${DB_TRANSCRIPT_REF_PREFIX}${validateSessionId(sessionId)}`;
}

export function parseDbTranscriptRef(value: string | undefined | null): DbTranscriptRef | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed.startsWith(DB_TRANSCRIPT_REF_PREFIX)) {
    return null;
  }
  const rawSessionId = trimmed.slice(DB_TRANSCRIPT_REF_PREFIX.length);
  if (!rawSessionId) {
    return null;
  }
  try {
    return { sessionId: validateSessionId(rawSessionId) };
  } catch {
    return null;
  }
}

export function isDbTranscriptRef(value: string | undefined | null): boolean {
  return parseDbTranscriptRef(value) !== null;
}
