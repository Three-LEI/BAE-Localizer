/* global require, process, console */
"use strict";

const assert = require("assert");
const Net = require("../cep-panel/network.js");
let passed = 0;

function ok(condition, message) {
  assert.ok(condition, message);
  passed += 1;
  console.log(`ok ${passed} - ${message}`);
}

function throws(fn, pattern, message) {
  assert.throws(fn, pattern, message);
  passed += 1;
  console.log(`ok ${passed} - ${message}`);
}

ok(Net.isNewerVersion("0.0.17", "0.0.16"), "a newer patch version is accepted");
ok(!Net.isNewerVersion("0.0.16", "0.0.16"), "the current version is not an update");
ok(!Net.isNewerVersion("0.0.15", "0.0.16"), "a downgrade is rejected");
ok(!Net.isNewerVersion("bad", "0.0.16"), "an invalid candidate version is rejected");
ok(Net.compareVersions("v0.1.0", "0.0.99") === 1, "version comparison ignores a leading v and compares numerically");

const manifestInput = {
  schema_version: 1,
  version: "0.0.16",
  tag: "v0.0.16",
  asset: "BAE-Localizer-0.0.16.zip",
  size: 2022173,
  sha256: "53460f4155d0ec5258c42162e28561beb80fbf31731261d59e060345b7b30079",
  published_at: "2026-12-31T00:00:00Z",
  notes: "测试",
};
const manifest = Net.parseUpdateManifest(manifestInput);
ok(manifest.version === "0.0.16" && manifest.asset.name === "BAE-Localizer-0.0.16.zip", "a valid update manifest is normalized");
ok(manifest.asset.size === 2022173 && manifest.asset.sha256.startsWith("53460f"), "manifest size and SHA-256 are preserved");
ok(manifest.url === "https://github.com/Three-LEI/BAE-Localizer/releases/tag/v0.0.16", "manifest release URL is fixed to the project repository");
ok(Net.parseUpdateManifest({ ...manifestInput, tag: undefined, asset: undefined }).asset.name === manifestInput.asset,
  "missing tag and asset default from the manifest version");
throws(() => Net.parseUpdateManifest({ ...manifestInput, schema_version: 2 }), /schema_version/, "unknown manifest schema is rejected");
throws(() => Net.parseUpdateManifest({ ...manifestInput, tag: "v0.0.17" }), /tag/, "a mismatched tag is rejected");
throws(() => Net.parseUpdateManifest({ ...manifestInput, asset: "other.zip" }), /资产文件名/, "an unexpected asset name is rejected");
throws(() => Net.parseUpdateManifest({ ...manifestInput, size: 0 }), /资产大小/, "a zero-sized asset is rejected");
throws(() => Net.parseUpdateManifest({ ...manifestInput, size: 65 * 1024 * 1024 }), /资产大小/, "an oversized asset is rejected");
throws(() => Net.parseUpdateManifest({ ...manifestInput, sha256: "abc" }), /SHA-256/, "an invalid asset digest is rejected");

const updateSources = Net.updateManifestSources();
ok(updateSources[0].id === "github" && updateSources[0].url.startsWith("https://raw.githubusercontent.com/"),
  "update manifest tries direct GitHub first");
ok(updateSources.some((source) => source.id === "gh-proxy") &&
  updateSources.some((source) => source.id === "ghproxy") &&
  updateSources.some((source) => source.id === "jsdelivr"),
"update manifest includes public mirrors and jsDelivr");
const dictSources = Net.dictionarySources("parameters");
ok(dictSources[0].url.endsWith("/BCCandSapphireTranslation/main/Replace_Map.json"),
  "parameter dictionary resolves to Replace_Map.json on the translation repository");
ok(dictSources.length === 4 && dictSources.slice(1).every((source) => source.url.startsWith("https://")),
  "dictionary mirror URLs stay on HTTPS");
throws(() => Net.dictionarySources("unknown"), /未知的在线字典/, "unknown online dictionary kinds are rejected");
const releaseSources = Net.releaseAssetSources(manifest);
ok(releaseSources[0].url.endsWith("/releases/download/v0.0.16/BAE-Localizer-0.0.16.zip"),
  "release asset URL is built from the validated manifest");
ok(releaseSources.length === 3 && releaseSources.slice(1).every((source) => source.url.startsWith("https://gh")),
  "release downloads include public mirrors");

(async () => {
  await assert.rejects(() => Net.requestBuffer("http://github.com/file"), /不接受的下载地址/);
  passed += 1;
  console.log(`ok ${passed} - plain HTTP download URLs are rejected`);
  await assert.rejects(() => Net.requestBuffer("https://example.com/file"), /不接受的下载地址/);
  passed += 1;
  console.log(`ok ${passed} - hosts outside the allowlist are rejected`);
  await assert.rejects(() => Net.requestBuffer("https://user:pass@github.com/file"), /不接受的下载地址/);
  passed += 1;
  console.log(`ok ${passed} - credentials embedded in download URLs are rejected`);

  if (process.argv.includes("--live")) {
    for (const kind of ["names", "parameters"]) {
      const downloaded = await Net.fetchDictionaryFile(kind);
      const parsed = JSON.parse(downloaded.text.replace(/^\uFEFF/, ""));
      ok(parsed && typeof parsed === "object" && !Array.isArray(parsed),
        `live ${kind} dictionary parses as an object via ${downloaded.source}`);
      ok(/^[0-9a-f]{64}$/.test(downloaded.sha256) && downloaded.buffer.length > 1000,
        `live ${kind} dictionary reports a SHA-256 and non-trivial body`);
    }
    const direct = Net.dictionarySources("names")[0];
    const mirror = Net.dictionarySources("names")[1];
    const timedOut = await Net.fetchDictionaryFile("names", [
      { ...direct, id: "forced-timeout", label: "模拟直连超时", timeoutMs: 1 },
      mirror,
    ]);
    ok(timedOut.source === mirror.label,
      `a timed-out direct dictionary request falls back to ${mirror.label}`);
  }
  console.log(`\n${passed} tests passed`);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
