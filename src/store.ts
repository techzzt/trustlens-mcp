import crypto from "node:crypto";
import type { AuditRecord } from "./types.js";

// Max retained sessions
const MAX_STORED_AUDITS = 50;

// Bounded LRU-like audit store
export class AuditStore {
  private readonly records = new Map<string, AuditRecord>();

  createId(): string {
    return `tl_${crypto.randomBytes(6).toString("hex")}`;
  }

  save(record: AuditRecord): void {
    if (this.records.has(record.auditId)) {
      this.records.delete(record.auditId);
    }

    this.records.set(record.auditId, record);

    while (this.records.size > MAX_STORED_AUDITS) {
      const oldestKey = this.records.keys().next().value;

      if (oldestKey === undefined) {
        break;
      }

      this.records.delete(oldestKey);
    }
  }

  get(auditId: string): AuditRecord | undefined {
    const existing = this.records.get(auditId);

    if (!existing) {
      return undefined;
    }

    this.records.delete(auditId);
    this.records.set(auditId, existing);
    return existing;
  }

  latest(): AuditRecord | undefined {
    let last: AuditRecord | undefined;

    for (const value of this.records.values()) {
      last = value;
    }

    return last;
  }
}
