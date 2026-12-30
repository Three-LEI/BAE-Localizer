/* global require, process, __dirname */
(function () {
  "use strict";

  const btnParams = document.getElementById("btn-params");
  const btnNames = document.getElementById("btn-names");
  const btnEditor = document.getElementById("btn-editor");
  const btnShortcuts = document.getElementById("btn-shortcuts");
  const btnGithub = document.getElementById("btn-github");
  const btnUpdate = document.getElementById("btn-update");
  const versionLabel = document.getElementById("cep-version");
  const Net = window.BaeGithubNet || null;
  const PROJECT_URL = "https://github.com/Three-LEI/BAE-Localizer";
  const CURRENT_VERSION = (() => {
    const match = /(\d+\.\d+\.\d+)/.exec(versionLabel ? versionLabel.textContent : "");
    return match ? match[1] : "0.0.18";
  })();

  if (btnGithub) {
    btnGithub.addEventListener("click", () => {
      try {
        const url = new URL(PROJECT_URL);
        if (url.protocol !== "https:" || url.username || url.password ||
            !window.cep || !window.cep.util ||
            typeof window.cep.util.openURLInDefaultBrowser !== "function") {
          throw new Error("CEP 浏览器接口不可用");
        }
        const result = window.cep.util.openURLInDefaultBrowser(url.href);
        if (result && typeof result.err === "number" && result.err !== 0) {
          throw new Error(`CEP 返回错误 ${result.err}`);
        }
      } catch (error) {
        btnGithub.title = `无法打开浏览器：${error.message || error}`;
        console.warn("BAE Localizer: cannot open GitHub in browser", error);
      }
    });
  }

  if (typeof require !== "function" || typeof process !== "object") {
    for (const button of [btnParams, btnNames, btnEditor, btnShortcuts, btnUpdate]) {
      if (!button) continue;
      button.disabled = true;
    }
    if (btnUpdate) btnUpdate.hidden = true;
    document.body.dataset.compatibility = "unavailable";
    if (versionLabel) {
      versionLabel.title = "当前 CEP 面板版本 · CEP Node 环境不可用；界面仍正常显示。";
    }
    console.error("BAE Localizer: CEP Node environment is unavailable");
    return;
  }

  const fs = require("fs");
  const path = require("path");
  const childProcess = require("child_process");

  const extensionRoot = __dirname;
  const helperPath = path.join(extensionRoot, "bin", "bae-localizer-bridge.exe");
  const hookPath = path.join(extensionRoot, "bin", "bae_label_hook.dll");
  const EDITOR_EXTENSION_ID = "local.bae.localizer.editor";
  const SHORTCUTS_EXTENSION_ID = "local.bae.localizer.shortcuts";

  const FLAG_MASTER = 1;
  const FLAG_NAMES = 2;
  const FLAG_PARAMS = 4;

  const state = {
    flags: FLAG_MASTER | FLAG_NAMES | FLAG_PARAMS,
    busy: false,
    dataDir: null,
    settingsPath: null,
    updateCachePath: null,
    updateRequestPath: null,
    updateAvailable: false,
    updateVersion: "",
    updateChecking: false,
    daemonSpawned: false,
    compatibility: "checking",
    compatibilityMessage: "正在连接当前 BAE 的汉化入口…",
    capabilities: {
      effect_name: false,
      param_label: false,
      popup_options: false,
      button_captions: false,
      browser_names: false,
      timeline_refresh: false,
    },
  };

  const ERROR_TEXT = {
    unsupported_target: "监听目标不是 BAE；汉化暂不可用。",
    target_not_found: "找不到当前 BAE 进程；重新打开面板或重启 BAE 后可重试。",
    target_unreadable: "无法读取当前 BAE 进程信息；汉化暂不可用。",
    mapping_failed: "无法建立汉化状态通道；重新打开面板或重启 BAE 后可重试。",
    mapping_conflict: "汉化状态通道被占用；完全退出并重启 BAE 后可重试。",
    module_scan_failed: "无法检查当前 BAE 组件；汉化暂不可用。",
    injection_failed: "无法连接 BAE 窗口；重新打开面板或重启 BAE 后可重试。",
    injection_timeout: "连接 BAE 窗口超时；重新打开面板或重启 BAE 后可重试。",
    hook_load_failed: "汉化组件加载失败；请确认面板安装完整。",
    hook_export_missing: "汉化组件缺少入口；请重新安装面板。",
    hook_unavailable: "当前 BAE 未识别到可用的标签入口；汉化暂不可用。",
    hook_start_failed: "汉化组件启动超时；重新打开面板或重启 BAE 后可重试。",
    restart_required: "旧版汉化组件仍在运行；完全退出并重启 BAE 后可重试。",
    hook_version_mismatch: "汉化组件版本不匹配；完全退出并重启 BAE 后可重试。",
    invalid_argument: "面板启动参数无效；请重新安装面板。",
    usage: "面板启动参数无效；请重新安装面板。",
  };

  function applyHostTheme() {
    try {
      if (window.BaeLocalizerTheme && typeof window.BaeLocalizerTheme.apply === "function") {
        window.BaeLocalizerTheme.apply();
      }
    } catch (_) {
      // Keep the safe CSS fallback palette if the host theme cannot be read.
    }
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

  function normalizeFlags(flags) {
    const names = (flags & FLAG_NAMES) !== 0;
    const params = (flags & FLAG_PARAMS) !== 0;
    return (names || params ? FLAG_MASTER : 0) | (names ? FLAG_NAMES : 0) | (params ? FLAG_PARAMS : 0);
  }

  function readSettingsFile() {
    try {
      if (!fs.existsSync(state.settingsPath)) {
        return null;
      }
      const parsed = JSON.parse(fs.readFileSync(state.settingsPath, "utf8"));
      if (parsed && parsed.schema_version === 3 && Number.isInteger(parsed.flags)) {
        return { schema_version: 3, flags: normalizeFlags(parsed.flags) };
      }
    } catch (_) {
      // Fall through to the enabled default.
    }
    return null;
  }

  function saveSettings(flags) {
    try {
      const temp = `${state.settingsPath}.${process.pid}.tmp`;
      fs.writeFileSync(
        temp,
        JSON.stringify({ schema_version: 3, flags: normalizeFlags(flags) }, null, 2) + "\n",
        "utf8"
      );
      fs.renameSync(temp, state.settingsPath);
    } catch (_) {
      // Persistence failure must not block live switching.
    }
  }

  function updateSwitch(button, label, active) {
    button.classList.toggle("on", active);
    button.classList.toggle("off", !active);
    button.setAttribute("aria-checked", String(active));
    button.title = `${label}：${active ? "开" : "关"}`;
  }

  function render() {
    const namesOn = (state.flags & FLAG_MASTER) !== 0 && (state.flags & FLAG_NAMES) !== 0;
    const paramsOn = (state.flags & FLAG_MASTER) !== 0 && (state.flags & FLAG_PARAMS) !== 0;
    updateSwitch(btnNames, "名称", namesOn);
    updateSwitch(btnParams, "参数", paramsOn);
    const available = state.compatibility === "full" || state.compatibility === "partial";
    const namesAvailable = available && (state.compatibility === "full" || state.capabilities.effect_name);
    const paramsAvailable = available && (state.compatibility === "full" || state.capabilities.param_label);
    btnNames.disabled = state.busy || !namesAvailable;
    btnParams.disabled = state.busy || !paramsAvailable;
    btnEditor.disabled = state.busy;
    btnShortcuts.disabled = state.busy;
    if (!namesAvailable) {
      btnNames.title = state.compatibility === "checking"
        ? "名称：正在连接汉化组件…"
        : `名称：${state.compatibilityMessage}`;
    }
    if (!paramsAvailable) {
      btnParams.title = state.compatibility === "checking"
        ? "参数：正在连接汉化组件…"
        : `参数：${state.compatibilityMessage}`;
    }
    document.body.dataset.compatibility = state.compatibility;
    if (versionLabel) {
      const versionText = versionLabel.textContent.trim();
      versionLabel.title = state.compatibility === "full"
        ? `当前 CEP 面板版本 ${versionText} · 汉化组件已就绪`
        : `当前 CEP 面板版本 ${versionText} · ${state.compatibilityMessage}`;
    }
  }

  function runHelper(args) {
    return new Promise((resolve, reject) => {
      if (!fs.existsSync(helperPath)) {
        reject(new Error(`找不到本地助手：${helperPath}`));
        return;
      }
      childProcess.execFile(
        helperPath,
        args,
        {
          windowsHide: true,
          timeout: 25000,
          maxBuffer: 1024 * 1024,
          encoding: "utf8",
        },
        (error, stdout) => {
          const text = String(stdout || "").trim();
          if (text) {
            try {
              resolve(JSON.parse(text));
              return;
            } catch (_) {
              // Use the process-level message below.
            }
          }
          reject(new Error(error ? error.message : "本地助手没有返回结果"));
        }
      );
    });
  }

  function reportUnavailable(code, fallback) {
    const message = (code && ERROR_TEXT[code]) ||
      "汉化组件连接失败，汉化暂不可用；面板、词典和快捷键窗口仍可正常使用。";
    state.compatibility = "unavailable";
    state.compatibilityMessage = message;
    state.capabilities = {
      effect_name: false,
      param_label: false,
      popup_options: false,
      button_captions: false,
      browser_names: false,
      timeline_refresh: false,
    };
    console.warn("BAE Localizer:", message, fallback || "");
  }

  function updateCompatibility(result) {
    const compat = result && result.compatibility;
    if (compat && typeof compat.effect_name === "boolean" && typeof compat.param_label === "boolean") {
      state.capabilities = {
        effect_name: compat.effect_name,
        param_label: compat.param_label,
        popup_options: !!compat.popup_options,
        button_captions: !!compat.button_captions,
        browser_names: !!compat.browser_names,
        timeline_refresh: !!compat.timeline_refresh,
      };
      const coreIncomplete = !compat.effect_name || !compat.param_label;
      const timelineIncomplete = !compat.timeline_refresh;
      const expandedIncomplete =
        !compat.popup_options || !compat.button_captions || !compat.browser_names || timelineIncomplete;
      const partial = compat.status === "partial" || coreIncomplete || expandedIncomplete;
      state.compatibility = partial ? "partial" : "full";
      state.compatibilityMessage = coreIncomplete
        ? "当前 BAE 只识别到部分标签入口，未识别的汉化开关暂不可用。"
        : timelineIncomplete
          ? "标签与名称汉化已就绪，但时间轴实时刷新入口未识别；切换后可能需要滚动、折叠后展开或重启 BAE 才会刷新。"
        : expandedIncomplete
          ? "标签与名称汉化已就绪，部分名称或特殊控件入口未识别，对应内容会保持宿主原文。"
        : "汉化组件已就绪，入口由运行时动态识别。";
    } else {
      state.compatibility = "full";
      state.compatibilityMessage = "汉化组件已就绪。";
      state.capabilities = {
        effect_name: true,
        param_label: true,
        popup_options: true,
        button_captions: true,
        browser_names: true,
        timeline_refresh: true,
      };
    }
  }

  async function applyFlags(nextFlags) {
    if (state.busy) {
      return;
    }
    const previousFlags = state.flags;
    const normalized = normalizeFlags(nextFlags);
    state.busy = true;
    state.flags = normalized;
    render();
    saveSettings(normalized);

    try {
      const result = await runHelper([
        "apply",
        "--pid",
        String(process.pid),
        "--flags",
        String(normalized),
        "--lang",
        "zh",
        "--dll",
        hookPath,
      ]);
      if (!result || result.ok !== true) {
        state.flags = previousFlags;
        saveSettings(previousFlags);
        state.busy = false;
        reportUnavailable(result && result.code, result && result.message);
        render();
        return;
      }
      updateCompatibility(result);
      state.busy = false;
      render();
      startHotkeyDaemon();
    } catch (error) {
      state.flags = previousFlags;
      saveSettings(previousFlags);
      state.busy = false;
      reportUnavailable(null, error && error.message ? error.message : String(error));
      render();
    }
  }

  function toggleFlag(bit) {
    if (state.busy) {
      return;
    }
    const current = normalizeFlags(state.flags);
    const next = normalizeFlags(current ^ bit);
    applyFlags(next);
  }

  function openExtension(extensionId) {
    try {
      window.__adobe_cep__.requestOpenExtension(extensionId);
    } catch (_) {
      console.warn("BAE Localizer: cannot open extension window");
    }
  }

  function startHotkeyDaemon() {
    if (state.daemonSpawned || !fs.existsSync(helperPath)) {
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
      state.daemonSpawned = true;
    } catch (_) {
      // Shortcut window shows status and can retry the daemon itself.
    }
  }

  function syncFromSettings() {
    if (state.busy) {
      return;
    }
    const saved = readSettingsFile();
    if (!saved) {
      return;
    }
    const next = saved.flags;
    if (next !== state.flags) {
      state.flags = next;
      render();
    }
  }

  function readJsonFile(pathname) {
    try {
      if (!pathname || !fs.existsSync(pathname)) return null;
      const parsed = JSON.parse(fs.readFileSync(pathname, "utf8").replace(/^\uFEFF/, ""));
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function writeJsonFile(pathname, value) {
    const temp = `${pathname}.${process.pid}.${Date.now()}.tmp`;
    const text = JSON.stringify(value, null, 2) + "\n";
    try {
      fs.writeFileSync(temp, text, "utf8");
      try {
        fs.renameSync(temp, pathname);
      } catch (_) {
        fs.writeFileSync(pathname, text, "utf8");
        try { fs.unlinkSync(temp); } catch (_) {}
      }
    } catch (error) {
      try { fs.unlinkSync(temp); } catch (_) {}
      throw error;
    }
  }

  function syncUpdateFromCache() {
    let manifest = null;
    if (Net && state.updateCachePath) {
      const cache = readJsonFile(state.updateCachePath);
      if (cache && cache.schema_version === 1 && cache.available === true &&
          cache.installing !== true && cache.manifest) {
        try {
          const parsed = Net.parseUpdateManifest(cache.manifest);
          if (Net.isNewerVersion(parsed.version, CURRENT_VERSION)) manifest = parsed;
        } catch (_) {
          manifest = null;
        }
      }
    }
    state.updateAvailable = Boolean(manifest);
    state.updateVersion = manifest ? manifest.version : "";
    if (btnUpdate) {
      btnUpdate.hidden = !manifest;
      btnUpdate.disabled = state.updateChecking;
      btnUpdate.title = manifest
        ? `发现新版本 ${manifest.version}（当前 ${CURRENT_VERSION}）；点击打开编辑器更新`
        : "发现新版本后才显示";
    }
    document.body.classList.toggle("has-update", Boolean(manifest));
  }

  async function checkPanelUpdate() {
    if (!Net || !state.updateCachePath || state.updateChecking) return;
    state.updateChecking = true;
    const now = new Date().toISOString();
    const previous = readJsonFile(state.updateCachePath) || { schema_version: 1 };
    try {
      try {
        writeJsonFile(state.updateCachePath, Object.assign({}, previous, {
          schema_version: 1,
          last_attempt_at: now,
        }));
      } catch (_) {}
      const result = await Net.checkForUpdate(CURRENT_VERSION);
      const manifest = result.manifest;
      writeJsonFile(state.updateCachePath, {
        schema_version: 1,
        checked_at: new Date().toISOString(),
        last_attempt_at: now,
        available: Boolean(result.available),
        latest_version: manifest.version,
        manifest: {
          schema_version: 1,
          version: manifest.version,
          tag: manifest.tag,
          asset: manifest.asset.name,
          size: manifest.asset.size,
          sha256: manifest.asset.sha256,
          published_at: manifest.publishedAt || "",
          notes: manifest.notes || "",
        },
        source: result.source || "",
      });
    } catch (_) {
      // Keep the previous successful result; the timestamp limits retries.
      try {
        const latest = readJsonFile(state.updateCachePath) || previous;
        writeJsonFile(state.updateCachePath, Object.assign({}, latest, {
          schema_version: 1,
          last_attempt_at: now,
        }));
      } catch (_) {}
    } finally {
      state.updateChecking = false;
      syncUpdateFromCache();
    }
  }

  function autoUpdateTick() {
    if (!Net || !state.updateCachePath) {
      syncUpdateFromCache();
      return;
    }
    const cache = readJsonFile(state.updateCachePath) || {};
    const now = Date.now();
    const checkedAt = Date.parse(cache.checked_at || "");
    const attemptedAt = Date.parse(cache.last_attempt_at || "");
    if (Number.isFinite(checkedAt) && now - checkedAt < 24 * 60 * 60 * 1000) {
      syncUpdateFromCache();
      return;
    }
    if (Number.isFinite(attemptedAt) && now - attemptedAt < 60 * 60 * 1000) {
      syncUpdateFromCache();
      return;
    }
    checkPanelUpdate().catch(() => {});
  }

  function requestUpdate() {
    if (!state.updateAvailable || !state.updateRequestPath) return;
    try {
      writeJsonFile(state.updateRequestPath, {
        schema_version: 1,
        requested_at: new Date().toISOString(),
        current_version: CURRENT_VERSION,
        latest_version: state.updateVersion,
      });
    } catch (error) {
      if (btnUpdate) btnUpdate.title = `无法打开更新页面：${error.message || error}`;
      return;
    }
    openExtension(EDITOR_EXTENSION_ID);
  }

  async function initialize() {
    applyHostTheme();
    if (window.__adobe_cep__ && typeof window.__adobe_cep__.addEventListener === "function") {
      window.__adobe_cep__.addEventListener(
        "com.adobe.csxs.events.ThemeColorChanged",
        applyHostTheme
      );
    }
    try {
      state.dataDir = resolveDataDirectory();
      state.settingsPath = path.join(state.dataDir, "settings.json");
      state.updateCachePath = path.join(state.dataDir, "update-cache.json");
      state.updateRequestPath = path.join(state.dataDir, "update-request.json");
      fs.mkdirSync(state.dataDir, { recursive: true });
    } catch (error) {
      reportUnavailable(null, error.message);
      render();
      return;
    }

    const saved = readSettingsFile();
    state.flags = saved ? saved.flags : normalizeFlags(FLAG_MASTER | FLAG_NAMES | FLAG_PARAMS);
    render();

    btnParams.addEventListener("click", () => toggleFlag(FLAG_PARAMS));
    btnNames.addEventListener("click", () => toggleFlag(FLAG_NAMES));
  btnEditor.addEventListener("click", () => openExtension(EDITOR_EXTENSION_ID));
  btnShortcuts.addEventListener("click", () => openExtension(SHORTCUTS_EXTENSION_ID));
    if (btnUpdate) btnUpdate.addEventListener("click", requestUpdate);
    syncUpdateFromCache();
    setTimeout(autoUpdateTick, 1800);
    setInterval(autoUpdateTick, 30 * 60 * 1000);
    setInterval(syncUpdateFromCache, 3000);
    setInterval(() => {
      applyHostTheme();
      syncFromSettings();
    }, 700);

    await applyFlags(state.flags);
  }

  initialize().catch((error) => {
    state.busy = false;
    reportUnavailable(null, error && error.message ? error.message : String(error));
    render();
  });
})();
