/** Splits a byte stream into JSON objects, one per line. Lines that are not JSON are wrapped, never thrown. */
export class JsonLineSplitter {
  private buffer = "";

  push(chunk: string): unknown[] {
    this.buffer += chunk;
    const out: unknown[] = [];
    let newline = this.buffer.indexOf("\n");
    while (newline >= 0) {
      const parsed = parseLine(this.buffer.slice(0, newline));
      this.buffer = this.buffer.slice(newline + 1);
      if (parsed !== undefined) out.push(parsed);
      newline = this.buffer.indexOf("\n");
    }
    return out;
  }

  flush(): unknown[] {
    const parsed = parseLine(this.buffer);
    this.buffer = "";
    return parsed === undefined ? [] : [parsed];
  }
}

function parseLine(line: string): unknown {
  const trimmed = line.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return { type: "unparsed", raw: trimmed };
  }
}

/** One user turn in the stream-json input format. */
export function encodeUserMessage(text: string): string {
  return `${JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text }] } })}\n`;
}

export interface ClaudeResult {
  ok: boolean;
  subtype: string;
  structuredOutput?: unknown;
  text?: string;
  costUsd?: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null;

/** Reads the final `result` event of a turn; undefined for every other event. */
export function readResult(event: unknown): ClaudeResult | undefined {
  if (!isObj(event) || event.type !== "result") return undefined;
  const subtype = typeof event.subtype === "string" ? event.subtype : "unknown";
  const r: ClaudeResult = { ok: event.is_error !== true && subtype === "success", subtype };
  if (event.structured_output !== undefined && event.structured_output !== null)
    r.structuredOutput = event.structured_output;
  if (typeof event.result === "string" && event.result) r.text = event.result;
  if (typeof event.total_cost_usd === "number") r.costUsd = event.total_cost_usd;
  return r;
}
