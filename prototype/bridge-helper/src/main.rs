//! Native bridge between the BAE CEP panel and the context-aware label hook.
//!
//! One invocation of `apply`:
//! 1. verifies that the target process is a `bae.exe` image;
//! 2. creates/opens the per-process state mapping;
//! 3. injects and starts the hook DLL if it is not already present;
//! 4. publishes the name/parameter switches and a new dictionary generation;
//! 5. reports which label entry points the runtime resolver found;
//! 6. asks BAE's top-level windows to repaint synchronously.
//!
//! It never writes to BAE's installation, project, or plugin files.

use std::ffi::c_void;
use std::collections::BTreeMap;
use std::fs::File;
use std::io::{BufReader, Read};
use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use serde_json::json;
use windows_sys::Win32::Foundation::{
    CloseHandle, FreeLibrary, GetLastError, ERROR_ALREADY_EXISTS, HANDLE, INVALID_HANDLE_VALUE,
    WAIT_OBJECT_0,
};
use windows_sys::Win32::Graphics::Gdi::{
    RedrawWindow, RDW_ALLCHILDREN, RDW_ERASE, RDW_INVALIDATE, RDW_UPDATENOW,
};
use windows_sys::Win32::System::Diagnostics::Debug::WriteProcessMemory;
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Module32FirstW, Module32NextW, MODULEENTRY32W,
    TH32CS_SNAPMODULE, TH32CS_SNAPMODULE32,
};
use windows_sys::Win32::System::LibraryLoader::{
    GetModuleHandleW, GetProcAddress, LoadLibraryW,
};
use windows_sys::Win32::System::Memory::{
    CreateFileMappingW, MapViewOfFile, OpenFileMappingW, UnmapViewOfFile, VirtualAllocEx,
    VirtualFreeEx, FILE_MAP_ALL_ACCESS, MEM_COMMIT, MEM_RELEASE, MEM_RESERVE,
    MEMORY_MAPPED_VIEW_ADDRESS, PAGE_READWRITE,
};
use windows_sys::Win32::System::Threading::{
    CreateRemoteThread, GetCurrentProcessId, GetExitCodeThread, OpenProcess, QueryFullProcessImageNameW,
    WaitForSingleObject, PROCESS_ALL_ACCESS,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowThreadProcessId, IsWindowVisible,
};

mod hotkeys;

const MAPPING_MAGIC: u32 = 0x4845_4142; // "BAEH"
const INIT_READY: u32 = 0x484F_4B31; // "HOK1"
const INIT_FAILED: u32 = 0x4552_5231; // "ERR1"
const EXPECTED_HOOK_ABI: u32 = 7;
const CAP_EFFECT_NAME: u32 = 1;
const CAP_PARAM_LABEL: u32 = 2;
const CAP_POPUP_OPTIONS: u32 = 4;
const CAP_BUTTON_CAPTIONS: u32 = 8;
const CAP_BROWSER_NAMES: u32 = 16;
const CAP_TIMELINE_REFRESH: u32 = 32;
const ALL_CAPABILITIES: u32 =
    CAP_EFFECT_NAME
        | CAP_PARAM_LABEL
        | CAP_POPUP_OPTIONS
        | CAP_BUTTON_CAPTIONS
        | CAP_BROWSER_NAMES
        | CAP_TIMELINE_REFRESH;
const LANGUAGE_ZH: u32 = 1;
const LANGUAGE_EN: u32 = 2;
const MAPPING_BYTES: usize = 4096;
const HOOK_EXPORT: &[u8] = b"bae_label_hook_start\0";

static REPAINT_PID: AtomicU32 = AtomicU32::new(0);
static REPAINT_OK: AtomicU32 = AtomicU32::new(0);

fn main() {
    let result = run();
    match result {
        Ok(value) => {
            println!("{value}");
        }
        Err(error) => {
            println!(
                "{}",
                json!({
                    "ok": false,
                    "code": error.code,
                    "message": error.message,
                    "pid": error.pid,
                })
            );
            std::process::exit(1);
        }
    }
}

struct BridgeError {
    code: &'static str,
    message: String,
    pid: Option<u32>,
}

impl BridgeError {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            pid: None,
        }
    }

    fn for_pid(code: &'static str, message: impl Into<String>, pid: u32) -> Self {
        Self {
            code,
            message: message.into(),
            pid: Some(pid),
        }
    }
}

