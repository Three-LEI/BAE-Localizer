/* Node tests for the pure helpers shared by the dictionary editor and its
   text/import/export formats. Run: node prototype/tools/test_editor_core.js */
"use strict";

const assert = require("assert");
const path = require("path");
const core = require(path.join(__dirname, "..", "cep-panel", "editor-core.js"));

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

test("text escapes round-trip special characters", () => {
  const values = [
    "plain text",
    "a=b=c",
    "line1\nline2\r\nline3",
    "tab\there",
    "back\\slash",
    "中文：辉光宽度",
    "",
  ];
  for (const value of values) {
    assert.strictEqual(core.unescapeText(core.escapeText(value)), value);
  }
  assert.throws(() => core.unescapeText("bad\\x"), /无效转义/);
  assert.throws(() => core.unescapeText("trailing\\"), /末尾/);
});

test("name dictionary text round-trips effects and categories", () => {
  const entries = [
    { type: "effect", match_name: "S_Glow", zh: "S_辉光" },
    { type: "effect", match_name: "A=B\\C", zh: "含=与\\" },
    { type: "category", source: "Sapphire Lighting", zh: "Sapphire 照明" },
    { type: "category", source: "Group\tTab", zh: "分组\t译文" },
    { type: "effect", match_name: "Empty", zh: "" },
  ];
  const text = core.serializeText("names", entries);
  assert.ok(text.startsWith("# BAE插件汉化:names\n"));
  const parsed = core.parseText(text, "names");
  assert.strictEqual(parsed.kind, "names");
  assert.deepStrictEqual(parsed.entries, entries);
});

test("public parameter text round-trips and auto-detects header", () => {
  const entries = [
    { source: "Brightness", zh: "亮度" },
    { source: "A=B", zh: "等号" },
    { source: "line\nbreak", zh: "换行" },
    { source: "No Translation", zh: "" },
  ];
  const text = "\uFEFF" + core.serializeText("parameters", entries).replace(/\n/g, "\r\n");
  const parsed = core.parseText(text);
  assert.strictEqual(parsed.kind, "parameters");
  assert.deepStrictEqual(parsed.entries, entries);
});

test("ambiguous text round-trips plugin tab and equals escaping", () => {
  const entries = [
    { plugin: "S_Glow", source: "Color", zh: "辉光色" },
    { plugin: "Weird\tPlugin", source: "A=B\r\nC", zh: "值=含\t制表" },
  ];
  const text = core.serializeText("ambiguous", entries);
  const parsed = core.parseText(text, "ambiguous");
  assert.deepStrictEqual(parsed.entries, entries);
});

test("comments, blank lines and final newline are accepted", () => {
  const text = [
    "# a comment",
    "# BAE插件汉化:parameters",
    "",
    "Brightness=亮度",
    "# another comment",
    "",
  ].join("\n");
  const parsed = core.parseText(text);
  assert.strictEqual(parsed.kind, "parameters");
  assert.deepStrictEqual(parsed.entries, [{ source: "Brightness", zh: "亮度" }]);
});

test("parse errors carry the physical line number", () => {
  assert.throws(
    () => core.parseText("# BAE插件汉化:parameters\nBrightness=亮度\nmissing-equals\n"),
    /第 3 行.*等号/
  );
  assert.throws(
    () => core.parseText("# BAE插件汉化:parameters\nA=1\nA=2\n"),
    /第 3 行.*重复/
  );
  assert.throws(
    () => core.parseText("# BAE插件汉化:names\nX:foo=bar\n"),
    /第 2 行.*E:/
  );
  assert.throws(
    () => core.parseText("# BAE插件汉化:parameters\nA=1\n", "names"),
    /第 1 行.*文件头/
  );
  assert.throws(
    () => core.parseText("# BAE插件汉化:unknown\nA=1\n"),
    /第 1 行.*未知词典文件头/
  );
  assert.throws(() => core.parseText("A=1\n"), /缺少/);
  assert.throws(
    () => core.parseText("# BAE插件汉化:ambiguous\nOnlyPlugin\n"),
    /第 2 行.*制表符/
  );
});

