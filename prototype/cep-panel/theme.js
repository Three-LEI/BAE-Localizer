/* global require, process, window */
// Reads BAE's selected skin from preferences.json and exposes its palette as
// CSS variables. Used by the compact toolbar, the dictionary editor and the
// shortcut settings window so every CEP surface follows the active BAE skin.
(function (global) {
  "use strict";

  const hasNode = typeof require === "function" && typeof process === "object";
  const fs = hasNode ? require("fs") : null;
  const path = hasNode ? require("path") : null;
  const fallbackSkinId = "adobe";

  const CSS_VARIABLES = [
    ["--bae-window", "window"],
    ["--bae-panel", "panel"],
    ["--bae-surface", "surface"],
    ["--bae-field", "field"],
    ["--bae-field-hover", "field_hover"],
    ["--bae-row", "row"],
    ["--bae-hover", "hover"],
    ["--bae-pressed", "pressed"],
    ["--bae-control", "control"],
    ["--bae-selected", "selected"],
    ["--bae-border", "border"],
    ["--bae-separator", "separator"],
    ["--bae-title-bar", "title_bar"],
    ["--bae-title-text", "title_text"],
    ["--bae-text-bright", "text_bright"],
    ["--bae-text-strong", "text_strong"],
    ["--bae-text", "text"],
    ["--bae-text-dim", "text_dim"],
    ["--bae-text-disabled", "text_disabled"],
    ["--bae-accent", "accent"],
    ["--bae-accent-hover", "accent_hover"],
    ["--bae-accent-dim", "accent_dim"],
    ["--bae-accent-fill", "accent_fill"],
    ["--bae-accent-fill-hover", "accent_fill_hover"],
    ["--bae-on-accent", "on_accent"],
    ["--bae-playhead", "playhead"],
    ["--bae-success", "success"],
    ["--bae-warning", "warning"],
    ["--bae-error", "error"],
  ];

  const TEXT_TOKENS = new Set([
    "text_bright", "text_strong", "text", "text_dim", "text_disabled", "title_text",
  ]);

  function clonePalette(source) {
    return Object.assign({}, source);
  }

  function hexToRgb(hex) {
    if (typeof hex !== "string" || !/^#[0-9a-fA-F]{6}$/.test(hex)) {
      return null;
    }
    return [
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16),
    ];
  }

  function rgbToHex(rgb) {
    return "#" + rgb.map((value) => {
      const n = Math.max(0, Math.min(255, Math.round(value)));
      return n.toString(16).padStart(2, "0");
    }).join("");
  }

  function relativeLuminance(hex) {
    const rgb = hexToRgb(hex);
    if (!rgb) return null;
    const linear = rgb.map((value) => {
      const channel = value / 255;
      return channel <= 0.04045
        ? channel / 12.92
        : Math.pow((channel + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  }

  function isLightColor(hex) {
    const luminance = relativeLuminance(hex);
    return luminance === null ? false : luminance > 0.4;
  }

  function contrastTextGray(value) {
    const dim = 106;
    const body = 176;
    const brighterBody = 235;
    const strong = 208;
    if (value <= dim) return value;
    if (value <= body) return dim + (value - dim) * (brighterBody - dim) / (body - dim);
    return Math.min(255, brighterBody + (value - body) * (255 - brighterBody) / (strong - body));
  }

  function adjustedGray(hex, appearance, accessible, isTextToken) {
    const rgb = hexToRgb(hex);
    if (!rgb) return hex;
    const spread = Math.max(...rgb) - Math.min(...rgb);
    if (spread > 6) {
      return hex;
    }
    const map = (value) => {
      let v = value;
      if (accessible && isTextToken) {
        v = contrastTextGray(v);
      }
      if (appearance === "dark") {
        return v + (255 - v) * 0.09;
      }
      if (appearance === "light") {
        return 240 - v * 0.8;
      }
      return v;
    };
    return rgbToHex(rgb.map(map));
  }

  function resolveAdobeTheme(palette, appearance, accessible) {
    const result = clonePalette(palette);
    for (const [key, value] of Object.entries(result)) {
      result[key] = adjustedGray(value, appearance, accessible, TEXT_TOKENS.has(key));
    }
    return result;
  }

  function mergeCustomSkin(skins, id, definition) {
    const baseId = definition && skins[definition.base] ? definition.base : "bae";
    const base = skins[baseId];
    if (!base) return null;
    const colors = clonePalette(base.colors);
    if (definition && definition.colors && typeof definition.colors === "object") {
      for (const [key, value] of Object.entries(definition.colors)) {
        if (hexToRgb(value)) {
          colors[key] = value;
        }
      }
    }
    let light = base.light;
    if (definition && typeof definition.light === "boolean") {
      light = definition.light;
    } else if (definition && definition.colors && definition.colors.panel) {
      light = isLightColor(definition.colors.panel);
    }
    return {
      id,
      name: (definition && definition.name) || id,
      name_zh: (definition && definition.name_zh) || "",
      light,
      colors,
    };
  }

  function resolvePalette(preferences, skins) {
    const data = preferences && preferences.data && typeof preferences.data === "object"
      ? preferences.data
      : (preferences && typeof preferences === "object" ? preferences : {});
    const selectedId = typeof data["appearance.skin"] === "string" && data["appearance.skin"]
      ? data["appearance.skin"]
      : fallbackSkinId;
    const appearance = data["appearance.color_theme"] || "darkest";
    const accessible = !!data["appearance.use_accessible_contrast"];

    let skin = null;
    if (selectedId === "adobe") {
      const base = skins.adobe || skins.bae;
      skin = {
        id: "adobe",
        name: base ? base.name : "Adobe",
        light: appearance === "light",
        colors: resolveAdobeTheme(base ? base.colors : {}, appearance, accessible),
      };
    } else if (skins[selectedId]) {
      skin = {
        id: selectedId,
        name: skins[selectedId].name,
        light: skins[selectedId].light,
        colors: clonePalette(skins[selectedId].colors),
      };
    } else {
      const customSkins = data["appearance.custom_skins"];
      const definition = customSkins && typeof customSkins === "object" ? customSkins[selectedId] : null;
      if (definition && typeof definition === "object" && !Array.isArray(definition)) {
        skin = mergeCustomSkin(skins, selectedId, definition);
      }
      if (!skin) {
        const base = skins[fallbackSkinId] || skins.bae;
        skin = {
          id: fallbackSkinId,
          name: base ? base.name : "Adobe",
          light: appearance === "light",
          colors: resolveAdobeTheme(base ? base.colors : {}, appearance, accessible),
        };
      }
    }
    return skin;
  }

  function preferencesPath() {
    if (!hasNode) return null;
    if (process.env.BAE_HOME && String(process.env.BAE_HOME).trim()) {
      return path.join(process.env.BAE_HOME, "config", "preferences.json");
    }
    if (process.env.APPDATA) {
      return path.join(process.env.APPDATA, "BAE", "preferences.json");
    }
    return null;
  }

  function readPreferences() {
    if (!hasNode) return null;
    const filename = preferencesPath();
    if (!filename) return null;
    try {
      if (!fs.existsSync(filename)) return null;
      return JSON.parse(fs.readFileSync(filename, "utf8").replace(/^\uFEFF/, ""));
    } catch (_) {
      return null;
    }
  }

  function hostEnvironment() {
    try {
      return JSON.parse(window.__adobe_cep__.getHostEnvironment());
    } catch (_) {
      return null;
    }
  }

  function hostColors(env) {
    const result = {};
    try {
      const skin = env && env.appSkinInfo;
      const background = skin && (skin.panelBackgroundColorSRGB || skin.panelBackgroundColor);
      const color = background && background.color;
      if (color && [color.red, color.green, color.blue].every(Number.isFinite)) {
        result.panel = rgbToHex([color.red, color.green, color.blue]);
      }
      const highlight = skin && skin.systemHighlightColor;
      if (highlight && [highlight.red, highlight.green, highlight.blue].every(Number.isFinite)) {
        result.highlight = rgbToHex([highlight.red, highlight.green, highlight.blue]);
      }
    } catch (_) {}
    return result;
  }

  function apply() {
    const skins = global.BAE_SKINS || {};
    const preferences = readPreferences();
    const env = hostEnvironment();
    const host = hostColors(env);
    let palette = resolvePalette(preferences, skins);
    const colors = clonePalette(palette.colors || {});

    // preferences.json is written as soon as BAE applies a skin and recovers
    // from an altered file. The CEP host environment is only refreshed when a
    // page opens (or its language changes), so it can lag behind a live skin
    // switch. Use the saved palette while it is readable, and the host values
    // only as a fallback before the first preference is saved.
    if (!preferences) {
      if (host.panel) {
        colors.panel = host.panel;
      }
      if (host.highlight) {
        colors.accent = host.highlight;
      }
    }
    if (!preferences && !host.highlight && palette.id === "adobe" && !colors.accent) {
      colors.accent = "#4096f3";
    }

    const root = document.documentElement;
    if (!root) return null;
    for (const [cssVariable, token] of CSS_VARIABLES) {
      if (colors[token]) {
        root.style.setProperty(cssVariable, colors[token]);
      }
    }
    const panel = colors.panel || "#1d1d1d";
    root.style.setProperty("--bae-panel-bg", panel);
    root.dataset.baeSkin = palette.id;
    root.dataset.baeSkinName = palette.name || palette.id;
    const rgb = hexToRgb(panel);
    const light = rgb ? isLightColor(panel) : !!palette.light;
    root.dataset.baeLight = String(light);
    root.classList.toggle("bae-light", light);
    if (document.body) document.body.classList.toggle("bae-light", light);
    return { id: palette.id, name: palette.name, light, colors };
  }

  global.BaeLocalizerTheme = {
    apply,
    resolvePalette,
    readPreferences,
    preferencesPath,
    cssVariables: CSS_VARIABLES,
  };
})(window);