struct Mapping {
    handle: HANDLE,
    view: MEMORY_MAPPED_VIEW_ADDRESS,
}

impl Mapping {
    unsafe fn read(&self, offset: usize) -> u32 {
        unsafe {
            let cell = self.view.Value.cast::<u8>().add(offset).cast::<u32>();
            std::ptr::read_volatile(cell)
        }
    }

    unsafe fn write(&self, offset: usize, value: u32) {
        unsafe {
            let cell = self.view.Value.cast::<u8>().add(offset).cast::<u32>();
            std::ptr::write_volatile(cell, value);
        }
    }
}

impl Drop for Mapping {
    fn drop(&mut self) {
        unsafe {
            UnmapViewOfFile(self.view);
            CloseHandle(self.handle);
        }
    }
}

struct RemoteAllocation {
    process: HANDLE,
    address: *mut c_void,
}

impl Drop for RemoteAllocation {
    fn drop(&mut self) {
        unsafe {
            VirtualFreeEx(self.process, self.address, 0, MEM_RELEASE);
        }
    }
}

fn run() -> Result<serde_json::Value, BridgeError> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("hotkeys") {
        hotkeys::run(&args)?;
        return Ok(json!({
            "ok": true,
            "mode": "hotkeys",
        }));
    }
    if args.first().map(String::as_str) == Some("plugin-index") {
        return plugin_index(Path::new(&parse_arg(&args, "--path")?));
    }
    if args.first().map(String::as_str) != Some("apply") {
        return Err(BridgeError::new(
            "usage",
            "usage: bae-localizer-bridge apply --pid <pid> --flags <0-7> --lang <zh|en> --dll <absolute-path> | plugin-index --path <cache.json>",
        ));
    }
    let pid = parse_arg(&args, "--pid")?
        .parse::<u32>()
        .map_err(|_| BridgeError::new("invalid_argument", "--pid must be a positive integer"))?;
    if pid == 0 {
        return Err(BridgeError::new("invalid_argument", "--pid must not be zero"));
    }
    if pid == unsafe { GetCurrentProcessId() } {
        return Err(BridgeError::new(
            "invalid_argument",
            "--pid points at the helper process itself",
        ));
    }
    let flags = parse_arg(&args, "--flags")?
        .parse::<u32>()
        .map_err(|_| BridgeError::new("invalid_argument", "--flags must be an integer"))?;
    if flags & !7 != 0 {
        return Err(BridgeError::new(
            "invalid_argument",
            "--flags may only contain bits 0, 1, and 2",
        ));
    }
    let language_name = match args
        .iter()
        .position(|arg| arg == "--lang")
        .and_then(|index| args.get(index + 1))
        .map(String::as_str)
    {
        Some("zh") => "zh",
        Some("en") => "en",
        None => "zh",
        Some(_) => {
            return Err(BridgeError::new(
                "invalid_argument",
                "--lang must be `zh` or `en`",
            ));
        }
    };
    let language = if language_name == "en" {
        LANGUAGE_EN
    } else {
        LANGUAGE_ZH
    };
    let dll_path = PathBuf::from(parse_arg(&args, "--dll")?);
    if !dll_path.is_absolute() || !dll_path.is_file() {
        return Err(BridgeError::new(
            "invalid_argument",
            "--dll must be an existing absolute file path",
        ));
    }

    apply(pid, flags, language, language_name, &dll_path)
}

fn parse_arg(args: &[String], name: &str) -> Result<String, BridgeError> {
    args.iter()
        .position(|arg| arg == name)
        .and_then(|index| args.get(index + 1))
        .cloned()
        .ok_or_else(|| BridgeError::new("invalid_argument", format!("missing {name}")))
}

// AEX parameter definitions make aex-plugins.json very large (tens or hundreds
// of MB). Parse it in this native helper process and return only compact
// metadata plus de-duplicated raw candidate strings. The CEP page stays
// responsive while this process reads the cache; it applies the user-facing
// candidate filtering and builds the persistent inventory cache off disk.
#[derive(serde::Deserialize)]
struct PluginIndexCache {
    #[serde(default)]
    files: BTreeMap<String, PluginIndexFile>,
}

#[derive(serde::Deserialize)]
struct PluginIndexFile {
    #[serde(default)]
    effects: Vec<PluginIndexWrapped>,
}