test("blank keys are rejected", () => {
  assert.throws(
    () => core.parseText("# BAE插件汉化:parameters\n =x\n"),
    /第 2 行.*不能为空/
  );
  assert.throws(
    () => core.parseText("# BAE插件汉化:ambiguous\nS_Glow\t=x\n"),
    /第 2 行.*不能为空/
  );
});

test("export envelope contains format, version, product and selected dictionaries", () => {
  const document = core.exportDocument(
    { names: { effects: [], categories: [] }, parameters: [{ source: "Color", zh: "颜色" }] },
    { scope: "effective", exported_at: "2026-12-30T00:00:00.000Z" }
  );
  assert.strictEqual(document.format, core.EXPORT_FORMAT);
  assert.strictEqual(document.version, 1);
  assert.strictEqual(document.product, "BAE插件汉化");
  assert.strictEqual(document.scope, "effective");
  assert.strictEqual(document.exported_at, "2026-12-30T00:00:00.000Z");
  assert.deepStrictEqual(Object.keys(document.dictionaries), ["names", "parameters"]);
  const entries = core.entriesFromExport(document);
  assert.deepStrictEqual(entries.parameters, [{ source: "Color", zh: "颜色" }]);
  assert.deepStrictEqual(entries.names, { effects: [], categories: [] });
});

test("export envelope rejects other versions", () => {
  assert.throws(
    () => core.entriesFromExport({ format: core.EXPORT_FORMAT, version: 99, dictionaries: {} }),
    /不支持的字典导出版本/
  );
  assert.throws(
    () => core.entriesFromExport({ format: core.EXPORT_FORMAT, version: 1 }),
    /缺少 dictionaries/
  );
  assert.throws(() => core.entriesFromExport(null), /不是 JSON 对象/);
});

test("raw user dictionary documents convert to layered dictionaries", () => {
  const legacy = core.entriesFromExport({
    schema_version: 2,
    effects: [{ match_name: "S_Glow", source: "S_Glow", zh: "S_辉光" }],
    parameters: [
      {
        match_name: "S_Glow", param_id: 1, role: "label",
        source: "Brightness", zh: "辉光强度", en: "Brightness",
      },
    ],
  });
  assert.deepStrictEqual(legacy.names, {
    effects: [{ match_name: "S_Glow", source: "S_Glow", zh: "S_辉光" }],
    categories: [],
  });
  assert.strictEqual(legacy.ambiguous.some((entry) => entry.match_name === "S_Glow"), true);
  assert.strictEqual(legacy.parameters, undefined);

  const layered = core.entriesFromExport({
    schema_version: 3,
    effects: [],
    categories: [{ source: "BCC Blur", zh: "BCC 模糊" }],
    parameters: [{ source: "Brightness", zh: "亮度" }],
    ambiguous_parameters: [{ plugin: "S_Glow", source: "Brightness", zh: "辉光强度" }],
    parameter_identities: [{ match_name: "Old", param_id: 1, role: "label", source: "Old", zh: "旧" }],
  });
  assert.deepStrictEqual(layered.names.categories, [{ source: "BCC Blur", zh: "BCC 模糊" }]);
  assert.deepStrictEqual(layered.parameters, [{ source: "Brightness", zh: "亮度" }]);
  assert.deepStrictEqual(layered.ambiguous, [{ plugin: "S_Glow", source: "Brightness", zh: "辉光强度" }]);
  assert.strictEqual(layered.parameter_identities, undefined);
});

test("serialization rejects unknown kinds and non-array entries fail clearly", () => {
  assert.throws(() => core.serializeText("unknown", []), /未知文本词典类型/);
});

