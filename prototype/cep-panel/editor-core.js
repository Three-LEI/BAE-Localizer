/* Pure text and file-format helpers for the BAE dictionary editor. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BaeEditorCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const TEXT_HEADER = "# BAE插件汉化";
  const TEXT_KINDS = ["names", "parameters", "ambiguous"];
  const EXPORT_FORMAT = "bae-plugin-localizer-dictionary";
  const EXPORT_VERSION = 1;

  function escapeText(value) {
    return String(value)
      .replace(/\\/g, "\\\\")
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r")
      .replace(/\t/g, "\\t")
      .replace(/=/g, "\\=");
  }

  function unescapeText(value) {
    let out = "";
    for (let i = 0; i < value.length; i += 1) {
      const char = value[i];
      if (char !== "\\") {
        out += char;
        continue;
      }
      i += 1;
      if (i >= value.length) throw new Error("末尾的反斜杠没有转义字符");
      const next = value[i];
      const map = { "\\": "\\", n: "\n", r: "\r", t: "\t", "=": "=" };
      if (!Object.prototype.hasOwnProperty.call(map, next)) {
        throw new Error(`无效转义 \\${next}`);
      }
      out += map[next];
    }
    return out;
  }

  function findUnescaped(value, target) {
    let escaped = false;
    for (let i = 0; i < value.length; i += 1) {
      const char = value[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "\\") {
        escaped = true;
        continue;
      }
      if (char === target) return i;
    }
    return -1;
  }

  function headerFor(kind) {
    return `${TEXT_HEADER}:${kind}`;
  }

  function serializeText(kind, entries) {
    if (!TEXT_KINDS.includes(kind)) throw new Error(`未知文本词典类型：${kind}`);
    const lines = [headerFor(kind)];
    if (kind === "names") {
      for (const entry of entries) {
        const prefix = entry.type === "category" ? "C:" : "E:";
        const key = entry.type === "category" ? entry.source : entry.match_name;
        lines.push(`${prefix}${escapeText(key)}=${escapeText(entry.zh || "")}`);
      }
    } else if (kind === "parameters") {
      for (const entry of entries) {
        lines.push(`${escapeText(entry.source)}=${escapeText(entry.zh || "")}`);
      }
    } else {
      for (const entry of entries) {
        lines.push(`${escapeText(entry.plugin)}\t${escapeText(entry.source)}=${escapeText(entry.zh || "")}`);
      }
    }
    return lines.join("\n") + "\n";
  }

  function parseAssignment(text) {
    const at = findUnescaped(text, "=");
    if (at < 0) throw new Error("缺少未转义的等号");
    const key = unescapeText(text.slice(0, at));
    const value = unescapeText(text.slice(at + 1));
    if (!key.trim()) throw new Error("原文键不能为空");
    return { key, value };
  }

  function parseText(text, expectedKind) {
    const lines = String(text).replace(/^\uFEFF/, "").split(/\r?\n/);
    let kind = expectedKind || null;
    const entries = [];
    const seen = new Set();
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const lineNumber = index + 1;
      if (line.startsWith("#")) {
        const header = line.trim();
        if (header.startsWith(`${TEXT_HEADER}:`)) {
          const found = header.slice(TEXT_HEADER.length + 1);
          if (!TEXT_KINDS.includes(found)) {
            throw new Error(`第 ${lineNumber} 行：未知词典文件头 ${found}`);
          }
          if (kind && kind !== found) {
            throw new Error(`第 ${lineNumber} 行：文件头是 ${found}，但当前词典是 ${kind}`);
          }
          kind = found;
        }
        continue;
      }
      if (!line.trim()) continue;
      if (!kind) throw new Error(`第 ${lineNumber} 行：缺少“${TEXT_HEADER}:...”文件头`);
      try {
        if (kind === "names") {
          let type;
          let rest;
          if (line.startsWith("E:")) {
            type = "effect";
            rest = line.slice(2);
          } else if (line.startsWith("C:")) {
            type = "category";
            rest = line.slice(2);
          } else {
            throw new Error("应以 E:（效果）或 C:（分组）开头");
          }
          const item = parseAssignment(rest);
          const key = type === "effect" ? `effect\u0000${item.key}` : `category\u0000${item.key}`;
          if (seen.has(key)) throw new Error("键重复");
          seen.add(key);
          entries.push(type === "effect"
            ? { type, match_name: item.key, zh: item.value }
            : { type, source: item.key, zh: item.value });
        } else if (kind === "parameters") {
          const item = parseAssignment(line);
          const key = `parameter\u0000${item.key}`;
          if (seen.has(key)) throw new Error("原文键重复");
          seen.add(key);
          entries.push({ source: item.key, zh: item.value });
        } else {
          const tab = line.indexOf("\t");
          if (tab < 0) throw new Error("缺少插件与原文之间的制表符");
          const plugin = unescapeText(line.slice(0, tab));
          if (!plugin.trim()) throw new Error("插件标识不能为空");
          const item = parseAssignment(line.slice(tab + 1));
          const key = `${plugin}\u0000${item.key}`;
          if (seen.has(key)) throw new Error("同一插件内的原文键重复");
          seen.add(key);
          entries.push({ plugin, source: item.key, zh: item.value });
        }
      } catch (error) {
        throw new Error(`第 ${lineNumber} 行：${error.message}`);
      }
    }
    if (!kind) throw new Error(`缺少“${TEXT_HEADER}:...”文件头`);
    return { kind, entries };
  }

  function exportDocument(dictionaries, fields) {
    const out = {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      product: "BAE插件汉化",
      exported_at: (fields && fields.exported_at) || new Date().toISOString(),
      scope: (fields && fields.scope) || "effective",
      dictionaries: {},
    };
    for (const kind of TEXT_KINDS) {
      const value = dictionaries[kind];
      if (value !== undefined) out.dictionaries[kind] = value;
    }
    return out;
  }

  function entriesFromExport(doc) {
    if (!doc || typeof doc !== "object") throw new Error("导入文件不是 JSON 对象");
    if (doc.format === EXPORT_FORMAT) {
      if (doc.version !== EXPORT_VERSION) throw new Error(`不支持的字典导出版本：${doc.version}`);
      if (!doc.dictionaries || typeof doc.dictionaries !== "object") {
        throw new Error("导入文件缺少 dictionaries");
      }
      return doc.dictionaries;
    }
    // Accept a raw/builtin/user-shaped document as a convenience for
    // migrating dictionaries made before the export envelope existed.
    const converted = {};
    if (Array.isArray(doc.effects) || Array.isArray(doc.categories)) {
      converted.names = {
        effects: Array.isArray(doc.effects) ? doc.effects : [],
        categories: Array.isArray(doc.categories) ? doc.categories : [],
      };
    }
    if (Array.isArray(doc.parameters)) {
      if (doc.parameters.some((entry) => entry && entry.match_name !== undefined)) {
        converted.ambiguous = doc.parameters;
      } else {
        converted.parameters = doc.parameters;
      }
    }
    if (Array.isArray(doc.ambiguous_parameters)) converted.ambiguous = doc.ambiguous_parameters;
    return converted;
  }

  // -----------------------------------------------------------------------
  // Candidate hygiene for pre-extracted plug-in inventories and live capture.
  // These rules only apply to generated candidates. Existing dictionary
  // entries and explicitly typed/imported text are never rewritten here.
  // Mirrors the reference workspace's CandidateFilter.h.
  // -----------------------------------------------------------------------

  function hasAsciiLetter(value) {
    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);
      if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) return true;
    }
    return false;
  }

  function hasAtLeastTwoAsciiAlphaNumeric(value) {
    let count = 0;
    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);
      const letter = (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
      if (letter || (code >= 0x30 && code <= 0x39)) {
        count += 1;
        if (count >= 2) return true;
      }
    }
    return false;
  }

  function isChineseCodePoint(codePoint) {
    // Han ideographs/radicals, CJK punctuation, full-width forms and the
    // supplementary-plane Han extensions. Kana/Hangul-only labels stay valid.
    return (codePoint >= 0x2e80 && codePoint <= 0x2fdf) ||
      (codePoint >= 0x3000 && codePoint <= 0x303f) ||
      (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
      (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
      (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
      (codePoint >= 0xfe30 && codePoint <= 0xfe4f) ||
      (codePoint >= 0xff00 && codePoint <= 0xffef) ||
      (codePoint >= 0x20000 && codePoint <= 0x2fa1f) ||
      (codePoint >= 0x30000 && codePoint <= 0x323af);
  }

  function containsChinese(value) {
    // for...of iterates code points, so supplementary-plane Han characters
    // are handled without splitting their UTF-16 surrogate pairs.
    for (const char of value) {
      if (isChineseCodePoint(char.codePointAt(0))) return true;
    }
    return false;
  }

  function isTranslatableCandidate(value) {
    const text = String(value);
    return hasAsciiLetter(text) &&
      hasAtLeastTwoAsciiAlphaNumeric(text) &&
      !containsChinese(text);
  }

  /**
   * Collapse numbered parameter labels using whole, whitespace-separated
   * decimal integer tokens:
   *   "Generic Checkbox 110" -> "Generic Checkbox"
   *   "Position 0"           -> "Position"
   *   "1 Point 2"            -> "Point"
   * Decimals ("Gamma 2.2") and attached product names ("Stamp1",
   * "S_WarpBubble2") are kept verbatim. Names never use this function.
   */
  function canonicalParameterName(input) {
    const text = String(input).trim();
    const firstSpace = text.indexOf(" ");
    if (firstSpace < 0) return text;
    const lastSpace = text.lastIndexOf(" ");
    const isDigits = (value) => value.length > 0 && /^[0-9]+$/.test(value);
    const prefix = text.slice(0, firstSpace);
    const numericPrefix = isDigits(prefix);
    const hasSeparateSuffix = lastSpace > firstSpace;
    const suffix = hasSeparateSuffix ? text.slice(lastSpace + 1) : "";
    const numericSuffix = isDigits(suffix);
    const usableBase = (value) => (hasAsciiLetter(value) ? value.trim() : "");
    if (numericPrefix && numericSuffix) {
      const base = usableBase(text.slice(firstSpace + 1, lastSpace));
      if (base) return base;
    }
    if (isDigits(text.slice(lastSpace + 1))) {
      const base = usableBase(text.slice(0, lastSpace));
      if (base) return base;
    }
    if (numericPrefix) {
      const base = usableBase(text.slice(firstSpace + 1));
      if (base) return base;
    }
    return text;
  }

  function captureCandidateKey(kind, plugin, source) {
    return `${kind}\u0000${plugin}\u0000${source}`;
  }

  /**
   * BAE's AEX cache uses internal category keys such as
   * "$$$/MediaCore/FiltersAndEffects/Category/Simulation=Simulation".
   * The right side after "=" is the user-facing category; the left side is
   * an implementation path and must never leak into search or row metadata.
   */
  function userFacingCategory(value) {
    const text = String(value || "").trim();
    if (!text) return "";
    if (!text.startsWith("$$$")) return text;
    const equal = text.lastIndexOf("=");
    if (equal < 0 || equal >= text.length - 1) return "";
    return text.slice(equal + 1).trim();
  }

  function isAsciiAlphaNumericCode(code) {
    return (code >= 0x30 && code <= 0x39) ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a);
  }

  function isAsciiUpperCode(code) {
    return code >= 0x41 && code <= 0x5a;
  }

  function isAsciiLowerCode(code) {
    return code >= 0x61 && code <= 0x7a;
  }

  function isAsciiDigitCode(code) {
    return code >= 0x30 && code <= 0x39;
  }

  /**
   * Boundary used for very short ASCII search tokens (up to three characters).
   * A short token must start at a word/CamelCase boundary rather than inside
   * another word: "fec" may match "FEC 3D Relief" or "FECBlur.aex", but not
   * "Effect" or "BCCSafeColors". Longer ASCII tokens and CJK queries keep
   * ordinary substring matching for ergonomic partial searches.
   */
  function shortAsciiTokenStartsAtBoundary(haystack, position) {
    if (position <= 0) return true;
    const previous = haystack.charCodeAt(position - 1);
    const current = haystack.charCodeAt(position);
    if (!isAsciiAlphaNumericCode(previous)) return true;
    if (isAsciiUpperCode(current) &&
        (isAsciiLowerCode(previous) || isAsciiDigitCode(previous))) {
      return true;
    }
    if (isAsciiUpperCode(current) && isAsciiUpperCode(previous)) {
      const next = haystack.charCodeAt(position + 1);
      if (isAsciiLowerCode(next)) return true;
    }
    return false;
  }

  function searchTokenMatches(haystack, token) {
    const needle = String(token || "").toLowerCase();
    if (!needle) return true;
    const text = String(haystack || "");
    if (/[^\x00-\x7f]/.test(needle)) return text.toLowerCase().includes(needle);
    if (needle.length > 3) return text.toLowerCase().includes(needle);
    // ASCII-only lowercasing keeps every character index aligned with the
    // original text, so CamelCase boundaries can be checked on `text`.
    const lower = text.replace(/[A-Z]/g, (char) => char.toLowerCase());
    let from = 0;
    while (from <= lower.length - needle.length) {
      const at = lower.indexOf(needle, from);
      if (at < 0) return false;
      if (shortAsciiTokenStartsAtBoundary(text, at)) return true;
      from = at + 1;
    }
    return false;
  }

  function searchTextMatches(haystack, tokens) {
    return (tokens || []).every((token) => searchTokenMatches(haystack, token));
  }

  /**
   * Turn native AEX scan records into de-duplicated inventory candidates.
   * Each parameter candidate keeps its owning effect's match_name so it can be
   * added as a public term or as a plugin-specific ambiguous term. Names keep
   * their raw numeric suffixes; only parameter labels use canonicalization.
   */
  function buildInventoryCandidates(records) {
    const items = new Map();
    const stats = {
      records: Array.isArray(records) ? records.length : 0,
      rawCandidates: 0,
      effects: 0,
      groups: 0,
      names: 0,
      param: 0,
      choice: 0,
      button: 0,
      parameters: 0,
    };
    const seenGroups = new Set();
    const add = (item) => {
      const key = captureCandidateKey(item.kind, item.plugin, item.source);
      if (items.has(key)) return;
      items.set(key, { key, ...item });
    };

    for (const record of records || []) {
      const plugin = String(record && (record.match_name || record.key) || "").trim();
      if (!plugin) continue;
      const effectName = String(record.name || plugin).trim();
      const category = String(record.category || "").trim();
      const file = String(record.file || "").trim();
      const filePath = String(record.filePath || "").trim();
      if (effectName && isTranslatableCandidate(effectName)) {
        add({
          kind: "name", type: "effect", plugin, source: effectName,
          effectName, category, file, filePath,
        });
      }
      if (category && !category.startsWith("$$$") &&
          isTranslatableCandidate(category) && !seenGroups.has(category)) {
        seenGroups.add(category);
        add({
          kind: "name", type: "group", plugin: "", source: category,
          effectName: "", category, file: "", filePath: "",
        });
      }
      const candidates = Array.isArray(record.candidates) ? record.candidates : [];
      for (const candidate of candidates) {
        const kind = String(candidate && candidate.kind || "");
        if (kind !== "param" && kind !== "choice" && kind !== "button") continue;
        stats.rawCandidates += 1;
        const original = String(candidate.source || "").trim();
        if (!original) continue;
        const source = kind === "param" ? canonicalParameterName(original) : original;
        if (!isTranslatableCandidate(source)) continue;
        add({
          kind, type: kind, plugin, source,
          effectName, category, file, filePath,
        });
      }
    }
    for (const item of items.values()) {
      if (item.kind === "name") {
        stats.names += 1;
        if (item.type === "group") stats.groups += 1;
        else stats.effects += 1;
      } else {
        stats.parameters += 1;
        stats[item.kind] += 1;
      }
    }
    return { items: [...items.values()], stats };
  }

  function parseOnlineDictionaryMap(text) {
    if (typeof text !== "string") throw new Error("在线词典内容不是文本");
    if (text.length > 16 * 1024 * 1024) throw new Error("在线词典文件超过 16 MB");
    let document;
    try {
      document = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch (error) {
      throw new Error(`在线词典 JSON 解析失败：${error.message}`);
    }
    if (!document || typeof document !== "object" || Array.isArray(document)) {
      throw new Error("在线词典必须是“原文:译文”形式的 JSON 对象");
    }
    const entries = [];
    const stats = { total: 0, usable: 0, empty: 0, same: 0, invalid: 0, trimmed: 0 };
    for (const key of Object.keys(document)) {
      stats.total += 1;
      const value = document[key];
      if (typeof value !== "string") {
        stats.invalid += 1;
        continue;
      }
      const source = key.trim();
      const zh = value.trim();
      if (!source || !zh) {
        stats.empty += 1;
        continue;
      }
      if (source === zh) {
        stats.same += 1;
        continue;
      }
      if (source !== key || zh !== value) stats.trimmed += 1;
      entries.push({ source, zh });
    }
    stats.usable = entries.length;
    return { entries, stats };
  }

  function classifyOnlineNames(entries, categoryNames) {
    const categories = new Set((categoryNames || []).filter((name) => typeof name === "string"));
    const result = { effects: [], categories: [] };
    for (const entry of entries || []) {
      if (!entry || typeof entry.source !== "string" || typeof entry.zh !== "string") continue;
      if (categories.has(entry.source)) {
        result.categories.push({ source: entry.source, zh: entry.zh });
      } else {
        result.effects.push({
          match_name: entry.source,
          source: entry.source,
          en: entry.source,
          zh: entry.zh,
        });
      }
    }
    return result;
  }

  function parseSemver(value) {
    const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/i.exec(String(value || "").trim());
    if (!match) return null;
    return match.slice(1, 4).map((part) => Number(part));
  }

  function compareSemver(left, right) {
    const a = parseSemver(left);
    const b = parseSemver(right);
    if (!a || !b) return null;
    for (let index = 0; index < 3; index += 1) {
      if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
    }
    return 0;
  }

  function isNewerVersion(candidate, current) {
    const compared = compareSemver(candidate, current);
    return compared === null ? false : compared > 0;
  }

  /**
   * Split source strings into contiguous provider batches. Batches preserve
   * input order and indexes; callers map every result back to the original
   * entry. Items that are unsafe to concatenate stay as single-item batches.
   */
  function translationBatchPlan(provider, sources, options) {
    const values = Array.isArray(sources) ? sources : [];
    const opts = options || {};
    const policies = {
      edge: { maxItems: 32, maxChars: 2000, safeText: true },
      google: { maxItems: 32, maxChars: 2000, maxEncodedChars: 6000, safeText: true },
      yandex: { maxItems: 50, maxChars: 1000, asciiOnly: true, safeText: true },
      deepl: { maxItems: 32, maxChars: 4000, safeText: true },
      mock: { maxItems: 100, maxChars: 100000 },
    };
    const policy = policies[provider];
    if (!policy) return values.map((_, index) => [index]);
    if (provider === "google" && opts.googleBatch === false) {
      return values.map((_, index) => [index]);
    }
    const groups = [];
    let current = [];
    let chars = 0;
    let encodedChars = 0;
    const flush = () => {
      if (current.length) groups.push(current);
      current = [];
      chars = 0;
      encodedChars = 0;
    };
    for (const [index, raw] of values.entries()) {
      const text = String(raw || "");
      const eligible = text.trim().length > 0 &&
        (!policy.safeText || (!/[\r\n]/.test(text) && !/[<>&]/.test(text))) &&
        (!policy.asciiOnly || !/[^\x00-\x7f]/.test(text));
      if (!eligible) {
        flush();
        groups.push([index]);
        continue;
      }
      const cost = text.length;
      const encoded = provider === "google" ? encodeURIComponent(text).length + 3 : 0;
      if (current.length && (
        current.length >= policy.maxItems ||
        chars + cost > policy.maxChars ||
        (policy.maxEncodedChars && encodedChars + encoded > policy.maxEncodedChars)
      )) {
        flush();
      }
      if (chars + cost > policy.maxChars ||
          (policy.maxEncodedChars && encodedChars + encoded > policy.maxEncodedChars)) {
        flush();
        groups.push([index]);
        continue;
      }
      current.push(index);
      chars += cost;
      encodedChars += encoded;
    }
    flush();
    return groups;
  }

  function parseProviderBatchResponse(provider, data, expected) {
    if (!Number.isInteger(expected) || expected < 1) return null;
    if (provider === "edge") {
      if (!Array.isArray(data) || data.length !== expected) return null;
      const out = [];
      for (const item of data) {
        const text = item && Array.isArray(item.translations) && item.translations[0]
          ? item.translations[0].text
          : null;
        if (typeof text !== "string" || !text.trim()) return null;
        out.push(text);
      }
      return out;
    }
    if (provider === "google") {
      if (!Array.isArray(data) || data.length !== expected) return null;
      const out = [];
      for (const item of data) {
        const text = typeof item === "string"
          ? item
          : (Array.isArray(item) && typeof item[0] === "string" ? item[0] : null);
        if (typeof text !== "string" || !text.trim()) return null;
        out.push(text);
      }
      return out;
    }
    if (provider === "yandex") {
      if (!data || typeof data !== "object" || Number(data.code) !== 200 ||
          !Array.isArray(data.text) || data.text.length !== expected) return null;
      const out = [];
      for (const item of data.text) {
        if (typeof item !== "string" || !item.trim()) return null;
        out.push(item);
      }
      return out;
    }
    if (provider === "deepl") {
      if (!data || !Array.isArray(data.translations) || data.translations.length !== expected) return null;
      const out = [];
      for (const item of data.translations) {
        const text = item && typeof item.text === "string" ? item.text : null;
        if (!text || !text.trim()) return null;
        out.push(text);
      }
      return out;
    }
    return null;
  }

  return {
    TEXT_HEADER,
    TEXT_KINDS,
    EXPORT_FORMAT,
    EXPORT_VERSION,
    escapeText,
    unescapeText,
    serializeText,
    parseText,
    exportDocument,
    entriesFromExport,
    hasAsciiLetter,
    hasAtLeastTwoAsciiAlphaNumeric,
    isChineseCodePoint,
    containsChinese,
    isTranslatableCandidate,
    canonicalParameterName,
    captureCandidateKey,
    userFacingCategory,
    searchTokenMatches,
    searchTextMatches,
    buildInventoryCandidates,
    parseOnlineDictionaryMap,
    classifyOnlineNames,
    parseSemver,
    compareSemver,
    isNewerVersion,
    translationBatchPlan,
    parseProviderBatchResponse,
  };
});
