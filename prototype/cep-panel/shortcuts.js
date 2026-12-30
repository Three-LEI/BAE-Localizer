/* global require, process, __dirname */
(function () {
  "use strict";

  const el = (id) => document.getElementById(id);
  const ui = {
    closeBtn: el("closeBtn"),
    statusChip: el("statusChip"),
    enableToggle: el("enableToggle"),
    keycapsNames: el("keycapsNames"),
    keycapsParams: el("keycapsParams"),
    recordNames: el("recordNames"),
    recordParams: el("recordParams"),
    resetBtn: el("resetBtn"),
    saveBtn: el("saveBtn"),
    statusHint: el("statusHint"),
    shareNotice: el("shareNotice"),
  };

  if (typeof require !== "function" || typeof process !== "object") {
    ui.statusHint.textContent = "无法启动快捷键窗口：CEP Node 环境不可用。";
    return;
  }

  const fs = require("fs");
  const path = require("path");
  const childProcess = require("child_process");

  const extensionRoot = __dirname;
  const helperPath = path.join(extensionRoot, "bin", "bae-localizer-bridge.exe");
  const ACTIONS = ["names", "params"];
  const ACTION_LABELS = { names: "切换名称汉化", params: "切换参数汉化" };
  const ALLOWED_MODIFIERS = ["ctrl", "alt", "shift"];

  let dataDir;
  let configPath;
  let statusPath;
  let config = defaultConfig();
  let recordingAction = null;
  let dirty = false;
  let savedAt = 0;
  let configInvalid = false;
  let hintOverride = "";
  let hintTimer = null;
  let daemonSpawned = false;

  function defaultConfig() {
    return {
      schema_version: 1,
      enabled: true,
      bindings: [
        { action: "names", modifiers: ["ctrl", "alt"], key: "F9" },
        { action: "params", modifiers: ["ctrl", "alt"], key: "F9" },
      ],
    };
  }

  function resolveDataDirectory() {
    if (process.env.BAE_HOME && String(process.env.BAE_HOME).trim()) {
      return path.join(process.env.BAE_HOME, "data", "BAELocalizer");
    }
    if (process.env.APPDATA) {
      return path.join(process.env.APPDATA, "BAELocalizer");
    }
    throw new Error("无法确定用户配置目录");
  }

  function normalizeKey(value) {
    const key = String(value || "").trim().toUpperCase();
    if (/^[A-Z]$/.test(key) || /^[0-9]$/.test(key) || /^F([1-9]|1[0-2])$/.test(key)) {
      return key;
    }
    return null;
  }

  function normalizeModifiers(list) {
    if (!Array.isArray(list)) {
      return null;
    }
    const lowered = list.map((item) => String(item).toLowerCase());
    const unique = [];
    for (const modifier of ALLOWED_MODIFIERS) {
      if (lowered.includes(modifier)) {
        unique.push(modifier);
      }
    }
    if (lowered.some((item) => !ALLOWED_MODIFIERS.includes(item))) {
      return null;
    }
    return unique;
  }

  function validateConfig(document) {
    if (!document || typeof document !== "object" || Array.isArray(document) ||
        document.schema_version !== 1 || typeof document.enabled !== "boolean" ||
        !Array.isArray(document.bindings)) {
      throw new Error("快捷键配置结构无效");
    }
    const bindings = [];
    const seenActions = new Set();
    for (const raw of document.bindings) {
      if (!raw || typeof raw !== "object" || !ACTIONS.includes(raw.action) ||
          seenActions.has(raw.action)) {
        throw new Error("快捷键项目无效");
      }
      seenActions.add(raw.action);
      const modifiers = normalizeModifiers(raw.modifiers);
      const key = normalizeKey(raw.key);
      if (!modifiers || !key || (!modifiers.includes("ctrl") && !modifiers.includes("alt"))) {
        throw new Error("快捷键至少需要 Ctrl 或 Alt，并使用有效的主键");
      }
      bindings.push({ action: raw.action, modifiers, key });
    }
    if (bindings.length !== ACTIONS.length) {
      throw new Error("快捷键配置不完整");
    }
    bindings.sort((a, b) => ACTIONS.indexOf(a.action) - ACTIONS.indexOf(b.action));
    return { schema_version: 1, enabled: document.enabled, bindings };
  }

  function loadConfig() {
    if (!fs.existsSync(configPath)) {
      config = defaultConfig();
      configInvalid = false;
      return;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(configPath, "utf8").replace(/^\uFEFF/, ""));
      config = validateConfig(parsed);
      configInvalid = false;
    } catch (error) {
      config = defaultConfig();
      configInvalid = true;
      showHint(`现有快捷键配置无效，已显示默认值：${error.message}`, 8000);
    }
  }

  function bindingOf(action) {
    return config.bindings.find((binding) => binding.action === action);
  }

  function renderKeycaps(container, binding) {
    container.textContent = "";
    const parts = binding.modifiers.map((modifier) => {
      if (modifier === "ctrl") return "CTRL";
      if (modifier === "alt") return "ALT";
      return "SHIFT";
    });
    parts.push(binding.key);
    for (const part of parts) {
      const cap = document.createElement("span");
      cap.className = "kbd";
      cap.textContent = part;
      container.appendChild(cap);
    }
  }

  function usingSharedShortcut() {
    const names = bindingOf("names");
    const params = bindingOf("params");
    return names.modifiers.join("+") === params.modifiers.join("+") && names.key === params.key;
  }

  function readDaemonStatus() {
    try {
      if (!fs.existsSync(statusPath)) {
        return null;
      }
      const status = JSON.parse(fs.readFileSync(statusPath, "utf8").replace(/^\uFEFF/, ""));
      if (!status || status.schema_version !== 1 || status.pid !== process.pid) {
        return null;
      }
      return status;
    } catch (_) {
      return null;
    }
  }

  function statusView() {
    if (recordingAction) {
      return { state: "warn", text: "录制中", hint: "请按下组合键；Esc 取消录制。" };
    }
    if (dirty) {
      return { state: "warn", text: "待保存", hint: config.enabled ? "点击“保存设置”后由后台助手注册热键。" : "打开“启用全局快捷键”并保存后生效。" };
    }
    if (configInvalid) {
      return { state: "error", text: "配置无效", hint: "现有快捷键配置无法读取，已显示默认值。点击“保存设置”会重写为有效配置。" };
    }
    if (!config.enabled) {
      return { state: "warn", text: "未启用", hint: "打开“启用全局快捷键”并点击保存后生效。" };
    }
    if (savedAt && Date.now() - savedAt < 1600) {
      return { state: "warn", text: "应用中…", hint: "后台助手正在重新注册快捷键。" };
    }
    const daemon = readDaemonStatus();
    if (!daemon || !Number.isFinite(daemon.updated_at) || Date.now() - daemon.updated_at > 3500) {
      return { state: "warn", text: "未连接", hint: "快捷键助手尚未运行。请保存设置或重新打开主面板。" };
    }
    if (daemon.state === "ready") {
      return {
        state: "ready",
        text: "已生效",
        hint: usingSharedShortcut()
          ? "已注册为共用快捷键：按一次同时切换名称与参数，可在 BAE 任意位置使用。"
          : "两个全局快捷键均已注册，可分别切换名称与参数。",
      };
    }
    if (daemon.state === "partial") {
      const failed = (daemon.bindings || []).filter((item) => !item.registered).map((item) => ACTION_LABELS[item.action]).join("、");
      return { state: "error", text: "快捷键被占用", hint: `以下组合未能注册：${failed || "部分快捷键"}。请更换组合后保存。` };
    }
    if (daemon.state === "invalid") {
      return { state: "error", text: "配置无效", hint: daemon.error || "请恢复默认后重新设置。" };
    }
    if (daemon.state === "no_mapping") {
      return { state: "warn", text: "未连接面板", hint: "请确认主面板已经显示“参数/名称”并连接 BAE。" };
    }
    if (daemon.state === "disabled") {
      return { state: "warn", text: "未启用", hint: "快捷键服务已运行，但全局热键未启用。" };
    }
    return { state: "warn", text: "等待中", hint: "正在等待快捷键服务应用设置。" };
  }

  function render() {
    ui.enableToggle.setAttribute("aria-checked", String(config.enabled));
    renderKeycaps(ui.keycapsNames, bindingOf("names"));
    renderKeycaps(ui.keycapsParams, bindingOf("params"));
    ui.recordNames.classList.toggle("recording", recordingAction === "names");
    ui.recordParams.classList.toggle("recording", recordingAction === "params");
    ui.recordNames.textContent = recordingAction === "names" ? "请按键…" : "录制";
    ui.recordParams.textContent = recordingAction === "params" ? "请按键…" : "录制";
    ui.recordNames.disabled = recordingAction !== null && recordingAction !== "names";
    ui.recordParams.disabled = recordingAction !== null && recordingAction !== "params";
    ui.saveBtn.disabled = recordingAction !== null;
    const shared = usingSharedShortcut();
    ui.shareNotice.dataset.mode = shared ? "shared" : "split";
    ui.shareNotice.textContent = shared
      ? "共用同一快捷键：按一次同时切换“名称”和“参数”。"
      : "已分开设置：“名称”和“参数”各用各的快捷键。";
    const view = statusView();
    ui.statusChip.dataset.state = view.state;
    ui.statusChip.textContent = view.text;
    if (!hintOverride) {
      ui.statusHint.textContent = view.hint;
    }
  }

  function showHint(message, duration) {
    hintOverride = message;
    ui.statusHint.textContent = message;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      hintOverride = "";
      render();
    }, duration || 3200);
  }

  function startDaemon() {
    if (daemonSpawned || !fs.existsSync(helperPath)) {
      return;
    }
    try {
      const child = childProcess.spawn(
        helperPath,
        ["hotkeys", "--pid", String(process.pid)],
        { windowsHide: true, stdio: "ignore" }
      );
      if (child && typeof child.unref === "function") {
        child.unref();
      }
      daemonSpawned = true;
    } catch (_) {}
  }

  function beginRecording(action) {
    recordingAction = action;
    ui.saveBtn.disabled = true;
    render();
  }

  function handleRecordKeydown(event) {
    if (!recordingAction) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      recordingAction = null;
      render();
      return;
    }
    if (["Control", "Alt", "Shift", "Meta"].includes(event.key)) {
      return;
    }
    const modifiers = [];
    if (event.ctrlKey) modifiers.push("ctrl");
    if (event.altKey) modifiers.push("alt");
    if (event.shiftKey) modifiers.push("shift");
    if (!modifiers.includes("ctrl") && !modifiers.includes("alt")) {
      showHint("快捷键至少需要包含 Ctrl 或 Alt。", 2400);
      return;
    }
    const key = normalizeKey(event.key);
    if (!key) {
      showHint("当前仅支持 A–Z、0–9、F1–F12 作为主键。", 2600);
      return;
    }
    const action = recordingAction;
    recordingAction = null;
    const binding = bindingOf(action);
    binding.modifiers = modifiers;
    binding.key = key;
    dirty = true;
    render();
  }

  function saveConfig() {
    if (recordingAction) {
      return;
    }
    const normalized = {
      schema_version: 1,
      enabled: !!config.enabled,
      bindings: ACTIONS.map((action) => {
        const binding = bindingOf(action);
        return { action, modifiers: binding.modifiers, key: binding.key };
      }),
    };
    try {
      const temp = `${configPath}.${process.pid}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(normalized, null, 2) + "\n", "utf8");
      fs.renameSync(temp, configPath);
    } catch (error) {
      showHint(`保存快捷键配置失败：${error.message}`, 5000);
      return;
    }
    config = normalized;
    configInvalid = false;
    dirty = false;
    savedAt = Date.now();
    startDaemon();
    showHint(normalized.enabled ? "已保存，后台助手正在注册快捷键…" : "已保存，全局快捷键未启用。", 2400);
    render();
  }

  function resetDefaults() {
    recordingAction = null;
    config = defaultConfig();
    configInvalid = false;
    dirty = true;
    render();
    showHint("已恢复默认设置；点击“保存设置”后生效。", 2800);
  }

  function initialize() {
    try {
    window.__adobe_cep__.setWindowTitle("BAE插件汉化 · 自定义快捷键");
    } catch (_) {}
    try {
      dataDir = resolveDataDirectory();
      configPath = path.join(dataDir, "shortcuts.json");
      statusPath = path.join(dataDir, "shortcuts-status.json");
      fs.mkdirSync(dataDir, { recursive: true });
    } catch (error) {
      ui.statusHint.textContent = `快捷键窗口无法启动：${error.message}`;
      return;
    }
    loadConfig();
    startDaemon();
    bindEvents();
    render();
    applyTheme();
    setInterval(() => {
      applyTheme();
      render();
    }, 700);
  }

  function applyTheme() {
    try {
      if (window.BaeLocalizerTheme && typeof window.BaeLocalizerTheme.apply === "function") {
        window.BaeLocalizerTheme.apply();
      }
    } catch (_) {
      // Keep the fallback palette from shortcuts-theme.css.
    }
  }

  function bindEvents() {
    ui.closeBtn.addEventListener("click", () => {
      try {
        window.__adobe_cep__.closeExtension();
      } catch (_) {
        window.close();
      }
    });
    ui.enableToggle.addEventListener("click", () => {
      recordingAction = null;
      config.enabled = !config.enabled;
      dirty = true;
      render();
    });
    ui.recordNames.addEventListener("click", () => beginRecording("names"));
    ui.recordParams.addEventListener("click", () => beginRecording("params"));
    ui.saveBtn.addEventListener("click", saveConfig);
    ui.resetBtn.addEventListener("click", resetDefaults);
    window.addEventListener("keydown", handleRecordKeydown, true);
  }

  initialize();
})();