test("candidate filter mirrors the reference translatable rules", () => {
  for (const value of ["A", "B", "X", "(A)", "A.", " B. ", "1028", "1:128", "(-", "1. CH1. UV 偏移 V",
    "保留 RGB", "3D 对象百分比", "Color（RGB）", "Alpha 颜色", "𠀀 ABC"]) {
    assert.strictEqual(core.isTranslatableCandidate(value), false, value);
  }
  for (const value of ["3D", "1D", "A1", "AB", "3D Channel", "Café Render", "FEC Split 2", "S_WarpBubble2"]) {
    assert.strictEqual(core.isTranslatableCandidate(value), true, value);
  }
  assert.strictEqual(core.containsChinese("𠀀 ABC"), true);
  assert.strictEqual(core.containsChinese("かな ABC"), false);
  assert.strictEqual(core.hasAsciiLetter("Café Render"), true);
  assert.strictEqual(core.hasAtLeastTwoAsciiAlphaNumeric("A"), false);
  assert.strictEqual(core.hasAtLeastTwoAsciiAlphaNumeric("A1"), true);
});

test("canonical parameter variants collapse integer affixes only", () => {
  assert.strictEqual(core.canonicalParameterName("Generic Checkbox 110"), "Generic Checkbox");
  assert.strictEqual(core.canonicalParameterName("Generic Checkbox 111"), "Generic Checkbox");
  assert.strictEqual(core.canonicalParameterName("Generic Slider 7"), "Generic Slider");
  assert.strictEqual(core.canonicalParameterName("Position 0"), "Position");
  assert.strictEqual(core.canonicalParameterName("1 Point 2"), "Point");
  assert.strictEqual(core.canonicalParameterName("1 Point"), "Point");
  assert.strictEqual(core.canonicalParameterName("FEC Split 2"), "FEC Split");
  assert.strictEqual(core.canonicalParameterName("  Float 774  "), "Float");
  for (const value of ["Gamma 2.2", "Stamp1", "S_WarpBubble2", "Reactor 1 F2", "Sphere 1 Position XY", "1 2"]) {
    assert.strictEqual(core.canonicalParameterName(value), value, value);
  }
});

test("internal category paths become user-facing labels", () => {
  assert.strictEqual(
    core.userFacingCategory("$$$/MediaCore/FiltersAndEffects/Category/Simulation=Simulation"),
    "Simulation"
  );
  assert.strictEqual(
    core.userFacingCategory("$$$/MediaCore/FiltersAndEffects/Category/ColorCorrection=Color Correction"),
    "Color Correction"
  );
  assert.strictEqual(core.userFacingCategory("$$$/AE/Effect/Category/3DChannel=3D Channel"), "3D Channel");
  assert.strictEqual(core.userFacingCategory("$$$/MediaCore/FiltersAndEffects/Category/Broken"), "");
  assert.strictEqual(core.userFacingCategory("FEC Transitions"), "FEC Transitions");
  assert.strictEqual(core.userFacingCategory("  BCC Blur  "), "BCC Blur");
  assert.strictEqual(core.userFacingCategory(null), "");
});

