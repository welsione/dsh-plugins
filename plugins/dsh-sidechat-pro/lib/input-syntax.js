/**
 * Pure side-chat input syntax: $ file references, @ agent mentions and
 * canonical DSH session references. No filesystem, provider or Room access.
 * All ranges use JavaScript string indices [start, end).
 */
export const SIDE_CHAT_INPUT_ERROR_CODE = "side-chat/invalid-input";

export class SideChatInputError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "SideChatInputError";
    this.code = options.code || SIDE_CHAT_INPUT_ERROR_CODE;
    this.diagnostics = Array.isArray(options.diagnostics) ? options.diagnostics : [];
  }
}

const TRIGGER_PUNCTUATION = "([{<'\x60，。！？；：、（）【】《》“”‘’";
const TRAILING_PUNCTUATION = new Set([
  ",", "，", "。", ".", ";", "；", ":", "：", "!", "！", "?", "？",
  ")", "）", "]", "】", "}", "》", "”", "’", "'", '"',
]);

function canonicalSessionPattern() {
  return /@\[((?:\\.|[^\\\]])*)\]\((dsh-session:[^\s)]*)\)|(dsh-session:[A-Za-z0-9_-]+)/gu;
}

function mentionPattern() {
  return /@([A-Za-z0-9_\u4e00-\u9fff-]+)(?=$|[\s,，。:：;；!！?？)）\]】]|\.(?=$|\s))/g;
}

function isWhitespace(value) {
  return typeof value === "string" && value.trim() === "";
}

function isLineTerminator(value) {
  return value === String.fromCharCode(10) || value === String.fromCharCode(13)
    || value === String.fromCharCode(0x2028) || value === String.fromCharCode(0x2029);
}

function maskRange(chars, masked, start, end) {
  const boundedStart = Math.max(0, start);
  const boundedEnd = Math.min(chars.length, end);
  for (let index = boundedStart; index < boundedEnd; index += 1) {
    chars[index] = " ";
    masked[index] = true;
  }
}

/** Front boundary for an @ or $ token: start, whitespace or allowed punctuation. */
export function isSideChatTriggerBoundary(text, index) {
  if (typeof text !== "string" || index <= 0) return true;
  const previous = text.charAt(index - 1);
  return isWhitespace(previous) || TRIGGER_PUNCTUATION.includes(previous);
}

/** Any canonical session syntax in raw text, including text inside $ file paths. */
export function hasCanonicalSessionReferenceSyntax(text) {
  if (typeof text !== "string" || text === "") return false;
  return canonicalSessionPattern().test(text);
}

function parseQuotedFile(text, start) {
  let value = "";
  let index = start + 2;
  let closed = false;
  let end = text.length;
  while (index < text.length) {
    const ch = text[index];
    if (isLineTerminator(ch)) {
      end = index;
      break;
    }
    if (ch === "\\") {
      const next = text[index + 1];
      if (next === '"' || next === "\\") {
        value += next;
        index += 2;
        continue;
      }
      value += ch;
      index += 1;
      continue;
    }
    if (ch === '"') {
      closed = true;
      end = index + 1;
      break;
    }
    value += ch;
    index += 1;
  }
  if (!closed) {
    let lineEnd = start + 2;
    while (lineEnd < text.length && !isLineTerminator(text[lineEnd])) lineEnd += 1;
    return { type: "unclosed", start, end: lineEnd, path: value, quoted: true };
  }
  if (value.trim() === "") return { type: "empty", start, end, path: value, quoted: true };
  return { type: "file", start, end, path: value, quoted: true, directory: value.endsWith("/") };
}

function parseUnquotedFile(text, start) {
  let index = start + 1;
  while (index < text.length && !/\s/u.test(text[index])) index += 1;
  let pathEnd = index;
  while (pathEnd > start + 1 && TRAILING_PUNCTUATION.has(text[pathEnd - 1])) pathEnd -= 1;
  if (pathEnd === start + 1) return { type: "none" };
  const path = text.slice(start + 1, pathEnd);
  return { type: "file", start, end: pathEnd, path, quoted: false, directory: path.endsWith("/") };
}