#[derive(serde::Deserialize)]
struct PluginIndexWrapped {
    #[serde(default, rename = "Ok")]
    ok: Option<PluginIndexEffect>,
    #[serde(default)]
    name: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    match_name: String,
    #[serde(default)]
    params: Vec<PluginIndexParam>,
}

#[derive(serde::Deserialize)]
struct PluginIndexEffect {
    #[serde(default)]
    name: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    match_name: String,
    #[serde(default)]
    params: Vec<PluginIndexParam>,
}

#[derive(serde::Deserialize)]
struct PluginIndexParam {
    #[serde(default)]
    name: String,
    #[serde(default)]
    kind: Option<PluginIndexParamKind>,
}

#[derive(serde::Deserialize)]
#[serde(untagged)]
enum PluginIndexParamKind {
    Known(PluginIndexKnownKind),
    Other(serde_json::Value),
}

#[derive(serde::Deserialize)]
struct PluginIndexKnownKind {
    #[serde(default, rename = "Button")]
    button: Option<PluginIndexButton>,
    #[serde(default, rename = "Popup")]
    popup: Option<PluginIndexPopup>,
}

#[derive(serde::Deserialize)]
struct PluginIndexButton {
    #[serde(default)]
    label: String,
}

#[derive(serde::Deserialize)]
struct PluginIndexPopup {
    #[serde(default)]
    choices: Vec<PluginIndexChoice>,
}

#[derive(serde::Deserialize)]
#[serde(untagged)]
enum PluginIndexChoice {
    Item {
        #[serde(default, rename = "Item")]
        item: String,
    },
    Plain(String),
}

impl PluginIndexChoice {
    fn text(&self) -> &str {
        match self {
            Self::Item { item } => item,
            Self::Plain(text) => text,
        }
    }
}

impl PluginIndexParamKind {
    fn bookkeeping_name(&self) -> Option<&str> {
        match self {
            Self::Other(serde_json::Value::String(name)) => Some(name.as_str()),
            _ => None,
        }
    }

    fn button_label(&self) -> Option<&str> {
        match self {
            Self::Known(kind) => kind.button.as_ref().map(|button| button.label.as_str()),
            _ => None,
        }
    }

    fn popup_choices(&self) -> Option<&[PluginIndexChoice]> {
        match self {
            Self::Known(kind) => kind.popup.as_ref().map(|popup| popup.choices.as_slice()),
            _ => None,
        }
    }
}

fn effect_candidates(params: &[PluginIndexParam]) -> Vec<serde_json::Value> {
    // Kind rank: normal label, popup option, button caption.
    let mut candidates: Vec<(u8, String)> = Vec::new();
    for parameter in params {
        let name = parameter.name.trim();
        let kind_name = parameter
            .kind
            .as_ref()
            .and_then(PluginIndexParamKind::bookkeeping_name);
        if !name.is_empty() && !matches!(kind_name, Some("GroupStart" | "GroupEnd" | "NoData")) {
            candidates.push((0, name.to_owned()));
        }
        if let Some(kind) = &parameter.kind {
            if let Some(label) = kind.button_label().map(str::trim).filter(|value| !value.is_empty()) {
                candidates.push((2, label.to_owned()));
            }
            if let Some(choices) = kind.popup_choices() {
                for choice in choices {
                    let item = choice.text().trim();
                    if !item.is_empty() {
                        candidates.push((1, item.to_owned()));
                    }
                }
            }
        }
    }
    candidates.sort();
    candidates.dedup();
    candidates
        .into_iter()
        .map(|(rank, source)| {
            json!({
                "source": source,
                "kind": match rank { 0 => "param", 1 => "choice", _ => "button" },
            })
        })
        .collect()
}

fn plugin_index(path: &Path) -> Result<serde_json::Value, BridgeError> {
    if !path.is_file() {
        return Err(BridgeError::new(
            "plugin_cache_missing",
            "the BAE plug-in scan cache does not exist",
        ));
    }
    let file = File::open(path).map_err(|error| {
        BridgeError::new(
            "plugin_cache_unreadable",
            format!("cannot open BAE plug-in scan cache: {error}"),
        )
    })?;
    let plugins = plugin_index_from_reader(BufReader::new(file)).map_err(|error| {
        BridgeError::new(
            "plugin_cache_invalid",
            format!("cannot parse BAE plug-in scan cache: {error}"),
        )
    })?;
    Ok(json!({
        "ok": true,
        "mode": "plugin-index",
        "plugins": plugins,
    }))
}