test("inventory builder separates names and parameter kinds with identity", () => {
  const records = [
    {
      match_name: "vendor.glow", name: "FEC Split 2", category: "Vendor Lighting", file: "VendorGlow.aex",
      candidates: [
        { kind: "param", source: "Generic Checkbox 110" },
        { kind: "param", source: "Generic Checkbox 111" },
        { kind: "param", source: "Gamma 2.2" },
        { kind: "param", source: "A" },
        { kind: "param", source: "保留 RGB" },
        { kind: "param", source: "Float 774" },
        { kind: "param", source: "Float 775" },
        { kind: "choice", source: "Choice 1" },
        { kind: "button", source: "Reset Button" },
      ],
    },
    {
      match_name: "vendor.second", name: "Second Effect", category: "Vendor Lighting", file: "Second.aex",
      candidates: [{ kind: "param", source: "1 Point" }, { kind: "param", source: "1 Point 2" }],
    },
    { match_name: "", name: "Ignored", category: "Ignored", candidates: [] },
  ];
  const result = core.buildInventoryCandidates(records);
  assert.deepStrictEqual(result.stats, {
    records: 3, rawCandidates: 11, effects: 2, groups: 1, names: 3,
    param: 4, choice: 1, button: 1, parameters: 6,
  });
  const names = result.items.filter((item) => item.kind === "name");
  assert.deepStrictEqual(names.map((item) => item.source).sort(), ["FEC Split 2", "Second Effect", "Vendor Lighting"]);
  const glow = names.find((item) => item.source === "FEC Split 2");
  assert.strictEqual(glow.type, "effect");
  assert.strictEqual(glow.plugin, "vendor.glow");
  const group = names.find((item) => item.source === "Vendor Lighting");
  assert.strictEqual(group.type, "group");
  assert.strictEqual(group.plugin, "");
  const params = result.items.filter((item) => item.kind !== "name");
  assert.ok(params.some((item) => item.kind === "param" && item.plugin === "vendor.glow" && item.source === "Generic Checkbox"));
  assert.ok(params.some((item) => item.kind === "param" && item.plugin === "vendor.glow" && item.source === "Float"));
  assert.ok(params.some((item) => item.kind === "param" && item.plugin === "vendor.second" && item.source === "Point"));
  assert.ok(params.some((item) => item.kind === "param" && item.source === "Gamma 2.2"));
  assert.ok(params.some((item) => item.kind === "param" && item.source === "Choice 1") === false);
  assert.ok(params.some((item) => item.kind === "choice" && item.source === "Choice 1"));
  assert.ok(params.some((item) => item.kind === "button" && item.source === "Reset Button"));
  assert.strictEqual(params.some((item) => item.source === "A" || item.source === "保留 RGB"), false);
  assert.strictEqual(new Set(result.items.map((item) => item.key)).size, result.items.length);
});

test("short ASCII search tokens require word or CamelCase boundaries", () => {
  // FEC must not match Effects / Affects / FiltersAndEffects or file-name
  // fragments such as ...SafeColors.aex.
  assert.strictEqual(core.searchTokenMatches("Effect Light", "fec"), false);
  assert.strictEqual(core.searchTokenMatches("Affects Color Temp", "fec"), false);
  assert.strictEqual(core.searchTokenMatches("FiltersAndEffects", "fec"), false);
  assert.strictEqual(core.searchTokenMatches("BCCSafeColors.aex", "fec"), false);
  assert.strictEqual(core.searchTokenMatches("BCC Obsolete", "cc"), false);
  assert.strictEqual(core.searchTokenMatches("Float 1774", "774"), false);
  assert.strictEqual(core.searchTokenMatches("Gamma 12.25", "2.2"), false);
  assert.strictEqual(core.searchTokenMatches("Effect Light", "FEC"), false);

  // Real short acronyms and numeric variants still match at boundaries.
  assert.strictEqual(core.searchTokenMatches("FEC 3D Relief", "fec"), true);
  assert.strictEqual(core.searchTokenMatches("FECBlur.aex", "fec"), true);
  assert.strictEqual(core.searchTokenMatches("FEC3DRelief.aex", "fec"), true);
  assert.strictEqual(core.searchTokenMatches("FEC-Stylize", "fec"), true);
  assert.strictEqual(core.searchTokenMatches("BCC Glow", "bcc"), true);
  assert.strictEqual(core.searchTokenMatches("CC Ball Action", "cc"), true);
  assert.strictEqual(core.searchTokenMatches("AlphaMap", "map"), true);
  assert.strictEqual(core.searchTokenMatches("S_GlowAura", "aura"), true);
  assert.strictEqual(core.searchTokenMatches("Float 774", "774"), true);
  assert.strictEqual(core.searchTokenMatches("Gamma 2.2", "2.2"), true);

  // CJK tokens and longer ASCII tokens keep ordinary substring matching.
  assert.strictEqual(core.searchTokenMatches("旋转", "旋转"), true);
  assert.strictEqual(core.searchTokenMatches("旋转", "转"), true);
  assert.strictEqual(core.searchTokenMatches("FiltersAndEffects", "filters"), true);
  assert.strictEqual(core.searchTokenMatches("BCCSafeColors.aex", "afeC"), true);
  assert.strictEqual(core.searchTokenMatches("BCCSafeColors.aex", "Safe"), true);
  assert.strictEqual(core.searchTokenMatches("Effect", "feC"), false);

  // Repeated searches continue after a non-boundary hit.
  assert.strictEqual(core.searchTokenMatches("Effects FEC Blur", "fec"), true);
  // Length-preserving ASCII lowercasing keeps CamelCase checks correct even
  // when the haystack contains a character whose lowercase expands.
  assert.strictEqual(core.searchTokenMatches("İ FEC Blur", "fec"), true);
});

