/* global require, process, __dirname, window, document, FileReader */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  function blankUi() {
    const ids = [
      "pageKicker", "pageTitle", "pageSubtitle", "saveAllBtn", "closeBtn", "banner",
      "navNamesCount", "navParamsCount", "navAmbigCount", "navCaptureCount", "navApiState",
      "sideStatus", "sidePath", "toast", "dictPage", "dictSearch", "dictFilter",
      "viewTableBtn", "viewTextBtn", "tableMode", "textMode", "listTitle", "listSummary",
      "listBadge", "dictSelectionBar", "dictCheckedCount", "dictCheckVisibleBtn",
      "dictCheckClearBtn", "dictBatchTranslateBtn", "dictDeleteSelectedBtn", "dictBatchStatus", "dictTableWrap",
      "dictToAmbigBatchBtn", "dictToPublicBatchBtn",
      "downloadOnlineDictBtn",
      "undoDeletedDictBtn",
      "dictTable", "dictHead", "dictBody", "dictEmpty", "editCard",
      "editMetaSummary", "editBadge", "editEmpty", "editForm", "editMeta", "editZh",
      "editEn", "editResetBtn", "editNote", "textSummary",
      "textHelp", "dictText", "textApplyBtn", "textError", "capturePage", "captureToggleBtn",
      "captureRefreshBtn", "captureClearBtn", "captureSearch", "captureStatus", "captureSummary",
      "captureBadge", "captureSelectionBar", "captureCheckedCount", "captureCheckVisibleBtn",
      "captureCheckClearBtn", "captureBatchTranslateBtn", "captureDeleteSelectedBtn", "captureBatchStatus",
      "captureBody", "captureHead", "captureTable", "captureEmpty", "captureTableWrap", "captureTabNames", "captureTabParams",
      "captureTabNamesCount", "captureTabParamsCount", "captureInventoryHint",
      "captureRestoreDeletedBtn", "apiPage", "apiCurrentPill", "providerGrid",
      "captureHelpBtn", "captureHelpModal", "captureHelpCloseBtn", "captureHelpDoneBtn",
      "captureAddNamesBtn", "captureAddPublicBtn", "captureAddAmbiguousBtn",
      "apiEndpoint", "apiModel", "apiKey", "apiSystem", "apiSaveBtn", "apiTestBtn", "apiStatus",
      "apiConfigSummary", "ioPage", "exportScope", "exportRange", "exportFormat", "exportBtn",
      "openExportDirBtn", "exportStatus", "exportPath", "importMode", "exportFiles",
      "importFromExportsBtn", "refreshExportsBtn", "importFileInput", "importStatus", "aboutPage",
      "aboutVersion", "aboutNames", "aboutParameters", "aboutAmbiguous", "aboutUserCount",
      "aboutDataPath", "pluginModal", "pluginModalTitle",
      "pluginModalHint", "pluginCloseBtn", "pluginSearch", "pluginSelectedLabel", "pluginList",
      "pluginCount", "pluginCancelBtn", "pluginConfirmBtn",
      "addDictEntryBtn", "entryModal", "entryModalTitle", "entryModalHint", "entryModalError",
      "entryTypeField", "entryTypeSelect", "entryKeyField", "entryKeyLabel", "entryKeyInput",
      "entrySourceField", "entrySourceLabel", "entrySourceInput", "entryZhInput",
      "entryPickKeyBtn", "entryPickSourceBtn", "entryCloseBtn", "entryCancelBtn", "entrySubmitBtn",
      "pickerModal", "pickerTitle", "pickerHint", "pickerSearch", "pickerSelectedLabel",
      "pickerList", "pickerCount", "pickerCloseBtn", "pickerCancelBtn", "pickerConfirmBtn",
      "aboutProjectBtn", "aboutBaeBtn",
      "updateCurrentVersion", "updateCheckBtn", "updateInstallBtn",
      "toastIcon", "toastMessage", "toastCountdown", "toastProgressBar", "toastConfirmBtn",
    ];
    const result = {};
    for (const id of ids) result[id] = $(id);
    result.sidebarFooter = document.querySelector(".sidebar-footer");
    return result;
  }
  const ui = blankUi();

  function fatal(message) {
    if (ui.banner) {
      ui.banner.hidden = false;
      ui.banner.className = "banner error";
      ui.banner.textContent = message;
    }
  }

  if (typeof require !== "function" || typeof process !== "object") {
    fatal("无法启动词典编辑器：CEP Node 环境不可用。");
    return;
  }
  if (!window.BaeEditorCore) {
    fatal("无法启动词典编辑器：文本与导入导出模块没有加载。");
    return;
  }

  const fs = require("fs");
  const path = require("path");
  const childProcess = require("child_process");
  const http = require("http");
  const https = require("https");
  const tls = require("tls");
  const crypto = require("crypto");
  const Core = window.BaeEditorCore;
  const Net = window.BaeGithubNet || null;

  const PRODUCT = "BAE插件汉化";