fn plugin_index_from_reader<R: Read>(reader: R) -> Result<Vec<serde_json::Value>, serde_json::Error> {
    let cache: PluginIndexCache = serde_json::from_reader(reader)?;
    let mut plugins = Vec::new();
    for (file_path, record) in cache.files {
        let file = Path::new(&file_path)
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or(&file_path)
            .to_owned();
        for wrapped in record.effects {
            let effect = if let Some(effect) = wrapped.ok {
                (effect.match_name, effect.name, effect.category, effect.params)
            } else {
                (wrapped.match_name, wrapped.name, wrapped.category, wrapped.params)
            };
            if effect.0.is_empty() {
                continue;
            }
            plugins.push(json!({
                "match_name": effect.0,
                "name": if effect.1.is_empty() { effect.0.clone() } else { effect.1 },
                "category": effect.2,
                "file": file,
                "filePath": file_path,
                "candidates": effect_candidates(&effect.3),
            }));
        }
    }
    plugins.sort_by(|a, b| {
        let left = a["name"].as_str().unwrap_or("").to_lowercase();
        let right = b["name"].as_str().unwrap_or("").to_lowercase();
        left.cmp(&right)
            .then_with(|| a["match_name"].as_str().cmp(&b["match_name"].as_str()))
    });
    Ok(plugins)
}

fn apply(
    pid: u32,
    flags: u32,
    language: u32,
    language_name: &str,
    dll_path: &Path,
) -> Result<serde_json::Value, BridgeError> {
    let process = unsafe { OpenProcess(PROCESS_ALL_ACCESS, 0, pid) };
    if process.is_null() {
        return Err(BridgeError::for_pid(
            "target_not_found",
            format!("OpenProcess failed (Windows error {})", unsafe { GetLastError() }),
            pid,
        ));
    }

    let result = (|| {
        let image_path = process_image_path(process, pid)?;
        let image_name = image_path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or_default();
        if !image_name.eq_ignore_ascii_case("bae.exe") {
            return Err(BridgeError::for_pid(
                "unsupported_target",
                format!("target executable is not bae.exe: {image_name}"),
                pid,
            ));
        }

        let mapping_name: Vec<u16> = format!(r"Local\BaeLabelResearchState.{pid}")
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        let mapping = open_or_create_mapping(&mapping_name, pid)?;
        if unsafe { mapping.read(0) } != MAPPING_MAGIC {
            return Err(BridgeError::for_pid(
                "mapping_conflict",
                "an unrelated object already uses the localizer mapping name",
                pid,
            ));
        }

        let dll_name = dll_path
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or_else(|| BridgeError::new("invalid_argument", "DLL file name is not valid UTF-8"))?;
        let already_loaded = remote_module_base(pid, dll_name, process)?.is_some();
        let injected = !already_loaded;
        let loaded_abi = unsafe { mapping.read(44) };
        if already_loaded && loaded_abi != 0 && loaded_abi != EXPECTED_HOOK_ABI {
            return Err(BridgeError::for_pid(
                "restart_required",
                "an older localizer DLL is still loaded in BAE; fully exit and restart BAE before opening the new panel",
                pid,
            ));
        }
        if !already_loaded || unsafe { mapping.read(40) } != INIT_READY {
            inject_and_start(process, pid, dll_path, dll_name, &mapping)?;
        }
        let init_state = unsafe { mapping.read(40) };
        let hook_abi = unsafe { mapping.read(44) };
        if hook_abi != EXPECTED_HOOK_ABI {
            return Err(BridgeError::for_pid(
                "hook_version_mismatch",
                format!(
                    "hook initialization={:#x}, ABI={}, expected ABI={EXPECTED_HOOK_ABI}",
                    init_state, hook_abi
                ),
                pid,
            ));
        }
        let capabilities = unsafe { mapping.read(48) } & ALL_CAPABILITIES;
        let resolver_errors = unsafe { mapping.read(60) };
        if init_state != INIT_READY || capabilities == 0 {
            return Err(BridgeError::for_pid(
                "hook_unavailable",
                format!(
                    "no usable label entry point was found in this BAE image (init={init_state:#x}, resolved={capabilities:#x}, resolve_errors={resolver_errors:#x})"
                ),
                pid,
            ));
        }

        unsafe {
            let generation = mapping.read(36).wrapping_add(1);
            mapping.write(36, generation);
            mapping.write(12, language);
            // Publish flags last: once visible, the dictionary generation that
            // accompanies them is already up to date.
            mapping.write(4, flags);
        }

        let repainted = repaint_windows(pid);
        let effect_calls = unsafe { mapping.read(24) };
        let param_calls = unsafe { mapping.read(28) };
        let hits = unsafe { mapping.read(32) };
        let popup_calls = unsafe { mapping.read(76) };
        let popup_hits = unsafe { mapping.read(80) };
        let button_calls = unsafe { mapping.read(84) };
        let button_hits = unsafe { mapping.read(88) };
        let browser_name_calls = unsafe { mapping.read(104) };
        let browser_name_hits = unsafe { mapping.read(108) };
        let timeline_refresh_calls = unsafe { mapping.read(120) };
        let browser_row_builds = unsafe { mapping.read(124) };
        let browser_cache_refreshes = unsafe { mapping.read(128) };
        let compatibility = if capabilities == ALL_CAPABILITIES {
            "full"
        } else {
            "partial"
        };

        Ok(json!({
            "ok": true,
            "pid": pid,
            "flags": flags,
            "language": language_name,
            "installed": true,
            "injected": injected,
            "windows_repainted": repainted,
            "dll": dll_path.to_string_lossy(),
            "compatibility": {
                "status": compatibility,
                "effect_name": capabilities & CAP_EFFECT_NAME != 0,
                "param_label": capabilities & CAP_PARAM_LABEL != 0,
                "popup_options": capabilities & CAP_POPUP_OPTIONS != 0,
                "button_captions": capabilities & CAP_BUTTON_CAPTIONS != 0,
                "browser_names": capabilities & CAP_BROWSER_NAMES != 0,
                "timeline_refresh": capabilities & CAP_TIMELINE_REFRESH != 0,
                "resolved_by": "runtime-instruction-signatures",
                "resolve_errors": resolver_errors,
            },
            "counters": {
                "effect_calls": effect_calls,
                "param_calls": param_calls,
                "dictionary_hits": hits,
                "popup_calls": popup_calls,
                "popup_hits": popup_hits,
                "button_controls_calls": button_calls,
                "button_caption_hits": button_hits,
                "browser_name_calls": browser_name_calls,
                "browser_name_hits": browser_name_hits,
                "browser_row_builds": browser_row_builds,
                "browser_cache_refreshes": browser_cache_refreshes,
                "timeline_refresh_calls": timeline_refresh_calls
            }
        }))
    })();

    unsafe {
        CloseHandle(process);
    }
    result
}