test("search text combines multiple tokens and excludes internal category paths", () => {
  const category = core.userFacingCategory(
    "$$$/MediaCore/FiltersAndEffects/Category/Simulation=Simulation"
  );
  assert.strictEqual(category, "Simulation");
  assert.strictEqual(core.searchTextMatches("FEC 3D Relief\nFEC Stylize", ["fec", "stylize"]), true);
  assert.strictEqual(core.searchTextMatches("FEC 3D Relief\nFEC Stylize", ["fec", "3d"]), true);
  assert.strictEqual(core.searchTextMatches("FEC 3D Relief\nFEC Stylize", ["fec", "blur"]), false);
  assert.strictEqual(core.searchTextMatches("FEC 3D Relief", []), true);
  assert.strictEqual(
    core.searchTextMatches("CC Ball Action\n" + category, ["fec"]),
    false
  );
  assert.strictEqual(
    core.searchTextMatches("CC Ball Action\n" + category, ["filters"]),
    false
  );
  assert.strictEqual(
    core.searchTextMatches("FEC Blur\n" + category, ["fec", "simulation"]),
    true
  );
});

test("online dictionary maps validate and classify raw name translations", () => {
  const parsed = core.parseOnlineDictionaryMap(
    "\uFEFF" + JSON.stringify({
      " Brightness ": " 亮度 ",
      "Blur": "模糊",
      "RGB": "RGB",
      "Empty": "  ",
      "Bad": 42,
      "Keep": "Keep",
    })
  );
  assert.strictEqual(parsed.stats.total, 6);
  assert.strictEqual(parsed.stats.usable, 2);
  assert.strictEqual(parsed.stats.same, 2);
  assert.strictEqual(parsed.stats.empty, 1);
  assert.strictEqual(parsed.stats.invalid, 1);
  assert.strictEqual(parsed.stats.trimmed, 1);
  assert.deepStrictEqual(parsed.entries, [
    { source: "Brightness", zh: "亮度" },
    { source: "Blur", zh: "模糊" },
  ]);
  assert.throws(() => core.parseOnlineDictionaryMap("[]"), /原文:译文/);
  assert.throws(() => core.parseOnlineDictionaryMap("{"), /JSON 解析失败/);

  const classified = core.classifyOnlineNames(
    [
      { source: "Sapphire Blur+Sharpen", zh: "Sapphire 模糊+锐化" },
      { source: "S_Blur", zh: "S_模糊" },
    ],
    ["Sapphire Blur+Sharpen"]
  );
  assert.deepStrictEqual(classified.categories, [
    { source: "Sapphire Blur+Sharpen", zh: "Sapphire 模糊+锐化" },
  ]);
  assert.deepStrictEqual(classified.effects, [
    { match_name: "S_Blur", source: "S_Blur", en: "S_Blur", zh: "S_模糊" },
  ]);
});