function diagnosticFor(kind, message, start, end) {
  return { code: kind, message, start, end };
}

/**
 * Parse one side-chat user message. File references and canonical session
 * references are protected ranges: their contents never become @ mentions.
 * @param {string} input raw user text.
 */
export function parseSideChatInput(input) {
  const text = typeof input === "string" ? input : "";
  const chars = text.split("");
  const masked = new Array(text.length).fill(false);
  const files = [];
  const canonicalReferences = [];
  const diagnostics = [];

  let index = 0;
  while (index < text.length) {
    if (masked[index]) {
      index += 1;
      continue;
    }
    if (text[index] !== "$" || !isSideChatTriggerBoundary(text, index)) {
      index += 1;
      continue;
    }
    if (index + 1 >= text.length) break;
    const next = text[index + 1];
    if (isLineTerminator(next) || isWhitespace(next)) {
      index += 1;
      continue;
    }
    const result = next === '"' ? parseQuotedFile(text, index) : parseUnquotedFile(text, index);
    if (result.type === "unclosed") {
      maskRange(chars, masked, result.start, result.end);
      diagnostics.push(diagnosticFor(
        "unclosed-file-reference",
        "文件引用的双引号未闭合；请补全后重试。",
        result.start,
        result.end,
      ));
      index = Math.max(result.end, index + 1);
      continue;
    }
    if (result.type === "empty") {
      maskRange(chars, masked, result.start, result.end);
      diagnostics.push(diagnosticFor(
        "empty-file-reference",
        "文件引用缺少路径；请补全后重试。",
        result.start,
        result.end,
      ));
      index = Math.max(result.end, index + 1);
      continue;
    }
    if (result.type === "none") {
      index += 1;
      continue;
    }
    maskRange(chars, masked, result.start, result.end);
    files.push({
      start: result.start,
      end: result.end,
      path: result.path,
      directory: result.directory,
      quoted: result.quoted,
    });
    index = Math.max(result.end, index + 1);
  }

  const withoutFiles = chars.join("");
  const canonical = canonicalSessionPattern();
  let match;
  while ((match = canonical.exec(withoutFiles)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (masked[start]) continue;
    const uri = match[2] || match[3] || "";
    const encoded = uri.startsWith("dsh-session:") ? uri.slice("dsh-session:".length) : uri;
    let sessionId = encoded;
    try { sessionId = decodeURIComponent(encoded); } catch { /* keep raw id */ }
    canonicalReferences.push({ start, end, raw: text.slice(start, end), sessionId });
    maskRange(chars, masked, start, end);
  }

  const routingText = chars.join("");
  const mentions = new Set();
  const mention = mentionPattern();
  while ((match = mention.exec(routingText)) !== null) {
    if (!isSideChatTriggerBoundary(routingText, match.index)) continue;
    mentions.add(match[1].toLowerCase());
  }

  return { files, mentions, canonicalReferences, diagnostics, routingText };
}

/** Throw a user-facing SideChatInputError when parsed input cannot be sent. */
export function assertValidSideChatInput(parsed) {
  if (!parsed || typeof parsed !== "object") return parsed;
  if (Array.isArray(parsed.canonicalReferences) && parsed.canonicalReferences.length > 0) {
    throw new SideChatInputError("侧聊不支持 @会话 引用；请改用 @main 或 @主会话。", {
      diagnostics: parsed.diagnostics,
    });
  }
  if (Array.isArray(parsed.diagnostics) && parsed.diagnostics.length > 0) {
    throw new SideChatInputError(parsed.diagnostics[0].message || "侧聊输入无效。", {
      diagnostics: parsed.diagnostics,
    });
  }
  return parsed;
}