fn wide(text: &std::ffi::OsStr) -> Vec<u16> {
    text.encode_wide().chain(std::iter::once(0)).collect()
}

fn process_image_path(process: HANDLE, pid: u32) -> Result<PathBuf, BridgeError> {
    let mut buffer = vec![0u16; 32768];
    let mut length = buffer.len() as u32;
    let ok = unsafe { QueryFullProcessImageNameW(process, 0, buffer.as_mut_ptr(), &mut length) };
    if ok == 0 {
        return Err(BridgeError::for_pid(
            "target_unreadable",
            format!(
                "cannot read the target executable path (Windows error {})",
                unsafe { GetLastError() }
            ),
            pid,
        ));
    }
    buffer.truncate(length as usize);
    Ok(PathBuf::from(String::from_utf16_lossy(&buffer)))
}

fn open_or_create_mapping(name: &[u16], pid: u32) -> Result<Mapping, BridgeError> {
    let mut handle = unsafe { OpenFileMappingW(FILE_MAP_ALL_ACCESS, 0, name.as_ptr()) };
    if handle.is_null() {
        handle = unsafe {
            CreateFileMappingW(
                INVALID_HANDLE_VALUE,
                std::ptr::null(),
                PAGE_READWRITE,
                0,
                MAPPING_BYTES as u32,
                name.as_ptr(),
            )
        };
        if handle.is_null() {
            return Err(BridgeError::for_pid(
                "mapping_failed",
                format!(
                    "cannot create shared state (Windows error {})",
                    unsafe { GetLastError() }
                ),
                pid,
            ));
        }
        let last_error = unsafe { GetLastError() };
        let created = last_error != ERROR_ALREADY_EXISTS;
        let view = unsafe {
            MapViewOfFile(handle, FILE_MAP_ALL_ACCESS, 0, 0, MAPPING_BYTES)
        };
        if view.Value.is_null() {
            let error = unsafe { GetLastError() };
            unsafe { CloseHandle(handle) };
            return Err(BridgeError::for_pid(
                "mapping_failed",
                format!("cannot map shared state (Windows error {error})"),
                pid,
            ));
        }
        let mapping = Mapping { handle, view };
        if created {
            unsafe {
                mapping.write(0, MAPPING_MAGIC);
            }
        }
        return Ok(mapping);
    }

    let view = unsafe { MapViewOfFile(handle, FILE_MAP_ALL_ACCESS, 0, 0, MAPPING_BYTES) };
    if view.Value.is_null() {
        let error = unsafe { GetLastError() };
        unsafe { CloseHandle(handle) };
        return Err(BridgeError::for_pid(
            "mapping_failed",
            format!("cannot map existing shared state (Windows error {error})"),
            pid,
        ));
    }
    Ok(Mapping { handle, view })
}