const VERSION = "0.0.21";
  const DICT_ROW_HEIGHT = 54;
  const DICT_OVERSCAN = 4;
  const CAPTURE_ROW_HEIGHT = 64;
  const CAPTURE_OVERSCAN = 4;
  const CAPTURE_KIND_LABELS = { name: "名称", param: "参数", choice: "下拉项", button: "按钮" };
  const INTERNAL = {
    effects: "effects",
    categories: "categories",
    parameters: "parameters",
    ambiguous: "ambiguous_parameters",
  };
  const DICT_PAGES = ["names", "parameters", "ambiguous"];
  const NAV_PAGES = ["names", "parameters", "ambiguous", "capture", "api", "io", "about"];
  const PAGE_ELEMENT = {
    names: "dictPage", parameters: "dictPage", ambiguous: "dictPage",
    capture: "capturePage", api: "apiPage", io: "ioPage", about: "aboutPage",
  };
  const PAGE_META = {
    names: {
      kicker: "词典 / NAMES",
      title: "名称字典",
      subtitle: "效果名称与插件分组名称的中英文对照。名称按效果 match_name 与分组 key 唯一确定。",
    },
    parameters: {
      kicker: "词典 / PARAMETERS",
      title: "参数字典（公共）",
      subtitle: "所有插件共用的参数标签、按钮标题与下拉项词汇。运行时先查歧义字典，再查这里。",
    },
    ambiguous: {
      kicker: "词典 / AMBIGUOUS",
      title: "歧义字典",
      subtitle: "按插件/效果限定作用域的特殊译文，优先级高于公共参数字典。",
    },
    capture: {
      kicker: "工具 / CAPTURE",
      title: "自动捕获",
      subtitle: "初始化时提取本机全部 AEX 插件的名称与参数，并按名称、参数分栏；实时捕获补充 BAE 实际呈现的新词条。",
    },
    api: {
      kicker: "工具 / TRANSLATION API",
      title: "配置API",
      subtitle: "为当前编辑词条和自动捕获词条提供译文建议。接口配置只保存在本机。",
    },
    io: {
      kicker: "工具 / IMPORT & EXPORT",
      title: "导入导出",
      subtitle: "以 JSON 完整备份或与文本编辑模式通用的多行格式交换词典。",
    },
    about: {
      kicker: "系统 / ABOUT",
      title: "关于",
      subtitle: "BAE插件汉化词典编辑器 · 版本、数据路径与当前主题。",
    },
  };
  const FILTER_OPTIONS = {
    names: [
      ["all", "全部词条"], ["custom", "已自定义"], ["untranslated", "待翻译"],
      ["effect", "仅效果名称"], ["category", "仅分组名称"],
    ],
    parameters: [
      ["all", "全部词条"], ["custom", "已自定义"], ["untranslated", "待翻译"],
      ["frequent", "常用（≥10 处）"],
    ],
    ambiguous: [
      ["all", "全部词条"], ["custom", "已自定义"], ["untranslated", "待翻译"],
    ],
  };
  const MOCK_SYSTEM = "本地测试 Mock：返回固定的测试译文，不访问网络。";
  const OPENAI_SYSTEM = "你是专业的软件界面翻译。把用户给出的英文界面术语翻译为简体中文，只输出译文，不要解释，不要引号。";
  const DEFAULT_OPENAI_ENDPOINT = "https://api.openai.com/v1/chat/completions";
  const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
  const DEFAULT_DEEPL_ENDPOINT = "https://api-free.deepl.com/v2/translate";
  const DEFAULT_EDGE_ENDPOINT = "https://edge.microsoft.com/translate/translatetext";
  const DEFAULT_GOOGLE_ENDPOINT = "https://translate.googleapis.com/translate_a/single";
  const DEFAULT_YANDEX_ENDPOINT = "https://translate.yandex.net/api/v1/tr.json/translate";
  const PROJECT_REPO_URL = "https://github.com/Three-LEI/BAE-Localizer";
  const BAE_REPO_URL = "https://github.com/FELIXDAD/BetterEffects";
  const ONLINE_DICTIONARIES = {
    names: {
      label: "名称",
      file: "ZyName.json",
      url: "https://raw.githubusercontent.com/Three-LEI/BCCandSapphireTranslation/main/ZyName.json",
    },
    parameters: {
      label: "参数",
      file: "Replace_Map.json",
      url: "https://raw.githubusercontent.com/Three-LEI/BCCandSapphireTranslation/main/Replace_Map.json",
    },
  };
  const GITHUB_HOSTS = new Set([
    "api.github.com", "github.com", "raw.githubusercontent.com",
    "objects.githubusercontent.com", "release-assets.githubusercontent.com",
  ]);
  const BROWSER_USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0";
  // Public endpoints are shared by many clients. Keep their requests serial,
  // leave a real gap between requests, and grow that gap after throttling.
  // Values mirror the tested implementation in the reference workspace:
  // Edge/Yandex start at 2 s (max 6 s), Google at 3 s (max 8 s); three attempts,
  // with 5 s then 12 s cool-downs.
  const FREE_TRANSLATION_POLICY = {
    edge: { name: "Edge 翻译", initialMs: 2000, maxMs: 6000, stepMs: 1000, backoffMs: [5000, 12000] },
    google: { name: "Google 翻译", initialMs: 3000, maxMs: 8000, stepMs: 1500, backoffMs: [5000, 12000] },
    yandex: { name: "Yandex 翻译", initialMs: 2000, maxMs: 6000, stepMs: 1000, backoffMs: [5000, 12000] },
  };
  const PROVIDERS = [
    { id: "none", name: "未启用", desc: "不调用接口；接口翻译按钮会提示先保存配置。" },
    { id: "mock", name: "本地测试 Mock", desc: "离线返回确定的“测试译文”，用于验证填充流程。" },
    { id: "edge", name: "Edge 翻译（免登录）", desc: "Microsoft Edge 公共接口，免费免登录；原生批量请求，按批串行限速并自动退避重试。" },
    { id: "google", name: "Google 翻译（免登录）", desc: "Google 公共接口，免费免登录；官方默认端点优先使用 /t 批量通道，按批串行并自动退避重试。" },
    { id: "yandex", name: "Yandex 翻译（免登录）", desc: "Yandex 公共接口，免费免登录；英文术语支持原生批量请求，按批串行并自动退避重试。" },
    { id: "openai", name: "OpenAI 兼容", desc: "POST chat completions，可自定义地址、模型、Key 与提示词。" },
    { id: "deepl", name: "DeepL", desc: "POST 文本翻译，支持原生批量；使用 DeepL-Auth-Key 请求头。" },
  ];
  const translationControl = {
    queues: {},
    limiters: {
      edge: { nextAt: 0, intervalMs: FREE_TRANSLATION_POLICY.edge.initialMs },
      google: { nextAt: 0, intervalMs: FREE_TRANSLATION_POLICY.google.initialMs },
      yandex: { nextAt: 0, intervalMs: FREE_TRANSLATION_POLICY.yandex.initialMs },
    },
  };

  const state = {
    page: "parameters",
    dataDir: "",
    userPath: "",
    categoriesPath: "",
    settingsPath: "",
    apiPath: "",
    githubMetaPath: "",
    updateDir: "",
    updateStatusPath: "",
    updateCachePath: "",
    updateRequestPath: "",
    captureMarker: "",
    capturePath: "",
    captureInventoryPath: "",
    captureExcludedPath: "",
    exportsDir: "",
    pluginsCachePath: "",
    builtin: {
      effects: new Map(),
      categories: new Map(),
      parameters: new Map(),
      ambiguous: new Map(),
      controlIdentities: 0,
    },
    user: emptyUser(),
    userLookup: { effects: null, categories: null, parameters: null, ambiguous: null },
    tombstoneLookup: { effects: null, categories: null, parameters: null, ambiguous: null },
    modelIndex: { names: new Map(), parameters: new Map(), ambiguous: new Map() },
    searchIndex: { names: null, parameters: null, ambiguous: null },
    filtered: { names: null, parameters: null, ambiguous: null },
    pluginRevision: 0,
    model: { names: [], parameters: [], ambiguous: [] },
    selection: { names: null, parameters: null, ambiguous: null },
    checked: { names: new Set(), parameters: new Set(), ambiguous: new Set() },
    virtual: { frame: 0, start: 0, end: 0, page: null },
    batch: {
      active: false,
      cancelRequested: false,
      page: null,
      total: 0,
      done: 0,
      ok: 0,
      failed: 0,
      skipped: 0,
      lastError: "",
      message: "",
    },
    view: { names: "table", parameters: "table", ambiguous: "table" },
    text: { names: null, parameters: null, ambiguous: null },
    query: "",
    filter: { names: "all", parameters: "all", ambiguous: "all" },
    listInfo: { kind: null, items: [], total: 0 },
    savedJson: "",
    userRevision: 0,
    dirtyState: { revision: -1, dirty: false },
    userInvalid: false,
    migrationPending: false,
    notes: [],
    saving: false,
    dictBatchAdding: false,
    pluginList: [],
    pluginMap: new Map(),
    pluginsLoaded: false,
    pluginsLoading: false,
    pluginsError: "",
    pluginSelected: null,
    pluginForEntry: null,
    exports: [],
    capture: {
      active: false,
      items: [],
      drafts: new Map(),
      checked: new Set(),
      timer: null,
      lastReadError: "",
      tab: "names",
      query: "",
      shown: [],
      fileRevision: 0,
      fileFingerprint: "",
      excluded: new Set(),
      excludedRevision: 0,
      excludedError: "",
      merged: { signature: "", items: [] },
      renderSignature: "",
      lastViewKey: "",
      adding: false,
    },
    inventory: {
      loaded: false,
      loading: false,
      error: "",
      updatedAt: "",
      source: "",
      allItems: [],
      keySet: new Set(),
      stats: null,
      revision: 0,
      writeError: "",
    },
    captureVirtual: { frame: 0 },
    captureIndex: { revision: -1, tokens: new Set() },
    captureDerived: { signature: "", all: [], names: [], parameters: [] },
    modelRevision: 0,
    api: null,
    apiSavedJson: "",
    themeInfo: null,
    searchTimer: null,
    editSettleTimer: null,
    toastTimer: null,
    toastCloseTimer: null,
    toastDeadline: 0,
    toastError: false,
    entryModal: { page: null, focus: null },
    picker: { target: null, options: [], shown: [], selected: null, focus: null },
    deleteUndoStack: [],
    updateRequestSignature: "",
    updateRequestAttemptAt: 0,
    helpFocus: null,
    github: {
      downloadingDictionary: "",
      checking: false,
      downloadingUpdate: false,
      launched: false,
      available: null,
      latest: null,
      checked: false,
      status: "尚未检查更新。",
      statusKind: "",
      notes: "",
      staged: null,
      installError: "",
      metadata: null,
      cacheSource: "",
      dictionaryStatus: { names: "", parameters: "" },
      dictionaryStatusKind: { names: "", parameters: "" },
    },
  };
  // -------------------------------------------------------------------- utils

  function formatNumber(value) {
    return String(Math.max(0, Number(value) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function nonempty(value) {
    return typeof value === "string" && value.trim().length > 0;
  }

  function asText(value) {
    return typeof value === "string" ? value : "";
  }

  function cleanField(value, base) {
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (trimmed === asText(base)) return undefined;
    return trimmed;
  }

  function compareText(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
  }

  function timestamp() {
    const d = new Date();
    const pad = (value) => String(value).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }

  function emptyUser() {
    return {
      schema_version: 3,
      effects: [],
      categories: [],
      parameters: [],
      ambiguous_parameters: [],
      deleted: { effects: [], categories: [], parameters: [], ambiguous_parameters: [] },
    };
  }

  const TOAST_DURATION_MS = 5000;

  function hideToast() {
    if (state.toastTimer) {
      clearInterval(state.toastTimer);
      state.toastTimer = null;
    }
    if (state.toastCloseTimer) {
      clearTimeout(state.toastCloseTimer);
      state.toastCloseTimer = null;
    }
    state.toastDeadline = 0;
    if (!ui.toast) return;
    ui.toast.className = "toast" + (state.toastError ? " error" : "");
    ui.toast.setAttribute("aria-hidden", "true");
  }

  function updateToastProgress() {
    const remaining = Math.max(0, state.toastDeadline - Date.now());
    if (ui.toastCountdown) {
      ui.toastCountdown.textContent = `${Math.max(1, Math.ceil(remaining / 1000))} 秒后关闭`;
    }
    if (ui.toastProgressBar) {
      ui.toastProgressBar.style.width = `${Math.max(0, Math.min(100, (remaining / TOAST_DURATION_MS) * 100))}%`;
    }
    if (remaining <= 0) hideToast();
  }

  function showToast(message, error) {
    if (!ui.toast) return;
    if (state.toastTimer) clearInterval(state.toastTimer);
    if (state.toastCloseTimer) clearTimeout(state.toastCloseTimer);
    state.toastError = Boolean(error);
    if (ui.toastMessage) ui.toastMessage.textContent = message;
    if (ui.toastIcon) ui.toastIcon.textContent = error ? "!" : "i";
    ui.toast.className = "toast show" + (error ? " error" : "");
    ui.toast.setAttribute("aria-hidden", "false");
    state.toastDeadline = Date.now() + TOAST_DURATION_MS;
    updateToastProgress();
    if (state.toastDeadline) {
      state.toastTimer = setInterval(updateToastProgress, 80);
    }
    state.toastCloseTimer = setTimeout(hideToast, TOAST_DURATION_MS);
  }

  function showBanner(message, kind) {
    showToast(message, kind === "error" || kind === "warn");
  }

  function hideBanner() {
    if (!ui.banner) return;
    ui.banner.hidden = true;
    ui.banner.textContent = "";
  }

  function setStatusLine(prefix) {
    if (!ui.sideStatus) return;
    ui.sideStatus.textContent = prefix;
  }

  // -------------------------------------------------------------------- theme

  function applyHostTheme() {
    try {
      const api = window.BaeLocalizerTheme;
      if (!api || typeof api.apply !== "function") return;
      const info = api.apply();
      if (info) {
        state.themeInfo = info;
        if (state.page === "about" && state.dataDir) renderAbout();
      }
    } catch (_) {
      // The CSS fallback palette stays in place when the host theme is unavailable.
    }
  }

  // --------------------------------------------------------------- file reads

  function resolveDataDirectory() {
    if (process.env.BAE_HOME && String(process.env.BAE_HOME).trim()) {
      return path.join(process.env.BAE_HOME, "data", "BAELocalizer");
    }
    if (process.env.APPDATA) {
      return path.join(process.env.APPDATA, "BAELocalizer");
    }
    throw new Error("无法确定用户配置目录");
  }

  function resolvePluginsCachePath() {
    if (process.env.LOCALAPPDATA) {
      return path.join(process.env.LOCALAPPDATA, "BAE", "Cache", "aex-plugins.json");
    }
    return "";
  }

  function readTextIfExists(pathname) {
    if (!pathname || !fs.existsSync(pathname)) return null;
    return fs.readFileSync(pathname, "utf8");
  }

  function atomicWriteJson(pathname, value) {
    const text = JSON.stringify(value, null, 2) + "\n";
    const temp = `${pathname}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(temp, text, "utf8");
    try {
      fs.renameSync(temp, pathname);
    } catch (error) {
      // Some Windows configurations refuse replacing an existing file by rename.
      try {
        fs.writeFileSync(pathname, text, "utf8");
        try { fs.unlinkSync(temp); } catch (_) {}
      } catch (fallbackError) {
        try { fs.unlinkSync(temp); } catch (_) {}
        throw fallbackError;
      }
    }
  }

  // ------------------------------------------------------------ data loading

  function loadBuiltin() {
    // The editor only needs the lookup layers. The Hook keeps the larger
    // legacy-identity file for runtime fallback; parsing that unused table and
    // the context-control table on every editor open wasted most startup time.
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, "dictionary", "builtin-editor.json"), "utf8"));
    if (!raw || typeof raw !== "object") throw new Error("builtin.json 根节点不是对象");
    if (raw.schema_version !== 3) {
      throw new Error(`builtin.json 版本为 ${raw.schema_version}，词典编辑器需要 schema 3`);
    }
    if (!Array.isArray(raw.effects) || !Array.isArray(raw.categories) ||
        !Array.isArray(raw.parameters) || !Array.isArray(raw.ambiguous_parameters)) {
      throw new Error("builtin.json 缺少名称、公共参数或歧义参数数组");
    }
    state.builtin.effects = new Map();
    for (const entry of raw.effects) {
      if (entry && nonempty(entry.match_name)) {
        state.builtin.effects.set(entry.match_name, {
          match_name: entry.match_name,
          source: asText(entry.source) || entry.match_name,
          zh: asText(entry.zh),
          en: asText(entry.en) || entry.match_name,
        });
      }
    }
    state.builtin.categories = new Map();
    for (const entry of raw.categories) {
      if (entry && nonempty(entry.source)) {
        state.builtin.categories.set(entry.source, {
          source: entry.source,
          zh: asText(entry.zh),
          en: asText(entry.en) || entry.source,
        });
      }
    }
    state.builtin.parameters = new Map();
    for (const entry of raw.parameters) {
      if (entry && nonempty(entry.source)) {
        state.builtin.parameters.set(entry.source, {
          source: entry.source,
          zh: asText(entry.zh),
          en: asText(entry.en) || entry.source,
          occurrences: Number(entry.occurrences) || 0,
          plugins: Number(entry.plugins) || 0,
        });
      }
    }
    state.builtin.ambiguous = new Map();
    for (const entry of raw.ambiguous_parameters) {
      const plugin = asText(entry && entry.plugin);
      const source = asText(entry && entry.source);
      if (plugin && source) {
        state.builtin.ambiguous.set(ambiguousKey(plugin, source), {
          plugin,
          source,
          zh: asText(entry.zh),
          en: asText(entry.en),
        });
      }
    }
    state.builtin.controlIdentities = Number(raw.control_identities) || 0;
  }

  function sanitizeEntries(doc, field, notes, label) {
    const value = doc[field];
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) {
      notes.push(`${label} 的 ${field} 不是数组，已按空处理`);
      return [];
    }
    const out = [];
    for (const [index, item] of value.entries()) {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        notes.push(`${label}: ${field}[${index}] 不是对象，已忽略`);
        continue;
      }
      const clean = {};
      let bad = false;
      for (const key of ["match_name", "source", "plugin", "zh", "en"]) {
        if (item[key] === undefined || item[key] === null) continue;
        if (typeof item[key] !== "string") {
          notes.push(`${label}: ${field}[${index}].${key} 不是字符串，已忽略该词条`);
          bad = true;
          break;
        }
        clean[key] = item[key];
      }
      if (!bad) out.push(clean);
    }
    return out;
  }

  function migrateLegacyParameters(entries, notes) {
    const map = new Map();
    let skipped = 0;
    let conflicts = 0;
    for (const entry of entries) {
      const plugin = asText(entry.match_name).trim();
      const source = asText(entry.source).trim();
      const zh = asText(entry.zh).trim();
      const en = asText(entry.en).trim();
      if (!plugin || !source || (!zh && !en)) {
        skipped += 1;
        continue;
      }
      const key = ambiguousKey(plugin, source);
      const existing = map.get(key);
      if (!existing) {
        map.set(key, { plugin, source, ...(zh ? { zh } : {}), ...(en ? { en } : {}) });
        continue;
      }
      if (zh && existing.zh && existing.zh !== zh) conflicts += 1;
      if (en && existing.en && existing.en !== en) conflicts += 1;
      if (!existing.zh && zh) existing.zh = zh;
      if (!existing.en && en) existing.en = en;
    }
    if (skipped) notes.push(`旧版参数记录中有 ${skipped} 条缺少插件/原文或译文，已忽略`);
    if (conflicts) notes.push(`旧版参数在同一插件内有 ${conflicts} 处冲突，已采用最先出现的译文`);
    return [...map.values()];
  }

  function loadUser() {
    const notes = [];
    let source = emptyUser();
    let invalid = false;
    let migration = false;
    try {
      const raw = readTextIfExists(state.userPath);
      if (raw !== null) {
        let parsed;
        try {
          parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
        } catch (error) {
          invalid = true;
          notes.push(`user.json 无法解析（${error.message}），当前按空用户词典启动`);
        }
        if (!invalid) {
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            invalid = true;
            notes.push("user.json 根节点不是对象，当前按空用户词典启动");
          } else {
            const version = parsed.schema_version === undefined ? 2 : parsed.schema_version;
            if (version !== 2 && version !== 3) {
              invalid = true;
              notes.push(`user.json 的 schema_version=${version} 不受支持，当前按空用户词典启动`);
            } else {
              const effectsRaw = sanitizeEntries(parsed, "effects", notes, "user.json");
              const categoriesRaw = sanitizeEntries(parsed, "categories", notes, "user.json");
              const parametersRaw = sanitizeEntries(parsed, "parameters", notes, "user.json");
              const ambiguousRaw = sanitizeEntries(parsed, "ambiguous_parameters", notes, "user.json");
              const effects = [];
              const effectSeen = new Set();
              for (const item of effectsRaw) {
                if (!nonempty(item.match_name)) {
                  notes.push("user.json 中有缺少 match_name 的效果名称，已忽略");
                  continue;
                }
                if (effectSeen.has(item.match_name)) {
                  notes.push(`user.json 中效果 ${item.match_name} 重复，保留最后一条`);
                  const index = effects.findIndex((entry) => entry.match_name === item.match_name);
                  if (index >= 0) effects.splice(index, 1);
                }
                effectSeen.add(item.match_name);
                effects.push({
                  match_name: item.match_name,
                  source: item.source || item.match_name,
                  ...(item.zh ? { zh: item.zh } : {}),
                  ...(item.en ? { en: item.en } : {}),
                });
              }
              const categories = [];
              const categorySeen = new Set();
              for (const item of categoriesRaw) {
                if (!nonempty(item.source)) {
                  notes.push("user.json 中有缺少分组 key 的名称，已忽略");
                  continue;
                }
                if (categorySeen.has(item.source)) {
                  notes.push(`user.json 中分组 ${item.source} 重复，保留最后一条`);
                  const index = categories.findIndex((entry) => entry.source === item.source);
                  if (index >= 0) categories.splice(index, 1);
                }
                categorySeen.add(item.source);
                categories.push({
                  source: item.source,
                  ...(item.zh ? { zh: item.zh } : {}),
                  ...(item.en ? { en: item.en } : {}),
                });
              }
              let publicParameters = [];
              let ambiguous = [];
              if (version === 2) {
                migration = true;
                ambiguous = migrateLegacyParameters(parametersRaw, notes);
                if (ambiguous.length) {
                  notes.push(`旧版 user.json：${parametersRaw.length} 条身份参数已转换为 ${ambiguous.length} 条按插件生效的歧义词条，保存后写为新格式`);
                } else if (parametersRaw.length) {
                  notes.push("旧版 user.json 的参数记录没有可用的插件/原文，已忽略");
                }
                // Experimental builds wrote a v3-style table beside the v2
                // fields; keep it when it does not collide with the migration.
                for (const item of sanitizeAmbiguous(ambiguousRaw, notes, "user.json")) {
                  if (!ambiguous.some((entry) => entry.plugin === item.plugin && entry.source === item.source)) {
                    ambiguous.push(item);
                  }
                }
              } else {
                const parameterSeen = new Set();
                for (const item of parametersRaw) {
                  if (!nonempty(item.source)) {
                    notes.push("user.json 中有缺少 source 的公共参数，已忽略");
                    continue;
                  }
                  if (parameterSeen.has(item.source)) {
                    notes.push(`user.json 中公共参数 ${item.source} 重复，保留最后一条`);
                    const index = publicParameters.findIndex((entry) => entry.source === item.source);
                    if (index >= 0) publicParameters.splice(index, 1);
                  }
                  parameterSeen.add(item.source);
                  publicParameters.push({
                    source: item.source,
                    ...(item.zh ? { zh: item.zh } : {}),
                    ...(item.en ? { en: item.en } : {}),
                  });
                }
                ambiguous = sanitizeAmbiguous(ambiguousRaw, notes, "user.json");
              }
              source = {
                schema_version: 3,
                effects,
                categories,
                parameters: publicParameters,
                ambiguous_parameters: ambiguous,
                deleted: normalizeDeleted(parsed.deleted),
              };
            }
          }
        }
      }
    } catch (error) {
      invalid = true;
      notes.push(`读取 user.json 失败：${error.message}`);
    }

    // Older editor builds stored category names in a separate file. They are
    // read once here; the next save emits them in user.json (which the Hook
    // loads after categories.json, so user.json always wins).
    try {
      const raw = readTextIfExists(state.categoriesPath);
      if (raw !== null) {
        let parsed;
        try {
          parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
        } catch (error) {
          notes.push(`旧版 categories.json 无法解析（${error.message}），已忽略`);
        }
        if (parsed && Array.isArray(parsed.categories)) {
          let added = 0;
          const present = new Set(source.categories.map((entry) => entry.source));
          for (const item of parsed.categories) {
            if (!item || !nonempty(item.source)) continue;
            if (present.has(item.source)) continue;
            present.add(item.source);
            source.categories.push({
              source: item.source,
              ...(nonempty(item.zh) ? { zh: item.zh } : {}),
              ...(nonempty(item.en) ? { en: item.en } : {}),
            });
            added += 1;
          }
          if (added) {
            migration = true;
            notes.push(`已读取旧版 categories.json 的 ${added} 条分组名称，下次保存时并入 user.json`);
          }
        } else if (parsed) {
          notes.push("旧版 categories.json 缺少 categories 数组，已忽略");
        }
      }
    } catch (error) {
      notes.push(`读取旧版 categories.json 失败：${error.message}`);
    }

    state.userInvalid = invalid;
    state.migrationPending = migration;
    state.user = normalizeUserDoc(source);
    markUserChanged();
    state.notes = notes;
  }

  function sanitizeAmbiguous(entries, notes, label) {
    const out = [];
    const seen = new Set();
    for (const item of entries) {
      const plugin = asText(item.plugin || item.match_name).trim();
      const source = asText(item.source).trim();
      if (!plugin || !source) {
        notes.push(`${label} 中有缺少插件或原文的歧义词条，已忽略`);
        continue;
      }
      const key = ambiguousKey(plugin, source);
      if (seen.has(key)) {
        notes.push(`${label} 中歧义词条（${plugin} · ${source}）重复，保留最后一条`);
        const index = out.findIndex((entry) => entry.plugin === plugin && entry.source === source);
        if (index >= 0) out.splice(index, 1);
      }
      seen.add(key);
      out.push({
        plugin,
        source,
        ...(asText(item.zh) ? { zh: asText(item.zh) } : {}),
        ...(asText(item.en) ? { en: asText(item.en) } : {}),
      });
    }
    return out;
  }

  function normalizeDeleted(raw) {
    const out = { effects: [], categories: [], parameters: [], ambiguous_parameters: [] };
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    for (const kind of ["effects", "categories", "parameters"]) {
      const values = new Set();
      for (const item of Array.isArray(raw[kind]) ? raw[kind] : []) {
        if (typeof item === "string" && item.trim()) values.add(item.trim());
      }
      out[kind] = [...values].sort(compareText);
    }
    const ambiguous = new Map();
    for (const item of Array.isArray(raw.ambiguous_parameters) ? raw.ambiguous_parameters : []) {
      if (!item || typeof item !== "object") continue;
      const plugin = asText(item.plugin).trim();
      const source = asText(item.source).trim();
      if (!plugin || !source) continue;
      ambiguous.set(ambiguousKey(plugin, source), { plugin, source });
    }
    out.ambiguous_parameters = [...ambiguous.values()].sort(
      (a, b) => compareText(a.plugin, b.plugin) || compareText(a.source, b.source)
    );
    return out;
  }

  // ------------------------------------------------------------- dictionary model

  function ambiguousKey(plugin, source) {
    return `${plugin}\u0000${source}`;
  }

  function effectNameKey(matchName) {
    return `effect\u0000${matchName}`;
  }

  function categoryNameKey(source) {
    return `category\u0000${source}`;
  }

  function parameterKey(source) {
    return `parameter\u0000${source}`;
  }

  function ambiguousPageKey(plugin, source) {
    return `ambiguous\u0000${plugin}\u0000${source}`;
  }

  function tombstoneKey(kind, entry) {
    if (typeof entry === "string") return entry;
    if (kind === "effects") return asText(entry.match_name);
    if (kind === "categories" || kind === "parameters") return asText(entry.source);
    const plugin = asText(entry.plugin);
    const source = asText(entry.source);
    return plugin && source ? ambiguousKey(plugin, source) : "";
  }

  function identityTombstoneKey(kind, identity) {
    if (kind === "effects") return asText(identity.match_name);
    if (kind === "categories" || kind === "parameters") return asText(identity.source);
    return ambiguousKey(asText(identity.plugin), asText(identity.source));
  }

  function deletedArray(kind) {
    return state.user.deleted[INTERNAL[kind]];
  }

  function tombstoneSet(kind) {
    const array = deletedArray(kind);
    let cached = state.tombstoneLookup[kind];
    if (!cached || cached.array !== array) {
      const keys = new Set();
      for (const entry of array) keys.add(tombstoneKey(kind, entry));
      cached = { array, keys };
      state.tombstoneLookup[kind] = cached;
    }
    return cached.keys;
  }

  function isTombstoned(kind, identity) {
    if (!state.user || !state.user.deleted) return false;
    if (deletedArray(kind).length === 0) return false;
    const key = identityTombstoneKey(kind, identity);
    return tombstoneSet(kind).has(key);
  }

  function addTombstone(kind, identity) {
    const key = identityTombstoneKey(kind, identity);
    if (!key || isTombstoned(kind, identity)) return false;
    const entry = kind === "effects"
      ? identity.match_name
      : (kind === "categories" || kind === "parameters")
        ? identity.source
        : { plugin: identity.plugin, source: identity.source };
    deletedArray(kind).push(entry);
    const normalized = normalizeDeleted(state.user.deleted);
    state.user.deleted = normalized;
    markUserChanged();
    return true;
  }

  function removeTombstone(kind, identity) {
    const key = identityTombstoneKey(kind, identity);
    const before = deletedArray(kind).length;
    state.user.deleted[INTERNAL[kind]] = deletedArray(kind)
      .filter((entry) => tombstoneKey(kind, entry) !== key);
    const changed = state.user.deleted[INTERNAL[kind]].length !== before;
    if (changed) markUserChanged();
    return changed;
  }

  function tombstoneCount() {
    if (!state.user || !state.user.deleted) return 0;
    return state.user.deleted.effects.length + state.user.deleted.categories.length +
      state.user.deleted.parameters.length + state.user.deleted.ambiguous_parameters.length;
  }

  function deleteUndoCount(page) {
    return state.deleteUndoStack
      .filter((batch) => batch.page === page)
      .reduce((total, batch) => total + batch.actions.length, 0);
  }

  function publicEntryFor(source) {
    const builtin = state.builtin.parameters.get(source);
    if (!builtin) return undefined;
    if (isTombstoned("parameters", { source }) &&
        !findUserEntry("parameters", { source })) return undefined;
    return builtin;
  }

  /**
   * Values this layer itself provides. For the ambiguous layer that is only
   * builtin.ambiguous (currently empty); the public dictionary is a separate
   * lower-priority lookup layer, not part of the ambiguous layer's baseline.
   */
  function layerBase(kind, identity) {
    if (kind === "effects") {
      const base = state.builtin.effects.get(identity.match_name);
      if (base && isTombstoned(kind, identity)) {
        return { zh: "", en: base.source || identity.match_name };
      }
      return base
        ? { zh: base.zh || "", en: base.en || base.source || identity.match_name }
        : { zh: "", en: identity.source || identity.match_name };
    }
    if (kind === "categories") {
      const base = state.builtin.categories.get(identity.source);
      if (base && isTombstoned(kind, identity)) return { zh: "", en: identity.source };
      return base
        ? { zh: base.zh || "", en: base.en || identity.source }
        : { zh: "", en: identity.source };
    }
    if (kind === "parameters") {
      const base = state.builtin.parameters.get(identity.source);
      if (base && isTombstoned(kind, identity)) return { zh: "", en: base.en || identity.source };
      return base
        ? { zh: base.zh || "", en: base.en || identity.source }
        : { zh: "", en: identity.source };
    }
    const base = state.builtin.ambiguous.get(ambiguousKey(identity.plugin, identity.source));
    if (base && isTombstoned(kind, identity)) return { zh: "", en: "" };
    return base ? { zh: base.zh || "", en: base.en || "" } : { zh: "", en: "" };
  }

  /** Values shown for a layer entry, including lower-layer fallback. */
  function effectiveValues(kind, identity) {
    const base = layerBase(kind, identity);
    if (kind !== "ambiguous") return base;
    const publicEntry = publicEntryFor(identity.source);
    return {
      zh: base.zh || (publicEntry && publicEntry.zh) || "",
      en: base.en || (publicEntry && publicEntry.en) || identity.source,
    };
  }

  function userArrayFor(kind) {
    return state.user[INTERNAL[kind]];
  }

  function userLookupMap(kind) {
    const array = userArrayFor(kind);
    let cached = state.userLookup[kind];
    if (!cached || cached.array !== array) {
      const map = new Map();
      for (const entry of array) map.set(tombstoneKey(kind, entry), entry);
      cached = { array, map };
      state.userLookup[kind] = cached;
    }
    return cached.map;
  }

  function identityOf(kind, entry) {
    if (kind === "effects") return { match_name: entry.match_name, source: entry.source };
    if (kind === "categories") return { source: entry.source };
    if (kind === "parameters") return { source: entry.source };
    return { plugin: entry.plugin, source: entry.source };
  }

  function sameIdentity(kind, left, right) {
    if (kind === "effects") return left.match_name === right.match_name;
    if (kind === "categories" || kind === "parameters") return left.source === right.source;
    return left.plugin === right.plugin && left.source === right.source;
  }

  function findUserEntry(kind, identity) {
    return userLookupMap(kind).get(identityTombstoneKey(kind, identity)) || null;
  }

  function removeUserEntry(kind, identity) {
    const array = userArrayFor(kind);
    const before = array.length;
    state.user[INTERNAL[kind]] = array.filter((entry) => !sameIdentity(kind, identityOf(kind, entry), identity));
    const changed = state.user[INTERNAL[kind]].length !== before;
    if (changed) markUserChanged();
    return changed;
  }

  /**
   * Sets one field of a user-layer entry. A field that is empty or equal to
   * the layer baseline is removed, and an entry with no fields is deleted.
   * Notifies nothing: callers rebuild the model when they are done.
   */
  function setUserFieldRaw(kind, identity, field, value) {
    const base = layerBase(kind, identity);
    const target = cleanField(value, base[field]);
    let entry = findUserEntry(kind, identity);
    if (!entry) {
      if (target === undefined) return false;
      entry = {};
      if (kind === "effects") {
        entry.match_name = identity.match_name;
        entry.source = identity.source || identity.match_name;
      } else if (kind === "categories" || kind === "parameters") {
        entry.source = identity.source;
      } else {
        entry.plugin = identity.plugin;
        entry.source = identity.source;
      }
      const array = userArrayFor(kind);
      array.push(entry);
      const cached = state.userLookup[kind];
      if (cached && cached.array === array) {
        cached.map.set(identityTombstoneKey(kind, identity), entry);
      }
    }
    if (target !== undefined) removeTombstone(kind, identity);
    const previous = entry[field];
    if (target === undefined) delete entry[field];
    else entry[field] = target;
    const changed = previous !== target;
    if (!entry.zh && !entry.en) {
      removeUserEntry(kind, identity);
    }
    if (changed) markUserChanged();
    return changed;
  }

  function normalizeUserDoc(document) {
    const out = emptyUser();
    const effects = new Map();
    for (const raw of document.effects || []) {
      const matchName = raw.match_name;
      if (!nonempty(matchName)) continue;
      const builtin = state.builtin.effects.get(matchName);
      const identity = { match_name: matchName, source: builtin ? builtin.source : (raw.source || matchName) };
      const base = layerBase("effects", identity);
      const zh = cleanField(raw.zh, base.zh);
      const en = cleanField(raw.en, base.en);
      if (zh === undefined && en === undefined) {
        effects.delete(matchName);
        continue;
      }
      effects.set(matchName, {
        match_name: matchName,
        source: identity.source,
        ...(zh !== undefined ? { zh } : {}),
        ...(en !== undefined ? { en } : {}),
      });
    }
    out.effects = [...effects.values()].sort((a, b) => compareText(a.match_name, b.match_name));

    const categories = new Map();
    for (const raw of document.categories || []) {
      if (!nonempty(raw.source)) continue;
      const identity = { source: raw.source };
      const base = layerBase("categories", identity);
      const zh = cleanField(raw.zh, base.zh);
      const en = cleanField(raw.en, base.en);
      if (zh === undefined && en === undefined) {
        categories.delete(raw.source);
        continue;
      }
      categories.set(raw.source, {
        source: raw.source,
        ...(zh !== undefined ? { zh } : {}),
        ...(en !== undefined ? { en } : {}),
      });
    }
    out.categories = [...categories.values()].sort((a, b) => compareText(a.source, b.source));

    const parameters = new Map();
    for (const raw of document.parameters || []) {
      if (!nonempty(raw.source)) continue;
      const identity = { source: raw.source };
      const base = layerBase("parameters", identity);
      const zh = cleanField(raw.zh, base.zh);
      const en = cleanField(raw.en, base.en);
      if (zh === undefined && en === undefined) {
        parameters.delete(raw.source);
        continue;
      }
      parameters.set(raw.source, {
        source: raw.source,
        ...(zh !== undefined ? { zh } : {}),
        ...(en !== undefined ? { en } : {}),
      });
    }
    out.parameters = [...parameters.values()].sort((a, b) => compareText(a.source, b.source));

    const ambiguous = new Map();
    for (const raw of document.ambiguous_parameters || []) {
      const plugin = raw.plugin || raw.match_name;
      if (!nonempty(plugin) || !nonempty(raw.source)) continue;
      const identity = { plugin, source: raw.source };
      const base = layerBase("ambiguous", identity);
      const zh = cleanField(raw.zh, base.zh);
      const en = cleanField(raw.en, base.en);
      if (zh === undefined && en === undefined) {
        ambiguous.delete(ambiguousKey(plugin, raw.source));
        continue;
      }
      ambiguous.set(ambiguousKey(plugin, raw.source), {
        plugin,
        source: raw.source,
        ...(zh !== undefined ? { zh } : {}),
        ...(en !== undefined ? { en } : {}),
      });
    }
    out.ambiguous_parameters = [...ambiguous.values()].sort(
      (a, b) => compareText(a.plugin, b.plugin) || compareText(a.source, b.source)
    );
    out.deleted = normalizeDeleted(document.deleted);
    for (const kind of ["effects", "categories", "parameters", "ambiguous"]) {
      const overridden = new Set(out[INTERNAL[kind]].map((entry) => tombstoneKey(kind, entry)));
      out.deleted[INTERNAL[kind]] = out.deleted[INTERNAL[kind]]
        .filter((entry) => !overridden.has(tombstoneKey(kind, entry)));
    }
    return out;
  }

  function buildNameEntry(type, key, identity) {
    const base = layerBase(type === "effect" ? "effects" : "categories", identity);
    const publicBase = effectiveValues(type === "effect" ? "effects" : "categories", identity);
    const user = findUserEntry(type === "effect" ? "effects" : "categories", identity);
    const zh = user && user.zh !== undefined ? user.zh : publicBase.zh;
    const en = user && user.en !== undefined ? user.en : publicBase.en;
    const builtin = type === "effect"
      ? state.builtin.effects.get(identity.match_name)
      : state.builtin.categories.get(identity.source);
    return {
      page: "names",
      type,
      key,
      identity,
      match_name: type === "effect" ? identity.match_name : undefined,
      source: type === "category" ? identity.source : identity.source,
      displaySource: type === "effect" ? ((builtin && builtin.source) || identity.source || identity.match_name) : identity.source,
      zh,
      en,
      baseZh: base.zh,
      baseEn: base.en,
      hasOverride: Boolean(user),
      builtin: Boolean(builtin),
      plugin: type === "effect" ? pluginInfo(identity.match_name) : null,
    };
  }

  function rebuildModel() {
    // Edits and undo can mutate a user array in place; rebuild lookup caches
    // before reading them so every model pass is linear, never n-by-user.
    state.userLookup = { effects: null, categories: null, parameters: null, ambiguous: null };
    state.tombstoneLookup = { effects: null, categories: null, parameters: null, ambiguous: null };
    const names = [];
    const userEffects = userLookupMap("effects");
    for (const [matchName, builtin] of state.builtin.effects) {
      const userEffect = userEffects.get(matchName);
      if (!userEffect && isTombstoned("effects", { match_name: matchName })) continue;
      const identity = { match_name: matchName, source: (userEffect && userEffect.source) || builtin.source };
      names.push(buildNameEntry("effect", effectNameKey(matchName), identity));
    }
    for (const userEffect of state.user.effects) {
      if (state.builtin.effects.has(userEffect.match_name)) continue;
      const identity = { match_name: userEffect.match_name, source: userEffect.source || userEffect.match_name };
      names.push(buildNameEntry("effect", effectNameKey(userEffect.match_name), identity));
    }
    const userCategories = userLookupMap("categories");
    for (const [source, builtin] of state.builtin.categories) {
      const userCategory = userCategories.get(source);
      if (!userCategory && isTombstoned("categories", { source })) continue;
      names.push(buildNameEntry("category", categoryNameKey(source), { source: builtin.source }));
    }
    for (const userCategory of state.user.categories) {
      if (state.builtin.categories.has(userCategory.source)) continue;
      names.push(buildNameEntry("category", categoryNameKey(userCategory.source), { source: userCategory.source }));
    }

    const parameters = [];
    const userParameters = userLookupMap("parameters");
    for (const [source, builtin] of state.builtin.parameters) {
      const user = userParameters.get(source);
      if (!user && isTombstoned("parameters", { source })) continue;
      parameters.push({
        page: "parameters",
        key: parameterKey(source),
        identity: { source },
        source,
        zh: user && user.zh !== undefined ? user.zh : builtin.zh,
        en: user && user.en !== undefined ? user.en : builtin.en,
        baseZh: builtin.zh,
        baseEn: builtin.en,
        occurrences: builtin.occurrences,
        plugins: builtin.plugins,
        hasOverride: Boolean(user),
        builtin: true,
      });
    }
    for (const user of state.user.parameters) {
      if (state.builtin.parameters.has(user.source)) continue;
      const base = layerBase("parameters", { source: user.source });
      parameters.push({
        page: "parameters",
        key: parameterKey(user.source),
        identity: { source: user.source },
        source: user.source,
        zh: user.zh || "",
        en: user.en !== undefined ? user.en : base.en,
        baseZh: base.zh,
        baseEn: base.en,
        occurrences: 0,
        plugins: 0,
        hasOverride: true,
        builtin: false,
      });
    }

    const ambiguous = [];
    for (const [key, builtin] of state.builtin.ambiguous) {
      const user = findUserEntry("ambiguous", { plugin: builtin.plugin, source: builtin.source });
      if (!user && isTombstoned("ambiguous", { plugin: builtin.plugin, source: builtin.source })) continue;
      const values = effectiveValues("ambiguous", { plugin: builtin.plugin, source: builtin.source });
      ambiguous.push({
        page: "ambiguous",
        key: ambiguousPageKey(builtin.plugin, builtin.source),
        identity: { plugin: builtin.plugin, source: builtin.source },
        plugin: builtin.plugin,
        source: builtin.source,
        zh: user && user.zh !== undefined ? user.zh : values.zh,
        en: user && user.en !== undefined ? user.en : values.en,
        publicZh: (publicEntryFor(builtin.source) || {}).zh || "",
        hasOverride: Boolean(user),
        builtin: true,
      });
    }
    for (const user of state.user.ambiguous_parameters) {
      if (state.builtin.ambiguous.has(ambiguousKey(user.plugin, user.source))) continue;
      const values = effectiveValues("ambiguous", { plugin: user.plugin, source: user.source });
      ambiguous.push({
        page: "ambiguous",
        key: ambiguousPageKey(user.plugin, user.source),
        identity: { plugin: user.plugin, source: user.source },
        plugin: user.plugin,
        source: user.source,
        zh: user.zh !== undefined ? user.zh : values.zh,
        en: user.en !== undefined ? user.en : values.en,
        publicZh: (publicEntryFor(user.source) || {}).zh || "",
        hasOverride: true,
        builtin: false,
      });
    }

    state.model = { names, parameters, ambiguous };
    const modelIndex = { names: new Map(), parameters: new Map(), ambiguous: new Map() };
    for (const page of DICT_PAGES) {
      const index = modelIndex[page];
      for (const entry of state.model[page]) index.set(entry.key, entry);
    }
    state.modelIndex = modelIndex;
    state.searchIndex = { names: null, parameters: null, ambiguous: null };
    state.filtered = { names: null, parameters: null, ambiguous: null };
    pruneDictionaryChecked();
    state.modelRevision += 1;
  }

  function modelFor(page) {
    return state.model[page] || [];
  }

  function findModelEntry(page, key) {
    if (!key) return null;
    const index = state.modelIndex[page];
    return (index && index.get(key)) || null;
  }

  function selectedEntry() {
    if (!DICT_PAGES.includes(state.page)) return null;
    return findModelEntry(state.page, state.selection[state.page]);
  }

  function keyFromIdentity(page, identity) {
    if (page === "names") {
      return identity.match_name !== undefined
        ? effectNameKey(identity.match_name)
        : categoryNameKey(identity.source);
    }
    if (page === "parameters") return parameterKey(identity.source);
    return ambiguousPageKey(identity.plugin, identity.source);
  }

  function internalKindFor(page, identity) {
    if (page === "names") return identity.match_name !== undefined ? "effects" : "categories";
    if (page === "parameters") return "parameters";
    return "ambiguous";
  }

  function normalizeCurrentUser() {
    return normalizeUserDoc(state.user);
  }

  // Every real user-document change bumps this counter. Navigation can then
  // reuse the last exact dirty comparison instead of serializing a 100k-entry
  // dictionary on every page render.
  function markUserChanged() {
    state.userRevision += 1;
  }

  function updateDirtyUi(optimistic) {
    const dirty = optimistic === true ? true : userDirty();
    const pendingText = textDirty();
    const apiDirty = apiFormDirty();
    if (ui.saveAllBtn) {
      ui.saveAllBtn.textContent = dirty || pendingText || state.migrationPending ? "保存更改 *" : "保存更改";
    }
    if (ui.sidebarFooter) {
      ui.sidebarFooter.classList.toggle("busy", dirty || state.migrationPending || state.userInvalid || apiDirty);
    }
    if (state.saving) {
      setStatusLine("正在保存并刷新…");
    } else if (state.userInvalid) {
      setStatusLine("user.json 需修复（保存将覆盖）");
    } else if (pendingText) {
      setStatusLine("文本编辑有未应用修改");
    } else if (dirty) {
      setStatusLine("有未保存的更改");
    } else if (state.migrationPending) {
      setStatusLine("旧数据待并入 user.json");
    } else if (apiDirty) {
      setStatusLine("API 配置有未保存更改");
    } else {
      setStatusLine("已加载 · 无未保存更改");
    }
  }

  // ------------------------------------------------------------ page chrome

  function providerById(id) {
    return PROVIDERS.find((provider) => provider.id === id) || PROVIDERS[0];
  }

  function providerName(id) {
    return providerById(id).name;
  }

  function providerShortName(id) {
    const names = {
      none: "未启用",
      mock: "Mock",
      edge: "Edge",
      google: "Google",
      yandex: "Yandex",
      openai: "OpenAI",
      deepl: "DeepL",
    };
    return names[id] || providerById(id).name;
  }

  function updateNavCounts() {
    if (ui.navNamesCount) ui.navNamesCount.textContent = formatNumber(state.model.names.length);
    if (ui.navParamsCount) ui.navParamsCount.textContent = formatNumber(state.model.parameters.length);
    if (ui.navAmbigCount) ui.navAmbigCount.textContent = formatNumber(state.model.ambiguous.length);
    if (ui.navCaptureCount) {
      const count = state.inventory.loaded || state.capture.items.length
        ? captureUnresolvedByTab().all.length
        : 0;
      ui.navCaptureCount.textContent = formatNumber(count);
    }
    if (ui.navApiState) {
      const id = state.api ? state.api.provider : "none";
      ui.navApiState.textContent = providerShortName(id) + (apiFormDirty() ? " *" : "");
    }
  }

  function setPageChrome() {
    const meta = PAGE_META[state.page];
    ui.pageKicker.textContent = meta.kicker;
    ui.pageTitle.textContent = meta.title;
    ui.pageSubtitle.textContent = meta.subtitle;
    for (const button of document.querySelectorAll(".nav-item[data-page]")) {
      const active = button.dataset.page === state.page;
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    ui.dictPage.hidden = !DICT_PAGES.includes(state.page);
    ui.capturePage.hidden = state.page !== "capture";
    ui.apiPage.hidden = state.page !== "api";
    ui.ioPage.hidden = state.page !== "io";
    ui.aboutPage.hidden = state.page !== "about";
  }

  function renderCurrentPage() {
    setPageChrome();
    updateNavCounts();
    updateDirtyUi();
    if (DICT_PAGES.includes(state.page)) {
      renderDictPage();
    } else if (state.page === "capture") {
      renderCapturePage();
    } else if (state.page === "api") {
      renderApiPage();
    } else if (state.page === "about") {
      renderAbout();
    } else if (state.page === "io") {
      refreshExports();
    }
  }

  // ------------------------------------------------------------- plugin catalog

  function pluginInfo(matchName) {
    return state.pluginMap.get(matchName) || {
      key: matchName,
      name: matchName,
      category: "",
      file: "",
      detected: false,
    };
  }

  function applyPluginCatalog(records, errorMessage) {
    if (state.pluginsLoaded) return;
    const map = new Map();
    for (const record of records || []) {
      const matchName = asText(record && (record.match_name || record.key)).trim();
      if (!matchName) continue;
      const filePath = asText(record.filePath);
      map.set(matchName, {
        key: matchName,
        name: asText(record.name) || matchName,
        category: Core.userFacingCategory(record.category),
        file: asText(record.file) || (filePath ? path.basename(filePath) : ""),
        filePath,
        detected: true,
      });
    }
    for (const [matchName, effect] of state.builtin.effects) {
      if (!map.has(matchName)) {
        map.set(matchName, {
          key: matchName,
          name: effect.source,
          category: "",
          file: "",
          detected: false,
        });
      }
    }
    state.pluginMap = map;
    state.pluginList = [...map.values()].sort((a, b) =>
      a.name.localeCompare(b.name, "zh-CN") || compareText(a.key, b.key)
    );
    state.pluginsError = errorMessage || "";
    state.pluginsLoaded = true;
    state.pluginsLoading = false;
    state.pluginRevision += 1;
    state.searchIndex.names = null;
    state.searchIndex.ambiguous = null;
    state.filtered.names = null;
    state.filtered.ambiguous = null;

    // The editor is usable while the native helper reads the large AEX cache.
    // Refresh only views that can show plug-in metadata, preserving scroll.
    if ((state.page === "names" || state.page === "ambiguous") && state.view[state.page] === "table") {
      renderList({ preserveScroll: true });
    }
    if (state.page === "capture") renderCaptureList(true);
    if (state.page === "about") renderAbout();
    if (!ui.pluginModal.hidden) renderPluginList();
  }

  // ---------------------------------------------------- pre-extracted inventory

  function captureTabForItem(item) {
    return item && item.kind === "name" ? "names" : "parameters";
  }

  function inventoryStatsForItems(items) {
    const stats = {
      records: 0, rawCandidates: 0, effects: 0, groups: 0, names: 0,
      param: 0, choice: 0, button: 0, parameters: 0,
    };
    for (const item of items) {
      if (item.kind === "name") {
        stats.names += 1;
        if (item.type === "group") stats.groups += 1;
        else stats.effects += 1;
      } else {
        stats.parameters += 1;
        stats[item.kind] += 1;
      }
    }
    return stats;
  }

  function normalizeInventoryItem(raw) {
    if (!raw || typeof raw !== "object") return null;
    const kind = asText(raw.kind).trim();
    if (!CAPTURE_KIND_LABELS[kind]) return null;
    const type = kind === "name"
      ? (raw.type === "group" ? "group" : "effect")
      : kind;
    let plugin = asText(raw.plugin).trim();
    const source = asText(raw.source).trim();
    if (!source) return null;
    if (type === "group") plugin = "";
    else if (!plugin) return null;
    const category = Core.userFacingCategory(raw.category);
    const item = {
      key: Core.captureCandidateKey(kind, plugin, source),
      kind,
      type,
      plugin,
      source,
      effectName: asText(raw.effectName || raw.effect_name).trim(),
      category,
      file: asText(raw.file).trim(),
      filePath: asText(raw.filePath).trim(),
    };
    return item;
  }

  function applyInventoryItems(items, stats, meta) {
    const clean = [];
    const seen = new Set();
    for (const raw of items || []) {
      const item = normalizeInventoryItem(raw);
      if (!item || seen.has(item.key)) continue;
      seen.add(item.key);
      clean.push(item);
    }
    state.inventory.allItems = clean;
    state.inventory.keySet = seen;
    state.inventory.stats = stats && typeof stats === "object" && Number.isFinite(Number(stats.names))
      ? stats
      : inventoryStatsForItems(clean);
    state.inventory.loaded = true;
    state.inventory.loading = false;
    state.inventory.error = (meta && meta.error) || "";
    state.inventory.updatedAt = (meta && meta.updatedAt) || "";
    state.inventory.source = (meta && meta.source) || "";
    state.inventory.revision += 1;
    state.capture.merged.signature = "";
    state.capture.renderSignature = "";
    pruneCaptureChecked();
    updateNavCounts();
    renderCaptureInventoryHint();
    if (state.page === "capture") renderCaptureList(true);
  }

  function saveInventoryCache(result, meta) {
    const payload = {
      schema_version: 1,
      product: "bae-plugin-localizer-capture-inventory",
      generated_at: meta.updatedAt,
      source: meta.source,
      source_size: meta.sourceSize || 0,
      source_mtime_ms: meta.sourceMtimeMs || 0,
      counts: result.stats,
      items: result.items,
    };
    const target = state.captureInventoryPath;
    if (!target) return;
    const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
    let text;
    try {
      text = JSON.stringify(payload);
    } catch (error) {
      state.inventory.writeError = `生成全量缓存文本失败：${error.message}`;
      renderCaptureInventoryHint();
      return;
    }
    const succeeded = () => {
      try { fs.unlink(temp, () => {}); } catch (_) {}
    };
    state.inventory.writeError = "";
    try {
      fs.writeFile(temp, text, "utf8", (writeError) => {
        if (writeError) {
          state.inventory.writeError = `写入全量提取缓存失败：${writeError.message}`;
          try { fs.unlink(temp, () => {}); } catch (_) {}
          renderCaptureInventoryHint();
          return;
        }
        fs.rename(temp, target, (renameError) => {
          if (!renameError) {
            succeeded();
            renderCaptureInventoryHint();
            return;
          }
          // Windows can refuse replacing an existing file by rename.
          fs.copyFile(temp, target, (copyError) => {
            if (copyError) {
              state.inventory.writeError = `写入全量提取缓存失败：${copyError.message}`;
            } else {
              state.inventory.writeError = "";
            }
            try { fs.unlink(temp, () => {}); } catch (_) {}
            renderCaptureInventoryHint();
          });
        });
      });
    } catch (error) {
      state.inventory.writeError = `写入全量提取缓存失败：${error.message}`;
      renderCaptureInventoryHint();
    }
  }

  function loadInventoryCache() {
    const raw = readTextIfExists(state.captureInventoryPath);
    if (raw === null) return false;
    let document;
    try {
      document = JSON.parse(raw.replace(/^\uFEFF/, ""));
      if (!document || document.schema_version !== 1 || !Array.isArray(document.items)) {
        throw new Error("缓存格式或版本不受支持");
      }
    } catch (error) {
      state.inventory.error = `读取全量提取缓存失败：${error.message}`;
      return false;
    }
    applyInventoryItems(document.items, document.counts, {
      updatedAt: document.generated_at || "",
      source: document.source || state.pluginsCachePath,
      error: "",
    });
    return true;
  }

  function finishPluginsFailure(detail) {
    const message = `读取本机插件扫描缓存失败：${detail}。`;
    state.inventory.loading = false;
    state.inventory.writeError = "";
    applyPluginCatalog([], `${message}已改用内置词典中的效果作为插件列表。`);
    if (loadInventoryCache()) {
      state.inventory.error = `${message}已使用上次全量提取缓存。`;
      renderCaptureInventoryHint();
      if (state.page === "capture") renderCaptureList(true);
    } else {
      state.inventory.error = `${message}${state.inventory.error ? state.inventory.error + "；" : ""}实时捕获仍可使用。`;
      state.inventory.loaded = true;
      state.inventory.allItems = [];
      state.inventory.keySet = new Set();
      state.inventory.stats = inventoryStatsForItems([]);
      state.inventory.revision += 1;
      state.capture.merged.signature = "";
      state.capture.renderSignature = "";
      updateNavCounts();
      renderCaptureInventoryHint();
      if (state.page === "capture") renderCaptureList(true);
    }
  }

  function ensurePluginsLoaded(force) {
    if (state.pluginsLoading) return;
    if (state.pluginsLoaded && !force) return;
    if (force) state.pluginsLoaded = false;
    state.pluginsLoading = true;
    state.pluginsError = "";
    state.inventory.loading = true;
    state.inventory.error = "";
    state.inventory.writeError = "";
    state.inventory.revision += 1;
    renderCaptureInventoryHint();
    if (state.page === "capture") renderCaptureList(true);
    if (!state.pluginsCachePath || !fs.existsSync(state.pluginsCachePath)) {
      finishPluginsFailure("未找到本机 BAE 的插件扫描缓存（aex-plugins.json）");
      return;
    }
    if (!fs.existsSync(helperPath)) {
      finishPluginsFailure("找不到本地助手");
      return;
    }
    try {
      childProcess.execFile(
        helperPath,
        ["plugin-index", "--path", state.pluginsCachePath],
        { windowsHide: true, timeout: 60000, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" },
        (error, stdout, stderr) => {
          if (state.pluginsLoaded) return;
          const text = String(stdout || "").trim();
          let parsed = null;
          try { parsed = text ? JSON.parse(text) : null; } catch (_) {}
          if (parsed && parsed.ok && Array.isArray(parsed.plugins) &&
              parsed.plugins.some((record) => Array.isArray(record && record.candidates))) {
            const generatedAt = new Date().toISOString();
            const source = state.pluginsCachePath;
            let sourceSize = 0;
            let sourceMtimeMs = 0;
            try {
              const stat = fs.statSync(source);
              sourceSize = stat.size;
              sourceMtimeMs = stat.mtimeMs;
            } catch (_) {}
            const built = Core.buildInventoryCandidates(parsed.plugins);
            applyPluginCatalog(parsed.plugins, "");
            applyInventoryItems(built.items, built.stats, {
              updatedAt: generatedAt,
              source,
              error: "",
            });
            saveInventoryCache(built, { updatedAt: generatedAt, source, sourceSize, sourceMtimeMs });
            renderCaptureInventoryHint();
            if (state.page === "capture") renderCaptureStatus();
            return;
          }
          const detail = parsed && parsed.message
            ? parsed.message
            : (error && error.killed ? "读取插件索引超时" : (String(stderr || "").trim() || (error && error.message) || "助手没有返回有效结果"));
          finishPluginsFailure(detail);
        }
      );
    } catch (error) {
      finishPluginsFailure(error.message);
    }
  }

  // --------------------------------------------------------------- filtering

  function matchesFilter(page, entry) {
    const filter = state.filter[page];
    if (filter === "custom") return entry.hasOverride;
    if (filter === "untranslated") return !nonempty(entry.zh);
    if (page === "names" && (filter === "effect" || filter === "category")) {
      return entry.type === filter;
    }
    if (page === "parameters" && filter === "frequent") return entry.occurrences >= 10;
    return true;
  }

  function searchFields(page, entry) {
    if (page === "names") {
      const plugin = entry.plugin || {};
      return {
        keys: [
          entry.displaySource, entry.match_name, entry.source,
          entry.type === "category" ? "分组" : "效果",
          plugin.name, plugin.category, plugin.file,
        ].filter(Boolean),
        zh: entry.zh,
      };
    }
    if (page === "parameters") {
      return {
        keys: [
          entry.source, entry.en, String(entry.occurrences), String(entry.plugins),
        ].filter(Boolean),
        zh: entry.zh,
      };
    }
    const plugin = pluginInfo(entry.plugin);
    return {
      keys: [
        entry.plugin, plugin.name, plugin.category, plugin.file,
        entry.source, entry.publicZh, "歧义",
      ].filter(Boolean),
      zh: entry.zh,
    };
  }

  function searchHaystack(page, entry) {
    const fields = searchFields(page, entry);
    return [...fields.keys, fields.zh, entry.en].join("\n");
  }

  function searchRank(page, entry, needle) {
    const fields = searchFields(page, entry);
    for (const key of fields.keys) {
      const value = String(key).toLowerCase();
      if (value === needle) return 0;
      if (value.startsWith(needle)) return 1;
    }
    const zh = asText(fields.zh).toLowerCase();
    if (zh.startsWith(needle)) return 2;
    if (fields.keys.some((key) => String(key).toLowerCase().includes(needle))) return 3;
    if (zh.includes(needle)) return 4;
    return 5;
  }

  function ensureSearchIndex(page, lower) {
    const revision = `${state.modelRevision}|${state.pluginRevision}`;
    let cached = state.searchIndex[page];
    if (!cached || cached.revision !== revision) {
      cached = { revision, raw: null, lower: null };
      state.searchIndex[page] = cached;
    }
    const key = lower ? "lower" : "raw";
    if (!cached[key]) {
      const entries = modelFor(page);
      const texts = new Array(entries.length);
      for (let index = 0; index < entries.length; index += 1) {
        const text = searchHaystack(page, entries[index]);
        texts[index] = lower ? text.toLowerCase() : text;
      }
      cached[key] = texts;
    }
    return cached[key];
  }

  function getFilteredEntries(page) {
    const needle = state.query.trim().toLowerCase();
    const tokens = needle.split(/\s+/).filter(Boolean);
    const filter = state.filter[page];
    const entries = modelFor(page);
    // The overwhelmingly common table state needs no copy or scan at all.
    if (!tokens.length && filter === "all") {
      state.filtered[page] = null;
      return entries;
    }
    const revision = `${state.modelRevision}|${state.pluginRevision}|${filter}|${needle}`;
    const cached = state.filtered[page];
    if (cached && cached.revision === revision) return cached.items;

    let result;
    if (!tokens.length) {
      result = entries.filter((entry) => matchesFilter(page, entry));
    } else {
      const lowerOnly = tokens.every((token) => /[^\x00-\x7f]/.test(token) || token.length > 3);
      const haystacks = ensureSearchIndex(page, lowerOnly);
      const indexed = [];
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index];
        if (!matchesFilter(page, entry)) continue;
        const matched = lowerOnly
          ? tokens.every((token) => haystacks[index].includes(token))
          : Core.searchTextMatches(haystacks[index], tokens);
        if (!matched) continue;
        indexed.push({ entry, index, rank: searchRank(page, entry, tokens[0]) });
      }
      indexed.sort((a, b) => a.rank - b.rank || a.index - b.index);
      result = indexed.map((item) => item.entry);
    }
    state.filtered[page] = { revision, items: result };
    return result;
  }

  function filterLabel(page) {
    const found = (FILTER_OPTIONS[page] || []).find(([id]) => id === state.filter[page]);
    return found ? found[1] : "全部词条";
  }

  function renderFilterOptions(page) {
    const options = FILTER_OPTIONS[page] || [["all", "全部词条"]];
    if (ui.dictFilter.dataset.page !== page) {
      const fragment = document.createDocumentFragment();
      for (const [value, label] of options) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        fragment.appendChild(option);
      }
      ui.dictFilter.replaceChildren(fragment);
      ui.dictFilter.dataset.page = page;
    }
    ui.dictFilter.value = state.filter[page];
  }

  // -------------------------------------------------------------- table rows

  function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function makeTag(text, className) {
    return makeElement("span", "tag" + (className ? " " + className : ""), text);
  }

  function tableColumns(page) {
    if (page === "names") {
      return [["词条", "40%"], ["中文译文", "34%"], ["状态", "18%"]];
    }
    if (page === "parameters") {
      return [["原文 / 英文", "38%"], ["中文译文", "35%"], ["使用", "17%"]];
    }
    return [["插件 / 效果", "27%"], ["原文 / 公共译文", "29%"], ["歧义译文", "35%"]];
  }

  function renderTableHeader(page) {
    const columns = tableColumns(page);
    const group = document.createElement("colgroup");
    const checkCol = document.createElement("col");
    checkCol.style.width = "34px";
    group.appendChild(checkCol);
    for (const [, width] of columns) {
      const col = document.createElement("col");
      col.style.width = width;
      group.appendChild(col);
    }
    const oldGroup = ui.dictTable.querySelector("colgroup");
    if (oldGroup) oldGroup.replaceWith(group);
    else ui.dictTable.insertBefore(group, ui.dictHead);
    const row = document.createElement("tr");
    const check = document.createElement("th");
    check.scope = "col";
    check.className = "check-col";
    check.textContent = "选";
    check.title = "勾选条目以进行接口批量翻译";
    row.appendChild(check);
    for (const [label] of columns) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = label;
      row.appendChild(th);
    }
    ui.dictHead.replaceChildren(row);
    ui.dictTable.style.setProperty("--dict-row-height", `${DICT_ROW_HEIGHT}px`);
  }

  function statusTagFor(entry) {
    if (entry.hasOverride) return makeTag("已自定义", "custom");
    if (!nonempty(entry.zh)) return makeTag("待翻译", "warning");
    return makeTag("内置", "");
  }

  function createRow(page, entry, index) {
    const row = document.createElement("tr");
    row.dataset.index = String(index);
    row.className = "dict-row";
    row.tabIndex = 0;
    row.setAttribute("aria-selected", state.selection[page] === entry.key ? "true" : "false");
    row.setAttribute("aria-rowindex", String(index + 2));
    if (state.selection[page] === entry.key) row.classList.add("selected");
    const checked = state.checked[page].has(entry.key);
    if (checked) row.classList.add("checked");
    const missing = !nonempty(entry.zh);
    if (missing) row.classList.add("row-missing");

    const checkCell = makeElement("td", "check-cell");
    const checkLabel = makeElement("label", "row-check");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.dataset.role = "check";
    checkbox.dataset.key = entry.key;
    checkbox.checked = checked;
    checkbox.disabled = state.batch.active || state.capture.adding || state.saving;
    const entryLabel = page === "names"
      ? (entry.type === "effect"
        ? `${entry.displaySource}（${entry.match_name}）`
        : `分组 ${entry.source}`)
      : page === "parameters"
        ? entry.source
        : `${pluginInfo(entry.plugin).name || entry.plugin} / ${entry.source}`;
    checkbox.setAttribute("aria-label", `选择 ${entryLabel || entry.key}`);
    checkLabel.appendChild(checkbox);
    checkCell.appendChild(checkLabel);
    row.appendChild(checkCell);

    if (page === "names") {
      const main = makeElement("td", "cell-main");
      const term = makeElement("span", "term");
      term.appendChild(makeElement("span", "kind-chip", entry.type === "effect" ? "效果" : "分组"));
      term.appendChild(document.createTextNode(entry.displaySource));
      main.appendChild(term);
      const parts = [];
      if (entry.type === "effect") {
        if (entry.match_name !== entry.displaySource) parts.push(entry.match_name);
        if (entry.plugin && entry.plugin.category) parts.push(entry.plugin.category);
        if (entry.plugin && entry.plugin.file) parts.push(entry.plugin.file);
      } else {
        parts.push("插件分组名称");
      }
      if (parts.length) main.appendChild(makeElement("span", "sub", parts.join(" · ")));
      const zh = makeElement("td", "cell-zh");
      zh.textContent = missing ? "— 待翻译" : entry.zh;
      const status = makeElement("td", "cell-status");
      status.appendChild(statusTagFor(entry));
      row.append(main, zh, status);
    } else if (page === "parameters") {
      const main = makeElement("td", "cell-main");
      main.appendChild(makeElement("span", "term", entry.source));
      if (entry.en && entry.en !== entry.source) {
        main.appendChild(makeElement("span", "sub", `英文：${entry.en}`));
      }
      const zh = makeElement("td", "cell-zh");
      zh.textContent = missing ? "— 待翻译" : entry.zh;
      const usage = makeElement("td", "cell-status");
      usage.appendChild(makeElement(
        "span",
        "sub",
        entry.occurrences ? `${formatNumber(entry.occurrences)} 处` : "用户新增"
      ));
      usage.appendChild(statusTagFor(entry));
      row.append(main, zh, usage);
    } else {
      const plugin = pluginInfo(entry.plugin);
      const main = makeElement("td", "cell-main");
      main.appendChild(makeElement("span", "term", plugin.name || entry.plugin));
      const parts = [];
      if (plugin.name !== entry.plugin) parts.push(entry.plugin);
      if (plugin.category) parts.push(plugin.category);
      if (plugin.file) parts.push(plugin.file);
      if (!plugin.detected && plugin.name === entry.plugin) parts.push("未在本机 AEX 缓存中检测到");
      if (parts.length) main.appendChild(makeElement("span", "sub", parts.join(" · ")));
      const source = makeElement("td", "cell-main");
      source.appendChild(makeElement("span", "term", entry.source));
      const publicEntry = publicEntryFor(entry.source);
      const publicText = entry.publicZh
        ? `公共：${entry.publicZh}`
        : publicEntry ? "公共：无中文译文" : "公共：未收录";
      source.appendChild(makeElement("span", "sub", publicText));
      const zh = makeElement("td", "cell-zh");
      zh.textContent = missing ? "— 待翻译（可回退公共）" : entry.zh;
      zh.appendChild(statusTagFor(entry));
      row.append(main, source, zh);
    }
    return row;
  }

  function selectedRowIndex() {
    const page = state.page;
    if (!DICT_PAGES.includes(page) || state.listInfo.kind !== page) return -1;
    return state.listInfo.items.findIndex((entry) => entry.key === state.selection[page]);
  }

  function refreshSelectedRow() {
    const page = state.page;
    if (!DICT_PAGES.includes(page) || state.listInfo.kind !== page) return;
    const key = state.selection[page];
    const index = state.listInfo.items.findIndex((entry) => entry.key === key);
    if (index >= 0) {
      const entry = findModelEntry(page, key);
      if (entry) state.listInfo.items[index] = entry;
    }
    renderVirtualRows();
  }

  function virtualRowWindow(total) {
    const wrap = ui.dictTableWrap;
    const viewport = Math.max(wrap ? wrap.clientHeight : 0, 420);
    const header = ui.dictHead ? ui.dictHead.getBoundingClientRect().height : 31;
    const scrollTop = wrap ? wrap.scrollTop : 0;
    const first = Math.floor(Math.max(0, scrollTop - header) / DICT_ROW_HEIGHT);
    const visible = Math.ceil(Math.max(DICT_ROW_HEIGHT, viewport - header) / DICT_ROW_HEIGHT) + 1;
    const start = Math.max(0, Math.min(total, first - DICT_OVERSCAN));
    const end = Math.max(start, Math.min(total, first + visible + DICT_OVERSCAN));
    return { start, end };
  }

  function makeVirtualSpacer(height, columns) {
    const row = document.createElement("tr");
    row.className = "virtual-spacer";
    row.setAttribute("aria-hidden", "true");
    const cell = document.createElement("td");
    cell.colSpan = columns;
    cell.style.height = `${Math.max(0, height)}px`;
    row.appendChild(cell);
    return row;
  }

  function renderVirtualRows() {
    const page = state.page;
    if (!DICT_PAGES.includes(page) || state.listInfo.kind !== page) return;
    const items = state.listInfo.items;
    const { start, end } = virtualRowWindow(items.length);
    state.virtual.start = start;
    state.virtual.end = end;
    state.virtual.page = page;
    const fragment = document.createDocumentFragment();
    const columns = tableColumns(page).length + 1;
    if (start > 0) fragment.appendChild(makeVirtualSpacer(start * DICT_ROW_HEIGHT, columns));
    for (let index = start; index < end; index += 1) {
      fragment.appendChild(createRow(page, items[index], index));
    }
    if (end < items.length) {
      fragment.appendChild(makeVirtualSpacer((items.length - end) * DICT_ROW_HEIGHT, columns));
    }
    ui.dictBody.replaceChildren(fragment);
    ui.dictTable.setAttribute("aria-rowcount", String(items.length + 1));
  }

  function scheduleVirtualRender() {
    if (state.virtual.frame) return;
    state.virtual.frame = requestAnimationFrame(() => {
      state.virtual.frame = 0;
      renderVirtualRows();
    });
  }

  function updateDictionarySelectionBar() {
    if (!ui.dictSelectionBar || !DICT_PAGES.includes(state.page)) return;
    const page = state.page;
    const count = state.checked[page].size;
    const batch = state.batch;
    const ownBatch = batch.page === page;
    const busy = batch.active || state.saving || state.dictBatchAdding;
    ui.dictCheckedCount.textContent = count
      ? `已选 ${formatNumber(count)} 项`
      : "已选 0 项";
    ui.dictCheckVisibleBtn.disabled = busy || state.listInfo.total === 0;
    ui.dictCheckClearBtn.disabled = busy || count === 0;
    ui.dictSearch.disabled = busy;
    ui.dictFilter.disabled = busy;
    ui.viewTableBtn.disabled = busy;
    ui.viewTextBtn.disabled = busy;
    ui.dictBatchTranslateBtn.disabled = busy
      ? (!ownBatch || batch.cancelRequested)
      : count === 0;
    ui.dictDeleteSelectedBtn.disabled = busy || count === 0;
    ui.dictToAmbigBatchBtn.hidden = page !== "parameters";
    ui.dictToPublicBatchBtn.hidden = page !== "ambiguous";
    ui.dictToAmbigBatchBtn.disabled = busy || count === 0;
    ui.dictToPublicBatchBtn.disabled = busy || count === 0;
    if (batch.active && ownBatch) {
      ui.dictBatchTranslateBtn.textContent = batch.cancelRequested
        ? "正在取消…"
        : `取消翻译 ${batch.done}/${batch.total}`;
      ui.dictBatchStatus.textContent =
        `正在批量请求接口 ${batch.done}/${batch.total} · 成功 ${batch.ok} · 失败 ${batch.failed}` +
        (batch.skipped ? ` · 跳过 ${batch.skipped}` : "") +
        (batch.lastError ? ` · ${batch.lastError}` : "");
    } else {
      ui.dictBatchTranslateBtn.textContent = "接口翻译所选";
      ui.dictBatchStatus.textContent = ownBatch && batch.message ? batch.message : "";
    }
  }

  function clearDictionaryBatchMessage() {
    if (!state.batch.active && state.batch.page === state.page) state.batch.message = "";
  }

  function pruneDictionaryChecked() {
    for (const page of DICT_PAGES) {
      if (!state.checked[page].size) continue;
      const index = state.modelIndex[page];
      for (const key of state.checked[page]) {
        if (!index.has(key)) state.checked[page].delete(key);
      }
    }
  }

  function renderList(options) {
    const page = state.page;
    const preserveScroll = Boolean(options && options.preserveScroll) && state.listInfo.kind === page;
    const priorScroll = preserveScroll ? ui.dictTableWrap.scrollTop : 0;
    const all = getFilteredEntries(page);
    if (state.virtual.frame) {
      cancelAnimationFrame(state.virtual.frame);
      state.virtual.frame = 0;
    }
    state.listInfo = { kind: page, items: all, total: all.length };
    renderTableHeader(page);
    ui.listTitle.textContent =
      page === "names" ? "名称词条" : page === "parameters" ? "公共参数" : "歧义词条";
    ui.listSummary.textContent = all.length
      ? `共 ${formatNumber(all.length)} 条 · 虚拟滚动浏览全部`
      : "";
    ui.listBadge.textContent = filterLabel(page);
    ui.listBadge.className = "pill" + (state.filter[page] === "all" ? "" : " custom");
    ui.dictTable.hidden = all.length === 0;
    ui.dictEmpty.hidden = all.length !== 0;
    if (all.length === 0) {
      const blankDictionary = !state.query.trim() && state.filter[page] === "all";
      if (page === "ambiguous" && blankDictionary) {
        ui.dictEmpty.textContent = "歧义字典中还没有词条。请在“参数字典”选择一个公共词条，点击右侧“添加到歧义字典”，再从本机插件列表选择作用域。";
      } else if (blankDictionary) {
        ui.dictEmpty.textContent = "当前词典没有可显示的内置或自定义词条。可点击上方“新增…”手动添加。";
      } else {
        ui.dictEmpty.textContent = "没有符合当前搜索与筛选条件的词条。可以清空搜索或切换筛选条件。";
      }
    }
    if (all.length === 0) {
      ui.dictBody.replaceChildren();
    } else {
      ui.dictTableWrap.scrollTop = priorScroll;
      renderVirtualRows();
      scheduleVirtualRender();
    }
    updateDictionarySelectionBar();
  }

  function syncRowSelection() {
    const page = state.page;
    const selected = state.selection[page];
    for (const row of ui.dictBody.children) {
      if (row.dataset.index === undefined) continue;
      const entry = state.listInfo.items[Number(row.dataset.index)];
      const active = Boolean(entry && entry.key === selected);
      row.classList.toggle("selected", active);
      row.setAttribute("aria-selected", active ? "true" : "false");
    }
  }

  function selectRowByIndex(index) {
    const page = state.page;
    const entry = state.listInfo.items[index];
    if (!entry) return;
    state.selection[page] = entry.key;
    syncRowSelection();
    renderEditForm();
  }

  function toggleDictionaryRowChecked(index) {
    if (state.batch.active || !DICT_PAGES.includes(state.page)) return;
    const entry = state.listInfo.items[index];
    if (!entry) return;
    const checked = state.checked[state.page];
    if (checked.has(entry.key)) checked.delete(entry.key);
    else checked.add(entry.key);
    const row = ui.dictBody.querySelector(`tr[data-index="${index}"]`);
    if (row) {
      row.classList.toggle("checked", checked.has(entry.key));
      const checkbox = row.querySelector('input[data-role="check"]');
      if (checkbox) checkbox.checked = checked.has(entry.key);
    }
    clearDictionaryBatchMessage();
    updateDictionarySelectionBar();
  }

  // ------------------------------------------------------------- edit panel

  function addMeta(label, value) {
    ui.editMeta.appendChild(makeElement("dt", "", label));
    ui.editMeta.appendChild(makeElement("dd", "", value));
  }

  function editBadgeState(entry) {
    if (!entry) return { text: "未选择", className: "" };
    if (entry.hasOverride) return { text: "已自定义", className: "custom" };
    if (!nonempty(entry.zh)) return { text: "待翻译", className: "warning" };
    return { text: "内置", className: "builtin" };
  }

  function syncEditStatus(entry) {
    const badge = editBadgeState(entry);
    ui.editBadge.textContent = badge.text;
    ui.editBadge.className = "pill" + (badge.className ? " " + badge.className : "");
    ui.editResetBtn.disabled = !entry || !entry.hasOverride;
  }

  function renderEditForm() {
    const page = state.page;
    if (!DICT_PAGES.includes(page)) return;
    const entry = selectedEntry();
    if (!entry) {
      ui.editForm.hidden = true;
      ui.editEmpty.hidden = false;
      ui.editMetaSummary.textContent = "";
      ui.editBadge.textContent = "未选择";
      ui.editBadge.className = "pill";
      return;
    }
    ui.editForm.hidden = false;
    ui.editEmpty.hidden = true;
    ui.editMetaSummary.textContent =
      page === "names"
        ? (entry.type === "effect" ? "效果名称" : "分组名称")
        : page === "parameters" ? "公共参数" : "插件特有参数";
    ui.editZh.value = entry.zh || "";
    ui.editEn.value = entry.en || "";
    ui.editMeta.replaceChildren();
    if (page === "names") {
      const plugin = entry.type === "effect" ? pluginInfo(entry.match_name) : null;
      addMeta("类型", entry.type === "effect" ? "效果名称" : "分组名称");
      if (entry.type === "effect") {
        addMeta("match_name", entry.match_name);
        addMeta("原始名称", entry.displaySource);
        addMeta("本机插件", plugin.detected ? plugin.name : "未在插件缓存中检测到");
        addMeta("插件文件", plugin.file || "—");
        addMeta("分类", plugin.category || "—");
      } else {
        addMeta("分组 key", entry.source);
        addMeta("内置中文", entry.baseZh || "—");
        addMeta("内置英文", entry.baseEn || "—");
      }
    } else if (page === "parameters") {
      addMeta("原文 source", entry.source);
      addMeta("英文", entry.en || "—");
      addMeta("出现次数", entry.builtin ? `${formatNumber(entry.occurrences)} 处` : "用户新增");
      addMeta("涉及插件", entry.builtin ? `${formatNumber(entry.plugins)} 个` : "—");
      addMeta("内置中文", entry.baseZh || "—");
      addMeta("查找顺序", "歧义字典 → 公共参数字典");
    } else {
      const plugin = pluginInfo(entry.plugin);
      addMeta("插件/效果", plugin.name || entry.plugin);
      addMeta("match_name", entry.plugin);
      addMeta("插件分类", plugin.category || "—");
      addMeta("插件文件", plugin.file || "—");
      addMeta("原文", entry.source);
      addMeta("公共译文", entry.publicZh || (publicEntryFor(entry.source) ? "（无中文译文）" : "（公共字典未收录）"));
    }
    ui.editNote.textContent =
      page === "names"
        ? "名称修改按 match_name 或分组 key 生效。清空字段或改回内置值会移除对应覆盖；修改先进入草稿，保存后刷新 BAE。"
        : page === "parameters"
          ? "公共译文作用于所有插件。留空或改回内置值会移除对应覆盖；要为某个插件使用不同译文，请点击“添加到歧义字典”。"
          : "歧义译文只对所选插件/效果生效，查找时优先于公共参数字典。留空字段会回退到公共译文；要彻底移除歧义覆盖，请点击“重置”。";
    syncEditStatus(entry);
  }

  // Editing one visible entry should not rebuild a 100k-row model. Patch the
  // affected model entry in place and fall back to a full rebuild only when a
  // user-added entry disappears and the row set actually changes.
  function patchModelEntryAfterEdit(page, identity, kind) {
    const key = keyFromIdentity(page, identity);
    const entry = findModelEntry(page, key);
    if (!entry) return false;
    const user = findUserEntry(kind, identity);
    if (!entry.builtin && !user) return false;
    const values = effectiveValues(kind, identity);
    entry.zh = user && user.zh !== undefined ? user.zh : values.zh;
    entry.en = user && user.en !== undefined ? user.en : values.en;
    entry.hasOverride = Boolean(user);
    if (page === "ambiguous") {
      entry.publicZh = (publicEntryFor(entry.source) || {}).zh || "";
    }
    state.modelRevision += 1;
    state.searchIndex[page] = null;
    state.filtered[page] = null;
    return true;
  }

  function handleEditInput(field) {
    const page = state.page;
    if (!DICT_PAGES.includes(page)) return;
    const entry = selectedEntry();
    if (!entry) return;
    const value = field === "zh" ? ui.editZh.value : ui.editEn.value;
    const kind = internalKindFor(page, entry.identity);
    const changed = setUserFieldRaw(kind, entry.identity, field, value);
    if (!changed) return;
    if (!patchModelEntryAfterEdit(page, entry.identity, kind)) {
      rebuildModel();
    }
    // The draft is already in the user document; defer only the exact dirty
    // comparison until typing pauses. Save, close and navigation still compare
    // exactly on demand, so a stale "clean" state can never be saved or closed.
    updateDirtyUi(true);
    updateNavCounts();
    syncEditStatus(selectedEntry());
    refreshSelectedRow();
    clearTimeout(state.editSettleTimer);
    state.editSettleTimer = setTimeout(() => {
      state.editSettleTimer = null;
      updateDirtyUi();
    }, 180);
  }

  function handleEditBlur() {
    if (!DICT_PAGES.includes(state.page) || state.view[state.page] !== "table") return;
    setTimeout(() => {
      if (!DICT_PAGES.includes(state.page) || state.view[state.page] !== "table") return;
      if (document.activeElement === ui.editZh || document.activeElement === ui.editEn) return;
      renderList({ preserveScroll: true });
      renderEditForm();
    }, 0);
  }

  function resetSelectedEntry() {
    const page = state.page;
    const entry = selectedEntry();
    if (!entry || !entry.hasOverride) return;
    const kind = internalKindFor(page, entry.identity);
    removeUserEntry(kind, entry.identity);
    rebuildModel();
    updateDirtyUi();
    updateNavCounts();
    syncEditStatus(selectedEntry());
    renderList({ preserveScroll: true });
    renderEditForm();
    showToast("已移除该词条的用户覆盖（尚未保存）。");
  }

  // -------------------------------------------------------------- text mode

  function textEntriesFor(page, entries) {
    if (page === "names") {
      return entries.map((entry) => entry.type === "category"
        ? { type: "category", source: entry.source, zh: entry.zh }
        : { type: "effect", match_name: entry.match_name, zh: entry.zh });
    }
    if (page === "parameters") {
      return entries.map((entry) => ({ source: entry.source, zh: entry.zh }));
    }
    return entries.map((entry) => ({ plugin: entry.plugin, source: entry.source, zh: entry.zh }));
  }

  function keyFromTextEntry(page, entry) {
    if (page === "names") {
      return entry.type === "category" ? categoryNameKey(entry.source) : effectNameKey(entry.match_name);
    }
    if (page === "parameters") return parameterKey(entry.source);
    return ambiguousPageKey(entry.plugin, entry.source);
  }

  function identityForTextEntry(page, entry, modelEntry) {
    if (modelEntry) return modelEntry.identity;
    if (page === "names") {
      return entry.type === "category"
        ? { source: entry.source }
        : { match_name: entry.match_name, source: entry.match_name };
    }
    if (page === "parameters") return { source: entry.source };
    return { plugin: entry.plugin, source: entry.source };
  }

  function textHelp(page) {
    if (page === "names") {
      return "每行一条：E:match_name=中文（效果名称）或 C:分组 key=中文（分组名称）。以 # 开头的行是注释，文件头为 # BAE插件汉化:names。文本模式只编辑中文译文；英文与详细元数据请在表格编辑。删除某行会移除该词条的用户名称覆盖。";
    }
    if (page === "parameters") {
      return "每行一条：原文=中文。以 # 开头的行是注释，文件头为 # BAE插件汉化:parameters。原文必须对应词典中的 source 键；删除某行会移除该词条的公共用户覆盖，回退到内置译文。";
    }
    return "每行一条：插件 match_name<TAB>原文=中文。以 # 开头的行是注释，文件头为 # BAE插件汉化:ambiguous。插件必须使用效果 match_name；删除某行会移除对应的歧义词条，空译文会回退到公共译文。";
  }

  function renderTextChrome(page) {
    const textState = state.text[page];
    if (!textState) return;
    ui.textSummary.textContent = `${formatNumber(textState.snapshot.size)} 条词条 · 多行模式编辑中文译文`;
    ui.textHelp.textContent = textHelp(page);
  }

  function enterTextMode() {
    const page = state.page;
    if (!DICT_PAGES.includes(page) || state.view[page] === "text") return;
    if (state.batch.active) {
      showToast("批量翻译正在进行，请等待完成或先取消。");
      return;
    }
    const entries = getFilteredEntries(page);
    let content;
    try {
      content = Core.serializeText(page, textEntriesFor(page, entries));
    } catch (error) {
      showToast(`无法进入文本模式：${error.message}`, true);
      return;
    }
    state.text[page] = {
      snapshot: new Set(entries.map((entry) => entry.key)),
      content,
      dirty: false,
    };
    state.view[page] = "text";
    ui.dictText.value = content;
    ui.textError.textContent = "";
    renderDictPage();
  }

  function applyTextFromEditor(page, options) {
    const quiet = Boolean(options && options.quiet);
    const textState = state.text[page];
    if (!textState) return true;
    const text = ui.dictText.value;
    let parsed;
    try {
      parsed = Core.parseText(text, page);
    } catch (error) {
      const message = error.message || String(error);
      ui.textError.textContent = message;
      if (!quiet) showToast(`文本存在错误：${message}`, true);
      return false;
    }
    ui.textError.textContent = "";
    const parsedByKey = new Map();
    for (const entry of parsed.entries) {
      parsedByKey.set(keyFromTextEntry(page, entry), entry);
    }
    let changed = 0;
    // Deleting a snapshot line removes the whole user override for that key.
    for (const key of textState.snapshot) {
      if (parsedByKey.has(key)) continue;
      const modelEntry = findModelEntry(page, key);
      if (!modelEntry || !modelEntry.hasOverride) continue;
      const kind = internalKindFor(page, modelEntry.identity);
      if (removeUserEntry(kind, modelEntry.identity)) changed += 1;
    }
    for (const [key, parsedEntry] of parsedByKey) {
      const modelEntry = findModelEntry(page, key);
      const identity = identityForTextEntry(page, parsedEntry, modelEntry);
      const kind = internalKindFor(page, identity);
      if (setUserFieldRaw(kind, identity, "zh", parsedEntry.zh)) changed += 1;
      textState.snapshot.add(key);
    }
    textState.content = text;
    textState.dirty = false;
    if (changed) {
      rebuildModel();
      syncEditStatus(selectedEntry());
    }
    updateDirtyUi();
    updateNavCounts();
    renderTextChrome(page);
    if (!quiet) {
      showToast(changed ? "文本修改已应用到草稿（尚未保存）。" : "文本与当前草稿一致。");
    }
    return true;
  }

  function leaveTextMode(page, options) {
    const quiet = Boolean(options && options.quiet);
    if (state.view[page] !== "text") return true;
    if (!applyTextFromEditor(page, { quiet })) return false;
    state.view[page] = "table";
    state.text[page] = null;
    ui.textError.textContent = "";
    return true;
  }

  function renderDictPage() {
    const page = state.page;
    if (!DICT_PAGES.includes(page)) return;
    renderFilterOptions(page);
    const isText = state.view[page] === "text";
    ui.tableMode.hidden = isText;
    ui.textMode.hidden = !isText;
    ui.dictSelectionBar.hidden = isText;
    ui.dictSearch.disabled = isText;
    ui.dictFilter.disabled = isText;
    const onlineSupported = page === "names" || page === "parameters";
    if (ui.addDictEntryBtn) {
      ui.addDictEntryBtn.textContent = page === "names"
        ? "＋ 新增名称"
        : page === "parameters" ? "＋ 新增参数" : "＋ 新增歧义";
      ui.addDictEntryBtn.disabled = isText || state.saving || state.batch.active ||
        state.dictBatchAdding || Boolean(state.github.downloadingDictionary);
      ui.addDictEntryBtn.title = isText
        ? "请先切回表格编辑模式再手动新增词条"
        : "手动新增一条词条到当前字典草稿";
    }
    if (ui.downloadOnlineDictBtn) {
      const source = onlineSupported ? ONLINE_DICTIONARIES[page] : null;
      ui.downloadOnlineDictBtn.hidden = !onlineSupported;
      ui.downloadOnlineDictBtn.disabled = !onlineSupported || isText || state.saving ||
        state.batch.active || Boolean(state.github.downloadingDictionary);
      if (source) {
        ui.downloadOnlineDictBtn.textContent = state.github.downloadingDictionary === page
          ? `正在下载在线${source.label}字典…`
          : `下载在线${source.label}字典`;
        ui.downloadOnlineDictBtn.title = isText
          ? "请先切回表格编辑模式再下载在线字典"
          : `从 GitHub 下载在线${source.label}字典（${source.file}）并更新用户词典`;
      } else {
        ui.downloadOnlineDictBtn.textContent = "下载在线字典";
        ui.downloadOnlineDictBtn.title = "";
      }
    }
    if (ui.undoDeletedDictBtn) {
      const undoCount = deleteUndoCount(page);
      ui.undoDeletedDictBtn.hidden = undoCount === 0;
      ui.undoDeletedDictBtn.disabled = isText || state.saving || state.batch.active ||
        Boolean(state.github.downloadingDictionary) || undoCount === 0;
      ui.undoDeletedDictBtn.textContent = `撤销删除（${formatNumber(undoCount)}）`;
      ui.undoDeletedDictBtn.title = "撤销尚未保存的删除；点击“保存更改”后不能再撤销";
    }
    ui.viewTableBtn.classList.toggle("active", !isText);
    ui.viewTextBtn.classList.toggle("active", isText);
    ui.viewTableBtn.setAttribute("aria-pressed", String(!isText));
    ui.viewTextBtn.setAttribute("aria-pressed", String(isText));
    if (document.activeElement !== ui.dictSearch) ui.dictSearch.value = state.query;
    if (isText) {
      renderTextChrome(page);
    } else {
      renderList();
      renderEditForm();
    }
  }

  // ------------------------------------------------------------------ navigation

  function navigate(page) {
    if (!NAV_PAGES.includes(page) || page === state.page) return true;
    if (state.saving) {
      showToast("正在保存，请稍候。");
      return false;
    }
    if (state.batch.active) {
      showToast("批量翻译正在进行，请等待完成或先取消。");
      return false;
    }
    if (DICT_PAGES.includes(state.page) && state.view[state.page] === "text") {
      if (!leaveTextMode(state.page, { quiet: true })) {
        showToast("文本模式中有格式错误，已停留在当前页面。", true);
        return false;
      }
      showToast("文本修改已应用到草稿（尚未保存）。");
    }
    if (state.page === "api") rememberApiForm();
    state.page = page;
    if (!state.batch.active) state.batch.message = "";
    if (DICT_PAGES.includes(page)) {
      state.query = "";
      ui.dictSearch.value = "";
      if (page === "names" || page === "ambiguous") ensurePluginsLoaded();
    }
    if (page === "capture") refreshCapture({ render: false });
    if (page === "api") populateApiForm();
    if (page === "io") refreshExports();
    renderCurrentPage();
    return true;
  }

  // ------------------------------------------- online metadata and updates

  function loadOnlineMetadata() {
    state.github.metadata = null;
    try {
      const raw = readTextIfExists(state.githubMetaPath);
      if (raw === null) return;
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
      if (parsed && typeof parsed === "object" && parsed.sources && typeof parsed.sources === "object") {
        state.github.metadata = parsed;
      }
    } catch (_) {
      state.github.metadata = null;
    }
  }

  function cacheManifest(manifest) {
    return {
      schema_version: 1,
      version: manifest.version,
      tag: manifest.tag,
      asset: manifest.asset.name,
      size: manifest.asset.size,
      sha256: manifest.asset.sha256,
      published_at: manifest.publishedAt || "",
      notes: manifest.notes || "",
    };
  }

  function persistUpdateCache(manifest, available, source, extra) {
    if (!state.updateCachePath || !manifest) return;
    try {
      atomicWriteJson(state.updateCachePath, Object.assign({
        schema_version: 1,
        checked_at: new Date().toISOString(),
        last_attempt_at: new Date().toISOString(),
        available: Boolean(available),
        latest_version: manifest.version,
        manifest: cacheManifest(manifest),
        source: source || "",
      }, extra || {}));
    } catch (_) {
      // A cache write failure must not hide a downloaded update or block editing.
    }
  }

  function loadUpdateCache() {
    state.github.available = null;
    state.github.latest = null;
    state.github.checked = false;
    if (!Net || !state.updateCachePath) return;
    try {
      const raw = readTextIfExists(state.updateCachePath);
      if (raw === null) return;
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
      if (!parsed || typeof parsed !== "object" || parsed.schema_version !== 1) return;
      if (!parsed.manifest) return;
      const manifest = Net.parseUpdateManifest(parsed.manifest);
      state.github.latest = manifest;
      state.github.checked = true;
      state.github.cacheSource = asText(parsed.source);
      if (parsed.available === true && parsed.installing !== true &&
          Net.isNewerVersion(manifest.version, VERSION)) {
        state.github.available = manifest;
      }
    } catch (_) {
      // Ignore an incomplete cache; the next check replaces it.
    }
  }

  function renderUpdateUi() {
    if (ui.updateCurrentVersion) ui.updateCurrentVersion.textContent = `当前版本 ${VERSION}`;
    const busy = state.github.checking || state.github.downloadingUpdate;
    if (ui.updateCheckBtn) {
      ui.updateCheckBtn.disabled = busy;
      ui.updateCheckBtn.textContent = state.github.checking ? "正在检查…" : "检查更新";
    }
    if (ui.updateInstallBtn) {
      const available = state.github.available;
      ui.updateInstallBtn.hidden = !available;
      ui.updateInstallBtn.disabled = busy || state.github.launched || !available;
      ui.updateInstallBtn.textContent = state.github.downloadingUpdate
        ? "正在下载并校验…"
        : available ? `下载并安装 v${available.version}` : "下载并安装更新";
      ui.updateInstallBtn.title = available
        ? `下载 ${available.asset.name}（${formatNumber(Math.round(available.asset.size / 1024))} KB），校验后等待 BAE 退出并安装`
        : "发现新版本后可下载并安装";
    }
  }

  function loadUpdateStatus() {
    try {
      const raw = readTextIfExists(state.updateStatusPath);
      if (raw === null) return;
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
      if (!parsed || typeof parsed !== "object") return;
      if (parsed.state === "done" && parsed.version === VERSION) {
        state.github.status = `已自动更新到 ${parsed.version}。`;
      } else if (parsed.state === "failed") {
        state.github.status = `上次自动更新未完成：${parsed.message || "未知错误"}`;
      } else if (parsed.state === "installing") {
        state.github.status = `更新 ${parsed.version || ""} 正在安装，等待 BAE 退出。`;
      }
    } catch (_) {
      // A missing or stale status file is not an error for normal editing.
    }
  }

  async function checkForUpdates(options) {
    const quiet = Boolean(options && options.quiet);
    if (!Net) {
      if (!quiet) showToast("网络组件未加载，无法检查更新。", true);
      return;
    }
    if (state.github.checking || state.github.downloadingUpdate) return;
    if (state.github.launched) {
      if (!quiet) showToast("更新安装器已启动，请保存并完全退出 BAE。");
      return;
    }
    state.github.checking = true;
    if (state.page === "about") renderUpdateUi();
    try {
      const result = await Net.checkForUpdate(VERSION);
      state.github.latest = result.manifest;
      state.github.checked = true;
      state.github.cacheSource = result.source;
      if (result.available) {
        state.github.available = result.manifest;
        state.github.status = `发现新版本 ${result.manifest.version}（当前 ${VERSION}）。`;
        persistUpdateCache(result.manifest, true, result.source);
        if (!quiet) {
          showToast(`发现新版本 ${result.manifest.version}，主面板已显示“更新”按钮，也可在这里下载安装。`);
        }
      } else {
        state.github.available = null;
        state.github.status = `已是最新版本（${result.manifest.version}）。`;
        persistUpdateCache(result.manifest, false, result.source);
        if (!quiet) showToast(`已是最新版本（${result.manifest.version}）。`);
      }
    } catch (error) {
      state.github.status = `检查更新失败：${error.message || error}`;
      if (!quiet) showToast(`检查更新失败：${error.message || error}`, true);
    } finally {
      state.github.checking = false;
      if (state.page === "about") renderUpdateUi();
    }
  }

  function consumeUpdateRequest() {
    if (!state.updateRequestPath) return;
    let raw;
    try {
      raw = readTextIfExists(state.updateRequestPath);
    } catch (_) {
      return;
    }
    if (raw === null) {
      state.updateRequestSignature = "";
      return;
    }
    let parsed = null;
    let stat = null;
    try {
      stat = fs.statSync(state.updateRequestPath);
      parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
    } catch (_) {
      try { fs.unlinkSync(state.updateRequestPath); } catch (_) {}
      return;
    }
    if (!parsed || typeof parsed !== "object") {
      try { fs.unlinkSync(state.updateRequestPath); } catch (_) {}
      return;
    }
    const signature = `${stat.mtimeMs}:${raw.length}`;
    if (state.updateRequestSignature === signature &&
        Date.now() - state.updateRequestAttemptAt < 8000) return;
    state.updateRequestSignature = signature;
    state.updateRequestAttemptAt = Date.now();
    if (!navigate("about")) return;
    try {
      fs.unlinkSync(state.updateRequestPath);
    } catch (_) {
      return;
    }
    state.updateRequestSignature = "";
    const section = document.getElementById("updateSection");
    if (section && typeof section.scrollIntoView === "function") {
      section.scrollIntoView({ block: "nearest" });
    }
    clearTimeout(state.searchTimer);
    const latest = asText(parsed.latest_version);
    if (latest && Net && Net.isNewerVersion(latest, VERSION)) {
      showToast(`发现新版本 ${latest}，可在“关于”页下载并安装。`);
    }
  }

  function powershellExecutable() {
    const root = process.env.SystemRoot || process.env.WINDIR || "C:\\Windows";
    const candidate = path.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    return fs.existsSync(candidate) ? candidate : "powershell.exe";
  }

  function sha256Text(text) {
    return crypto.createHash("sha256").update(text).digest("hex");
  }

  async function downloadAndInstallUpdate() {
    if (state.github.checking || state.github.downloadingUpdate) return;
    if (state.github.launched) {
      showToast("更新安装器已启动，请保存并完全退出 BAE。");
      return;
    }
    const release = state.github.available;
    if (!release || !release.asset) {
      showToast("没有可下载的新版本，请先检查更新。", true);
      return;
    }
    if (!window.confirm(
      `将下载 ${release.asset.name}（${formatNumber(Math.round(release.asset.size / 1024))} KB）并校验 SHA-256。\n\n` +
      "校验通过后会启动更新安装器：它会等待 BAE 完全退出，替换扩展文件，然后重新启动 BAE。\n" +
      "请先保存词典草稿和工程，并注意安装器启动后不要再次启动 BAE。\n\n是否继续？"
    )) return;
    state.github.downloadingUpdate = true;
    state.github.status = `正在下载并校验 ${release.version}…`;
    state.github.statusKind = "";
    if (state.page === "about") renderUpdateUi();
    try {
      if (!Net) throw new Error("网络组件未加载，无法下载更新");
      const downloaded = await Net.fetchReleaseAsset(release);
      const buffer = downloaded.buffer;
      if (buffer.length !== release.asset.size) {
        throw new Error(`更新包大小不符（期望 ${release.asset.size}，实际 ${buffer.length}）`);
      }
      const actual = crypto.createHash("sha256").update(buffer).digest("hex").toLowerCase();
      if (actual !== release.asset.sha256) throw new Error("更新包 SHA-256 校验失败，已拒绝安装");
      const updaterSource = path.join(__dirname, "update.ps1");
      if (!fs.existsSync(updaterSource)) throw new Error("扩展缺少 update.ps1 更新安装脚本");
      const stagingRoot = path.join(state.updateDir, `pending-${Date.now()}`);
      fs.mkdirSync(stagingRoot, { recursive: true });
      const zipPath = path.join(stagingRoot, release.asset.name);
      fs.writeFileSync(zipPath, buffer);
      const updaterTarget = path.join(stagingRoot, "update.ps1");
      fs.writeFileSync(updaterTarget, fs.readFileSync(updaterSource));
      const pending = {
        schema_version: 1,
        version: release.version,
        tag: release.tag,
        asset_name: release.asset.name,
        zip_path: zipPath,
        expected_sha256: actual,
        size: buffer.length,
        updater_path: updaterTarget,
        extension_dir: __dirname,
        data_dir: state.dataDir,
        update_dir: state.updateDir,
        bae_pid: process.pid,
        bae_exe: process.execPath,
        staged_at: new Date().toISOString(),
        updater_sha256: sha256Text(fs.readFileSync(updaterTarget)),
      };
      const pendingPath = path.join(stagingRoot, "pending.json");
      fs.writeFileSync(pendingPath, JSON.stringify(pending, null, 2) + "\n", "utf8");
      const child = childProcess.spawn(
        powershellExecutable(),
        [
          "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
          "-File", updaterTarget, "-PendingPath", pendingPath,
        ],
        { cwd: stagingRoot, detached: true, stdio: "ignore", windowsHide: true }
      );
      if (!child || typeof child.unref !== "function") {
        throw new Error("无法启动更新安装器");
      }
      child.on("error", (error) => {
        state.github.launched = false;
        state.github.status = `更新安装器启动失败：${error.message || error}`;
        state.github.statusKind = "error";
        persistUpdateCache(release, true, state.github.cacheSource || "", { installing: false });
        if (state.page === "about") renderUpdateUi();
      });
      child.unref();
      state.github.staged = pending;
      state.github.launched = true;
      state.github.available = null;
      state.github.status = `更新 ${release.version} 已下载并通过 SHA-256 校验。安装器已启动：请保存并完全退出 BAE，退出后会自动替换并重新启动。`;
      state.github.statusKind = "success";
      persistUpdateCache(release, false, downloaded.source, { installing: true });
      showToast(
        `更新 ${release.version} 已通过 ${downloaded.source} 下载并校验，请保存并完全退出 BAE 以自动安装。`
      );
    } catch (error) {
      state.github.status = `更新下载或校验失败：${error.message || error}`;
      state.github.statusKind = "error";
      showToast(state.github.status, true);
    } finally {
      state.github.downloadingUpdate = false;
      if (state.page === "about") renderUpdateUi();
    }
  }

  // ---------------------------------------------------- online dictionaries

  function onlineNameCategorySet() {
    const names = new Set(state.builtin.categories.keys());
    for (const entry of state.user.categories) names.add(entry.source);
    for (const plugin of state.pluginList) {
      if (plugin && plugin.category) names.add(plugin.category);
    }
    return names;
  }

  function buildOnlineDictionaryTargets(kind, entries) {
    const targets = [];
    if (kind === "parameters") {
      const userMap = new Map(state.user.parameters.map((entry) => [entry.source, entry]));
      for (const item of entries) {
        const builtin = state.builtin.parameters.get(item.source);
        const user = userMap.get(item.source);
        if (isTombstoned("parameters", { source: item.source }) && !user) continue;
        const previous = user && typeof user.zh === "string" ? user.zh : (builtin ? builtin.zh : "");
        targets.push({
          layer: "parameters",
          identity: { source: item.source },
          source: item.source,
          zh: item.zh,
          previous: typeof previous === "string" ? previous : "",
        });
      }
      return targets;
    }
    const classified = Core.classifyOnlineNames(entries, [...onlineNameCategorySet()]);
    const userEffects = new Map(state.user.effects.map((entry) => [entry.match_name, entry]));
    const userCategories = new Map(state.user.categories.map((entry) => [entry.source, entry]));
    for (const item of classified.categories) {
      const builtin = state.builtin.categories.get(item.source);
      const user = userCategories.get(item.source);
      if (isTombstoned("categories", { source: item.source }) && !user) continue;
      const previous = user && typeof user.zh === "string" ? user.zh : (builtin ? builtin.zh : "");
      targets.push({
        layer: "categories",
        identity: { source: item.source },
        source: item.source,
        zh: item.zh,
        previous: typeof previous === "string" ? previous : "",
      });
    }
    for (const item of classified.effects) {
      // Online ZyName keys are effect match_names; obsolete display-name
      // variants stay separate instead of overriding a canonical effect.
      const matchNames = [item.source];
      for (const matchName of matchNames) {
        const builtin = state.builtin.effects.get(matchName);
        const identity = {
          match_name: matchName,
          source: builtin ? builtin.source : item.source,
        };
        const user = userEffects.get(matchName);
        if (isTombstoned("effects", identity) && !user) continue;
        const previous = user && typeof user.zh === "string" ? user.zh : (builtin ? builtin.zh : "");
        targets.push({
          layer: "effects",
          identity,
          matchName,
          source: identity.source,
          zh: item.zh,
          previous: typeof previous === "string" ? previous : "",
        });
      }
    }
    return targets;
  }

  function applyOnlineDictionaryTargets(targets) {
    const maps = {
      effects: new Map(state.user.effects.map((entry) => [entry.match_name, entry])),
      categories: new Map(state.user.categories.map((entry) => [entry.source, entry])),
      parameters: new Map(state.user.parameters.map((entry) => [entry.source, entry])),
    };
    const arrays = {
      effects: state.user.effects,
      categories: state.user.categories,
      parameters: state.user.parameters,
    };
    for (const target of targets) {
      const array = arrays[target.layer];
      const map = maps[target.layer];
      const key = target.layer === "effects" ? target.matchName : target.source;
      if (!array || !map) continue;
      let entry = map.get(key);
      if (!entry) {
        entry = target.layer === "effects"
          ? { match_name: target.matchName, source: target.source }
          : { source: target.source };
        array.push(entry);
        map.set(key, entry);
      }
      const base = layerBase(target.layer, target.identity);
      if (target.zh === asText(base.zh)) delete entry.zh;
      else entry.zh = target.zh;
    }
    state.user.effects = state.user.effects.filter((entry) => entry.zh || entry.en);
    state.user.categories = state.user.categories.filter((entry) => entry.zh || entry.en);
    state.user.parameters = state.user.parameters.filter((entry) => entry.zh || entry.en);
    state.user = normalizeUserDoc(state.user);
    if (targets.length) markUserChanged();
  }

  async function downloadOnlineDictionary(kind) {
    const source = ONLINE_DICTIONARIES[kind];
    if (!source) return;
    if (state.github.downloadingDictionary) {
      showToast("在线字典正在下载，请稍候。", true);
      return;
    }
    if (state.saving || state.batch.active) {
      showToast("正在保存或批量翻译，请完成后再下载在线字典。", true);
      return;
    }
    if (state.view[kind] === "text") {
      showToast("请先切回表格编辑模式，再下载在线字典。", true);
      return;
    }
    state.github.downloadingDictionary = kind;
    state.github.dictionaryStatus[kind] = `正在下载在线${source.label}字典…`;
    state.github.dictionaryStatusKind[kind] = "";
    if (state.page === kind) renderDictPage();
    try {
      if (!Net) throw new Error("网络组件未加载，无法下载在线字典");
      const downloaded = await Net.fetchDictionaryFile(kind);
      const digest = downloaded.sha256;
      const text = downloaded.text;
      const parsed = Core.parseOnlineDictionaryMap(text);
      if (!parsed.entries.length) {
        throw new Error("在线字典中没有可用的“原文:译文”词条");
      }
      const targets = buildOnlineDictionaryTargets(kind, parsed.entries);
      const counts = { added: 0, changed: 0, unchanged: 0 };
      for (const target of targets) {
        if (target.zh === target.previous) counts.unchanged += 1;
        else if (target.previous) counts.changed += 1;
        else counts.added += 1;
      }
      const changes = targets.filter((target) => target.zh !== target.previous);
      const dirtyBefore = userDirty();
      if (changes.length && (counts.changed > 0 || dirtyBefore)) {
        const lines = [
          `在线${source.label}字典 ${source.file} 已下载并校验：可用 ${formatNumber(parsed.entries.length)} 条。`,
          `将新增 ${formatNumber(counts.added)} 条、更新 ${formatNumber(counts.changed)} 条已有译文。`,
        ];
        if (dirtyBefore) lines.push("当前未保存的词典草稿也会一并保存。");
        lines.push("是否继续并入并刷新 BAE？");
        if (!window.confirm(lines.join("\n"))) {
          state.github.dictionaryStatus[kind] = "在线字典已下载并校验，但尚未并入；可稍后重试。";
          state.github.dictionaryStatusKind[kind] = "warning";
          return;
        }
      }
      let applied = false;
      let saveError = "";
      if (changes.length) {
        applyOnlineDictionaryTargets(changes);
        rebuildModel();
        updateDirtyUi();
        updateNavCounts();
        const result = await saveAll({ quiet: true });
        if (!result.saved) {
          saveError = result.error || (result.cancelled ? "保存已取消" : "保存失败");
          throw new Error(saveError);
        }
        applied = Boolean(result.applied);
        if (!applied) saveError = result.error || "刷新 BAE 失败";
      }
      const metadata = state.github.metadata && typeof state.github.metadata === "object"
        ? state.github.metadata
        : { schema_version: 1, sources: {} };
      metadata.schema_version = 1;
      if (!metadata.sources || typeof metadata.sources !== "object") metadata.sources = {};
      metadata.sources[kind] = {
        file: source.file,
        url: source.url,
        source: downloaded.source,
        source_url: downloaded.sourceUrl,
        sha256: digest,
        downloaded_at: new Date().toISOString(),
        total: parsed.stats.total,
        usable: parsed.stats.usable,
        skipped_empty: parsed.stats.empty,
        skipped_same: parsed.stats.same,
        skipped_invalid: parsed.stats.invalid,
        targets: targets.length,
        added: counts.added,
        updated: counts.changed,
        unchanged: counts.unchanged,
      };
      state.github.metadata = metadata;
      try {
        atomicWriteJson(state.githubMetaPath, metadata);
      } catch (_) {
        // Metadata is informational; the user dictionary already holds the result.
      }
      if (!changes.length) {
        state.github.dictionaryStatus[kind] =
          `在线${source.label}字典已下载并解析 ${formatNumber(parsed.stats.usable)} 条，与当前词库一致。`;
        state.github.dictionaryStatusKind[kind] = "success";
        showToast(`在线${source.label}字典已是最新，共 ${formatNumber(parsed.stats.usable)} 条可用词条。`);
      } else {
        state.github.dictionaryStatus[kind] =
          `在线${source.label}字典已并入：新增 ${formatNumber(counts.added)}、更新 ${formatNumber(counts.changed)}、未变化 ${formatNumber(counts.unchanged)}。` +
          (applied ? "已保存并刷新 BAE。" : "已写入草稿，但刷新 BAE 失败，请稍后重试保存。");
        state.github.dictionaryStatusKind[kind] = applied ? "success" : "warning";
        showToast(applied ? `在线${source.label}字典更新完成。` : `词典已保存，但刷新 BAE 失败：${saveError}`, !applied);
      }
    } catch (error) {
      state.github.dictionaryStatus[kind] = `在线${source.label}字典下载失败：${error.message || error}`;
      state.github.dictionaryStatusKind[kind] = "error";
      showToast(state.github.dictionaryStatus[kind], true);
    } finally {
      state.github.downloadingDictionary = "";
      if (state.page === kind) renderDictPage();
    }
  }

  // --------------------------------------------------------- translation API

  const helperPath = path.join(__dirname, "bin", "bae-localizer-bridge.exe");
  const hookPath = path.join(__dirname, "bin", "bae_label_hook.dll");
  const APPLY_ERRORS = {
    hook_version_mismatch: "旧版汉化组件仍在运行，请完全退出并重启 BAE 后再试。",
    hook_unavailable: "当前 BAE 未识别到可用的标签入口；词典已保存但暂未刷新显示。",
    target_not_found: "找不到当前 BAE 进程；请重新打开编辑器或重启 BAE。",
    target_unreadable: "无法读取当前 BAE 进程信息；请重启 BAE 后再试。",
    mapping_conflict: "汉化状态通道被占用；请完全退出并重启 BAE。",
    injection_timeout: "连接 BAE 窗口超时；请重启 BAE 后再试。",
    restart_required: "旧版汉化组件仍在运行，请完全退出并重启 BAE。",
  };

  function defaultProviderValues() {
    return { endpoint: "", model: "", api_key: "", system: "" };
  }

  function defaultApi() {
    const api = { provider: "none", values: {} };
    for (const provider of PROVIDERS) api.values[provider.id] = defaultProviderValues();
    api.values.mock.system = MOCK_SYSTEM;
    api.values.openai.endpoint = DEFAULT_OPENAI_ENDPOINT;
    api.values.openai.model = DEFAULT_OPENAI_MODEL;
    api.values.openai.system = OPENAI_SYSTEM;
    api.values.deepl.endpoint = DEFAULT_DEEPL_ENDPOINT;
    api.values.edge.endpoint = DEFAULT_EDGE_ENDPOINT;
    api.values.google.endpoint = DEFAULT_GOOGLE_ENDPOINT;
    api.values.yandex.endpoint = DEFAULT_YANDEX_ENDPOINT;
    return api;
  }

  function providerDefaultEndpoint(id) {
    const endpoints = {
      openai: DEFAULT_OPENAI_ENDPOINT,
      deepl: DEFAULT_DEEPL_ENDPOINT,
      edge: DEFAULT_EDGE_ENDPOINT,
      google: DEFAULT_GOOGLE_ENDPOINT,
      yandex: DEFAULT_YANDEX_ENDPOINT,
    };
    return endpoints[id] || "";
  }

  function apiComposite() {
    if (!state.api) return null;
    return { provider: state.api.provider, values: state.api.values };
  }

  function apiFormDirty() {
    return Boolean(state.api) && JSON.stringify(apiComposite()) !== state.apiSavedJson;
  }

  function apiValuesNow() {
    if (!state.api) state.api = defaultApi();
    return state.api.values[state.api.provider] || state.api.values.none;
  }

  function loadApi() {
    const api = defaultApi();
    try {
      const raw = readTextIfExists(state.apiPath);
      if (raw !== null) {
        let parsed;
        try {
          parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
        } catch (error) {
          state.notes.push(`api.json 无法解析（${error.message}），已使用默认 API 配置`);
          parsed = null;
        }
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          if (PROVIDERS.some((provider) => provider.id === parsed.provider)) {
            api.provider = parsed.provider;
          } else if (parsed.provider !== undefined) {
            state.notes.push(`api.json 中的服务类型 ${parsed.provider} 不受支持，已改为“未启用”`);
          }
          if (parsed.values && typeof parsed.values === "object" && !Array.isArray(parsed.values)) {
            for (const provider of PROVIDERS) {
              const saved = parsed.values[provider.id];
              if (!saved || typeof saved !== "object" || Array.isArray(saved)) continue;
              for (const field of ["endpoint", "model", "api_key", "system"]) {
                if (typeof saved[field] === "string") api.values[provider.id][field] = saved[field];
              }
            }
          } else if (typeof parsed.endpoint === "string" || typeof parsed.api_key === "string") {
            // Accept the early flat configuration layout.
            for (const field of ["endpoint", "model", "api_key", "system"]) {
              if (typeof parsed[field] === "string") api.values[api.provider][field] = parsed[field];
            }
          }
        } else if (parsed) {
          state.notes.push("api.json 根节点不是对象，已使用默认 API 配置");
        }
      }
    } catch (error) {
      state.notes.push(`读取 api.json 失败：${error.message}`);
    }
    state.api = api;
    state.apiSavedJson = JSON.stringify(apiComposite());
  }

  function rememberApiForm() {
    if (!state.api) return;
    const values = state.api.values[state.api.provider] || state.api.values.none;
    values.endpoint = ui.apiEndpoint.value.trim();
    values.model = ui.apiModel.value.trim();
    values.api_key = ui.apiKey.value.trim();
    values.system = ui.apiSystem.value.trim();
  }

  function populateApiForm() {
    if (!state.api) {
      loadApi();
      state.apiSavedJson = JSON.stringify(apiComposite());
    }
    const provider = state.api.provider;
    const values = apiValuesNow();
    ui.apiEndpoint.value = values.endpoint;
    ui.apiModel.value = values.model;
    ui.apiKey.value = values.api_key;
    ui.apiSystem.value = values.system;
    const freeProvider = Boolean(FREE_TRANSLATION_POLICY[provider]);
    const usesEndpoint = freeProvider || provider === "openai" || provider === "deepl";
    const usesKey = provider === "openai" || provider === "deepl";
    ui.apiEndpoint.disabled = !usesEndpoint;
    ui.apiModel.disabled = provider !== "openai";
    ui.apiKey.disabled = !usesKey;
    ui.apiSystem.disabled = provider !== "openai";
    ui.apiEndpoint.placeholder = providerDefaultEndpoint(provider) || "当前服务不使用接口地址";
    ui.apiEndpoint.title = freeProvider ? "公共免费接口；可改成保持相同请求格式的兼容代理" : "";
    ui.apiModel.placeholder = provider === "openai" ? DEFAULT_OPENAI_MODEL : "当前服务不使用模型";
    ui.apiKey.placeholder = provider === "openai"
      ? "可留空；仅保存在本机 api.json"
      : provider === "deepl"
        ? "必填；仅保存在本机 api.json"
        : freeProvider ? "免费免登录，无需 API Key" : "当前服务不使用 Key";
    ui.apiSystem.placeholder = provider === "openai" ? "留空使用内置的界面翻译提示词" : "当前服务不使用提示词";
    renderApiPage();
  }

  function renderProviderGrid() {
    const active = state.api.provider;
    const fragment = document.createDocumentFragment();
    for (const provider of PROVIDERS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "provider-card" + (provider.id === active ? " active" : "");
      button.setAttribute("aria-pressed", String(provider.id === active));
      button.appendChild(makeElement("span", "provider-title", provider.name));
      button.appendChild(makeElement("span", "provider-desc", provider.desc));
      if (provider.id === active) button.appendChild(makeElement("span", "provider-tag", "当前选择"));
      button.addEventListener("click", () => chooseProvider(provider.id));
      fragment.appendChild(button);
    }
    ui.providerGrid.replaceChildren(fragment);
  }

  function renderApiPage() {
    if (!state.api) return;
    renderProviderGrid();
    const provider = state.api.provider;
    const values = apiValuesNow();
    ui.apiCurrentPill.textContent = providerName(provider) + (apiFormDirty() ? " · 未保存" : "");
    ui.apiCurrentPill.className = "pill" + (provider === "none" ? "" : " custom");
    let summary;
    if (provider === "none") {
      summary = "当前未启用翻译服务。";
    } else if (provider === "mock") {
      summary = "当前使用本地测试 Mock：不访问网络，固定返回“测试译文：原文”。";
    } else if (FREE_TRANSLATION_POLICY[provider]) {
      const limiter = translationControl.limiters[provider];
      const policy = FREE_TRANSLATION_POLICY[provider];
      summary =
        `当前使用${providerName(provider)}：${values.endpoint || providerDefaultEndpoint(provider)}。` +
        `免费接口优先按批串行请求（每次请求最小间隔 ${limiter.intervalMs / 1000} 秒，最高 ${policy.maxMs / 1000} 秒），` +
        "遇到限流或 5xx 会自动退避重试；批量响应格式不符时回退逐条请求。";
    } else if (provider === "openai") {
      summary = `当前使用 OpenAI 兼容接口：${values.endpoint || "（未填写地址）"}，模型 ${values.model || "（未填写）"}。`;
    } else {
      summary = `当前使用 DeepL：${values.endpoint || "（未填写地址）"}。`;
    }
    ui.apiConfigSummary.textContent =
      `${summary} 配置文件：${state.apiPath}。API Key（如有）只保存在本机 api.json，不会随词典导出。`;
  }

  function chooseProvider(id) {
    if (!state.api || state.api.provider === id) return;
    rememberApiForm();
    state.api.provider = id;
    populateApiForm();
    updateDirtyUi();
    updateNavCounts();
  }

  function saveApiConfig() {
    if (!state.api) return;
    rememberApiForm();
    try {
      fs.mkdirSync(state.dataDir, { recursive: true });
      atomicWriteJson(state.apiPath, {
        schema_version: 1,
        provider: state.api.provider,
        values: state.api.values,
      });
    } catch (error) {
      showToast(`保存 API 配置失败：${error.message}`, true);
      return;
    }
    state.apiSavedJson = JSON.stringify(apiComposite());
    renderApiPage();
    updateDirtyUi();
    updateNavCounts();
    showToast("API 配置已保存。");
  }

  function requestText(method, urlString, body, headers, timeoutMs) {
    return new Promise((resolve, reject) => {
      let url;
      try {
        url = new URL(urlString);
      } catch (_) {
        reject(new Error("接口地址无效"));
        return;
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        reject(new Error("接口地址必须以 http:// 或 https:// 开头"));
        return;
      }
      const payload = body === null || body === undefined ? null : Buffer.from(String(body), "utf8");
      const library = url.protocol === "https:" ? https : http;
      const requestHeaders = Object.assign({}, headers || {});
      if (payload) requestHeaders["Content-Length"] = payload.length;
      const request = library.request({
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || undefined,
        path: url.pathname + url.search,
        method,
        headers: requestHeaders,
      }, (response) => {
        const chunks = [];
        let size = 0;
        response.on("data", (chunk) => {
          size += chunk.length;
          if (size > 2 * 1024 * 1024) {
            request.destroy(new Error("接口返回内容过大"));
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => {
          resolve({
            status: response.statusCode || 0,
            text: Buffer.concat(chunks).toString("utf8"),
            headers: response.headers || {},
          });
        });
        response.on("error", (error) => reject(new Error(`读取接口响应失败：${error.message}`)));
      });
      request.setTimeout(timeoutMs || 30000, () => {
        request.destroy(new Error("请求超时"));
      });
      request.on("error", (error) => reject(new Error(error.message || "请求失败")));
      if (payload) request.write(payload);
      request.end();
    });
  }

  function postText(urlString, body, headers, timeoutMs) {
    return requestText("POST", urlString, body, headers, timeoutMs);
  }

  function getText(urlString, headers, timeoutMs) {
    return requestText("GET", urlString, null, headers, timeoutMs);
  }

  function responseErrorDetail(data, text, status) {
    if (data && data.error) {
      if (typeof data.error === "string") return data.error;
      if (typeof data.error.message === "string") return data.error.message;
    }
    if (data && typeof data.message === "string") return data.message;
    const plain = String(text || "").replace(/\s+/g, " ").trim();
    return plain ? plain.slice(0, 240) : `HTTP ${status}`;
  }

  function cleanModelOutput(text) {
    let cleaned = String(text || "").trim();
    cleaned = cleaned.replace(/^```[a-zA-Z0-9_-]*\s*/, "").replace(/\s*```$/, "").trim();
    if ((cleaned.startsWith('"') && cleaned.endsWith('"')) ||
        (cleaned.startsWith("“") && cleaned.endsWith("”"))) {
      cleaned = cleaned.slice(1, -1).trim();
    }
    return cleaned;
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
  }

  function isTransientStatus(status) {
    return status === 408 || status === 425 || status === 429 || (status >= 500 && status <= 599);
  }

  function retryAfterWaitMs(headers, maxMs) {
    if (!headers) return 0;
    const limit = Number.isFinite(maxMs) ? maxMs : 30000;
    const raw = headers["retry-after"] || headers["Retry-After"];
    if (raw === undefined) return 0;
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(limit, seconds * 1000);
    const at = Date.parse(String(raw));
    if (Number.isFinite(at)) return Math.min(limit, Math.max(0, at - Date.now()));
    return 0;
  }

  function parseJsonResponse(response, label) {
    let data = null;
    try {
      data = JSON.parse(response.text);
    } catch (_) {
      data = null;
    }
    if (response.status < 200 || response.status >= 300) {
      const error = new Error(`HTTP ${response.status}：${responseErrorDetail(data, response.text, response.status)}`);
      error.status = response.status;
      throw error;
    }
    if (data === null) {
      const error = new Error(`${label}返回的不是 JSON（HTTP ${response.status}）`);
      error.status = response.status;
      error.nonJson = true;
      throw error;
    }
    return data;
  }

  function appendQuery(url, query) {
    return `${url}${url.includes("?") ? "&" : "?"}${query}`;
  }

  function enqueueTranslation(provider, task) {
    const previous = translationControl.queues[provider] || Promise.resolve();
    const result = previous.then(task, task);
    translationControl.queues[provider] = result.then(() => undefined, () => undefined);
    return result;
  }

  async function paidRequestWithRetry(label, send) {
    const attempts = 3;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      let response = null;
      let failure = null;
      try {
        response = await send();
      } catch (error) {
        failure = error;
      }
      if (response && response.status >= 200 && response.status < 300) return response;
      const retryable = Boolean(failure || (response && isTransientStatus(response.status)));
      if (!retryable) return response;
      if (attempt + 1 >= attempts) {
        if (failure) throw failure;
        return response;
      }
      const waitMs = retryAfterWaitMs(response && response.headers) || (attempt === 0 ? 1500 : 4000);
      showToast(`${label}接口暂时不可用，${Math.ceil(waitMs / 1000)} 秒后自动重试（${attempt + 2}/${attempts}）…`);
      await sleep(waitMs);
    }
    throw new Error(`${label}请求失败`);
  }

  async function freeRequestWithRetry(provider, send) {
    const policy = FREE_TRANSLATION_POLICY[provider];
    const limiter = translationControl.limiters[provider];
    const attempts = 3;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const wait = limiter.nextAt - Date.now();
      if (wait > 0) await sleep(wait);
      limiter.nextAt = Date.now() + limiter.intervalMs;
      let response = null;
      let failure = null;
      try {
        response = await send();
      } catch (error) {
        failure = error;
      }
      if (response && response.status >= 200 && response.status < 300) return response;
      const retryable = Boolean(failure || (response && isTransientStatus(response.status)));
      if (!retryable) return response;
      limiter.intervalMs = Math.min(policy.maxMs, limiter.intervalMs + policy.stepMs);
      if (attempt + 1 >= attempts) {
        if (failure) {
          failure.retryExhausted = true;
          const error = new Error(`${policy.name}请求失败：${failure.message}（已自动尝试 ${attempts} 次）`);
          error.retryExhausted = true;
          if (failure.rateLimited) error.rateLimited = true;
          throw error;
        }
        const error = new Error(
          `${policy.name}接口被限流或暂时不可用（HTTP ${response.status}），已自动尝试 ${attempts} 次；` +
          "请稍后再试或换用其他接口。"
        );
        error.status = response.status;
        error.retryExhausted = true;
        error.rateLimited = response.status === 429 || response.status === 403;
        throw error;
      }
      const waitMs = retryAfterWaitMs(response && response.headers, 120000) ||
        policy.backoffMs[attempt] || policy.backoffMs[policy.backoffMs.length - 1];
      showToast(`${policy.name}暂时不可用，${Math.ceil(waitMs / 1000)} 秒后自动重试（${attempt + 2}/${attempts}）…`);
      await sleep(waitMs);
    }
    throw new Error(`${policy.name}请求未成功`);
  }

  async function translateViaOpenAI(text, values) {
    const endpoint = values.endpoint || DEFAULT_OPENAI_ENDPOINT;
    const model = values.model || DEFAULT_OPENAI_MODEL;
    const headers = { "Content-Type": "application/json", Accept: "application/json" };
    if (values.api_key) headers.Authorization = `Bearer ${values.api_key}`;
    const body = JSON.stringify({
      model,
      temperature: 0,
      stream: false,
      messages: [
        { role: "system", content: values.system || OPENAI_SYSTEM },
        {
          role: "user",
          content: `将下面的界面术语翻译为简体中文，只输出译文，不要解释，不要引号：\n${text}`,
        },
      ],
    });
    const response = await paidRequestWithRetry(
      "OpenAI",
      () => postText(endpoint, body, headers, 30000)
    );
    let data = null;
    try {
      data = JSON.parse(response.text);
    } catch (_) {
      if (response.status < 200 || response.status >= 300) {
        throw new Error(`HTTP ${response.status}：${responseErrorDetail(null, response.text, response.status)}`);
      }
      throw new Error(`接口返回的不是 JSON（HTTP ${response.status}）`);
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status}：${responseErrorDetail(data, response.text, response.status)}`);
    }
    const content = data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content
      : "";
    const cleaned = cleanModelOutput(typeof content === "string" ? content : "");
    if (!cleaned) throw new Error("接口没有返回可用的译文");
    return cleaned;
  }

  async function translateViaDeepL(text, values) {
    const endpoint = values.endpoint || DEFAULT_DEEPL_ENDPOINT;
    if (!values.api_key) throw new Error("请在“配置API”页填写 DeepL API Key");
    const body = `text=${encodeURIComponent(text)}&target_lang=ZH-HANS`;
    const headers = {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      Authorization: `DeepL-Auth-Key ${values.api_key}`,
    };
    const response = await paidRequestWithRetry(
      "DeepL",
      () => postText(endpoint, body, headers, 30000)
    );
    let data = null;
    try {
      data = JSON.parse(response.text);
    } catch (_) {
      if (response.status < 200 || response.status >= 300) {
        throw new Error(`HTTP ${response.status}：${responseErrorDetail(null, response.text, response.status)}`);
      }
      throw new Error(`DeepL 返回的不是 JSON（HTTP ${response.status}）`);
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status}：${responseErrorDetail(data, response.text, response.status)}`);
    }
    const translation = data && Array.isArray(data.translations) && data.translations[0]
      ? data.translations[0].text
      : "";
    const cleaned = cleanModelOutput(translation);
    if (!cleaned) throw new Error("DeepL 没有返回可用的译文");
    return cleaned;
  }

  async function translateViaEdge(text, values) {
    const endpoint = values.endpoint || DEFAULT_EDGE_ENDPOINT;
    const url = appendQuery(endpoint, "isEnterpriseClient=false&to=zh-Hans");
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": BROWSER_USER_AGENT,
    };
    const response = await freeRequestWithRetry("edge", () =>
      postText(url, JSON.stringify([text]), headers, 30000)
    );
    const data = parseJsonResponse(response, "Edge 翻译");
    const first = Array.isArray(data) ? data[0] : null;
    const translation = first && Array.isArray(first.translations) && first.translations[0]
      ? first.translations[0].text
      : "";
    const cleaned = cleanModelOutput(translation);
    if (!cleaned) throw new Error("Edge 翻译响应格式无效或没有返回译文");
    return cleaned;
  }

  async function translateViaGoogle(text, values) {
    const endpoint = values.endpoint || DEFAULT_GOOGLE_ENDPOINT;
    const headers = { Accept: "application/json", "User-Agent": BROWSER_USER_AGENT };
    const batchEndpoint = googleBatchEndpoint(values);
    if (batchEndpoint) {
      const url = appendQuery(
        batchEndpoint,
        `client=dict-chrome-ex&sl=auto&tl=zh-CN&q=${encodeURIComponent(text)}`
      );
      const response = await freeRequestWithRetry("google", () => getText(url, headers, 20000));
      const data = parseJsonResponse(response, "Google 翻译");
      const translated = Core.parseProviderBatchResponse("google", data, 1);
      if (!translated) throw new Error("Google 翻译响应格式无效");
      const cleaned = cleanBatchTranslations(translated, "Google 翻译")[0];
      return cleaned;
    }
    const url = appendQuery(
      endpoint,
      `client=gtx&dt=t&sl=auto&tl=zh-CN&q=${encodeURIComponent(text)}`
    );
    const response = await freeRequestWithRetry("google", () => getText(url, headers, 20000));
    const data = parseJsonResponse(response, "Google 翻译");
    if (!Array.isArray(data) || !Array.isArray(data[0])) {
      throw new Error("Google 翻译响应格式无效");
    }
    let translation = "";
    for (const part of data[0]) {
      if (Array.isArray(part) && typeof part[0] === "string") translation += part[0];
    }
    const cleaned = cleanModelOutput(translation);
    if (!cleaned) throw new Error("Google 翻译没有返回可用的译文");
    return cleaned;
  }

  async function translateViaYandex(text, values) {
    const endpoint = values.endpoint || DEFAULT_YANDEX_ENDPOINT;
    const body =
      `srv=android&ucid=${crypto.randomBytes(16).toString("hex")}` +
      `&lang=zh&text=${encodeURIComponent(text)}`;
    const headers = {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    "User-Agent": `BAEPluginLocalizer/${VERSION}`,
    };
    const response = await freeRequestWithRetry("yandex", () =>
      postText(endpoint, body, headers, 30000)
    );
    const data = parseJsonResponse(response, "Yandex 翻译");
    if (!data || typeof data !== "object" || Number(data.code) !== 200) {
      throw new Error(`Yandex 翻译返回错误${data && data.message ? `：${data.message}` : ""}`);
    }
    const translation = Array.isArray(data.text)
      ? data.text.filter((part) => typeof part === "string").join("")
      : "";
    const cleaned = cleanModelOutput(translation);
    if (!cleaned) throw new Error("Yandex 翻译没有返回可用的译文");
    return cleaned;
  }

  function googleBatchEndpoint(values) {
    const endpoint = (values && values.endpoint) || DEFAULT_GOOGLE_ENDPOINT;
    try {
      const url = new URL(endpoint);
      if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
      if (url.hostname !== "translate.googleapis.com" && url.hostname !== "translate.google.com") {
        return null;
      }
      if (url.pathname !== "/translate_a/single") return null;
      url.pathname = "/translate_a/t";
      url.search = "";
      url.hash = "";
      return url.href;
    } catch (_) {
      return null;
    }
  }

  function batchFormatError(label) {
    const error = new Error(`${label}批量响应格式无效`);
    error.batchFormat = true;
    return error;
  }

  function cleanBatchTranslations(list, label) {
    const cleaned = list.map((item) => cleanModelOutput(item));
    if (cleaned.some((item) => !item)) throw batchFormatError(label);
    return cleaned;
  }

  async function translateViaEdgeBatch(texts, values) {
    const endpoint = values.endpoint || DEFAULT_EDGE_ENDPOINT;
    const url = appendQuery(endpoint, "isEnterpriseClient=false&to=zh-Hans");
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": BROWSER_USER_AGENT,
    };
    const response = await freeRequestWithRetry("edge", () =>
      postText(url, JSON.stringify(texts), headers, 30000)
    );
    const data = parseJsonResponse(response, "Edge 翻译");
    const translated = Core.parseProviderBatchResponse("edge", data, texts.length);
    if (!translated) throw batchFormatError("Edge 翻译");
    return cleanBatchTranslations(translated, "Edge 翻译");
  }

  async function translateViaGoogleBatch(texts, values) {
    const endpoint = googleBatchEndpoint(values);
    if (!endpoint) throw batchFormatError("Google 翻译");
    let query = "client=dict-chrome-ex&sl=auto&tl=zh-CN";
    for (const text of texts) query += `&q=${encodeURIComponent(text)}`;
    const headers = { Accept: "application/json", "User-Agent": BROWSER_USER_AGENT };
    const response = await freeRequestWithRetry("google", () =>
      getText(`${endpoint}?${query}`, headers, 30000)
    );
    const data = parseJsonResponse(response, "Google 翻译");
    const translated = Core.parseProviderBatchResponse("google", data, texts.length);
    if (!translated) throw batchFormatError("Google 翻译");
    return cleanBatchTranslations(translated, "Google 翻译");
  }

  async function translateViaYandexBatch(texts, values) {
    const endpoint = values.endpoint || DEFAULT_YANDEX_ENDPOINT;
    const body =
      `srv=android&ucid=${crypto.randomBytes(16).toString("hex")}&lang=en-zh` +
      texts.map((text) => `&text=${encodeURIComponent(text)}`).join("");
    const headers = {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "User-Agent": `BAEPluginLocalizer/${VERSION}`,
    };
    const response = await freeRequestWithRetry("yandex", () =>
      postText(endpoint, body, headers, 30000)
    );
    const data = parseJsonResponse(response, "Yandex 翻译");
    const translated = Core.parseProviderBatchResponse("yandex", data, texts.length);
    if (!translated) {
      if (Number(data && data.code) !== 200) {
        const error = new Error(`Yandex 翻译返回错误${data && data.message ? `：${data.message}` : ""}`);
        error.status = Number(data && data.code) || 0;
        throw error;
      }
      throw batchFormatError("Yandex 翻译");
    }
    return cleanBatchTranslations(translated, "Yandex 翻译");
  }

  async function translateViaDeepLBatch(texts, values) {
    const endpoint = values.endpoint || DEFAULT_DEEPL_ENDPOINT;
    if (!values.api_key) throw new Error("请在“配置API”页填写 DeepL API Key");
    const body =
      texts.map((text) => `text=${encodeURIComponent(text)}`).join("&") +
      "&target_lang=ZH-HANS";
    const headers = {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      Authorization: `DeepL-Auth-Key ${values.api_key}`,
    };
    const response = await paidRequestWithRetry(
      "DeepL",
      () => postText(endpoint, body, headers, 30000)
    );
    let data = null;
    try {
      data = JSON.parse(response.text);
    } catch (_) {
      if (response.status < 200 || response.status >= 300) {
        const error = new Error(`HTTP ${response.status}：${responseErrorDetail(null, response.text, response.status)}`);
        error.status = response.status;
        throw error;
      }
      throw new Error(`DeepL 返回的不是 JSON（HTTP ${response.status}）`);
    }
    if (response.status < 200 || response.status >= 300) {
      const error = new Error(`HTTP ${response.status}：${responseErrorDetail(data, response.text, response.status)}`);
      error.status = response.status;
      throw error;
    }
    const translated = Core.parseProviderBatchResponse("deepl", data, texts.length);
    if (!translated) throw batchFormatError("DeepL");
    return cleanBatchTranslations(translated, "DeepL");
  }

  async function translateProviderBatch(provider, texts, values) {
    if (provider === "edge") return translateViaEdgeBatch(texts, values);
    if (provider === "google") return translateViaGoogleBatch(texts, values);
    if (provider === "yandex") return translateViaYandexBatch(texts, values);
    if (provider === "deepl") return translateViaDeepLBatch(texts, values);
    throw new Error(`翻译服务 ${provider} 不支持批量请求`);
  }

  async function translateProviderSingle(provider, text, values) {
    if (provider === "edge") return translateViaEdge(text, values);
    if (provider === "google") return translateViaGoogle(text, values);
    if (provider === "yandex") return translateViaYandex(text, values);
    if (provider === "openai") return translateViaOpenAI(text, values);
    if (provider === "deepl") return translateViaDeepL(text, values);
    throw new Error(`未知的翻译服务：${provider}`);
  }

  function translationErrorInfo(error) {
    const message = error && error.message ? error.message : String(error || "翻译失败");
    const status = Number(error && error.status) || 0;
    const rateLimited = Boolean(error && error.rateLimited) ||
      status === 403 || status === 429 ||
      /HTTP (403|429)|限流|自动生成的查询|automatically generated|Sorry\.\.\./i.test(message);
    const stop = rateLimited || Boolean(error && (error.retryExhausted || error.nonJson)) || status >= 500;
    return { message, rateLimited, stop };
  }

  function allowsBatchFallback(error) {
    if (!error) return false;
    if (error.batchFormat) return true;
    if (error.rateLimited || error.retryExhausted || error.nonJson) return false;
    return [400, 404, 405, 413, 415, 422].includes(Number(error.status) || 0);
  }

  async function translateBatchFallback(provider, texts, values) {
    const outcomes = [];
    let stopped = null;
    for (const text of texts) {
      if (stopped) {
        outcomes.push({
          ok: false, error: stopped.message, rateLimited: stopped.rateLimited, stop: stopped.stop,
        });
        continue;
      }
      try {
        const translated = await translateProviderSingle(provider, text, values);
        outcomes.push({ ok: true, text: translated });
      } catch (error) {
        const info = translationErrorInfo(error);
        outcomes.push({ ok: false, ...info });
        if (info.stop) stopped = info;
      }
    }
    return outcomes;
  }

  /**
   * Translate a selected set using native provider batches where supported,
   * then report each original index exactly once. Provider queues, adaptive
   * rate limits and the caller's draft-conflict checks remain in force.
   */
  async function translateInBatches(sources, options) {
    const opts = options || {};
    if (!state.api) throw new Error("翻译服务尚未配置");
    const provider = state.api.provider;
    if (provider === "none") {
      throw new Error("请先在“配置API”页选择并保存翻译服务（可使用本地测试 Mock）");
    }
    const values = JSON.parse(JSON.stringify(apiValuesNow()));
    const googleBatch = provider === "google" && Boolean(googleBatchEndpoint(values));
    const groups = Core.translationBatchPlan(provider, sources, { googleBatch });
    const batchProviders = new Set(["edge", "google", "yandex", "deepl"]);
    const results = new Array(sources.length);
    let halted = null;
    let cancelled = false;
    const emit = async (index, outcome) => {
      results[index] = outcome;
      if (opts.onResult) await opts.onResult(index, outcome);
    };
    for (const group of groups) {
      if (!halted && !cancelled && typeof opts.shouldCancel === "function" && opts.shouldCancel()) {
        cancelled = true;
      }
      if (halted || cancelled) {
        for (const index of group) {
          await emit(index, halted
            ? { ok: false, error: halted.message, rateLimited: halted.rateLimited, stop: true }
            : { ok: false, error: "批量翻译已停止", cancelled: true, stop: false });
        }
        continue;
      }
      if (provider === "mock") {
        for (const index of group) {
          await emit(index, { ok: true, text: `测试译文：${String(sources[index] || "").trim()}` });
        }
        continue;
      }
      if (!batchProviders.has(provider) || group.length === 1 ||
          (provider === "google" && !googleBatch)) {
        for (const index of group) {
          if (halted) {
            await emit(index, { ok: false, error: halted.message, rateLimited: halted.rateLimited, stop: true });
            continue;
          }
          try {
            const translated = await enqueueTranslation(provider, () =>
              translateProviderSingle(provider, String(sources[index] || "").trim(), values)
            );
            await emit(index, { ok: true, text: translated });
          } catch (error) {
            const info = translationErrorInfo(error);
            await emit(index, { ok: false, ...info });
            if (info.stop) halted = info;
          }
        }
        continue;
      }
      const texts = group.map((index) => String(sources[index] || "").trim());
      let outcomes;
      try {
        outcomes = await enqueueTranslation(provider, async () => {
          try {
            const translated = await translateProviderBatch(provider, texts, values);
            return translated.map((text) => ({ ok: true, text }));
          } catch (error) {
            if (!allowsBatchFallback(error)) throw error;
            return translateBatchFallback(provider, texts, values);
          }
        });
      } catch (error) {
        const info = translationErrorInfo(error);
        outcomes = texts.map(() => ({ ok: false, ...info }));
        if (info.stop) halted = info;
      }
      for (const [offset, index] of group.entries()) {
        const outcome = outcomes[offset] || { ok: false, error: "批量翻译没有返回结果", stop: true };
        await emit(index, outcome);
        if (!outcome.ok && (outcome.rateLimited || outcome.stop)) {
          halted = { message: outcome.error, rateLimited: Boolean(outcome.rateLimited) };
        }
      }
    }
    return { results, halted, cancelled };
  }

  async function performTranslation(text) {
    if (!state.api) throw new Error("翻译服务尚未配置");
    const provider = state.api.provider;
    if (provider === "none") {
      throw new Error("请先在“配置API”页选择并保存翻译服务（可使用本地测试 Mock）");
    }
    if (!nonempty(text)) throw new Error("没有可翻译的原文");
    const trimmed = text.trim();
    if (provider === "mock") return `测试译文：${trimmed}`;
    const remote = ["edge", "google", "yandex", "openai", "deepl"];
    if (!remote.includes(provider)) throw new Error(`未知的翻译服务：${provider}`);
    const values = JSON.parse(JSON.stringify(apiValuesNow()));
    return enqueueTranslation(provider, () => translateProviderSingle(provider, trimmed, values));
  }

  async function apiTestConnection() {
    if (!state.api) return;
    rememberApiForm();
    const provider = state.api.provider;
    if (provider === "none") {
      showToast("未启用翻译服务：请先选择一个服务并保存配置。", true);
      return;
    }
    const button = ui.apiTestBtn;
    button.disabled = true;
    const original = button.textContent;
    button.textContent = "测试中…";
    showToast("正在测试当前表单中的配置…");
    try {
      const sample = await performTranslation("Brightness");
      showToast(provider === "mock"
        ? `Mock 可用：${sample}`
        : `连接成功，测试译文：${sample.slice(0, 140)}`);
    } catch (error) {
      showToast(`测试失败：${error.message}`, true);
    } finally {
      button.disabled = false;
      button.textContent = original;
      renderApiPage();
    }
  }

  function translationSource(entry) {
    return entry.en || entry.source || entry.zh || "";
  }

  async function translateCheckedDictionaryEntries() {
    const page = state.page;
    if (!DICT_PAGES.includes(page)) return;
    if (state.batch.active) {
      if (state.batch.page === page && !state.batch.cancelRequested) {
        state.batch.cancelRequested = true;
        updateDictionarySelectionBar();
        showToast("已请求取消：当前请求结束后停止，未处理的勾选项会保留。");
      }
      return;
    }
    const keys = [...state.checked[page]];
    const entries = keys.map((key) => findModelEntry(page, key)).filter(Boolean);
    if (!entries.length) {
      showToast("请先勾选要翻译的词条。", true);
      return;
    }
    if (!state.api || state.api.provider === "none") {
      showToast("请先在“配置API”页选择并保存翻译服务。", true);
      return;
    }
    const existing = entries.filter((entry) => nonempty(entry.zh)).length;
    if (existing && !window.confirm(
      `所选 ${formatNumber(entries.length)} 条中有 ${formatNumber(existing)} 条已有中文译文。\n接口结果将先覆盖这些条目的草稿译文，保存更改前不会写入 user.json。是否继续？`
    )) {
      return;
    }
    const snapshots = entries.map((entry) => ({
      key: entry.key,
      en: entry.en,
      source: entry.source,
      zh: entry.zh || "",
    }));
    state.batch = {
      active: true,
      cancelRequested: false,
      page,
      total: snapshots.length,
      done: 0,
      ok: 0,
      failed: 0,
      skipped: 0,
      lastError: "",
      message: "",
    };
    updateDictionarySelectionBar();
    if (state.view[page] === "table") renderList({ preserveScroll: true });
    try {
      await translateInBatches(snapshots.map((snapshot) => translationSource(snapshot)), {
        shouldCancel: () => state.batch.cancelRequested,
        onResult: async (index, outcome) => {
          const snapshot = snapshots[index];
          if (outcome.cancelled) return;
          if (!outcome.ok) {
            state.batch.failed += 1;
            state.batch.lastError = outcome.error || "翻译失败";
          } else {
            const translated = outcome.text;
          const current = findModelEntry(page, snapshot.key);
          if (!current) {
            state.batch.skipped += 1;
            state.batch.lastError = "有词条在翻译期间被移除，已跳过";
          } else if ((current.zh || "") !== snapshot.zh) {
            state.batch.skipped += 1;
            state.batch.lastError = "有词条在翻译期间被手动修改，已跳过";
          } else {
            const kind = internalKindFor(page, current.identity);
            setUserFieldRaw(kind, current.identity, "zh", translated);
            state.batch.ok += 1;
            rebuildModel();
            updateDirtyUi();
            updateNavCounts();
            if (state.page === page && state.view[page] === "table") {
              renderList({ preserveScroll: true });
              if (state.selection[page] === snapshot.key) renderEditForm();
            }
          }
          }
          state.batch.done += 1;
          updateDictionarySelectionBar();
        }
      });
    } catch (error) {
      state.batch.failed += Math.max(0, snapshots.length - state.batch.done);
      state.batch.lastError = error.message || String(error);
    } finally {
      const cancelled = state.batch.cancelRequested;
      state.batch.active = false;
      state.batch.cancelRequested = false;
      state.batch.message =
        `批量翻译${cancelled ? "已停止" : "完成"}：成功 ${state.batch.ok}，失败 ${state.batch.failed}` +
        (state.batch.skipped ? `，跳过 ${state.batch.skipped}` : "") +
        "。译文只填入草稿，请检查后保存更改；勾选项已保留，可直接继续加入歧义字典或公共字典。";
      if (DICT_PAGES.includes(page) && state.view[page] === "table") {
        renderList({ preserveScroll: true });
      }
      updateDictionarySelectionBar();
      showToast(state.batch.message, state.batch.failed > 0 || cancelled);
    }
  }

  function deleteCheckedDictionaryEntries() {
    const page = state.page;
    if (!DICT_PAGES.includes(page)) return;
    if (state.batch.active) {
      showToast("批量翻译正在进行，请等待完成或先取消。");
      return;
    }
    const entries = [...state.checked[page]]
      .map((key) => findModelEntry(page, key))
      .filter(Boolean);
    if (!entries.length) {
      showToast("请先勾选要删除的词条。", true);
      return;
    }
    const builtinEntries = entries.filter((entry) => entry.builtin);
    const userOnlyCount = entries.length - builtinEntries.length;
    const builtinWithOverride = builtinEntries.filter((entry) => entry.hasOverride).length;
    const message = [
      `将在草稿中删除 ${formatNumber(entries.length)} 条所选词条：`,
      userOnlyCount ? `· ${formatNumber(userOnlyCount)} 条为纯用户新增词条，会从列表直接删除；` : "",
      builtinEntries.length
        ? `· ${formatNumber(builtinEntries.length)} 条为内置词条，会写入本地删除遮罩` +
          (builtinWithOverride ? `（其中 ${formatNumber(builtinWithOverride)} 条同时移除你的覆盖）` : "") + "；"
        : "",
      builtinEntries.length
        ? "内置词典文件本身不会被修改；保存后这些词条会从编辑器列表和 BAE 汉化中隐藏。保存前可点击“撤销删除”；点击“保存更改”后无法再撤销。"
        : "",
      "此操作先进入草稿，点击“保存更改”后才写入 user.json。是否继续？",
    ].filter(Boolean).join("\n");
    if (!window.confirm(message)) return;
    let removed = 0;
    let masked = 0;
    const actions = [];
    for (const entry of entries) {
      const kind = internalKindFor(page, entry.identity);
      const beforeUser = findUserEntry(kind, entry.identity);
      const removedUserEntry = beforeUser ? JSON.parse(JSON.stringify(beforeUser)) : null;
      const hadOverride = removeUserEntry(kind, entry.identity);
      const added = entry.builtin && addTombstone(kind, entry.identity);
      if (added) masked += 1;
      state.checked[page].delete(entry.key);
      if (hadOverride || added) removed += 1;
      if (hadOverride || added) {
        actions.push({
          kind,
          identity: { ...entry.identity },
          key: entry.key,
          removedUserEntry,
          addedTombstone: Boolean(added),
        });
      }
    }
    if (actions.length) state.deleteUndoStack.push({ page, actions });
    rebuildModel();
    updateDirtyUi();
    updateNavCounts();
    renderDictPage();
    showToast(
      `已从草稿删除 ${formatNumber(removed)} 条词条` +
      (masked ? `（其中 ${formatNumber(masked)} 条内置词条已加入本地删除遮罩）` : "") +
      "。保存前可撤销删除；保存后生效并无法撤销。"
    );
  }

  function undoLastDeletion() {
    const page = state.page;
    if (!DICT_PAGES.includes(page)) return;
    if (state.batch.active || state.saving) {
      showToast("正在保存或批量翻译，请完成后再撤销删除。", true);
      return;
    }
    let index = -1;
    for (let cursor = state.deleteUndoStack.length - 1; cursor >= 0; cursor -= 1) {
      if (state.deleteUndoStack[cursor].page === page) {
        index = cursor;
        break;
      }
    }
    if (index < 0) return;
    const [batch] = state.deleteUndoStack.splice(index, 1);
    const firstKey = batch.actions.length ? batch.actions[0].key : "";
    for (const action of batch.actions) {
      if (action.addedTombstone) removeTombstone(action.kind, action.identity);
      if (action.removedUserEntry) {
        const existing = findUserEntry(action.kind, action.identity);
        if (!existing) {
          userArrayFor(action.kind).push(JSON.parse(JSON.stringify(action.removedUserEntry)));
          markUserChanged();
        }
      }
    }
    rebuildModel();
    const selectedKey = findModelEntry(page, firstKey) ? firstKey : state.selection[page];
    state.selection[page] = selectedKey;
    updateDirtyUi();
    updateNavCounts();
    renderDictPage();
    showToast(`已撤销删除 ${formatNumber(batch.actions.length)} 条词条（尚未保存）。`);
  }

  function addCheckedAmbiguousToPublic() {
    if (state.page !== "ambiguous") return;
    if (state.batch.active) {
      showToast("批量翻译正在进行，请等待完成或先取消。");
      return;
    }
    if (state.dictBatchAdding || state.saving) {
      showToast("正在写入词典，请稍候。");
      return;
    }
    const checked = [...state.checked.ambiguous]
      .map((key) => findModelEntry("ambiguous", key))
      .filter(Boolean);
    if (!checked.length) {
      showToast("请先勾选要加入公共词典的歧义词条。", true);
      return;
    }
    let missing = 0;
    let conflict = 0;
    const targets = new Map();
    for (const entry of checked) {
      const draft = asText(entry.zh).trim();
      if (!draft) {
        missing += 1;
        continue;
      }
      const found = targets.get(entry.source);
      if (found) {
        if (found.draft !== draft) conflict += 1;
        else found.sourceKeys.push(entry.key);
        continue;
      }
      targets.set(entry.source, {
        source: entry.source,
        draft,
        sourceKeys: [entry.key],
      });
    }
    if (!targets.size) {
      showToast("所选歧义词条都没有中文译文。", true);
      return;
    }
    const willOverwrite = [];
    for (const target of targets.values()) {
      const user = findUserEntry("parameters", { source: target.source });
      const builtin = publicEntryFor(target.source);
      const current = user && user.zh !== undefined
        ? user.zh
        : (builtin && builtin.zh) || "";
      if (nonempty(current) && current !== target.draft) {
        willOverwrite.push(target.source);
      }
    }
    if (willOverwrite.length && !window.confirm(
      `所选 ${formatNumber(targets.size)} 个原文中，有 ${formatNumber(willOverwrite.length)} 个在公共词典已有不同译文。\n` +
      "继续将把这些公共译文的草稿改为所选歧义译文，影响所有插件；保存更改前不会写入 user.json。是否继续？"
    )) return;
    let added = 0;
    let unchanged = 0;
    const addedSourceKeys = [];
    for (const target of targets.values()) {
      if (setUserFieldRaw("parameters", { source: target.source }, "zh", target.draft)) {
        added += 1;
        for (const key of target.sourceKeys) addedSourceKeys.push(key);
      } else {
        unchanged += 1;
      }
    }
    for (const key of addedSourceKeys) state.checked.ambiguous.delete(key);
    rebuildModel();
    updateDirtyUi();
    updateNavCounts();
    renderList({ preserveScroll: true });
    renderEditForm();
    if (!added) {
      showToast("没有产生新的公共译文（所选译文可能与公共层一致）。", true);
      return;
    }
    const skipped = [];
    if (missing) skipped.push(`无译文 ${missing}`);
    if (conflict) skipped.push(`同原文译文冲突 ${conflict}`);
    if (unchanged) skipped.push(`无变化 ${unchanged}`);
    showToast(
      `已加入公共字典 ${formatNumber(added)} 个原文的草稿` +
      (skipped.length ? `；跳过：${skipped.join("、")}` : "") +
      "。保存更改后生效。"
    );
  }

  // ----------------------------------------------------------- auto capture

  function captureKey(kind, plugin, source) {
    return `${kind}\u0000${plugin}\u0000${source}`;
  }

  function loadCaptureExcluded() {
    state.capture.excluded = new Set();
    state.capture.excludedError = "";
    let raw = null;
    try {
      raw = readTextIfExists(state.captureExcludedPath);
    } catch (error) {
      state.capture.excludedError = `读取已删除候选列表失败：${error.message}`;
      return;
    }
    if (raw === null) return;
    try {
      const document = JSON.parse(raw.replace(/^\uFEFF/, ""));
      if (!document || document.schema_version !== 1 || !Array.isArray(document.keys)) {
        throw new Error("格式或版本不受支持");
      }
      for (const key of document.keys) {
        if (typeof key === "string" && key) state.capture.excluded.add(key);
      }
    } catch (error) {
      state.capture.excludedError = `读取已删除候选列表失败：${error.message}`;
    }
  }

  function saveCaptureExcluded() {
    const payload = {
      schema_version: 1,
      product: "bae-plugin-localizer-capture-excluded",
      keys: [...state.capture.excluded].sort(),
    };
    atomicWriteJson(state.captureExcludedPath, payload);
  }

  function markerActive() {
    try {
      return Boolean(state.captureMarker) && fs.existsSync(state.captureMarker);
    } catch (_) {
      return false;
    }
  }

  function normalizeCaptureRecord(record) {
    if (!record || typeof record !== "object") return null;
    const kind = asText(record.kind);
    const plugin = asText(record.plugin).trim();
    let source = asText(record.source).trim();
    if (!CAPTURE_KIND_LABELS[kind] || !plugin || !source) return null;
    if (kind === "name") {
      if (!Core.isTranslatableCandidate(source)) return null;
    } else {
      if (kind === "param") source = Core.canonicalParameterName(source);
      if (!Core.isTranslatableCandidate(source)) return null;
    }
    return {
      key: captureKey(kind, plugin, source),
      kind,
      type: kind === "name" ? "effect" : kind,
      plugin,
      source,
      effectName: asText(record.effect_name).trim(),
      pluginId: asText(record.plugin_id).trim(),
      category: Core.userFacingCategory(record.category),
    };
  }

  function readCaptureItems() {
    const pathname = state.capturePath;
    if (!pathname || !fs.existsSync(pathname)) return [];
    const text = fs.readFileSync(pathname, "utf8");
    const items = new Map();
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch (_) {
        continue;
      }
      const item = normalizeCaptureRecord(record);
      if (!item) continue;
      const key = item.key;
      const metadata = {
        effectName: item.effectName,
        pluginId: item.pluginId,
        category: item.category,
      };
      const existing = items.get(key);
      if (existing) {
        // Older hooks wrote only kind/plugin/source. A later record for the
        // same identity may carry the plug-in metadata; keep both.
        if (!existing.effectName) existing.effectName = metadata.effectName;
        if (!existing.pluginId) existing.pluginId = metadata.pluginId;
        if (!existing.category) existing.category = metadata.category;
        continue;
      }
      items.set(key, item);
    }
    return [...items.values()];
  }

  function captureMergedItems() {
    const signature = `${state.inventory.revision}|${state.capture.fileRevision}|${state.capture.excludedRevision}`;
    if (state.capture.merged.signature === signature) return state.capture.merged.items;
    const merged = new Map();
    for (const item of state.inventory.allItems) {
      if (state.capture.excluded.has(item.key)) continue;
      merged.set(item.key, { ...item, origin: "inventory" });
    }
    for (const item of state.capture.items) {
      if (state.capture.excluded.has(item.key)) continue;
      const existing = merged.get(item.key);
      if (existing) {
        existing.origin = "both";
        if (!existing.effectName && item.effectName) existing.effectName = item.effectName;
        if (!existing.category && item.category) existing.category = item.category;
        if (!existing.pluginId && item.pluginId) existing.pluginId = item.pluginId;
      } else {
        merged.set(item.key, { ...item, origin: "capture" });
      }
    }
    const items = [...merged.values()];
    state.capture.merged = { signature, items };
    return items;
  }

  function captureItemsForTab(tab) {
    return captureMergedItems().filter((item) => captureTabForItem(item) === tab);
  }

  function captureTranslatedTokenIndex() {
    if (state.captureIndex.revision === state.modelRevision) return state.captureIndex.tokens;
    const tokens = new Set();
    const add = (value) => {
      if (nonempty(value)) tokens.add(value);
    };
    for (const entry of state.model.names) {
      if (!nonempty(entry.zh)) continue;
      add(entry.identity && entry.identity.match_name);
      add(entry.identity && entry.identity.source);
      add(entry.displaySource);
      add(entry.en);
    }
    for (const page of ["parameters", "ambiguous"]) {
      for (const entry of state.model[page]) {
        if (nonempty(entry.zh)) add(entry.source);
      }
    }
    state.captureIndex = { revision: state.modelRevision, tokens };
    return tokens;
  }

  function isCaptureResolved(item) {
    const tokens = captureTranslatedTokenIndex();
    if (nonempty(item.source) && tokens.has(item.source)) return true;
    if (item.kind === "name" && item.type !== "group") {
      return (nonempty(item.plugin) && tokens.has(item.plugin)) ||
        (nonempty(item.effectName) && tokens.has(item.effectName));
    }
    return false;
  }

  function captureUnresolvedByTab() {
    const signature = `${state.inventory.revision}|${state.capture.fileRevision}|${state.capture.excludedRevision}|${state.modelRevision}`;
    const cached = state.captureDerived;
    if (cached.signature === signature) return cached;
    const tokens = captureTranslatedTokenIndex();
    const all = [];
    const names = [];
    const parameters = [];
    for (const item of captureMergedItems()) {
      if (nonempty(item.source) && tokens.has(item.source)) continue;
      if (item.kind === "name" && item.type !== "group" &&
          ((nonempty(item.plugin) && tokens.has(item.plugin)) ||
           (nonempty(item.effectName) && tokens.has(item.effectName)))) {
        continue;
      }
      all.push(item);
      if (item.kind === "name") names.push(item);
      else parameters.push(item);
    }
    state.captureDerived = { signature, all, names, parameters };
    return state.captureDerived;
  }

  function unresolvedCaptureItems(tab) {
    const items = captureUnresolvedByTab();
    return tab ? items[tab] : items.all;
  }

  function captureVisibleItems() {
    const needle = state.capture.query.trim().toLowerCase();
    const tokens = needle.split(/\s+/).filter(Boolean);
    const all = unresolvedCaptureItems(state.capture.tab);
    return all.filter((item) => {
      const plugin = pluginInfo(item.plugin);
      const haystack = [
        item.type === "group" ? "分组" : CAPTURE_KIND_LABELS[item.kind],
        item.origin === "inventory" ? "全量提取" : item.origin === "both" ? "全量提取 实时捕获" : "实时捕获",
        item.plugin, plugin.key, item.source, plugin.name,
        Core.userFacingCategory(plugin.category), plugin.file, item.effectName, item.pluginId,
        Core.userFacingCategory(item.category),
      ].join("\n");
      return Core.searchTextMatches(haystack, tokens);
    });
  }

  function renderCaptureStatus() {
    ui.captureToggleBtn.textContent = state.capture.active ? "停止自动捕获" : "开始自动捕获";
    ui.captureStatus.className = "capture-status" + (state.capture.active ? " active" : "");
    const base = state.capture.active
      ? "实时捕获已开启：只记录 BAE 中实际出现、且当前名称/公共参数/歧义词典都未给出译文的词条，写入本机 capture.jsonl，不会自动改写词典。下方全量提取缓存独立于这个开关。"
      : "实时捕获未开启。开启后，在 BAE 中拖入或展开插件效果时，Hook 会把实际出现且尚未翻译的名称、参数、下拉项和按钮写入 capture.jsonl。下方仍会显示初始化时提取的本机全部插件候选。";
    const detail = state.capture.lastReadError || state.capture.excludedError;
    ui.captureStatus.textContent = detail ? `${base} ${detail}` : base;
    ui.captureBadge.textContent = state.capture.active ? "捕获中" : "已停止";
    ui.captureBadge.className = "pill" + (state.capture.active ? " success" : "");
    renderCaptureInventoryHint();
  }

  function renderCaptureInventoryHint() {
    if (!ui.captureInventoryHint) return;
    const inventory = state.inventory;
    let text = "";
    let title = "";
    if (inventory.loading) {
      text = "正在后台提取本机 AEX 插件的名称与参数…";
    } else if (!inventory.loaded) {
      text = "尚未读取全量插件候选缓存。";
    } else {
      const stats = inventory.stats || inventoryStatsForItems(inventory.allItems);
      text = `全量提取：名称 ${formatNumber(stats.names)}（效果 ${formatNumber(stats.effects)} · 分组 ${formatNumber(stats.groups)}）· 参数候选 ${formatNumber(stats.parameters)}（标签 ${formatNumber(stats.param)} · 下拉项 ${formatNumber(stats.choice)} · 按钮 ${formatNumber(stats.button)}）`;
      if (state.capture.excluded.size) text += ` · 已删除 ${formatNumber(state.capture.excluded.size)} 条`;
      if (inventory.writeError) text += ` · ${inventory.writeError}`;
      if (inventory.error) text += ` · ${inventory.error}`;
      if (state.capture.excludedError) text += ` · ${state.capture.excludedError}`;
      title = [
        inventory.updatedAt ? `生成时间：${inventory.updatedAt}` : "",
        inventory.source ? `来源：${inventory.source}` : "",
        inventory.writeError || "",
        inventory.error || "",
        state.capture.excludedError || "",
      ].filter(Boolean).join("\n");
    }
    ui.captureInventoryHint.textContent = text;
    ui.captureInventoryHint.title = title;
    ui.captureInventoryHint.className = "capture-inventory-hint" +
      (inventory.error || inventory.writeError || state.capture.excludedError ? " warning" : "");
  }

  function captureDraft(item) {
    const value = state.capture.drafts.get(item.key);
    return typeof value === "string" ? value : "";
  }

  function toggleCaptureRowChecked(index) {
    if (state.batch.active || state.capture.adding || state.saving) return;
    const item = state.capture.shown[index];
    if (!item) return;
    const checked = state.capture.checked;
    if (checked.has(item.key)) checked.delete(item.key);
    else checked.add(item.key);
    const row = ui.captureBody.querySelector(`tr[data-index="${index}"]`);
    if (row) {
      row.classList.toggle("checked", checked.has(item.key));
      row.setAttribute("aria-selected", checked.has(item.key) ? "true" : "false");
      const checkbox = row.querySelector('input[data-role="check"]');
      if (checkbox) checkbox.checked = checked.has(item.key);
    }
    if (state.batch.page === "capture") state.batch.message = "";
    updateCaptureSelectionBar();
  }

  function pruneCaptureChecked() {
    if (!state.capture.checked.size) return;
    const valid = new Set(captureMergedItems().map((item) => item.key));
    for (const key of state.capture.checked) {
      if (!valid.has(key)) state.capture.checked.delete(key);
    }
  }

  function updateCaptureSelectionBar() {
    if (!ui.captureSelectionBar) return;
    const count = state.capture.checked.size;
    const batch = state.batch;
    const ownBatch = batch.page === "capture";
    const busy = batch.active || state.capture.adding || state.saving;
    const tab = state.capture.tab;
    ui.captureCheckedCount.textContent = count
      ? `已选 ${formatNumber(count)} 项`
      : "已选 0 项";
    ui.captureCheckVisibleBtn.disabled = busy || state.capture.shown.length === 0;
    ui.captureCheckClearBtn.disabled = busy || count === 0;
    ui.captureBatchTranslateBtn.disabled = busy
      ? (!ownBatch || batch.cancelRequested)
      : count === 0;
    ui.captureDeleteSelectedBtn.disabled = busy || count === 0;
    ui.captureAddNamesBtn.hidden = tab !== "names";
    ui.captureAddPublicBtn.hidden = tab !== "parameters";
    ui.captureAddAmbiguousBtn.hidden = tab !== "parameters";
    for (const button of [
      ui.captureAddNamesBtn, ui.captureAddPublicBtn, ui.captureAddAmbiguousBtn,
    ]) {
      button.disabled = busy || count === 0;
    }
    ui.captureSearch.disabled = busy;
    ui.captureTabNames.disabled = busy;
    ui.captureTabParams.disabled = busy;
    ui.captureRefreshBtn.disabled = busy;
    ui.captureClearBtn.disabled = busy;
    ui.captureToggleBtn.disabled = busy;
    if (ui.captureRestoreDeletedBtn) {
      ui.captureRestoreDeletedBtn.hidden = state.capture.excluded.size === 0;
      ui.captureRestoreDeletedBtn.disabled = busy || state.capture.excluded.size === 0;
      ui.captureRestoreDeletedBtn.textContent = `恢复已删除（${formatNumber(state.capture.excluded.size)}）`;
    }
    if (batch.active && ownBatch) {
      ui.captureBatchTranslateBtn.textContent = batch.cancelRequested
        ? "正在取消…"
        : `取消翻译 ${batch.done}/${batch.total}`;
      ui.captureBatchStatus.textContent =
        `正在批量请求接口 ${batch.done}/${batch.total} · 成功 ${batch.ok} · 失败 ${batch.failed}` +
        (batch.skipped ? ` · 跳过 ${batch.skipped}` : "") +
        (batch.lastError ? ` · ${batch.lastError}` : "");
    } else {
      ui.captureBatchTranslateBtn.textContent = "接口翻译所选";
      ui.captureBatchStatus.textContent = ownBatch && batch.message ? batch.message : "";
    }
  }

  function updateCaptureTabCounts() {
    const derived = captureUnresolvedByTab();
    const names = derived.names.length;
    const parameters = derived.parameters.length;
    if (ui.captureTabNamesCount) ui.captureTabNamesCount.textContent = formatNumber(names);
    if (ui.captureTabParamsCount) ui.captureTabParamsCount.textContent = formatNumber(parameters);
    const namesActive = state.capture.tab === "names";
    if (ui.captureTabNames) {
      ui.captureTabNames.classList.toggle("active", namesActive);
      ui.captureTabNames.setAttribute("aria-selected", String(namesActive));
    }
    if (ui.captureTabParams) {
      ui.captureTabParams.classList.toggle("active", !namesActive);
      ui.captureTabParams.setAttribute("aria-selected", String(!namesActive));
    }
  }

  function captureKindLabel(item) {
    if (item.kind === "name" && item.type === "group") return "分组";
    return CAPTURE_KIND_LABELS[item.kind] || item.kind;
  }

  function captureColumnsForTab(tab) {
    return tab === "names"
      ? [
        { label: "选", width: "34px", className: "check-col" },
        { label: "类型", width: "64px" },
        { label: "插件/效果", width: "28%" },
        { label: "插件名称", width: "29%" },
        { label: "译文", width: "" },
      ]
      : [
        { label: "选", width: "34px", className: "check-col" },
        { label: "类型", width: "64px" },
        { label: "插件/效果", width: "27%" },
        { label: "参数原文", width: "28%" },
        { label: "译文", width: "" },
      ];
  }

  function renderCaptureTableHeader(tab) {
    const columns = captureColumnsForTab(tab);
    const group = document.createElement("colgroup");
    for (const column of columns) {
      const col = document.createElement("col");
      if (column.width) col.style.width = column.width;
      group.appendChild(col);
    }
    const oldGroup = ui.captureTable.querySelector("colgroup");
    if (oldGroup) oldGroup.replaceWith(group);
    else ui.captureTable.insertBefore(group, ui.captureHead);
    const row = document.createElement("tr");
    for (const column of columns) {
      const th = document.createElement("th");
      th.scope = "col";
      if (column.className) th.className = column.className;
      th.textContent = column.label;
      row.appendChild(th);
    }
    ui.captureHead.replaceChildren(row);
    ui.captureTable.style.setProperty("--capture-row-height", `${CAPTURE_ROW_HEIGHT}px`);
  }

  function captureRowWindow(total) {
    const wrap = ui.captureTableWrap;
    const viewport = Math.max(wrap ? wrap.clientHeight : 0, 260);
    const header = ui.captureHead ? ui.captureHead.getBoundingClientRect().height : 31;
    const first = Math.floor(Math.max(0, ((wrap ? wrap.scrollTop : 0) - header)) / CAPTURE_ROW_HEIGHT);
    const visible = Math.ceil(Math.max(CAPTURE_ROW_HEIGHT, viewport - header) / CAPTURE_ROW_HEIGHT) + 1;
    const start = Math.max(0, Math.min(total, first - CAPTURE_OVERSCAN));
    const end = Math.max(start, Math.min(total, first + visible + CAPTURE_OVERSCAN));
    return { start, end };
  }

  function makeCaptureSpacer(height, columns) {
    const row = document.createElement("tr");
    row.className = "virtual-spacer";
    row.setAttribute("aria-hidden", "true");
    const cell = document.createElement("td");
    cell.colSpan = columns;
    cell.style.height = `${Math.max(0, height)}px`;
    row.appendChild(cell);
    return row;
  }

  function createCaptureRow(item, index) {
    const plugin = pluginInfo(item.plugin);
    const isGroup = item.kind === "name" && item.type === "group";
    const pluginTitle = isGroup ? "插件分组" : (item.effectName || plugin.name || item.plugin);
    const row = document.createElement("tr");
    row.dataset.index = String(index);
    row.className = "capture-row";
    row.tabIndex = 0;
    row.setAttribute("aria-selected", state.capture.checked.has(item.key) ? "true" : "false");
    const checked = state.capture.checked.has(item.key);
    if (checked) row.classList.add("checked");

    const checkCell = makeElement("td", "check-cell");
    const checkLabel = makeElement("label", "row-check");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.dataset.role = "check";
    checkbox.dataset.key = item.key;
    checkbox.checked = checked;
    checkbox.disabled = state.batch.active || state.capture.adding || state.saving;
    checkbox.setAttribute("aria-label", `选择 ${item.source}`);
    checkLabel.appendChild(checkbox);
    checkCell.appendChild(checkLabel);

    const kindCell = makeElement("td");
    kindCell.appendChild(makeElement("span", "capture-kind", captureKindLabel(item)));
    const pluginCell = makeElement("td");
    pluginCell.appendChild(makeElement("span", "capture-plugin", pluginTitle));
    const details = [];
    details.push(item.origin === "inventory" ? "全量提取"
      : item.origin === "both" ? "全量提取 / 实时捕获" : "实时捕获");
    if (!isGroup && item.plugin !== pluginTitle) details.push(item.plugin);
    const category = item.category || plugin.category;
    if (category && !details.includes(category)) details.push(category);
    const file = item.file || plugin.file;
    if (file && !details.includes(file)) details.push(file);
    if (item.pluginId && !details.includes(item.pluginId)) details.push(item.pluginId);
    pluginCell.appendChild(makeElement("span", "capture-plugin-code", details.join(" · ")));

    const sourceCell = makeElement("td");
    const source = makeElement("span", "capture-source", item.source);
    source.title = item.source;
    sourceCell.appendChild(source);
    const draftCell = makeElement("td");
    const input = document.createElement("input");
    input.type = "text";
    input.className = "cell-input";
    input.dataset.role = "draft";
    input.spellcheck = false;
    input.placeholder = "填写译文";
    input.value = captureDraft(item);
    input.disabled = state.capture.adding || state.saving;
    input.setAttribute("aria-label", `${item.source} 的译文`);
    draftCell.appendChild(input);
    row.append(checkCell, kindCell, pluginCell, sourceCell, draftCell);
    return row;
  }

  function renderCaptureVirtualRows() {
    const shown = state.capture.shown;
    const { start, end } = captureRowWindow(shown.length);
    const fragment = document.createDocumentFragment();
    const columns = captureColumnsForTab(state.capture.tab).length;
    if (start > 0) fragment.appendChild(makeCaptureSpacer(start * CAPTURE_ROW_HEIGHT, columns));
    for (let index = start; index < end; index += 1) {
      const item = shown[index];
      fragment.appendChild(createCaptureRow(item, index));
    }
    if (end < shown.length) {
      fragment.appendChild(makeCaptureSpacer((shown.length - end) * CAPTURE_ROW_HEIGHT, columns));
    }
    ui.captureBody.replaceChildren(fragment);
    ui.captureTable.setAttribute("aria-rowcount", String(shown.length + 1));
  }

  function scheduleCaptureVirtualRender() {
    if (state.captureVirtual.frame) return;
    state.captureVirtual.frame = requestAnimationFrame(() => {
      state.captureVirtual.frame = 0;
      renderCaptureVirtualRows();
    });
  }

  function renderCaptureList(force) {
    const tab = state.capture.tab;
    const tabItems = captureItemsForTab(tab);
    const unresolvedCount = tabItems.filter((item) => !isCaptureResolved(item)).length;
    const inventoryTabCount = state.inventory.allItems
      .filter((item) => captureTabForItem(item) === tab && !state.capture.excluded.has(item.key)).length;
    const visible = captureVisibleItems();
    state.capture.shown = visible;
    const viewKey = `${tab}|${state.capture.query}`;
    const resetScroll = viewKey !== state.capture.lastViewKey;
    const signature = [
      viewKey, state.inventory.revision, state.capture.fileRevision,
      state.capture.excludedRevision, state.modelRevision,
      state.capture.active, state.capture.lastReadError, state.batch.active,
    ].join("|");
    const parts = [`${formatNumber(tabItems.length)} 条候选`, `未翻译 ${formatNumber(unresolvedCount)}`];
    if (state.inventory.loaded) parts.push(`全量缓存 ${formatNumber(inventoryTabCount)}`);
    if (state.capture.query.trim()) parts.push(`筛选命中 ${formatNumber(visible.length)}`);
    ui.captureSummary.textContent = parts.join(" · ");
    if (visible.length === 0) {
      if (state.capture.query.trim()) {
        ui.captureEmpty.textContent = "没有符合搜索条件的候选。可以清空搜索或切换标签页。";
      } else if (!state.inventory.loaded && state.capture.items.length === 0) {
        ui.captureEmpty.textContent = state.inventory.loading
          ? "正在后台提取本机插件的全部名称和参数，完成后会自动显示。"
          : "还没有可用的插件候选；可以稍后刷新，或开启实时自动捕获。";
      } else if (tabItems.length === 0) {
        ui.captureEmpty.textContent = tab === "names"
          ? "当前全量缓存中没有可显示的名称候选。"
          : "当前全量缓存中没有可显示的参数候选。";
      } else if (tabItems.length === unresolvedCount) {
        ui.captureEmpty.textContent = "当前标签页的候选都已有译文，没有待翻译项。可在字典页修改已有译文。";
      } else {
        ui.captureEmpty.textContent = "当前标签页没有符合条件的候选。";
      }
    }
    ui.captureEmpty.hidden = visible.length !== 0;
    ui.captureTable.hidden = visible.length === 0;
    updateCaptureTabCounts();
    if (!force && signature === state.capture.renderSignature &&
        viewKey === state.capture.lastViewKey) {
      updateCaptureSelectionBar();
      return;
    }
    state.capture.renderSignature = signature;
    state.capture.lastViewKey = viewKey;
    const priorScroll = resetScroll ? 0 : ui.captureTableWrap.scrollTop;
    renderCaptureTableHeader(tab);
    if (state.captureVirtual.frame) {
      cancelAnimationFrame(state.captureVirtual.frame);
      state.captureVirtual.frame = 0;
    }
    if (visible.length) {
      ui.captureTableWrap.scrollTop = priorScroll;
      renderCaptureVirtualRows();
      scheduleCaptureVirtualRender();
    } else {
      ui.captureBody.replaceChildren();
      ui.captureTable.setAttribute("aria-rowcount", "1");
    }
    updateCaptureSelectionBar();
  }

  function renderCapturePage() {
    renderCaptureStatus();
    renderCaptureList(false);
  }

  function setCaptureTab(tab) {
    if (tab !== "names" && tab !== "parameters") return;
    if (state.batch.active) {
      showToast("批量翻译正在进行，请等待完成或先取消。");
      return;
    }
    if (tab === state.capture.tab) return;
    state.capture.tab = tab;
    state.capture.checked.clear();
    state.capture.query = "";
    ui.captureSearch.value = "";
    if (state.batch.page === "capture" && !state.batch.active) state.batch.message = "";
    renderCaptureList(true);
    updateCaptureSelectionBar();
  }

  function refreshCapture(options) {
    if (!state.captureMarker) return;
    const previousActive = state.capture.active;
    state.capture.active = markerActive();
    let readError = "";
    let fileChanged = false;
    try {
      const nextItems = readCaptureItems();
      const fingerprint = nextItems.map((item) => [
        item.key, item.effectName, item.pluginId, item.category,
      ].join("\u001f")).join("\u001e");
      if (fingerprint !== state.capture.fileFingerprint) {
        state.capture.items = nextItems;
        state.capture.fileFingerprint = fingerprint;
        state.capture.fileRevision += 1;
        state.capture.merged.signature = "";
        fileChanged = true;
      }
    } catch (error) {
      readError = `读取捕获文件失败：${error.message}`;
    }
    const activeChanged = previousActive !== state.capture.active;
    const errorChanged = state.capture.lastReadError !== readError;
    state.capture.lastReadError = readError;
    if (fileChanged) pruneCaptureChecked();
    if (fileChanged || errorChanged) updateNavCounts();
    if (state.page === "capture") {
      updateCaptureTabCounts();
      if (options && options.render) {
        renderCaptureStatus();
        renderCaptureList(false);
      } else {
        updateCaptureSelectionBar();
      }
    } else if (activeChanged) {
      // Keep the hidden capture controls coherent without forcing their full
      // DOM update on pages the user is actually viewing.
      updateCaptureSelectionBar();
    }
  }

  function toggleCapture() {
    try {
      if (state.capture.active) {
        if (fs.existsSync(state.captureMarker)) fs.unlinkSync(state.captureMarker);
      } else {
        fs.mkdirSync(state.dataDir, { recursive: true });
        fs.writeFileSync(state.captureMarker, `enabled ${new Date().toISOString()}\n`, "utf8");
      }
    } catch (error) {
      showToast(`切换自动捕获失败：${error.message}`, true);
      return;
    }
    refreshCapture({ render: false });
    if (state.page === "capture") renderCapturePage();
    showToast(state.capture.active
      ? "实时捕获已开启。请在 BAE 中拖入新插件效果，或展开尚未翻译的插件控件。"
      : "实时捕获已停止。已捕获的记录会保留。");
  }

  function clearCapture() {
    if (state.batch.active) {
      showToast("批量翻译正在进行，请等待完成或先取消。");
      return;
    }
    if (!window.confirm("清空全部实时捕获记录（capture.jsonl）？这不会删除全量提取缓存、已删除候选记录或任何词典。")) return;
    const liveKeys = state.capture.items.map((item) => item.key);
    try {
      if (fs.existsSync(state.capturePath)) fs.unlinkSync(state.capturePath);
    } catch (error) {
      showToast(`清空捕获记录失败：${error.message}`, true);
      return;
    }
    for (const key of liveKeys) {
      if (state.inventory.keySet.has(key)) continue;
      state.capture.drafts.delete(key);
      state.capture.checked.delete(key);
    }
    if (state.batch.page === "capture" && !state.batch.active) state.batch.message = "";
    state.capture.items = [];
    state.capture.fileFingerprint = "";
    state.capture.fileRevision += 1;
    state.capture.merged.signature = "";
    state.capture.lastReadError = "";
    state.capture.renderSignature = "";
    refreshCapture({ render: false });
    if (state.page === "capture") renderCapturePage();
    updateNavCounts();
    showToast("已清空实时捕获记录。全量提取缓存保留。");
  }

  function rewriteCaptureFileRemoving(removeKeys) {
    if (!state.capturePath || !fs.existsSync(state.capturePath)) return 0;
    const text = fs.readFileSync(state.capturePath, "utf8");
    const kept = [];
    let removed = 0;
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let item = null;
      try {
        item = normalizeCaptureRecord(JSON.parse(line));
      } catch (_) {}
      if (item && removeKeys.has(item.key)) {
        removed += 1;
        continue;
      }
      kept.push(line);
    }
    if (removed) {
      fs.writeFileSync(state.capturePath, kept.length ? kept.join("\n") + "\n" : "", "utf8");
    }
    return removed;
  }

  function deleteSelectedCaptureEntries() {
    if (state.batch.active) {
      showToast("批量翻译正在进行，请等待完成或先取消。");
      return;
    }
    const selected = captureMergedItems().filter((item) => state.capture.checked.has(item.key));
    if (!selected.length) {
      showToast("请先勾选要删除的候选。", true);
      return;
    }
    if (!window.confirm(
      `从自动捕获缓存中删除所选 ${formatNumber(selected.length)} 条候选？\n` +
      "不会修改内置词典或用户词典。删除会被记住，可用“恢复已删除”让仍存在于全量提取缓存中的候选重新出现。"
    )) return;
    const before = new Set(state.capture.excluded);
    for (const item of selected) state.capture.excluded.add(item.key);
    try {
      saveCaptureExcluded();
    } catch (error) {
      state.capture.excluded = before;
      showToast(`保存删除列表失败：${error.message}`, true);
      return;
    }
    let removedLive = 0;
    let rewriteError = "";
    try {
      removedLive = rewriteCaptureFileRemoving(new Set(selected.map((item) => item.key)));
    } catch (error) {
      rewriteError = error.message;
    }
    for (const item of selected) {
      state.capture.drafts.delete(item.key);
      state.capture.checked.delete(item.key);
    }
    state.capture.excludedRevision += 1;
    state.capture.merged.signature = "";
    state.capture.renderSignature = "";
    state.capture.excludedError = "";
    refreshCapture({ render: false });
    if (state.page === "capture") renderCapturePage();
    updateNavCounts();
    showToast(
      `已从候选缓存删除 ${formatNumber(selected.length)} 条` +
      (removedLive ? `，并清理 ${formatNumber(removedLive)} 条实时记录` : "") +
      (rewriteError ? `；实时记录文件未能改写：${rewriteError}` : "") + "。",
      Boolean(rewriteError)
    );
  }

  function restoreDeletedCaptureCandidates() {
    if (state.batch.active) {
      showToast("批量翻译正在进行，请等待完成或先取消。");
      return;
    }
    const count = state.capture.excluded.size;
    if (!count) return;
    const before = new Set(state.capture.excluded);
    state.capture.excluded.clear();
    try {
      saveCaptureExcluded();
    } catch (error) {
      state.capture.excluded = before;
      showToast(`保存删除列表失败：${error.message}`, true);
      return;
    }
    state.capture.excludedRevision += 1;
    state.capture.excludedError = "";
    state.capture.merged.signature = "";
    state.capture.renderSignature = "";
    refreshCapture({ render: false });
    if (state.page === "capture") renderCapturePage();
    updateNavCounts();
    showToast(`已恢复 ${formatNumber(count)} 条候选的显示；已从 capture.jsonl 清理的实时记录需要重新捕获。`);
  }

  function captureDraftInput(event) {
    const input = event.target.closest ? event.target.closest('input[data-role="draft"]') : null;
    if (!input) return;
    const row = input.closest("tr");
    const index = row ? Number(row.dataset.index) : -1;
    const item = state.capture.shown[index];
    if (item) state.capture.drafts.set(item.key, input.value);
  }

  async function translateCheckedCaptureEntries() {
    if (state.batch.active) {
      if (state.batch.page === "capture" && !state.batch.cancelRequested) {
        state.batch.cancelRequested = true;
        updateCaptureSelectionBar();
        showToast("已请求取消：当前请求结束后停止，未处理的勾选项会保留。");
      }
      return;
    }
    const selectedAll = captureMergedItems().filter((item) => state.capture.checked.has(item.key));
    if (!selectedAll.length) {
      showToast("请先勾选要翻译的捕获条目。", true);
      return;
    }
    const selected = selectedAll.filter((item) => !isCaptureResolved(item));
    if (!selected.length) {
      showToast("所选条目都已有词典译文，修改译文请到对应字典页。", true);
      return;
    }
    const pending = selected.filter((item) => !nonempty(captureDraft(item)));
    if (!pending.length) {
      showToast("所选未翻译条目都已填写译文；如需重译，请先清空对应译文再批量翻译。", true);
      return;
    }
    if (!state.api || state.api.provider === "none") {
      showToast("请先在“配置API”页选择并保存翻译服务。", true);
      return;
    }
    const snapshots = pending.map((item) => ({ key: item.key, source: item.source }));
    state.batch = {
      active: true,
      cancelRequested: false,
      page: "capture",
      total: snapshots.length,
      done: 0,
      ok: 0,
      failed: 0,
      skipped: selectedAll.length - snapshots.length,
      lastError: "",
      message: "",
    };
    if (state.page === "capture") renderCaptureList(true);
    updateCaptureSelectionBar();
    try {
      await translateInBatches(snapshots.map((snapshot) => snapshot.source), {
        shouldCancel: () => state.batch.cancelRequested,
        onResult: async (index, outcome) => {
          const snapshot = snapshots[index];
          if (outcome.cancelled) return;
          if (!outcome.ok) {
            state.batch.failed += 1;
            state.batch.lastError = outcome.error || "翻译失败";
          } else {
            const translated = outcome.text;
          if (nonempty(captureDraft(snapshot))) {
            state.batch.skipped += 1;
            state.batch.lastError = "有条目在翻译期间被手动填写，已跳过";
          } else {
            state.capture.drafts.set(snapshot.key, translated);
            state.batch.ok += 1;
            const visibleIndex = state.capture.shown.findIndex((item) => item.key === snapshot.key);
            if (visibleIndex >= 0) {
              const row = ui.captureBody.querySelector(`tr[data-index="${visibleIndex}"]`);
              if (row) {
                const input = row.querySelector('input[data-role="draft"]');
                if (input) input.value = translated;
              }
            }
          }
          }
          state.batch.done += 1;
          updateCaptureSelectionBar();
        }
      });
    } catch (error) {
      state.batch.failed += Math.max(0, snapshots.length - state.batch.done);
      state.batch.lastError = error.message || String(error);
    } finally {
      const cancelled = state.batch.cancelRequested;
      state.batch.active = false;
      state.batch.cancelRequested = false;
      state.batch.message =
        `批量翻译${cancelled ? "已停止" : "完成"}：成功 ${state.batch.ok}，失败 ${state.batch.failed}` +
        (state.batch.skipped ? `，跳过 ${state.batch.skipped}` : "") +
        "。译文只填入捕获列表草稿，尚未加入词典；勾选项已保留，可直接加入公共字典或歧义字典。";
      if (state.page === "capture") renderCaptureList(true);
      updateCaptureSelectionBar();
      showToast(state.batch.message, state.batch.failed > 0 || cancelled);
    }
  }

  function captureAddTarget(item, action) {
    if (action === "add-name" && item.kind === "name") {
      if (item.type === "group") {
        return {
          kind: "categories",
          identity: { source: item.source },
          targetKey: `categories\u0000${item.source}`,
          label: "名称字典",
        };
      }
      return {
        kind: "effects",
        identity: { match_name: item.plugin, source: item.source },
        targetKey: `effects\u0000${item.plugin}`,
        label: "名称字典",
      };
    }
    if (action === "add-public" && item.kind !== "name") {
      return {
        kind: "parameters",
        identity: { source: item.source },
        targetKey: `parameters\u0000${item.source}`,
        label: "公共参数字典",
      };
    }
    if (action === "add-ambiguous" && item.kind !== "name") {
      return {
        kind: "ambiguous",
        identity: { plugin: item.plugin, source: item.source },
        targetKey: `ambiguous\u0000${item.plugin}\u0000${item.source}`,
        label: "歧义字典",
      };
    }
    return null;
  }

  function describeCaptureAddSkips(counts) {
    const labels = [];
    if (counts.missing) labels.push(`无译文 ${counts.missing}`);
    if (counts.resolved) labels.push(`已有词典译文 ${counts.resolved}`);
    if (counts.conflict) labels.push(`同原文译文冲突 ${counts.conflict}`);
    if (counts.unchanged) labels.push(`译文无变化 ${counts.unchanged}`);
    return labels.length ? `跳过：${labels.join("、")}` : "";
  }

  async function addCheckedCaptureEntries(action) {
    if (state.batch.active) {
      showToast("批量翻译正在进行，请等待完成或先取消。");
      return;
    }
    if (state.capture.adding || state.saving) {
      showToast("正在写入词典，请稍候。");
      return;
    }
    const tab = state.capture.tab;
    const namesAction = action === "add-name";
    if (namesAction !== (tab === "names")) {
      showToast("当前标签页不支持这个加入操作。", true);
      return;
    }
    const selected = captureMergedItems().filter((item) =>
      state.capture.checked.has(item.key) && captureTabForItem(item) === tab);
    if (!selected.length) {
      showToast("请先勾选要加入词典的候选。", true);
      return;
    }
    const counts = { missing: 0, resolved: 0, conflict: 0, unchanged: 0 };
    const targets = new Map();
    for (const item of selected) {
      if (isCaptureResolved(item)) {
        counts.resolved += 1;
        continue;
      }
      const draft = captureDraft(item).trim();
      if (!draft) {
        counts.missing += 1;
        continue;
      }
      const target = captureAddTarget(item, action);
      if (!target) continue;
      const existing = targets.get(target.targetKey);
      if (existing) {
        if (existing.draft !== draft) {
          counts.conflict += 1;
        } else {
          existing.duplicateKeys.push(item.key);
        }
        continue;
      }
      targets.set(target.targetKey, {
        ...target, draft, itemKey: item.key, duplicateKeys: [],
      });
    }
    if (!targets.size) {
      const detail = describeCaptureAddSkips(counts);
      showToast(`没有可加入的词条${detail ? "：" + detail : "；请先为所选候选填写译文"}。`, true);
      return;
    }
    const prepared = [];
    for (const target of targets.values()) {
      if (setUserFieldRaw(target.kind, target.identity, "zh", target.draft)) {
        prepared.push(target);
      } else {
        counts.unchanged += 1;
      }
    }
    if (!prepared.length) {
      const detail = describeCaptureAddSkips(counts);
      showToast(`没有产生新的词典内容${detail ? "：" + detail : ""}。`, true);
      return;
    }
    rebuildModel();
    updateDirtyUi();
    updateNavCounts();
    state.capture.adding = true;
    updateCaptureSelectionBar();
    try {
      const label = prepared[0].label;
      const skipDetail = describeCaptureAddSkips(counts);
      const message = `已加入${label} ${formatNumber(prepared.length)} 条并应用。` +
        (skipDetail ? `${skipDetail}。` : "");
      const result = await saveAll({ quiet: true, message });
      if (result.saved) {
        for (const target of prepared) {
          state.capture.drafts.delete(target.itemKey);
          for (const key of target.duplicateKeys) state.capture.drafts.delete(key);
          state.capture.checked.delete(target.itemKey);
          for (const key of target.duplicateKeys) state.capture.checked.delete(key);
        }
        refreshCapture({ render: false });
        if (state.page === "capture") renderCapturePage();
      } else if (!result.busy && !result.cancelled) {
        showToast(`词典尚未保存：${result.error || "未知错误"}`, true);
      }
    } finally {
      state.capture.adding = false;
      updateCaptureSelectionBar();
      if (state.page === "capture") renderCaptureList(true);
    }
  }

  function startCapturePolling() {
    if (state.capture.timer) clearInterval(state.capture.timer);
    state.capture.timer = setInterval(() => {
      if (state.saving) return;
      refreshCapture({ render: state.page === "capture" });
    }, 2000);
  }

  // ------------------------------------------------------------ import/export

  function setInlineStatus(element, text, kind) {
    if (!text) return;
    showToast(text, kind === "error" || kind === "warning");
    if (element) {
      element.textContent = text;
      element.className = "inline-status" + (kind ? " " + kind : "");
    }
  }

  function openExternalHttps(rawUrl) {
    try {
      const url = new URL(String(rawUrl || ""));
      if (url.protocol !== "https:" || url.username || url.password ||
          !GITHUB_HOSTS.has(url.hostname)) return false;
      if (!window.cep || !window.cep.util ||
          typeof window.cep.util.openURLInDefaultBrowser !== "function") return false;
      const result = window.cep.util.openURLInDefaultBrowser(url.href);
      return !(result && typeof result.err === "number" && result.err !== 0);
    } catch (_) {
      return false;
    }
  }

  function openFixedExternal(url, label) {
    if (openExternalHttps(url)) return;
    showToast(`无法自动打开浏览器，请手动访问${label ? `“${label}”` : ""}：${url}`, true);
  }

  function refreshExports() {
    let previous = null;
    if (ui.exportFiles.options.length) {
      const option = ui.exportFiles.options[ui.exportFiles.selectedIndex];
      previous = option ? option.dataset.name || null : null;
    }
    const list = [];
    let readError = "";
    try {
      if (fs.existsSync(state.exportsDir)) {
        for (const name of fs.readdirSync(state.exportsDir)) {
          if (!/\.(json|txt|tsv)$/i.test(name)) continue;
          const fullPath = path.join(state.exportsDir, name);
          let stat;
          try {
            stat = fs.statSync(fullPath);
          } catch (_) {
            continue;
          }
          if (!stat.isFile()) continue;
          list.push({ name, size: stat.size, mtime: stat.mtimeMs });
        }
      }
    } catch (error) {
      readError = error.message;
    }
    list.sort((a, b) => b.mtime - a.mtime || compareText(a.name, b.name));
    state.exports = list;
    const fragment = document.createDocumentFragment();
    if (!list.length) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "（没有可导入的文件）";
      fragment.appendChild(option);
    } else {
      for (const [index, entry] of list.entries()) {
        const option = document.createElement("option");
        option.value = String(index);
        option.dataset.name = entry.name;
        option.textContent = `${entry.name} · ${Math.max(1, Math.round(entry.size / 1024))} KB`;
        fragment.appendChild(option);
      }
    }
    ui.exportFiles.replaceChildren(fragment);
    if (list.length) {
      let index = 0;
      if (previous) {
        const found = list.findIndex((entry) => entry.name === previous);
        if (found >= 0) index = found;
      }
      ui.exportFiles.value = String(index);
      ui.importFromExportsBtn.disabled = false;
    } else {
      ui.importFromExportsBtn.disabled = true;
    }
    ui.exportPath.textContent = `导出目录：${state.exportsDir}` +
      (readError ? `（无法读取：${readError}）` : "");
  }

  function exportFileNameStem(scope, range, stamp) {
    return `bae-dictionary-${scope}-${range}-${stamp}`;
  }

  function uniqueExportPath(stem, extension) {
    let candidate = path.join(state.exportsDir, `${stem}.${extension}`);
    let counter = 2;
    while (fs.existsSync(candidate)) {
      candidate = path.join(state.exportsDir, `${stem}-${counter}.${extension}`);
      counter += 1;
    }
    return candidate;
  }

  function exportDictionarySet(pages, range) {
    const dictionaries = {};
    for (const page of pages) {
      if (page === "names") {
        const effects = [];
        const categories = [];
        if (range === "overrides") {
          for (const entry of state.user.effects) {
            effects.push({
              match_name: entry.match_name,
              source: entry.source || entry.match_name,
              ...(entry.zh !== undefined ? { zh: entry.zh } : {}),
              ...(entry.en !== undefined ? { en: entry.en } : {}),
            });
          }
          for (const entry of state.user.categories) {
            categories.push({
              source: entry.source,
              ...(entry.zh !== undefined ? { zh: entry.zh } : {}),
              ...(entry.en !== undefined ? { en: entry.en } : {}),
            });
          }
        } else {
          for (const entry of modelFor("names")) {
            if (entry.type === "effect") {
              effects.push({
                match_name: entry.match_name,
                source: entry.displaySource,
                zh: entry.zh || "",
                en: entry.en || "",
              });
            } else {
              categories.push({ source: entry.source, zh: entry.zh || "", en: entry.en || "" });
            }
          }
        }
        dictionaries.names = { effects, categories };
      } else if (page === "parameters") {
        if (range === "overrides") {
          dictionaries.parameters = state.user.parameters.map((entry) => ({
            source: entry.source,
            ...(entry.zh !== undefined ? { zh: entry.zh } : {}),
            ...(entry.en !== undefined ? { en: entry.en } : {}),
          }));
        } else {
          dictionaries.parameters = modelFor("parameters").map((entry) => ({
            source: entry.source,
            zh: entry.zh || "",
            en: entry.en || "",
            occurrences: entry.occurrences,
            plugins: entry.plugins,
          }));
        }
      } else {
        if (range === "overrides") {
          dictionaries.ambiguous = state.user.ambiguous_parameters.map((entry) => ({
            plugin: entry.plugin,
            source: entry.source,
            ...(entry.zh !== undefined ? { zh: entry.zh } : {}),
            ...(entry.en !== undefined ? { en: entry.en } : {}),
          }));
        } else {
          dictionaries.ambiguous = modelFor("ambiguous").map((entry) => ({
            plugin: entry.plugin,
            source: entry.source,
            zh: entry.zh || "",
            en: entry.en || "",
          }));
        }
      }
    }
    return dictionaries;
  }

  function exportDictionary() {
    const scope = ui.exportScope.value;
    const range = ui.exportRange.value;
    const format = ui.exportFormat.value;
    const pages = scope === "all" ? ["names", "parameters", "ambiguous"] : [scope];
    if (!pages.every((page) => DICT_PAGES.includes(page))) {
      setInlineStatus(ui.exportStatus, "导出范围无效。", "error");
      return;
    }
    try {
      fs.mkdirSync(state.exportsDir, { recursive: true });
      const stamp = timestamp();
      const written = [];
      if (format === "json") {
        const document = Core.exportDocument(exportDictionarySet(pages, range), {
          scope: range,
          exported_at: new Date().toISOString(),
        });
        const file = uniqueExportPath(exportFileNameStem(scope, range, stamp), "json");
        atomicWriteJson(file, document);
        written.push(file);
      } else {
        for (const page of pages) {
          const all = modelFor(page);
          const entries = range === "overrides" ? all.filter((entry) => entry.hasOverride) : all;
          const content = Core.serializeText(page, textEntriesFor(page, entries));
          const file = uniqueExportPath(exportFileNameStem(page, range, stamp), "txt");
          fs.writeFileSync(file, content, "utf8");
          written.push(file);
        }
      }
      setInlineStatus(
        ui.exportStatus,
        `已导出 ${written.length} 个文件（${format === "json" ? "JSON" : "文本"} · ${range === "overrides" ? "仅用户覆盖层" : "完整词典"}）。文本格式只包含中文译文。`,
        "success"
      );
      refreshExports();
      ui.exportPath.textContent = written.join("  ·  ");
      showToast(`已导出 ${written.length} 个文件到 exports 目录。`);
    } catch (error) {
      setInlineStatus(ui.exportStatus, `导出失败：${error.message}`, "error");
    }
  }

  function openExportDirectory() {
    try {
      fs.mkdirSync(state.exportsDir, { recursive: true });
      const child = childProcess.spawn("explorer.exe", [state.exportsDir], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.on("error", (error) => {
        showToast(`无法打开导出目录：${error.message}`, true);
      });
      child.unref();
    } catch (error) {
      showToast(`无法打开导出目录：${error.message}`, true);
    }
  }

  function convertExportDictionaries(dictionaries) {
    const result = {
      hasNames: false, effects: [], categories: [],
      hasParameters: false, parameters: [],
      hasAmbiguous: false, ambiguous: [],
    };
    if (dictionaries.names !== undefined) {
      if (Array.isArray(dictionaries.names)) {
        result.hasNames = true;
        for (const item of dictionaries.names) {
          if (!item || typeof item !== "object") continue;
          if (item.type === "category") result.categories.push(item);
          else result.effects.push(item);
        }
      } else if (dictionaries.names && typeof dictionaries.names === "object") {
        result.hasNames = true;
        const names = dictionaries.names;
        if (names.effects !== undefined) {
          if (!Array.isArray(names.effects)) throw new Error("names.effects 不是数组");
          result.effects = names.effects;
        }
        if (names.categories !== undefined) {
          if (!Array.isArray(names.categories)) throw new Error("names.categories 不是数组");
          result.categories = names.categories;
        }
      } else {
        throw new Error("导入文件中的 names 格式无效");
      }
    }
    if (dictionaries.parameters !== undefined) {
      if (!Array.isArray(dictionaries.parameters)) throw new Error("导入文件中的 parameters 不是数组");
      result.hasParameters = true;
      result.parameters = dictionaries.parameters;
    }
    if (dictionaries.ambiguous !== undefined) {
      if (!Array.isArray(dictionaries.ambiguous)) throw new Error("导入文件中的 ambiguous 不是数组");
      result.hasAmbiguous = true;
      result.ambiguous = dictionaries.ambiguous;
    }
    return result;
  }

  function convertTextImport(parsed) {
    const result = {
      hasNames: false, effects: [], categories: [],
      hasParameters: false, parameters: [],
      hasAmbiguous: false, ambiguous: [],
    };
    if (parsed.kind === "names") {
      result.hasNames = true;
      for (const entry of parsed.entries) {
        if (entry.type === "category") result.categories.push(entry);
        else result.effects.push(entry);
      }
    } else if (parsed.kind === "parameters") {
      result.hasParameters = true;
      result.parameters = parsed.entries;
    } else {
      result.hasAmbiguous = true;
      result.ambiguous = parsed.entries;
    }
    return result;
  }

  function applyImportedField(kind, identity, item, field) {
    if (Object.prototype.hasOwnProperty.call(item, field) && typeof item[field] === "string") {
      return setUserFieldRaw(kind, identity, field, item[field]);
    }
    return false;
  }

  function applyImportedNames(data, problems) {
    for (const item of data.effects) {
      if (!item || typeof item !== "object" || !nonempty(item.match_name)) {
        problems.push("效果名称");
        continue;
      }
      const matchName = item.match_name.trim();
      const builtin = state.builtin.effects.get(matchName);
      const identity = {
        match_name: matchName,
        source: builtin ? builtin.source : (nonempty(item.source) ? item.source.trim() : matchName),
      };
      applyImportedField("effects", identity, item, "zh");
      applyImportedField("effects", identity, item, "en");
    }
    for (const item of data.categories) {
      if (!item || typeof item !== "object" || !nonempty(item.source)) {
        problems.push("分组名称");
        continue;
      }
      const identity = { source: item.source.trim() };
      applyImportedField("categories", identity, item, "zh");
      applyImportedField("categories", identity, item, "en");
    }
  }

  function applyImportedParameters(items, problems) {
    for (const item of items) {
      if (!item || typeof item !== "object" || !nonempty(item.source)) {
        problems.push("公共参数");
        continue;
      }
      const identity = { source: item.source.trim() };
      applyImportedField("parameters", identity, item, "zh");
      applyImportedField("parameters", identity, item, "en");
    }
  }

  function applyImportedAmbiguous(items, problems) {
    for (const item of items) {
      if (!item || typeof item !== "object") {
        problems.push("歧义参数");
        continue;
      }
      const plugin = (nonempty(item.plugin) ? item.plugin : item.match_name || "").trim();
      if (!plugin || !nonempty(item.source)) {
        problems.push("歧义参数");
        continue;
      }
      const identity = { plugin, source: item.source.trim() };
      applyImportedField("ambiguous", identity, item, "zh");
      applyImportedField("ambiguous", identity, item, "en");
    }
  }

  async function importDictionaryText(text, filename) {
    if (typeof text !== "string" || !text.trim()) throw new Error("文件为空");
    if (text.length > 16 * 1024 * 1024) throw new Error("文件超过 16 MB，无法导入");
    const trimmed = text.replace(/^\uFEFF/, "");
    let data;
    if (/^\s*\{/.test(trimmed)) {
      let document;
      try {
        document = JSON.parse(trimmed);
      } catch (error) {
        throw new Error(`JSON 解析失败：${error.message}`);
      }
      let dictionaries;
      try {
        dictionaries = Core.entriesFromExport(document);
      } catch (error) {
        throw new Error(error.message);
      }
      data = convertExportDictionaries(dictionaries);
    } else {
      let parsed;
      try {
        parsed = Core.parseText(trimmed);
      } catch (error) {
        throw new Error(error.message);
      }
      data = convertTextImport(parsed);
    }
    if (!data.hasNames && !data.hasParameters && !data.hasAmbiguous) {
      throw new Error("没有识别到名称、公共参数或歧义参数");
    }
    const mode = ui.importMode.value;
    const labels = [];
    if (data.hasNames) labels.push("名称字典");
    if (data.hasParameters) labels.push("公共参数字典");
    if (data.hasAmbiguous) labels.push("歧义字典");
    if (mode === "replace") {
      const ok = window.confirm(
        `替换模式会先清空“${labels.join("、")}”的全部用户覆盖（名称会同时清除效果与分组），然后导入文件内容。此操作不可撤销，是否继续？`
      );
      if (!ok) {
        setInlineStatus(ui.importStatus, "已取消替换导入。", "warning");
        return;
      }
      let cleared = false;
      if (data.hasNames) {
        if (state.user.effects.length || state.user.categories.length) cleared = true;
        state.user.effects = [];
        state.user.categories = [];
      }
      if (data.hasParameters) {
        if (state.user.parameters.length) cleared = true;
        state.user.parameters = [];
      }
      if (data.hasAmbiguous) {
        if (state.user.ambiguous_parameters.length) cleared = true;
        state.user.ambiguous_parameters = [];
      }
      if (cleared) markUserChanged();
    }
    const before = JSON.stringify(normalizeCurrentUser());
    const problems = [];
    if (data.hasNames) applyImportedNames(data, problems);
    if (data.hasParameters) applyImportedParameters(data.parameters, problems);
    if (data.hasAmbiguous) applyImportedAmbiguous(data.ambiguous, problems);
    rebuildModel();
    updateDirtyUi();
    updateNavCounts();
    const after = JSON.stringify(normalizeCurrentUser());
    if (before === after) {
      setInlineStatus(ui.importStatus, `导入 ${filename} 没有产生新的用户覆盖。`, "warning");
      return;
    }
    const parts = [];
    if (data.hasNames) parts.push(`名称 效果 ${data.effects.length} / 分组 ${data.categories.length}`);
    if (data.hasParameters) parts.push(`公共参数 ${data.parameters.length}`);
    if (data.hasAmbiguous) parts.push(`歧义参数 ${data.ambiguous.length}`);
    const result = await saveAll({ quiet: true });
    if (problems.length) {
      parts.push(`跳过无效词条 ${problems.length} 条`);
    }
    if (result.saved) {
      if (result.applied) {
        setInlineStatus(ui.importStatus, `已从 ${filename} 导入并应用：${parts.join("；")}。`, "success");
      } else {
        setInlineStatus(ui.importStatus, `已导入并保存（${parts.join("；")}），但刷新 BAE 失败：${result.error}`, "warning");
      }
    } else {
      setInlineStatus(
        ui.importStatus,
        `导入内容已载入草稿，但保存失败：${result.error || (result.cancelled ? "已取消" : "未知错误")}`,
        "error"
      );
    }
  }

  function readPickedFile(file) {
    if (file && typeof file.path === "string" && file.path) {
      return Promise.resolve(fs.readFileSync(file.path, "utf8"));
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("无法读取所选文件"));
      reader.readAsText(file, "utf-8");
    });
  }

  async function importFromPicker(file) {
    try {
      const text = await readPickedFile(file);
      await importDictionaryText(text, file.name || "所选文件");
    } catch (error) {
      setInlineStatus(ui.importStatus, `导入失败：${error.message}`, "error");
    } finally {
      ui.importFileInput.value = "";
    }
  }

  async function importFromExports() {
    const index = Number(ui.exportFiles.value);
    const entry = state.exports[index];
    if (!entry) {
      showToast("没有可导入的导出文件。", true);
      return;
    }
    try {
      const text = fs.readFileSync(path.join(state.exportsDir, entry.name), "utf8");
      await importDictionaryText(text, entry.name);
    } catch (error) {
      setInlineStatus(ui.importStatus, `导入失败：${error.message}`, "error");
    }
  }

  // ------------------------------------------------------------------- save

  function userDirty() {
    const cached = state.dirtyState;
    if (cached.revision === state.userRevision) return cached.dirty;
    // First check after an edit still compares exactly, so reverting a value
    // back to the built-in translation correctly clears the dirty marker.
    const dirty = JSON.stringify(normalizeCurrentUser()) !== state.savedJson;
    state.dirtyState = { revision: state.userRevision, dirty };
    return dirty;
  }

  function textDirty() {
    return Object.values(state.text).some((value) => Boolean(value && value.dirty));
  }

  function applyErrorText(parsed) {
    if (!parsed) return "刷新 BAE 失败";
    return APPLY_ERRORS[parsed.code] || parsed.message || parsed.code || "刷新 BAE 失败";
  }

  async function applyToBae() {
    let flags = 7;
    try {
      if (fs.existsSync(state.settingsPath)) {
        const settings = JSON.parse(fs.readFileSync(state.settingsPath, "utf8"));
        if (settings && settings.schema_version === 3 && Number.isInteger(settings.flags)) {
          flags = settings.flags;
        }
      }
    } catch (_) {
      // Use the enabled default flags when settings.json is absent or unreadable.
    }
    if (!fs.existsSync(helperPath)) throw new Error(`找不到本地助手：${helperPath}`);
    return new Promise((resolve, reject) => {
      childProcess.execFile(
        helperPath,
        ["apply", "--pid", String(process.pid), "--flags", String(flags), "--lang", "zh", "--dll", hookPath],
        { windowsHide: true, timeout: 25000, maxBuffer: 1024 * 1024, encoding: "utf8" },
        (error, stdout, stderr) => {
          const text = String(stdout || "").trim();
          if (text) {
            let parsed = null;
            try { parsed = JSON.parse(text); } catch (_) {}
            if (parsed) {
              if (parsed.ok) resolve(parsed);
              else reject(new Error(applyErrorText(parsed)));
              return;
            }
          }
          if (error) {
            reject(new Error(error.killed ? "刷新 BAE 超时" : (String(stderr || "").trim() || error.message)));
          } else {
            reject(new Error("刷新 BAE 失败：助手没有返回有效结果"));
          }
        }
      );
    });
  }

  async function saveAll(options) {
    const opts = options || {};
    const quiet = Boolean(opts.quiet);
    if (state.saving) return { saved: false, busy: true, error: "正在保存" };
    if (state.batch.active) {
      if (!quiet) showToast("批量翻译正在进行，请等待完成或先取消后再保存。");
      return { saved: false, busy: true, error: "正在批量翻译" };
    }
    if (DICT_PAGES.includes(state.page) && state.view[state.page] === "text") {
      if (!applyTextFromEditor(state.page, { quiet: true })) {
        if (!quiet) showToast("文本模式中有格式错误，未保存。", true);
        return { saved: false, error: "text" };
      }
    }
    if (state.userInvalid &&
        !window.confirm("当前 user.json 格式有误。继续保存会把它重写为有效格式，是否继续？")) {
      return { saved: false, cancelled: true };
    }
    const normalized = normalizeCurrentUser();
    const serialized = JSON.stringify(normalized);
    state.saving = true;
    if (ui.saveAllBtn) ui.saveAllBtn.disabled = true;
    updateDirtyUi();
    try {
      fs.mkdirSync(state.dataDir, { recursive: true });
      atomicWriteJson(state.userPath, normalized);
    } catch (error) {
      state.saving = false;
      if (ui.saveAllBtn) ui.saveAllBtn.disabled = false;
      updateDirtyUi();
      showToast(`写入 user.json 失败：${error.message}`, true);
      return { saved: false, error: error.message };
    }
    state.user = normalized;
    state.deleteUndoStack = [];
    state.userInvalid = false;
    state.migrationPending = false;
    state.savedJson = serialized;
    state.dirtyState = { revision: state.userRevision, dirty: false };
    state.notes = [];
    hideBanner();
    rebuildModel();
    updateNavCounts();
    if (DICT_PAGES.includes(state.page)) {
      if (state.view[state.page] === "text") renderTextChrome(state.page);
      else {
        renderList();
        renderEditForm();
      }
    }
    renderCurrentPage();
    let applied = false;
    let applyError = null;
    try {
      await applyToBae();
      applied = true;
    } catch (error) {
      applyError = error.message || String(error);
      showBanner(`user.json 已保存，但刷新 BAE 失败：${applyError}。可以再次点击“保存更改”重试。`, "warn");
    }
    state.saving = false;
    if (ui.saveAllBtn) ui.saveAllBtn.disabled = false;
    updateDirtyUi();
    updateNavCounts();
    renderCurrentPage();
    if (opts.message) {
      showToast(applied ? opts.message : `词典已保存，但刷新 BAE 失败：${applyError}`, !applied);
    } else if (!applied) {
      showToast(`词典已保存，但刷新 BAE 失败：${applyError}`, true);
    } else if (!quiet) {
      showToast("已保存并刷新 BAE。");
    }
    return { saved: true, applied, error: applied ? null : applyError };
  }

  function closeEditor() {
    if (state.saving) {
      showToast("正在保存，请稍候。");
      return;
    }
    if (state.batch.active) {
      showToast("批量翻译正在进行，请等待完成或先取消后再关闭。");
      return;
    }
    if (DICT_PAGES.includes(state.page) && state.view[state.page] === "text") {
      if (!applyTextFromEditor(state.page, { quiet: false })) return;
    }
    if (userDirty() && !window.confirm("有尚未保存的词典更改，确定放弃并关闭？")) return;
    if (apiFormDirty() && !window.confirm("API 配置尚未保存，确定放弃并关闭？")) return;
    if (state.userInvalid && !window.confirm("当前 user.json 格式有误，尚未修复；确定关闭？")) return;
    try {
      window.__adobe_cep__.closeExtension();
    } catch (_) {
      window.close();
    }
  }

  // ---------------------------------------------------------- capture help

  function openCaptureHelp() {
    state.helpFocus = document.activeElement;
    renderCaptureStatus();
    ui.captureHelpModal.hidden = false;
    setTimeout(() => {
      try { ui.captureHelpCloseBtn.focus(); } catch (_) {}
    }, 0);
  }

  function closeCaptureHelp(restoreFocus) {
    ui.captureHelpModal.hidden = true;
    if (restoreFocus !== false && state.helpFocus && state.helpFocus.isConnected) {
      try { state.helpFocus.focus(); } catch (_) {}
    }
    state.helpFocus = null;
  }

  // ------------------------------------------------------------- plugin modal

  function updatePluginSelectionUi() {
    const selected = state.pluginSelected ? state.pluginMap.get(state.pluginSelected) : null;
    ui.pluginSelectedLabel.textContent = selected
      ? `已选择：${selected.name || selected.key}` +
        (selected.name && selected.name !== selected.key ? ` · ${selected.key}` : "") +
        (selected.category ? ` · ${selected.category}` : "")
      : "尚未选择插件/效果";
    ui.pluginSelectedLabel.className = "modal-selected" + (selected ? " selected" : "");
    ui.pluginConfirmBtn.disabled = !selected;
  }

  function renderPluginList() {
    ensurePluginsLoaded();
    const loading = state.pluginsLoading && !state.pluginsLoaded;
    const needle = ui.pluginSearch.value.trim().toLowerCase();
    const tokens = needle.split(/\s+/).filter(Boolean);
    let list = state.pluginList;
    if (tokens.length) {
      list = list.filter((plugin) => {
        const haystack = [plugin.name, plugin.key, plugin.category, plugin.file]
          .join("\n");
        return Core.searchTextMatches(haystack, tokens);
      });
    }
    const shown = list.slice(0, 300);
    state.pluginShown = shown;
    const fragment = document.createDocumentFragment();
    for (const [index, plugin] of shown.entries()) {
      const item = document.createElement("div");
      item.className = "plugin-item";
      item.tabIndex = 0;
      item.setAttribute("role", "option");
      item.dataset.index = String(index);
      const selected = plugin.key === state.pluginSelected;
      item.setAttribute("aria-selected", String(selected));
      if (selected) item.classList.add("selected");
      item.appendChild(makeElement("span", "plugin-name", plugin.name || plugin.key));
      const meta = [plugin.key];
      if (plugin.category) meta.push(plugin.category);
      meta.push(plugin.file || (plugin.detected ? "本机插件" : "内置词典"));
      item.appendChild(makeElement("span", "plugin-meta", meta.join(" · ")));
      fragment.appendChild(item);
    }
    ui.pluginList.replaceChildren(fragment);
    if (!shown.length) {
      const empty = makeElement("div", "plugin-empty");
      empty.textContent = loading
        ? "正在后台读取本机插件索引，完成后会自动刷新列表…"
        : tokens.length
          ? "没有匹配的插件/效果。请尝试更短的名称或 match_name。"
          : (state.pluginsError || "没有检测到本机插件，也没有可用的内置效果。");
      ui.pluginList.appendChild(empty);
    }
    ui.pluginCount.textContent = loading
      ? "正在读取本机插件索引…"
      : `共 ${formatNumber(list.length)} 个插件/效果` +
        (list.length > shown.length ? " · 仅显示前 300 个" : "");
  }

  function selectPluginByIndex(index) {
    const plugin = state.pluginShown[index];
    if (!plugin) return;
    state.pluginSelected = plugin.key;
    for (const row of ui.pluginList.children) {
      if (!row.dataset || row.dataset.index === undefined) continue;
      const active = Number(row.dataset.index) === index;
      row.classList.toggle("selected", active);
      row.setAttribute("aria-selected", String(active));
    }
    updatePluginSelectionUi();
  }

  function openPluginModal() {
    if (state.page !== "parameters") return;
    if (state.batch.active) {
      showToast("批量翻译正在进行，请等待完成或先取消。");
      return;
    }
    if (state.dictBatchAdding || state.saving) {
      showToast("正在写入词典，请稍候。");
      return;
    }
    const checked = [...state.checked.parameters]
      .map((key) => findModelEntry("parameters", key))
      .filter(Boolean);
    if (!checked.length) {
      showToast("请先勾选要加入歧义字典的公共词条。", true);
      return;
    }
    const entries = checked.filter((entry) => nonempty(entry.zh))
      .map((entry) => ({
        source: entry.source, zh: entry.zh, en: entry.en, key: entry.key,
      }));
    if (!entries.length) {
      showToast("所选的公共词条都没有中文译文；请先填写译文。", true);
      return;
    }
    const skipped = checked.length - entries.length;
    ensurePluginsLoaded();
    state.pluginForEntry = { entries, skipped };
    state.pluginSelected = null;
    state.pluginShown = [];
    state.modalFocus = document.activeElement;
    ui.pluginModalHint.textContent =
      `将所选 ${formatNumber(entries.length)} 条公共词条添加为同一个插件/效果特有的译文` +
      (skipped ? `（另有 ${formatNumber(skipped)} 条没有译文，将跳过）` : "") +
      `。列表来自本机 BAE 的插件扫描结果，可搜索名称、match_name、分类或文件名。`;
    ui.pluginSearch.value = "";
    ui.pluginModal.hidden = false;
    renderPluginList();
    updatePluginSelectionUi();
    setTimeout(() => {
      try { ui.pluginSearch.focus(); } catch (_) {}
    }, 0);
  }

  function closePluginModal(restoreFocus) {
    ui.pluginModal.hidden = true;
    state.pluginForEntry = null;
    state.pluginSelected = null;
    state.pluginShown = [];
    if (restoreFocus !== false && state.modalFocus && state.modalFocus.isConnected) {
      try { state.modalFocus.focus(); } catch (_) {}
    }
    state.modalFocus = null;
  }

  function configureEntryModal() {
    const page = state.entryModal.page;
    if (!ui.entryModal || !DICT_PAGES.includes(page)) return;
    const type = page === "names" ? ui.entryTypeSelect.value : "";
    ui.entryTypeField.hidden = page !== "names";
    let showSource = false;
    let sourceLabel = "显示原文";
    let sourcePlaceholder = "";
    if (page === "names" && type === "category") {
      ui.entryModalTitle.textContent = "手动新增分组名称";
      ui.entryModalHint.textContent = "分组按原始分组 key 唯一确定。";
      ui.entryKeyLabel.textContent = "分组 key";
      ui.entryKeyInput.placeholder = "例如 BCC Blur";
    } else if (page === "names") {
      ui.entryModalTitle.textContent = "手动新增效果名称";
      ui.entryModalHint.textContent = "效果按 match_name 唯一确定。";
      ui.entryKeyLabel.textContent = "match_name（效果身份）";
      ui.entryKeyInput.placeholder = "例如 S_Glow";
      showSource = true;
      sourceLabel = "显示原文（可选）";
      sourcePlaceholder = "留空时使用内置原文或 match_name";
    } else if (page === "parameters") {
      ui.entryModalTitle.textContent = "手动新增公共参数";
      ui.entryModalHint.textContent = "公共参数按原始英文 source 唯一确定，所有插件共用。";
      ui.entryKeyLabel.textContent = "参数原文（source）";
      ui.entryKeyInput.placeholder = "例如 Brightness";
    } else {
      ui.entryModalTitle.textContent = "手动新增歧义参数";
      ui.entryModalHint.textContent = "仅在指定插件/效果中覆盖公共参数译文。";
      ui.entryKeyLabel.textContent = "插件/效果 match_name";
      ui.entryKeyInput.placeholder = "例如 S_Glow";
      showSource = true;
      sourceLabel = "参数原文（source）";
      sourcePlaceholder = "例如 Brightness";
    }
    ui.entrySourceField.hidden = !showSource;
    ui.entrySourceLabel.textContent = sourceLabel;
    ui.entrySourceInput.placeholder = sourcePlaceholder;
    if (ui.entryPickKeyBtn) {
      ui.entryPickKeyBtn.textContent = page === "parameters"
        ? "选择待翻译项"
        : (page === "names" && type === "category")
          ? "选择分组"
          : page === "ambiguous" ? "选择本机效果" : "选择已知效果";
    }
    if (ui.entryPickSourceBtn) ui.entryPickSourceBtn.hidden = page !== "ambiguous";
  }

  function entryPickerOptions(target) {
    const page = state.entryModal.page;
    const options = [];
    const seen = new Set();
    const add = (value, label, hint, search, sourceName) => {
      const key = asText(value).trim();
      if (!key || seen.has(key)) return;
      seen.add(key);
      const text = asText(label) || key;
      const meta = asText(hint);
      options.push({
        value: key,
        label: text,
        hint: meta,
        search: [key, text, meta, asText(search)].filter(Boolean).join("\n"),
        sourceName: asText(sourceName),
      });
    };
    if (target === "key" && page === "names" && ui.entryTypeSelect.value === "category") {
      for (const item of unresolvedCaptureItems("names")) {
        if (item.type === "group") add(item.source, item.source, "待翻译分组", item.category, "");
      }
      for (const entry of state.model.names) {
        if (entry.type !== "category") continue;
        add(entry.source, entry.source, `已有分组${entry.zh ? ` · ${entry.zh}` : ""}`, entry.zh, "");
      }
    } else if (target === "key" && (page === "names" || page === "ambiguous")) {
      for (const item of unresolvedCaptureItems("names")) {
        if (item.type === "group") continue;
        const info = pluginInfo(item.plugin);
        add(
          item.plugin,
          info.name || item.effectName || item.plugin,
          `待翻译效果 · ${item.effectName || item.source}`,
          [item.source, item.effectName, info.category, info.file].join("\n"),
          item.effectName || item.source
        );
      }
      ensurePluginsLoaded();
      for (const plugin of state.pluginList) {
        add(
          plugin.key,
          plugin.name || plugin.key,
          [plugin.category, plugin.file || (plugin.detected ? "本机插件" : "内置词典")]
            .filter(Boolean).join(" · "),
          [plugin.name, plugin.category, plugin.file].join("\n"),
          plugin.name || plugin.key
        );
      }
    } else if (target === "key" && page === "parameters") {
      for (const item of unresolvedCaptureItems("parameters")) {
        const info = pluginInfo(item.plugin);
        add(
          item.source,
          item.source,
          `${CAPTURE_KIND_LABELS[item.kind] || item.kind} · ${info.name || item.plugin || "来源未知"}`,
          [item.plugin, info.name, CAPTURE_KIND_LABELS[item.kind]].join("\n"),
          ""
        );
      }
    } else if (target === "source" && page === "ambiguous") {
      for (const entry of state.model.parameters) {
        add(entry.source, entry.source, entry.zh || "公共参数", entry.zh || "", "");
      }
      for (const item of unresolvedCaptureItems("parameters")) {
        const info = pluginInfo(item.plugin);
        add(
          item.source,
          item.source,
          `待翻译${CAPTURE_KIND_LABELS[item.kind] || ""} · ${info.name || item.plugin || "来源未知"}`,
          [item.plugin, info.name, CAPTURE_KIND_LABELS[item.kind]].join("\n"),
          ""
        );
      }
    }
    return options;
  }

  function updatePickerSelectionUi() {
    const selected = state.picker.selected;
    for (const row of ui.pickerList.children) {
      if (!row.dataset || row.dataset.index === undefined) continue;
      const option = state.picker.shown[Number(row.dataset.index)];
      const active = Boolean(option && option.value === selected);
      row.classList.toggle("selected", active);
      row.setAttribute("aria-selected", String(active));
    }
    const option = state.picker.options.find((item) => item.value === selected) || null;
    ui.pickerSelectedLabel.textContent = option
      ? `已选择：${option.label}${option.hint ? ` · ${option.hint}` : ""}`
      : "尚未选择";
    ui.pickerConfirmBtn.disabled = !option;
  }

  function renderPickerList() {
    const needle = ui.pickerSearch.value.trim().toLowerCase();
    const tokens = needle.split(/\s+/).filter(Boolean);
    let list = state.picker.options;
    if (tokens.length) {
      list = list.filter((option) => Core.searchTextMatches(option.search, tokens));
      const scored = list.map((option, index) => {
        const value = option.value.toLowerCase();
        const label = option.label.toLowerCase();
        const score = value === needle || label === needle ? 0
          : value.startsWith(needle) || label.startsWith(needle) ? 1 : 2;
        return { option, index, score };
      });
      scored.sort((left, right) => left.score - right.score || left.index - right.index);
      list = scored.map((item) => item.option);
    }
    const shown = list.slice(0, 300);
    state.picker.shown = shown;
    const fragment = document.createDocumentFragment();
    for (const [index, option] of shown.entries()) {
      const item = document.createElement("div");
      item.className = "plugin-item";
      item.tabIndex = 0;
      item.setAttribute("role", "option");
      item.dataset.index = String(index);
      item.dataset.value = option.value;
      const selected = option.value === state.picker.selected;
      item.setAttribute("aria-selected", String(selected));
      if (selected) item.classList.add("selected");
      item.appendChild(makeElement("span", "plugin-name", option.label));
      if (option.hint) item.appendChild(makeElement("span", "plugin-meta", option.hint));
      fragment.appendChild(item);
    }
    ui.pickerList.replaceChildren(fragment);
    if (!shown.length) {
      const empty = makeElement("div", "plugin-empty");
      empty.textContent = tokens.length
        ? "没有匹配的条目。请尝试更短的关键词，或关闭列表直接手动填写。"
        : "没有可从列表选择的条目，可直接在上述输入框填写。";
      ui.pickerList.appendChild(empty);
    }
    ui.pickerCount.textContent =
      `共 ${formatNumber(list.length)} 项` +
      (list.length > shown.length ? " · 仅显示前 300 项" : "") +
      " · 可直接选择或搜索";
    updatePickerSelectionUi();
  }

  function selectPickerIndex(index) {
    const option = state.picker.shown[index];
    if (!option) return;
    state.picker.selected = option.value;
    updatePickerSelectionUi();
  }

  function openEntryPicker(target) {
    if (!ui.pickerModal || !ui.entryModal || ui.entryModal.hidden) return;
    const page = state.entryModal.page;
    if (!DICT_PAGES.includes(page)) return;
    if (target === "source" && page !== "ambiguous") return;
    const options = entryPickerOptions(target);
    state.picker.target = target;
    state.picker.options = options;
    state.picker.shown = [];
    state.picker.selected = null;
    state.picker.focus = document.activeElement;
    ui.pickerTitle.textContent = target === "source"
      ? "选择参数原文（source）"
      : page === "parameters" ? "选择待翻译参数"
        : page === "names" && ui.entryTypeSelect.value === "category"
          ? "选择分组 key"
          : page === "ambiguous" ? "选择插件/效果 match_name" : "选择效果 match_name";
    ui.pickerHint.textContent = target === "source"
      ? "可从现有公共参数或尚未翻译的捕获候选中选择，仍可在原输入框手动修改。"
      : page === "parameters"
        ? "列出来自自动捕获缓存、当前尚无译文的参数/选项/按钮原文。"
        : page === "names" && ui.entryTypeSelect.value === "category"
          ? "列出待翻译分组和已有分组 key。"
          : "从本机已扫描效果和已知内置效果中选择，避免手写 match_name 出错。";
    ui.pickerSearch.value = "";
    ui.pickerModal.hidden = false;
    renderPickerList();
    setTimeout(() => {
      try { ui.pickerSearch.focus(); } catch (_) {}
    }, 0);
  }

  function closeEntryPicker(restoreFocus) {
    if (!ui.pickerModal) return;
    ui.pickerModal.hidden = true;
    if (restoreFocus !== false && state.picker.focus && state.picker.focus.isConnected) {
      try { state.picker.focus.focus(); } catch (_) {}
    }
    state.picker.target = null;
    state.picker.options = [];
    state.picker.shown = [];
    state.picker.selected = null;
    state.picker.focus = null;
  }

  function confirmEntryPicker() {
    const option = state.picker.options.find((item) => item.value === state.picker.selected);
    if (!option || !state.entryModal.page) return;
    const page = state.entryModal.page;
    const target = state.picker.target;
    if (target === "source") {
      ui.entrySourceInput.value = option.value;
    } else if (target === "key") {
      ui.entryKeyInput.value = option.value;
      if (page === "names" && ui.entryTypeSelect.value === "effect" &&
          !ui.entrySourceInput.value.trim() && option.sourceName) {
        ui.entrySourceInput.value = option.sourceName;
      }
    }
    setEntryModalError("");
    closeEntryPicker(true);
  }

  function setEntryModalError(message) {
    if (!ui.entryModalError) return;
    ui.entryModalError.textContent = message || "";
    ui.entryModalError.hidden = !message;
  }

  function openEntryModal() {
    const page = state.page;
    if (!DICT_PAGES.includes(page)) return;
    if (state.batch.active) {
      showToast("批量翻译正在进行，请等待完成或先取消。", true);
      return;
    }
    if (state.dictBatchAdding || state.saving) {
      showToast("正在写入词典，请稍候。", true);
      return;
    }
    if (state.view[page] === "text") {
      showToast("请先切回表格编辑模式，再手动新增词条。", true);
      return;
    }
    state.entryModal.page = page;
    state.entryModal.focus = document.activeElement;
    ui.entryTypeSelect.value = "effect";
    ui.entryKeyInput.value = "";
    ui.entrySourceInput.value = "";
    ui.entryZhInput.value = "";
    setEntryModalError("");
    configureEntryModal();
    ui.entryModal.hidden = false;
    setTimeout(() => {
      try { ui.entryKeyInput.focus(); } catch (_) {}
    }, 0);
  }

  function closeEntryModal(restoreFocus) {
    if (!ui.entryModal) return;
    if (ui.pickerModal && !ui.pickerModal.hidden) closeEntryPicker(false);
    ui.entryModal.hidden = true;
    state.entryModal.page = null;
    setEntryModalError("");
    if (restoreFocus !== false && state.entryModal.focus && state.entryModal.focus.isConnected) {
      try { state.entryModal.focus.focus(); } catch (_) {}
    }
    state.entryModal.focus = null;
  }

  function revealDictionaryEntry(page, key) {
    if (!DICT_PAGES.includes(page)) return;
    state.page = page;
    state.query = "";
    ui.dictSearch.value = "";
    state.filter[page] = "all";
    state.selection[page] = key;
    state.view[page] = "table";
    state.text[page] = null;
    ui.textError.textContent = "";
    renderDictPage();
    const index = selectedRowIndex();
    if (index >= 0) {
      ui.dictTableWrap.scrollTop = Math.max(0, index * DICT_ROW_HEIGHT - 2 * DICT_ROW_HEIGHT);
      renderVirtualRows();
      syncRowSelection();
    }
    renderEditForm();
  }

  function submitEntryModal() {
    const page = state.entryModal.page;
    if (!DICT_PAGES.includes(page)) return;
    const key = ui.entryKeyInput.value.trim();
    const sourceInput = ui.entrySourceInput.value.trim();
    const zh = ui.entryZhInput.value.trim();
    if (!key) {
      setEntryModalError(page === "ambiguous" ? "请填写插件/效果 match_name。" : "请填写词条原文或身份键。");
      ui.entryKeyInput.focus();
      return;
    }
    if (page === "ambiguous" && !sourceInput) {
      setEntryModalError("请填写歧义条目的参数原文（source）。");
      ui.entrySourceInput.focus();
      return;
    }
    if (!zh) {
      setEntryModalError("请填写中文译文。");
      ui.entryZhInput.focus();
      return;
    }
    let kind;
    let identity;
    if (page === "names") {
      if (ui.entryTypeSelect.value === "category") {
        kind = "categories";
        identity = { source: key };
      } else {
        kind = "effects";
        const builtin = state.builtin.effects.get(key);
        identity = {
          match_name: key,
          source: sourceInput || (builtin && builtin.source) || key,
        };
      }
    } else if (page === "parameters") {
      kind = "parameters";
      identity = { source: key };
    } else {
      kind = "ambiguous";
      identity = { plugin: key, source: sourceInput };
    }
    const modelKey = keyFromIdentity(page, identity);
    if (findModelEntry(page, modelKey)) {
      closeEntryModal(false);
      revealDictionaryEntry(page, modelKey);
      showToast("该词条已存在，已为你选中，可直接在右侧编辑。");
      return;
    }
    const wasTombstoned = isTombstoned(kind, identity);
    if (wasTombstoned) removeTombstone(kind, identity);
    let changed = false;
    if (zh) changed = setUserFieldRaw(kind, identity, "zh", zh) || changed;
    if (!changed && !wasTombstoned) {
      setEntryModalError("译文与内置值相同，没有产生新的用户词条。");
      return;
    }
    rebuildModel();
    updateDirtyUi();
    updateNavCounts();
    closeEntryModal(false);
    revealDictionaryEntry(page, modelKey);
    showToast("词条已加入草稿，点击“保存更改”后写入并刷新 BAE。");
  }

  function gotoAmbiguousEntry(key) {
    state.page = "ambiguous";
    state.query = "";
    ui.dictSearch.value = "";
    state.filter.ambiguous = "all";
    state.selection.ambiguous = key;
    state.view.ambiguous = "table";
    state.text.ambiguous = null;
    ui.textError.textContent = "";
    ensurePluginsLoaded();
    renderCurrentPage();
  }

  function confirmAddAmbiguous() {
    const context = state.pluginForEntry;
    const plugin = state.pluginSelected;
    if (!context || !plugin) return;
    let added = 0;
    let existing = 0;
    let unchanged = 0;
    const addedKeys = [];
    for (const entry of context.entries || []) {
      const key = ambiguousPageKey(plugin, entry.source);
      if (findModelEntry("ambiguous", key)) {
        existing += 1;
        continue;
      }
      if (setUserFieldRaw("ambiguous", { plugin, source: entry.source }, "zh", entry.zh)) {
        added += 1;
        addedKeys.push(entry.key);
      } else {
        unchanged += 1;
      }
    }
    for (const key of addedKeys) state.checked.parameters.delete(key);
    rebuildModel();
    updateDirtyUi();
    updateNavCounts();
    closePluginModal(false);
    if (state.page === "parameters") {
      renderList({ preserveScroll: true });
      renderEditForm();
    }
    if (!added) {
      showToast("没有新增歧义词条：所选条目可能已存在或译文与现有内容一致。", true);
      return;
    }
    const skipped = [];
    if (context.skipped) skipped.push(`无译文 ${context.skipped}`);
    if (existing) skipped.push(`已存在 ${existing}`);
    if (unchanged) skipped.push(`无变化 ${unchanged}`);
    showToast(
      `已向歧义字典加入 ${formatNumber(added)} 条草稿` +
      (skipped.length ? `；跳过：${skipped.join("、")}` : "") +
      "。保存更改后生效。"
    );
  }

  // ----------------------------------------------------------------- about

  function renderAbout() {
    ui.aboutVersion.textContent = VERSION;
    const effects = state.model.names.filter((entry) => entry.type === "effect").length;
    const categories = state.model.names.filter((entry) => entry.type === "category").length;
    ui.aboutNames.textContent =
      `${formatNumber(state.model.names.length)} 条（效果 ${formatNumber(effects)} · 分组 ${formatNumber(categories)}）`;
    ui.aboutParameters.textContent = `${formatNumber(state.model.parameters.length)} 条`;
    ui.aboutAmbiguous.textContent = `${formatNumber(state.model.ambiguous.length)} 条`;
    const normalized = normalizeCurrentUser();
    const userCount = normalized.effects.length + normalized.categories.length +
      normalized.parameters.length + normalized.ambiguous_parameters.length;
    ui.aboutUserCount.textContent = `${formatNumber(userCount)} 条` +
      (tombstoneCount() ? ` · 已隐藏内置 ${formatNumber(tombstoneCount())} 条` : "") +
      (state.migrationPending ? "（旧版数据待并入）" : "");
    ui.aboutDataPath.textContent = `用户词典：${state.userPath}`;
    renderUpdateUi();
  }

  // ----------------------------------------------------------------- events

  function bindEvents() {
    if (ui.toastConfirmBtn) ui.toastConfirmBtn.addEventListener("click", hideToast);
    for (const button of document.querySelectorAll(".nav-item[data-page]")) {
      button.addEventListener("click", () => navigate(button.dataset.page));
    }
    ui.saveAllBtn.addEventListener("click", () => { saveAll(); });
    ui.closeBtn.addEventListener("click", closeEditor);
    if (ui.aboutProjectBtn) {
      ui.aboutProjectBtn.addEventListener("click", () => openFixedExternal(PROJECT_REPO_URL, "项目仓库"));
    }
    if (ui.aboutBaeBtn) {
      ui.aboutBaeBtn.addEventListener("click", () => openFixedExternal(BAE_REPO_URL, "BAE 仓库"));
    }
    if (ui.downloadOnlineDictBtn) {
      ui.downloadOnlineDictBtn.addEventListener("click", () => {
        if (state.page === "names" || state.page === "parameters") {
          downloadOnlineDictionary(state.page).catch((error) => {
            showToast(`在线字典下载失败：${error.message || error}`, true);
          });
        }
      });
    }
    if (ui.undoDeletedDictBtn) {
      ui.undoDeletedDictBtn.addEventListener("click", undoLastDeletion);
    }
    if (ui.addDictEntryBtn) {
      ui.addDictEntryBtn.addEventListener("click", openEntryModal);
    }
    if (ui.entryModal) {
      ui.entryCloseBtn.addEventListener("click", () => closeEntryModal(true));
      ui.entryCancelBtn.addEventListener("click", () => closeEntryModal(true));
      ui.entrySubmitBtn.addEventListener("click", submitEntryModal);
      ui.entryPickKeyBtn.addEventListener("click", () => openEntryPicker("key"));
      ui.entryPickSourceBtn.addEventListener("click", () => openEntryPicker("source"));
      ui.entryTypeSelect.addEventListener("change", () => {
        setEntryModalError("");
        configureEntryModal();
      });
      for (const input of [
        ui.entryKeyInput, ui.entrySourceInput, ui.entryZhInput,
      ]) {
        input.addEventListener("input", () => setEntryModalError(""));
      }
      ui.entryModal.addEventListener("click", (event) => {
        if (event.target === ui.entryModal) closeEntryModal(true);
      });
      ui.entryModal.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || !event.target || event.target.tagName !== "INPUT") return;
        event.preventDefault();
        submitEntryModal();
      });
    }
    if (ui.pickerModal) {
      ui.pickerCloseBtn.addEventListener("click", () => closeEntryPicker(true));
      ui.pickerCancelBtn.addEventListener("click", () => closeEntryPicker(true));
      ui.pickerConfirmBtn.addEventListener("click", confirmEntryPicker);
      ui.pickerSearch.addEventListener("input", renderPickerList);
      ui.pickerSearch.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !state.picker.selected && state.picker.shown.length) {
          event.preventDefault();
          selectPickerIndex(0);
        }
      });
      ui.pickerList.addEventListener("click", (event) => {
        const item = event.target.closest(".plugin-item[data-index]");
        if (item) selectPickerIndex(Number(item.dataset.index));
      });
      ui.pickerList.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        const item = event.target.closest(".plugin-item[data-index]");
        if (!item) return;
        event.preventDefault();
        selectPickerIndex(Number(item.dataset.index));
      });
      ui.pickerModal.addEventListener("click", (event) => {
        if (event.target === ui.pickerModal) closeEntryPicker(true);
      });
    }
    if (ui.updateCheckBtn) {
      ui.updateCheckBtn.addEventListener("click", () => {
        checkForUpdates({ auto: false }).catch((error) => {
          showToast(`检查更新失败：${error.message || error}`, true);
        });
      });
    }
    if (ui.updateInstallBtn) {
      ui.updateInstallBtn.addEventListener("click", () => {
        downloadAndInstallUpdate().catch((error) => {
          showToast(`更新失败：${error.message || error}`, true);
        });
      });
    }
    ui.dictSearch.addEventListener("input", () => {
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => {
        if (!DICT_PAGES.includes(state.page) || state.view[state.page] === "text") return;
        state.query = ui.dictSearch.value;
        renderList();
      }, 120);
    });
    ui.dictFilter.addEventListener("change", () => {
      if (!DICT_PAGES.includes(state.page) || state.view[state.page] === "text") return;
      state.filter[state.page] = ui.dictFilter.value;
      renderList();
    });
    ui.viewTableBtn.addEventListener("click", () => {
      if (!DICT_PAGES.includes(state.page) || state.view[state.page] !== "text") return;
      if (!leaveTextMode(state.page, { quiet: false })) return;
      state.text[state.page] = null;
      state.view[state.page] = "table";
      renderDictPage();
      updateDirtyUi();
    });
    ui.viewTextBtn.addEventListener("click", enterTextMode);
    ui.dictText.addEventListener("input", () => {
      if (!DICT_PAGES.includes(state.page)) return;
      const textState = state.text[state.page];
      if (!textState) return;
      textState.content = ui.dictText.value;
      textState.dirty = true;
      ui.textError.textContent = "";
      updateDirtyUi();
    });
    ui.textApplyBtn.addEventListener("click", () => {
      if (!DICT_PAGES.includes(state.page)) return;
      const ok = applyTextFromEditor(state.page, { quiet: false });
      if (ok) {
        ui.textError.textContent = "";
        updateDirtyUi();
      }
    });
    ui.dictBody.addEventListener("click", (event) => {
      if (event.target.closest && event.target.closest(".row-check")) return;
      const row = event.target.closest("tr[data-index]");
      if (row) {
        const index = Number(row.dataset.index);
        toggleDictionaryRowChecked(index);
        selectRowByIndex(index);
      }
    });
    ui.dictBody.addEventListener("change", (event) => {
      const checkbox = event.target.closest
        ? event.target.closest('input[data-role="check"]')
        : null;
      if (!checkbox || state.batch.active || state.capture.adding || state.saving) return;
      const key = checkbox.dataset.key;
      if (checkbox.checked) state.checked[state.page].add(key);
      else state.checked[state.page].delete(key);
      const row = checkbox.closest("tr");
      if (row) row.classList.toggle("checked", checkbox.checked);
      clearDictionaryBatchMessage();
      updateDictionarySelectionBar();
    });
    ui.dictBody.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      if (event.target.closest && event.target.closest("input,button,textarea,select")) return;
      const row = event.target.closest("tr[data-index]");
      if (!row) return;
      event.preventDefault();
      const index = Number(row.dataset.index);
      toggleDictionaryRowChecked(index);
      selectRowByIndex(index);
    });
    ui.dictTableWrap.addEventListener("scroll", scheduleVirtualRender, { passive: true });
    window.addEventListener("resize", scheduleVirtualRender);
    ui.dictCheckVisibleBtn.addEventListener("click", () => {
      if (state.batch.active || !DICT_PAGES.includes(state.page)) return;
      for (const entry of state.listInfo.items) state.checked[state.page].add(entry.key);
      clearDictionaryBatchMessage();
      renderVirtualRows();
      updateDictionarySelectionBar();
    });
    ui.dictCheckClearBtn.addEventListener("click", () => {
      if (state.batch.active || !DICT_PAGES.includes(state.page)) return;
      state.checked[state.page].clear();
      clearDictionaryBatchMessage();
      renderVirtualRows();
      updateDictionarySelectionBar();
    });
    ui.dictBatchTranslateBtn.addEventListener("click", () => {
      translateCheckedDictionaryEntries();
    });
    ui.dictDeleteSelectedBtn.addEventListener("click", deleteCheckedDictionaryEntries);
    ui.dictToAmbigBatchBtn.addEventListener("click", openPluginModal);
    ui.dictToPublicBatchBtn.addEventListener("click", addCheckedAmbiguousToPublic);
    ui.editZh.addEventListener("input", () => handleEditInput("zh"));
    ui.editEn.addEventListener("input", () => handleEditInput("en"));
    ui.editZh.addEventListener("blur", handleEditBlur);
    ui.editEn.addEventListener("blur", handleEditBlur);
    ui.editResetBtn.addEventListener("click", resetSelectedEntry);

    ui.captureToggleBtn.addEventListener("click", toggleCapture);
    ui.captureRefreshBtn.addEventListener("click", () => {
      refreshCapture({ render: false });
      renderCapturePage();
      if (!state.inventory.loaded || state.inventory.error) {
        ensurePluginsLoaded(true);
        showToast("已刷新实时记录，并正在重新提取本机全部插件候选。");
      } else {
        showToast("已刷新自动捕获缓存视图。");
      }
    });
    ui.captureClearBtn.addEventListener("click", clearCapture);
    ui.captureRestoreDeletedBtn.addEventListener("click", restoreDeletedCaptureCandidates);
    ui.captureHelpBtn.addEventListener("click", openCaptureHelp);
    ui.captureHelpCloseBtn.addEventListener("click", () => closeCaptureHelp(true));
    ui.captureHelpDoneBtn.addEventListener("click", () => closeCaptureHelp(true));
    ui.captureHelpModal.addEventListener("click", (event) => {
      if (event.target === ui.captureHelpModal) closeCaptureHelp(true);
    });
    ui.captureTabNames.addEventListener("click", () => setCaptureTab("names"));
    ui.captureTabParams.addEventListener("click", () => setCaptureTab("parameters"));
    ui.captureSearch.addEventListener("input", () => {
      state.capture.query = ui.captureSearch.value;
      renderCaptureList(true);
    });
    ui.captureBody.addEventListener("input", captureDraftInput);
    ui.captureBody.addEventListener("change", (event) => {
      const checkbox = event.target.closest
        ? event.target.closest('input[data-role="check"]')
        : null;
      if (!checkbox || state.batch.active || state.capture.adding || state.saving) return;
      if (checkbox.checked) state.capture.checked.add(checkbox.dataset.key);
      else state.capture.checked.delete(checkbox.dataset.key);
      const row = checkbox.closest("tr");
      if (row) {
        row.classList.toggle("checked", checkbox.checked);
        row.setAttribute("aria-selected", checkbox.checked ? "true" : "false");
      }
      if (state.batch.page === "capture") state.batch.message = "";
      updateCaptureSelectionBar();
    });
    ui.captureBody.addEventListener("click", (event) => {
      if (!event.target.closest) return;
      if (event.target.closest(".row-check, input, textarea, select, button, a, label")) return;
      const row = event.target.closest("tr[data-index]");
      if (row) toggleCaptureRowChecked(Number(row.dataset.index));
    });
    ui.captureBody.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      if (event.target.closest && event.target.closest("input, button, textarea, select, a, label")) return;
      const row = event.target.closest ? event.target.closest("tr[data-index]") : null;
      if (!row) return;
      event.preventDefault();
      toggleCaptureRowChecked(Number(row.dataset.index));
    });
    ui.captureCheckVisibleBtn.addEventListener("click", () => {
      if (state.batch.active || state.capture.adding || state.saving) return;
      for (const item of state.capture.shown) state.capture.checked.add(item.key);
      renderCaptureVirtualRows();
      if (state.batch.page === "capture") state.batch.message = "";
      updateCaptureSelectionBar();
    });
    ui.captureCheckClearBtn.addEventListener("click", () => {
      if (state.batch.active || state.capture.adding || state.saving) return;
      state.capture.checked.clear();
      renderCaptureVirtualRows();
      if (state.batch.page === "capture") state.batch.message = "";
      updateCaptureSelectionBar();
    });
    ui.captureBatchTranslateBtn.addEventListener("click", () => {
      translateCheckedCaptureEntries();
    });
    ui.captureDeleteSelectedBtn.addEventListener("click", deleteSelectedCaptureEntries);
    const bindCaptureAdd = (button, action) => {
      button.addEventListener("click", () => {
        addCheckedCaptureEntries(action).catch((error) => {
          showToast(`批量加入失败：${error.message}`, true);
          state.capture.adding = false;
          updateCaptureSelectionBar();
        });
      });
    };
    bindCaptureAdd(ui.captureAddNamesBtn, "add-name");
    bindCaptureAdd(ui.captureAddPublicBtn, "add-public");
    bindCaptureAdd(ui.captureAddAmbiguousBtn, "add-ambiguous");
    ui.captureTableWrap.addEventListener("scroll", scheduleCaptureVirtualRender, { passive: true });

    for (const input of [ui.apiEndpoint, ui.apiModel, ui.apiKey, ui.apiSystem]) {
      input.addEventListener("input", () => {
        rememberApiForm();
        renderApiPage();
        updateDirtyUi();
        updateNavCounts();
      });
    }
    ui.apiSaveBtn.addEventListener("click", saveApiConfig);
    ui.apiTestBtn.addEventListener("click", () => { apiTestConnection(); });

    ui.exportBtn.addEventListener("click", exportDictionary);
    ui.openExportDirBtn.addEventListener("click", openExportDirectory);
    ui.refreshExportsBtn.addEventListener("click", () => {
      refreshExports();
      setInlineStatus(ui.importStatus, "已刷新导出目录的文件列表。", "");
    });
    ui.importFromExportsBtn.addEventListener("click", () => { importFromExports(); });
    ui.importFileInput.addEventListener("change", () => {
      const file = ui.importFileInput.files && ui.importFileInput.files[0];
      if (file) importFromPicker(file);
    });

    ui.pluginCloseBtn.addEventListener("click", () => closePluginModal(true));
    ui.pluginCancelBtn.addEventListener("click", () => closePluginModal(true));
    ui.pluginConfirmBtn.addEventListener("click", confirmAddAmbiguous);
    ui.pluginSearch.addEventListener("input", renderPluginList);
    ui.pluginSearch.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !state.pluginSelected && state.pluginShown.length) {
        event.preventDefault();
        selectPluginByIndex(0);
      }
    });
    ui.pluginList.addEventListener("click", (event) => {
      const item = event.target.closest(".plugin-item[data-index]");
      if (item) selectPluginByIndex(Number(item.dataset.index));
    });
    ui.pluginList.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const item = event.target.closest(".plugin-item[data-index]");
      if (!item) return;
      event.preventDefault();
      selectPluginByIndex(Number(item.dataset.index));
    });
    ui.pluginModal.addEventListener("click", (event) => {
      if (event.target === ui.pluginModal) closePluginModal(true);
    });

    window.addEventListener("keydown", (event) => {
      if (!ui.pickerModal.hidden) {
        if (event.key === "Escape") {
          event.preventDefault();
          closeEntryPicker(true);
        }
        return;
      }
      if (!ui.entryModal.hidden) {
        if (event.key === "Escape") {
          event.preventDefault();
          closeEntryModal(true);
        }
        return;
      }
      if (!ui.captureHelpModal.hidden) {
        if (event.key === "Escape") {
          event.preventDefault();
          closeCaptureHelp(true);
        }
        return;
      }
      if (!ui.pluginModal.hidden) {
        if (event.key === "Escape") {
          event.preventDefault();
          closePluginModal(true);
        }
        return;
      }
      if (event.defaultPrevented) return;
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && !event.altKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        saveAll();
        return;
      }
      if (modifier && !event.altKey && event.key.toLowerCase() === "f") {
        if (DICT_PAGES.includes(state.page) && state.view[state.page] === "table") {
          event.preventDefault();
          ui.dictSearch.focus();
          ui.dictSearch.select();
        } else if (state.page === "capture") {
          event.preventDefault();
          ui.captureSearch.focus();
          ui.captureSearch.select();
        }
        return;
      }
      if (modifier && !event.altKey && /^[1-7]$/.test(event.key)) {
        event.preventDefault();
        navigate(NAV_PAGES[Number(event.key) - 1]);
      }
    });
    window.addEventListener("beforeunload", (event) => {
      if (state.saving) return;
      if (userDirty() || textDirty() || apiFormDirty()) {
        event.preventDefault();
        event.returnValue = "有尚未保存的更改。";
      }
    });
  }

  // -------------------------------------------------------------- initialize

  function initialize() {
    try {
      if (window.__adobe_cep__ && typeof window.__adobe_cep__.setWindowTitle === "function") {
        window.__adobe_cep__.setWindowTitle(`${PRODUCT} · 词典编辑器`);
      }
    } catch (_) {}
    applyHostTheme();
    try {
      if (window.__adobe_cep__ && typeof window.__adobe_cep__.addEventListener === "function") {
        window.__adobe_cep__.addEventListener("com.adobe.csxs.events.ThemeColorChanged", applyHostTheme);
      }
    } catch (_) {}
    try {
      state.dataDir = resolveDataDirectory();
      state.userPath = path.join(state.dataDir, "user.json");
      state.categoriesPath = path.join(state.dataDir, "categories.json");
      state.settingsPath = path.join(state.dataDir, "settings.json");
      state.apiPath = path.join(state.dataDir, "api.json");
      state.githubMetaPath = path.join(state.dataDir, "online-dictionaries.json");
      state.updateDir = path.join(state.dataDir, "updates");
      state.updateStatusPath = path.join(state.updateDir, "update-status.json");
      state.updateCachePath = path.join(state.dataDir, "update-cache.json");
      state.updateRequestPath = path.join(state.dataDir, "update-request.json");
      state.captureMarker = path.join(state.dataDir, "capture.enabled");
      state.capturePath = path.join(state.dataDir, "capture.jsonl");
      state.captureInventoryPath = path.join(state.dataDir, "capture-inventory.json");
      state.captureExcludedPath = path.join(state.dataDir, "capture-excluded.json");
      state.exportsDir = path.join(state.dataDir, "exports");
      state.pluginsCachePath = resolvePluginsCachePath();
      fs.mkdirSync(state.dataDir, { recursive: true });
      loadCaptureExcluded();
      loadBuiltin();
      loadOnlineMetadata();
    } catch (error) {
      fatal(`词典编辑器无法启动：${error.message}`);
      return;
    }
    loadUser();
    loadApi();
    loadUpdateStatus();
    loadUpdateCache();
    rebuildModel();
    state.savedJson = JSON.stringify(normalizeCurrentUser());
    state.dirtyState = { revision: state.userRevision, dirty: false };
    ui.aboutVersion.textContent = VERSION;
    ui.aboutDataPath.textContent = `用户词典：${state.userPath}`;
    ui.sidePath.textContent = state.dataDir;
    bindEvents();
    consumeUpdateRequest();
    refreshCapture({ render: false });
    renderCurrentPage();
    if (state.userInvalid) {
      showBanner(state.notes.length ? state.notes.join("；") : "user.json 格式有误，当前按空用户词典启动。", "error");
    } else if (state.notes.length) {
      showBanner(state.notes.join("；"), "warn");
    }
    // The AEX scan cache is very large. A native helper extracts its compact
    // index off the UI thread while the editor is already usable.
    ensurePluginsLoaded();
    setInterval(() => {
      loadUpdateCache();
      if (state.page === "about") renderUpdateUi();
    }, 3000);
    setInterval(consumeUpdateRequest, 1200);
    startCapturePolling();
    setInterval(applyHostTheme, 900);
  }

  try {
    initialize();
  } catch (error) {
    fatal(`词典编辑器无法启动：${error.message}`);
  }
})();