test("release versions compare numerically and reject downgrades", () => {
  assert.strictEqual(core.compareSemver("v0.0.15", "0.0.14"), 1);
  assert.strictEqual(core.compareSemver("0.0.14", "v0.0.14"), 0);
  assert.strictEqual(core.compareSemver("0.0.9", "0.0.14"), -1);
  assert.strictEqual(core.compareSemver("1.0.0", "0.99.99"), 1);
  assert.strictEqual(core.isNewerVersion("v0.0.15", "0.0.14"), true);
  assert.strictEqual(core.isNewerVersion("0.0.14", "0.0.14"), false);
  assert.strictEqual(core.isNewerVersion("0.0.13", "0.0.14"), false);
  assert.strictEqual(core.isNewerVersion("next", "0.0.14"), false);
});

test("translation batches preserve order and isolate unsafe items", () => {
  const plain = Array.from({ length: 70 }, (_, index) => `term ${index}`);
  const edge = core.translationBatchPlan("edge", plain);
  assert.deepStrictEqual(edge.map((group) => group.length), [32, 32, 6]);
  assert.deepStrictEqual(edge.flat(), plain.map((_, index) => index));

  const edgeSpecial = core.translationBatchPlan("edge", [
    "one", "two", "line\nbreak", "three<tag>", "four", "five",
  ]);
  assert.deepStrictEqual(edgeSpecial, [[0, 1], [2], [3], [4, 5]]);

  const google = core.translationBatchPlan("google", plain);
  assert.deepStrictEqual(google.map((group) => group.length), [32, 32, 6]);
  assert.deepStrictEqual(
    core.translationBatchPlan("google", ["one", "two"], { googleBatch: false }),
    [[0], [1]]
  );
  assert.deepStrictEqual(core.translationBatchPlan("openai", ["one", "two"]), [[0], [1]]);

  const yandex = core.translationBatchPlan("yandex", ["one", "two", "三", "four"]);
  assert.deepStrictEqual(yandex, [[0, 1], [2], [3]]);

  const deepl = core.translationBatchPlan("deepl", ["one", "two", "three"]);
  assert.deepStrictEqual(deepl, [[0, 1, 2]]);

  const long = "x".repeat(2001);
  assert.deepStrictEqual(core.translationBatchPlan("edge", ["ok", long, "ok2"]), [[0], [1], [2]]);
});

test("provider batch responses require exact ordered results", () => {
  assert.deepStrictEqual(
    core.parseProviderBatchResponse("edge", [
      { translations: [{ text: "亮度" }] },
      { translations: [{ text: "模糊" }] },
    ], 2),
    ["亮度", "模糊"]
  );
  assert.strictEqual(core.parseProviderBatchResponse("edge", [{ translations: [] }], 1), null);
  assert.strictEqual(core.parseProviderBatchResponse("edge", [], 1), null);

  assert.deepStrictEqual(
    core.parseProviderBatchResponse("google", ["亮度", "模糊"], 2),
    ["亮度", "模糊"]
  );
  assert.deepStrictEqual(
    core.parseProviderBatchResponse("google", [["亮度", "en"], ["模糊", "en"]], 2),
    ["亮度", "模糊"]
  );
  assert.strictEqual(core.parseProviderBatchResponse("google", ["亮度"], 2), null);
  assert.strictEqual(core.parseProviderBatchResponse("google", [["亮度", "en"], [""]], 2), null);

  assert.deepStrictEqual(
    core.parseProviderBatchResponse("yandex", { code: 200, text: ["亮度", "模糊"] }, 2),
    ["亮度", "模糊"]
  );
  assert.strictEqual(core.parseProviderBatchResponse("yandex", { code: 429, text: ["亮度"] }, 1), null);
  assert.strictEqual(core.parseProviderBatchResponse("yandex", { code: 200, text: ["one"] }, 2), null);

  assert.deepStrictEqual(
    core.parseProviderBatchResponse("deepl", { translations: [{ text: "亮度" }, { text: "模糊" }] }, 2),
    ["亮度", "模糊"]
  );
  assert.strictEqual(core.parseProviderBatchResponse("deepl", { translations: [{ text: "亮度" }] }, 2), null);
  assert.strictEqual(core.parseProviderBatchResponse("openai", {}, 1), null);
});

console.log(`\n${passed} tests passed`);