/// Opens the mapping already created by the panel's `apply` call. Unlike
/// `open_or_create_mapping`, this never creates state in a process that has no
/// hook installed.
fn open_existing_mapping(pid: u32) -> Option<Mapping> {
    let name: Vec<u16> = format!(r"Local\BaeLabelResearchState.{pid}")
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let handle = unsafe { OpenFileMappingW(FILE_MAP_ALL_ACCESS, 0, name.as_ptr()) };
    if handle.is_null() {
        return None;
    }
    let view = unsafe { MapViewOfFile(handle, FILE_MAP_ALL_ACCESS, 0, 0, MAPPING_BYTES) };
    if view.Value.is_null() {
        unsafe { CloseHandle(handle) };
        return None;
    }
    Some(Mapping { handle, view })
}

fn remote_module_base(
    pid: u32,
    module_name: &str,
    _process: HANDLE,
) -> Result<Option<usize>, BridgeError> {
    let snapshot = unsafe {
        CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, pid)
    };
    if snapshot == INVALID_HANDLE_VALUE {
        let error = unsafe { GetLastError() };
        return Err(BridgeError::for_pid(
            "module_scan_failed",
            format!("cannot enumerate target modules (Windows error {error})"),
            pid,
        ));
    }
    let result = (|| {
        let mut entry = MODULEENTRY32W {
            dwSize: std::mem::size_of::<MODULEENTRY32W>() as u32,
            ..Default::default()
        };
        let mut ok = unsafe { Module32FirstW(snapshot, &mut entry) };
        if ok == 0 {
            return Err(BridgeError::for_pid(
                "module_scan_failed",
                format!(
                    "cannot read the first target module (Windows error {})",
                    unsafe { GetLastError() }
                ),
                pid,
            ));
        }
        loop {
            let end = entry
                .szModule
                .iter()
                .position(|unit| *unit == 0)
                .unwrap_or(entry.szModule.len());
            let found = String::from_utf16_lossy(&entry.szModule[..end]);
            if found.eq_ignore_ascii_case(module_name) {
                return Ok(Some(entry.modBaseAddr as usize));
            }
            ok = unsafe { Module32NextW(snapshot, &mut entry) };
            if ok == 0 {
                break;
            }
        }
        Ok(None)
    })();
    unsafe { CloseHandle(snapshot) };
    result
}

fn remote_thread(
    process: HANDLE,
    start_address: usize,
    parameter: *const c_void,
    label: &str,
    pid: u32,
) -> Result<u32, BridgeError> {
    let start: unsafe extern "system" fn(*mut c_void) -> u32 =
        unsafe { std::mem::transmute(start_address) };
    let thread = unsafe {
        CreateRemoteThread(
            process,
            std::ptr::null(),
            0,
            Some(start),
            parameter,
            0,
            std::ptr::null_mut(),
        )
    };
    if thread.is_null() {
        return Err(BridgeError::for_pid(
            "injection_failed",
            format!(
                "CreateRemoteThread({label}) failed (Windows error {})",
                unsafe { GetLastError() }
            ),
            pid,
        ));
    }
    let wait = unsafe { WaitForSingleObject(thread, 30_000) };
    if wait != WAIT_OBJECT_0 {
        unsafe { CloseHandle(thread) };
        return Err(BridgeError::for_pid(
            "injection_timeout",
            format!("{label} did not finish in 30 seconds (wait result {wait})"),
            pid,
        ));
    }
    let mut exit_code = 0u32;
    let code_ok = unsafe { GetExitCodeThread(thread, &mut exit_code) };
    unsafe { CloseHandle(thread) };
    if code_ok == 0 {
        return Err(BridgeError::for_pid(
            "injection_failed",
            format!("GetExitCodeThread({label}) failed"),
            pid,
        ));
    }
    Ok(exit_code)
}

