/* global require, module, Buffer, URL */
(function (root) {
  "use strict";

  const OWNER = "Three-LEI";
  const REPO = "BAE-Localizer";
  const DICTIONARY_OWNER = "Three-LEI";
  const DICTIONARY_REPO = "BCCandSapphireTranslation";
  const DICTIONARY_FILES = { names: "ZyName.json", parameters: "Replace_Map.json" };
  const ALLOWED_HOSTS = new Set([
    "github.com",
    "api.github.com",
    "raw.githubusercontent.com",
    "cdn.jsdelivr.net",
    "gh-proxy.com",
    "ghproxy.net",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-releases.githubusercontent.com",
  ]);
  const ALLOWED_SUFFIXES = [".githubusercontent.com", ".gh-proxy.com", ".ghproxy.net"];
  const MAX_ZIP_BYTES = 64 * 1024 * 1024;

  function available() {
    return typeof require === "function";
  }

  function allowedHost(hostname) {
    const host = String(hostname || "").toLowerCase();
    return ALLOWED_HOSTS.has(host) || ALLOWED_SUFFIXES.some((suffix) => host.endsWith(suffix));
  }

  function parseVersion(value) {
    const match = /^v?(\d+)\.(\d+)\.(\d+)$/i.exec(String(value || "").trim());
    if (!match) return null;
    return match.slice(1, 4).map((part) => Number(part));
  }

  function compareVersions(left, right) {
    const a = parseVersion(left);
    const b = parseVersion(right);
    if (!a || !b) return null;
    for (let index = 0; index < 3; index += 1) {
      if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
    }
    return 0;
  }

  function isNewerVersion(candidate, current) {
    const compared = compareVersions(candidate, current);
    return compared === null ? false : compared > 0;
  }

  function githubRawUrl(owner, repo, branch, file) {
    return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${file}`;
  }

  function updateManifestSources() {
    const direct = githubRawUrl(OWNER, REPO, "main", "update.json");
    return [
      { id: "github", label: "GitHub 直连", url: direct, timeoutMs: 6000 },
      { id: "gh-proxy", label: "gh-proxy.com", url: `https://gh-proxy.com/${direct}`, timeoutMs: 12000 },
      { id: "ghproxy", label: "ghproxy.net", url: `https://ghproxy.net/${direct}`, timeoutMs: 12000 },
      { id: "jsdelivr", label: "jsDelivr CDN", url: `https://cdn.jsdelivr.net/gh/${OWNER}/${REPO}@main/update.json`, timeoutMs: 12000 },
    ];
  }

  function dictionarySources(kind) {
    const file = DICTIONARY_FILES[kind];
    if (!file) throw new Error(`未知的在线字典类型：${kind}`);
    const direct = githubRawUrl(DICTIONARY_OWNER, DICTIONARY_REPO, "main", file);
    return [
      { id: "github", label: "GitHub 直连", url: direct, timeoutMs: 6000 },
      { id: "gh-proxy", label: "gh-proxy.com", url: `https://gh-proxy.com/${direct}`, timeoutMs: 15000 },
      { id: "ghproxy", label: "ghproxy.net", url: `https://ghproxy.net/${direct}`, timeoutMs: 15000 },
      { id: "jsdelivr", label: "jsDelivr CDN", url: `https://cdn.jsdelivr.net/gh/${DICTIONARY_OWNER}/${DICTIONARY_REPO}@main/${file}`, timeoutMs: 15000 },
    ];
  }

  function releaseAssetSources(manifest) {
    const version = String(manifest && manifest.version || "");
    const name = String(manifest && manifest.asset && manifest.asset.name || "");
    const direct = `https://github.com/${OWNER}/${REPO}/releases/download/v${version}/${name}`;
    return [
      { id: "github", label: "GitHub 直连", url: direct, timeoutMs: 45000 },
      { id: "gh-proxy", label: "gh-proxy.com", url: `https://gh-proxy.com/${direct}`, timeoutMs: 120000 },
      { id: "ghproxy", label: "ghproxy.net", url: `https://ghproxy.net/${direct}`, timeoutMs: 120000 },
    ];
  }

  function versionLabel(version) {
    return `v${version}`;
  }

  function parseUpdateManifest(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("更新清单不是 JSON 对象");
    }
    if (data.schema_version !== 1) throw new Error("更新清单 schema_version 不受支持");
    const version = String(data.version || "").trim();
    const tag = String(data.tag || versionLabel(version)).trim();
    const expected = `BAE-Localizer-${version}.zip`;
    const assetName = String(data.asset || expected).trim();
    const size = Number(data.size);
    const sha256 = String(data.sha256 || "").trim().toLowerCase();
    if (!parseVersion(version)) throw new Error("更新清单版本号无效");
    if (tag !== versionLabel(version)) throw new Error("更新清单 tag 与版本不一致");
    if (assetName !== expected) throw new Error("更新清单资产文件名无效");
    if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_ZIP_BYTES) {
      throw new Error("更新清单资产大小无效");
    }
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error("更新清单缺少有效的 SHA-256");
    return {
      schemaVersion: 1,
      version,
      tag,
      asset: { name: assetName, size, sha256 },
      publishedAt: String(data.published_at || ""),
      notes: String(data.notes || "").trim().slice(0, 6000),
      url: `https://github.com/${OWNER}/${REPO}/releases/tag/${tag}`,
    };
  }

  function requestBuffer(rawUrl, options) {
    if (!available()) return Promise.reject(new Error("CEP Node 网络环境不可用"));
    const opts = Object.assign({}, options || {});
    const https = require("https");
    const maxBytes = Number(opts.maxBytes) > 0 ? Number(opts.maxBytes) : MAX_ZIP_BYTES;
    const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 15000;
    const maxRedirects = Number.isInteger(opts.maxRedirects) ? opts.maxRedirects : 5;
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(error instanceof Error ? error : new Error(String(error)));
      };
      const succeed = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const perform = (currentUrl, hopsLeft) => {
        let parsedUrl;
        try {
          parsedUrl = new URL(currentUrl);
        } catch (_) {
          fail(new Error("下载地址无效"));
          return;
        }
        if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password ||
            parsedUrl.port || !allowedHost(parsedUrl.hostname)) {
          fail(new Error(`不接受的下载地址：${parsedUrl.hostname || "未知主机"}`));
          return;
        }
        const headers = {
          "User-Agent": "BAEPluginLocalizer/0.0.19",
          Accept: opts.accept || "application/json",
          Connection: "close",
        };
        let timer = null;
        let request = null;
        const finish = (error, value) => {
          if (timer) clearTimeout(timer);
          if (error) fail(error);
          else succeed(value);
        };
        try {
          request = https.request({
            protocol: "https:",
            hostname: parsedUrl.hostname,
            port: 443,
            path: parsedUrl.pathname + parsedUrl.search,
            method: "GET",
            headers,
            agent: false,
          }, (response) => {
            const status = response.statusCode || 0;
            if ([301, 302, 303, 307, 308].includes(status)) {
              const location = response.headers && response.headers.location;
              response.resume();
              if (hopsLeft <= 0 || !location) {
                finish(new Error("下载重定向次数过多或缺少目标"));
                return;
              }
              let next;
              try {
                next = new URL(location, parsedUrl).href;
              } catch (_) {
                finish(new Error("下载重定向地址无效"));
                return;
              }
              if (timer) {
                clearTimeout(timer);
                timer = null;
              }
              perform(next, hopsLeft - 1);
              return;
            }
            const chunks = [];
            let size = 0;
            response.on("data", (chunk) => {
              size += chunk.length;
              if (size > maxBytes) {
                response.destroy(new Error(`响应超过 ${Math.round(maxBytes / (1024 * 1024))} MB 上限`));
                return;
              }
              chunks.push(chunk);
            });
            response.on("end", () => {
              finish(null, {
                status,
                headers: response.headers || {},
                buffer: Buffer.concat(chunks),
                url: parsedUrl.href,
              });
            });
            response.on("error", (error) => finish(new Error(`读取下载响应失败：${error.message}`)));
          });
        } catch (error) {
          finish(new Error(`创建下载请求失败：${error.message}`));
          return;
        }
        timer = setTimeout(() => {
          try { request.destroy(new Error(`请求超过 ${Math.round(timeoutMs / 1000)} 秒`)); } catch (_) {}
        }, timeoutMs);
        request.setTimeout(timeoutMs, () => request.destroy(new Error(`请求超过 ${Math.round(timeoutMs / 1000)} 秒`)));
        request.on("error", (error) => finish(new Error(`连接下载线路失败：${error.message}`)));
        request.end();
      };
      perform(rawUrl, maxRedirects);
    });
  }

  async function fetchFirst(sources, options) {
    const opts = Object.assign({}, options || {});
    const errors = [];
    for (const source of sources) {
      try {
        const response = await requestBuffer(source.url, {
          timeoutMs: source.timeoutMs,
          maxBytes: opts.maxBytes,
          accept: opts.accept,
        });
        if (response.status < 200 || response.status >= 300) {
          throw new Error(`HTTP ${response.status}`);
        }
        return { response, source };
      } catch (error) {
        errors.push(`${source.label}：${error.message || error}`);
      }
    }
    const error = new Error(`所有下载线路均失败（${errors.join("；")}）`);
    error.attempts = errors;
    throw error;
  }

  async function fetchDictionaryFile(kind, customSources) {
    const sources = Array.isArray(customSources) ? customSources : dictionarySources(kind);
    const errors = [];
    for (const source of sources) {
      try {
        const response = await requestBuffer(source.url, {
          timeoutMs: source.timeoutMs,
          maxBytes: 16 * 1024 * 1024,
          accept: "application/json",
        });
        if (response.status < 200 || response.status >= 300) {
          throw new Error(`HTTP ${response.status}`);
        }
        const text = response.buffer.toString("utf8");
        let parsed;
        try {
          parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
        } catch (_) {
          throw new Error("返回内容不是有效 JSON");
        }
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("返回内容不是“原文:译文”对象");
        }
        const crypto = require("crypto");
        return {
          kind,
          text,
          buffer: response.buffer,
          sha256: crypto.createHash("sha256").update(response.buffer).digest("hex"),
          source: source.label,
          sourceUrl: response.url,
        };
      } catch (error) {
        errors.push(`${source.label}：${error.message || error}`);
      }
    }
    const error = new Error(`所有在线字典下载线路均失败（${errors.join("；")}）`);
    error.attempts = errors;
    throw error;
  }

  async function checkForUpdate(currentVersion) {
    const sources = updateManifestSources();
    const available = [];
    const errors = [];
    for (const source of sources) {
      try {
        const response = await requestBuffer(source.url, {
          timeoutMs: source.timeoutMs,
          maxBytes: 256 * 1024,
          accept: "application/json",
        });
        if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
        let parsed;
        try {
          parsed = JSON.parse(response.buffer.toString("utf8").replace(/^\uFEFF/, ""));
        } catch (_) {
          throw new Error("更新清单不是有效 JSON");
        }
        const manifest = parseUpdateManifest(parsed);
        available.push({
          manifest,
          source: source.label,
          sourceUrl: source.url,
        });
      } catch (error) {
        errors.push(`${source.label}：${error.message || error}`);
      }
    }
    if (!available.length) {
      throw new Error(
        `所有更新检查线路均失败${errors.length ? `（${errors.join("；")}）` : ""}`
      );
    }
    // GitHub Raw and CDN caches can briefly serve an older manifest after a
    // release. Query all approved mirrors and use the highest valid version,
    // while keeping direct GitHub as the tie-breaker because it is first.
    let best = available[0];
    for (const candidate of available.slice(1)) {
      if (compareVersions(candidate.manifest.version, best.manifest.version) > 0) {
        best = candidate;
      }
    }
    return {
      ...best,
      available: isNewerVersion(best.manifest.version, currentVersion),
    };
  }

  async function fetchReleaseAsset(manifest, customSources) {
    const asset = manifest && manifest.asset;
    if (!asset || !asset.name || !Number.isSafeInteger(asset.size) || !/^[0-9a-f]{64}$/.test(asset.sha256 || "")) {
      throw new Error("更新清单中的资产信息无效");
    }
    const crypto = require("crypto");
    const sources = Array.isArray(customSources) ? customSources : releaseAssetSources(manifest);
    const errors = [];
    for (const source of sources) {
      try {
        const response = await requestBuffer(source.url, {
          timeoutMs: source.timeoutMs,
          maxBytes: asset.size,
          accept: "application/octet-stream",
        });
        if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
        if (response.buffer.length !== asset.size) {
          throw new Error(`大小不符（期望 ${asset.size}，实际 ${response.buffer.length}）`);
        }
        const digest = crypto.createHash("sha256").update(response.buffer).digest("hex");
        if (digest !== asset.sha256) throw new Error("SHA-256 校验失败");
        return {
          buffer: response.buffer,
          sha256: digest,
          source: source.label,
          sourceUrl: response.url,
        };
      } catch (error) {
        errors.push(`${source.label}：${error.message || error}`);
      }
    }
    const error = new Error(`所有更新包下载线路均失败（${errors.join("；")}）`);
    error.attempts = errors;
    throw error;
  }

  function directRawUrl(owner, repo, branch, file) {
    return githubRawUrl(owner, repo, branch, file);
  }

  const api = {
    available,
    versionLabel,
    parseVersion,
    compareVersions,
    isNewerVersion,
    updateManifestSources,
    dictionarySources,
    releaseAssetSources,
    parseUpdateManifest,
    requestBuffer,
    fetchDictionaryFile,
    checkForUpdate,
    fetchReleaseAsset,
    directRawUrl,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.BaeGithubNet = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