fn inject_and_start(
    process: HANDLE,
    pid: u32,
    dll_path: &Path,
    dll_name: &str,
    mapping: &Mapping,
) -> Result<(), BridgeError> {
    let remote_base = match remote_module_base(pid, dll_name, process)? {
        Some(base) if unsafe { mapping.read(40) } != INIT_READY => base,
        Some(_) => return Ok(()),
        None => inject_library(process, pid, dll_path)?,
    };

    if unsafe { mapping.read(40) } == INIT_READY {
        return Ok(());
    }

    let wide_dll = wide(dll_path.as_os_str());
    let local = unsafe { LoadLibraryW(wide_dll.as_ptr()) };
    if local.is_null() {
        return Err(BridgeError::for_pid(
            "hook_load_failed",
            format!(
                "cannot load the hook DLL locally (Windows error {})",
                unsafe { GetLastError() }
            ),
            pid,
        ));
    }
    let proc = unsafe { GetProcAddress(local, HOOK_EXPORT.as_ptr()) };
    let rva = proc.map(|address| address as usize - local as usize);
    unsafe { FreeLibrary(local) };
    let rva = rva.ok_or_else(|| {
        BridgeError::for_pid(
            "hook_export_missing",
            "bae_label_hook_start export not found",
            pid,
        )
    })?;
    remote_thread(process, remote_base + rva, std::ptr::null(), "hook start", pid)?;

    let deadline = Instant::now() + Duration::from_secs(2);
    loop {
        let state = unsafe { mapping.read(40) };
        if state == INIT_READY || state == INIT_FAILED {
            return Ok(());
        }
        if Instant::now() >= deadline {
            return Err(BridgeError::for_pid(
                "hook_start_failed",
                format!(
                    "hook did not finish initializing (state={state:#x}, magic={:#x}, flags={}, base={remote_base:#x}, rva={rva:#x})",
                    unsafe { mapping.read(0) },
                    unsafe { mapping.read(4) }
                ),
                pid,
            ));
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn inject_library(process: HANDLE, pid: u32, dll_path: &Path) -> Result<usize, BridgeError> {
    let dll_name = dll_path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| BridgeError::new("invalid_argument", "DLL file name is not valid UTF-8"))?;
    let wide_dll = wide(dll_path.as_os_str());
    let path_bytes = wide_dll.len() * std::mem::size_of::<u16>();
    let remote_path = unsafe {
        VirtualAllocEx(
            process,
            std::ptr::null(),
            path_bytes,
            MEM_COMMIT | MEM_RESERVE,
            PAGE_READWRITE,
        )
    };
    if remote_path.is_null() {
        return Err(BridgeError::for_pid(
            "injection_failed",
            format!(
                "VirtualAllocEx failed (Windows error {})",
                unsafe { GetLastError() }
            ),
            pid,
        ));
    }
    let allocation = RemoteAllocation {
        process,
        address: remote_path,
    };
    let mut written = 0usize;
    let written_ok = unsafe {
        WriteProcessMemory(
            process,
            remote_path,
            wide_dll.as_ptr().cast::<c_void>(),
            path_bytes,
            &mut written,
        )
    };
    if written_ok == 0 || written != path_bytes {
        return Err(BridgeError::for_pid(
            "injection_failed",
            format!(
                "WriteProcessMemory failed (Windows error {})",
                unsafe { GetLastError() }
            ),
            pid,
        ));
    }

    let kernel32 = wide(std::ffi::OsStr::new("kernel32.dll"));
    let module = unsafe { GetModuleHandleW(kernel32.as_ptr()) };
    let load_library = if module.is_null() {
        None
    } else {
        unsafe { GetProcAddress(module, b"LoadLibraryW\0".as_ptr()) }
    };
    let load_library = load_library.ok_or_else(|| {
        BridgeError::for_pid("injection_failed", "LoadLibraryW address unavailable", pid)
    })? as usize;

    let exit_code = remote_thread(
        process,
        load_library,
        allocation.address,
        "LoadLibraryW",
        pid,
    )?;
    drop(allocation);

    if exit_code == 0 {
        return Err(BridgeError::for_pid(
            "hook_load_failed",
            "remote LoadLibraryW returned NULL",
            pid,
        ));
    }
    remote_module_base(pid, dll_name, process)?.ok_or_else(|| {
        BridgeError::for_pid(
            "hook_load_failed",
            "hook DLL was not present in the target after LoadLibraryW",
            pid,
        )
    })
}

unsafe extern "system" fn enum_repaint_windows(
    window: windows_sys::Win32::Foundation::HWND,
    _: isize,
) -> i32 {
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(window, &mut pid) };
    if pid == REPAINT_PID.load(Ordering::Acquire) && unsafe { IsWindowVisible(window) } != 0 {
        let ok = unsafe {
            RedrawWindow(
                window,
                std::ptr::null(),
                std::ptr::null_mut(),
                RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN | RDW_UPDATENOW,
            )
        };
        if ok != 0 {
            REPAINT_OK.fetch_add(1, Ordering::AcqRel);
        }
    }
    1
}

fn repaint_windows(pid: u32) -> u32 {
    REPAINT_PID.store(pid, Ordering::Release);
    REPAINT_OK.store(0, Ordering::Release);
    unsafe {
        EnumWindows(Some(enum_repaint_windows), 0);
    }
    REPAINT_OK.load(Ordering::Acquire)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn plugin_index_keeps_compact_metadata_and_skips_large_parameters() {
        let cache = r#"{
            "format": 2,
            "files": {
                "C:\\Plug-ins\\VendorGlow.aex": {
                    "effects": [
                        {"Ok": {"name": "Vendor Glow", "category": "Vendor Lighting",
                                "match_name": "vendor.glow",
                                "params": [
                                    {"name": "Brightness", "default": [1, 2, 3]},
                                    {"name": "Generic Checkbox 110", "kind": {"Checkbox": {"label": ""}}},
                                    {"name": "Generic Checkbox 111", "kind": {"Checkbox": {"label": ""}}},
                                    {"name": "Gamma 2.2", "kind": {"FloatSlider": {"default": 2.2, "slider": [0, 4]}}},
                                    {"name": "Reset", "kind": {"Button": {"label": "Reset Button"}}},
                                    {"name": "Mode", "kind": {"Popup": {"choices": [
                                        {"Item": "Choice 1"}, {"Item": "Choice 2"}, {"Item": "Choice 1"},
                                        "Choice 3"
                                    ]}}},
                                    {"name": "Ignored Separator", "kind": "GroupEnd"},
                                    {"name": "", "kind": "NoData"}
                                ]}}
                    ]
                },
                "C:\\Plug-ins\\Direct.aex": {
                    "effects": [
                        {"name": "Direct Effect", "category": "Tools", "match_name": "vendor.direct"},
                        {"name": "Broken Entry", "category": "", "match_name": ""}
                    ]
                }
            }
        }"#;
        let plugins = plugin_index_from_reader(Cursor::new(cache)).unwrap();
        assert_eq!(plugins.len(), 2);
        assert_eq!(plugins[0]["match_name"], "vendor.direct");
        assert_eq!(plugins[0]["name"], "Direct Effect");
        assert_eq!(plugins[1]["match_name"], "vendor.glow");
        assert_eq!(plugins[1]["file"], "VendorGlow.aex");
        assert_eq!(plugins[1]["category"], "Vendor Lighting");
        assert!(plugins.iter().all(|entry| entry.get("params").is_none()));
        let candidates = plugins[1]["candidates"].as_array().unwrap();
        assert_eq!(candidates.len(), 10);
        let strings: Vec<(&str, &str)> = candidates
            .iter()
            .map(|entry| {
                (
                    entry["source"].as_str().unwrap(),
                    entry["kind"].as_str().unwrap(),
                )
            })
            .collect();
        assert!(strings.contains(&("Brightness", "param")));
        assert!(strings.contains(&("Generic Checkbox 110", "param")));
        assert!(strings.contains(&("Generic Checkbox 111", "param")));
        assert!(strings.contains(&("Gamma 2.2", "param")));
        assert!(strings.contains(&("Reset", "param")));
        assert!(strings.contains(&("Reset Button", "button")));
        assert_eq!(strings.iter().filter(|(source, kind)| *kind == "choice" && *source == "Choice 1").count(), 1);
        assert!(strings.contains(&("Choice 3", "choice")));
        assert!(!strings.iter().any(|(source, _)| source.contains("Ignored Separator")));
    }
}
