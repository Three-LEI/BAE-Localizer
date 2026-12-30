//! Global name/parameter toggles for the compact CEP toolbar.
//!
//! One daemon per BAE process registers Windows hotkeys from
//! `<data>/shortcuts.json`, forwards toggle events to the shared hook state,
//! and mirrors the resulting flags into `settings.json` so the CEP switches
//! stay in sync. The daemon exits when BAE exits.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use windows_sys::Win32::Foundation::{
    CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE, WAIT_OBJECT_0, WAIT_TIMEOUT,
};
use windows_sys::Win32::System::Threading::{
    CreateMutexW, OpenProcess, WaitForSingleObject, PROCESS_ALL_ACCESS,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT,
    MOD_SHIFT,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{PeekMessageW, MSG, PM_REMOVE, WM_HOTKEY};

use super::{
    open_existing_mapping, parse_arg, repaint_windows, BridgeError, EXPECTED_HOOK_ABI, INIT_READY,
};

const FLAG_MASTER: u32 = 1;
const FLAG_NAMES: u32 = 2;
const FLAG_PARAMS: u32 = 4;
const HOTKEY_NAMES: i32 = 1;
const HOTKEY_PARAMS: i32 = 2;
const HOTKEY_BOTH: i32 = 3;
const DEFAULT_CONFIG_JSON: &str = r#"{"schema_version":1,"enabled":true,"bindings":[{"action":"names","modifiers":["ctrl","alt"],"key":"F9"},{"action":"params","modifiers":["ctrl","alt"],"key":"F9"}]}"#;

#[derive(Clone)]
struct BindingSpec {
    action: String,
    mask: u32,
    key_vk: u32,
}

#[derive(Clone)]
struct StatusBinding {
    action: String,
    registered: bool,
    error: Option<String>,
}

struct Handle(HANDLE);

impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0);
        }
    }
}

fn data_directory() -> Option<PathBuf> {
    if let Some(home) = std::env::var_os("BAE_HOME")
        && !home.is_empty()
    {
        return Some(PathBuf::from(home).join("data").join("BAELocalizer"));
    }
    let appdata = std::env::var_os("APPDATA")?;
    Some(PathBuf::from(appdata).join("BAELocalizer"))
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn write_atomic(path: &Path, text: &str) {
    if let Some(parent) = path.parent()
        && std::fs::create_dir_all(parent).is_err()
    {
        return;
    }
    let file_name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "state".to_owned());
    let temp = path.with_file_name(format!("{file_name}.{}.tmp", std::process::id()));
    if std::fs::write(&temp, text).is_err() {
        return;
    }
    if std::fs::rename(&temp, path).is_err() {
        let _ = std::fs::remove_file(path);
        let _ = std::fs::rename(&temp, path);
    }
}

fn parse_key(value: &str) -> Option<u32> {
    let key = value.trim().to_ascii_uppercase();
    let bytes = key.as_bytes();
    if bytes.len() == 1 {
        if bytes[0].is_ascii_uppercase() || bytes[0].is_ascii_digit() {
            return Some(bytes[0] as u32);
        }
        return None;
    }
    if let Some(number) = key.strip_prefix('F') {
        let n: u32 = number.parse().ok()?;
        if (1..=12).contains(&n) {
            return Some(0x70 + n - 1);
        }
    }
    None
}

fn parse_config(text: &str) -> Result<(bool, Vec<BindingSpec>), String> {
    let document: Value = serde_json::from_str(text).map_err(|error| format!("配置不是有效 JSON：{error}"))?;
    let object = document
        .as_object()
        .ok_or_else(|| "配置根节点必须是对象".to_owned())?;
    if object.get("schema_version").and_then(Value::as_u64) != Some(1) {
        return Err("schema_version 必须为 1".into());
    }
    let enabled = object
        .get("enabled")
        .and_then(Value::as_bool)
        .ok_or_else(|| "enabled 必须是布尔值".to_owned())?;
    let entries = object
        .get("bindings")
        .and_then(Value::as_array)
        .ok_or_else(|| "bindings 必须是数组".to_owned())?;
    let mut bindings = Vec::new();
    let mut actions = Vec::new();
    for entry in entries {
        let entry = entry
            .as_object()
            .ok_or_else(|| "快捷键条目必须是对象".to_owned())?;
        let action = entry
            .get("action")
            .and_then(Value::as_str)
            .ok_or_else(|| "快捷键缺少 action".to_owned())?;
        if action != "names" && action != "params" {
            return Err(format!("未知快捷键动作：{action}"));
        }
        if actions.iter().any(|existing| existing == action) {
            return Err(format!("快捷键动作重复：{action}"));
        }
        actions.push(action.to_owned());
        let modifiers = entry
            .get("modifiers")
            .and_then(Value::as_array)
            .ok_or_else(|| "modifiers 必须是数组".to_owned())?;
        let mut mask: u32 = 0;
        for modifier in modifiers {
            let modifier = modifier
                .as_str()
                .ok_or_else(|| "modifier 必须是字符串".to_owned())?
                .to_ascii_lowercase();
            let bit = match modifier.as_str() {
                "ctrl" => MOD_CONTROL,
                "alt" => MOD_ALT,
                "shift" => MOD_SHIFT,
                _ => return Err(format!("不支持的修饰键：{modifier}")),
            };
            if mask & bit == 0 {
                mask |= bit;
            }
        }
        if mask & (MOD_CONTROL | MOD_ALT) == 0 {
            return Err("快捷键至少需要 Ctrl 或 Alt".into());
        }
        let key_name = entry
            .get("key")
            .and_then(Value::as_str)
            .ok_or_else(|| "快捷键缺少 key".to_owned())?;
        let key_vk = parse_key(key_name).ok_or_else(|| format!("不支持的主键：{key_name}"))?;
        bindings.push(BindingSpec {
            action: action.to_owned(),
            mask,
            key_vk,
        });
    }
    if actions.len() != 2 {
        return Err("快捷键配置必须同时包含 names 和 params".into());
    }
    bindings.sort_by_key(|binding| if binding.action == "names" { 0 } else { 1 });
    Ok((enabled, bindings))
}

fn register_bindings(bindings: &[BindingSpec]) -> (Vec<i32>, Vec<StatusBinding>) {
    let mut registered_ids = Vec::new();
    let mut statuses = vec![
        StatusBinding { action: "names".into(), registered: false, error: None },
        StatusBinding { action: "params".into(), registered: false, error: None },
    ];
    let mut groups: Vec<(u32, u32, Vec<String>)> = Vec::new();
    for binding in bindings {
        if let Some(group) = groups
            .iter_mut()
            .find(|group| group.0 == binding.mask && group.1 == binding.key_vk)
        {
            group.2.push(binding.action.clone());
        } else {
            groups.push((binding.mask, binding.key_vk, vec![binding.action.clone()]));
        }
    }
    for (mask, key_vk, actions) in groups {
        let id = if actions.len() >= 2 {
            HOTKEY_BOTH
        } else if actions.iter().any(|action| action == "names") {
            HOTKEY_NAMES
        } else {
            HOTKEY_PARAMS
        };
        let modifiers: HOT_KEY_MODIFIERS = mask | MOD_NOREPEAT;
        let ok = unsafe { RegisterHotKey(std::ptr::null_mut(), id, modifiers, key_vk) };
        if ok != 0 {
            registered_ids.push(id);
            for action in actions {
                if let Some(status) = statuses.iter_mut().find(|status| status.action == action) {
                    status.registered = true;
                    status.error = None;
                }
            }
        } else {
            let error = unsafe { GetLastError() };
            let message = if error == 1409 {
                    "快捷键已被其他程序占用".into()
                } else {
                    format!("Windows error {error}")
                };
            for action in actions {
                if let Some(status) = statuses.iter_mut().find(|status| status.action == action) {
                    status.registered = false;
                    status.error = Some(message.clone());
                }
            }
        }
    }
    (registered_ids, statuses)
}

fn unregister_ids(ids: &mut Vec<i32>) {
    for id in ids.drain(..) {
        unsafe {
            UnregisterHotKey(std::ptr::null_mut(), id);
        }
    }
}

fn update_flags(pid: u32, toggle_names: bool, toggle_params: bool, settings_path: &Path) -> bool {
    let Some(mapping) = open_existing_mapping(pid) else {
        return false;
    };
    let flags = unsafe { mapping.read(4) };
    let mut names = flags & FLAG_MASTER != 0 && flags & FLAG_NAMES != 0;
    let mut params = flags & FLAG_MASTER != 0 && flags & FLAG_PARAMS != 0;
    if toggle_names {
        names = !names;
    }
    if toggle_params {
        params = !params;
    }
    let next = (if names || params { FLAG_MASTER } else { 0 })
        | (if names { FLAG_NAMES } else { 0 })
        | (if params { FLAG_PARAMS } else { 0 });
    unsafe {
        mapping.write(4, next);
    }
    drop(mapping);
    repaint_windows(pid);
    write_atomic(
        settings_path,
        &format!("{{\n  \"schema_version\": 3,\n  \"flags\": {next}\n}}\n"),
    );
    true
}

fn status_document(
    target_pid: u32,
    enabled: bool,
    invalid: Option<&str>,
    bindings: &[StatusBinding],
    mapping_ready: bool,
) -> Value {
    let state = if invalid.is_some() {
        "invalid"
    } else if !enabled {
        "disabled"
    } else if bindings.iter().any(|binding| !binding.registered) {
        "partial"
    } else if !mapping_ready {
        "no_mapping"
    } else {
        "ready"
    };
    json!({
        "schema_version": 1,
        "pid": target_pid,
        "helper_pid": std::process::id(),
        "state": state,
        "error": invalid,
        "bindings": bindings.iter().map(|binding| json!({
            "action": binding.action,
            "registered": binding.registered,
            "error": binding.error,
        })).collect::<Vec<_>>(),
        "updated_at": now_ms(),
    })
}

fn daemon_loop(pid: u32, process: &Handle, data_dir: &Path) -> Result<(), BridgeError> {
    let config_path = data_dir.join("shortcuts.json");
    let status_path = data_dir.join("shortcuts-status.json");
    let settings_path = data_dir.join("settings.json");

    let mut last_config_text: Option<String> = None;
    let mut registered_ids: Vec<i32> = Vec::new();
    let mut enabled = false;
    let mut invalid: Option<String> = None;
    let mut statuses: Vec<StatusBinding> = Vec::new();
    let mut last_status_write: Option<Instant> = None;
    let mut need_status_write = true;
    let mut previous_status: Option<String> = None;
    let mut msg: MSG = unsafe { std::mem::zeroed() };

    loop {
        let target = unsafe { WaitForSingleObject(process.0, 0) };
        if target == WAIT_OBJECT_0 || target != WAIT_TIMEOUT {
            break;
        }

        let config_text = std::fs::read_to_string(&config_path)
            .unwrap_or_else(|_| DEFAULT_CONFIG_JSON.to_owned());
        if last_config_text.as_ref() != Some(&config_text) {
            unregister_ids(&mut registered_ids);
            enabled = false;
            invalid = None;
            statuses.clear();
            match parse_config(&config_text) {
                Ok((wanted, specs)) => {
                    enabled = wanted;
                    if wanted {
                        let (ids, new_statuses) = register_bindings(&specs);
                        registered_ids = ids;
                        statuses = new_statuses;
                    } else {
                        statuses = specs
                            .iter()
                            .map(|spec| StatusBinding {
                                action: spec.action.clone(),
                                registered: false,
                                error: None,
                            })
                            .collect();
                    }
                }
                Err(error) => invalid = Some(error),
            }
            last_config_text = Some(config_text);
            need_status_write = true;
        }

        loop {
            let has_message = unsafe {
                PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE)
            };
            if has_message == 0 {
                break;
            }
            if msg.message == WM_HOTKEY {
                let (toggle_names, toggle_params) = match msg.wParam as i32 {
                    HOTKEY_NAMES => (true, false),
                    HOTKEY_PARAMS => (false, true),
                    HOTKEY_BOTH => (true, true),
                    _ => continue,
                };
                if update_flags(pid, toggle_names, toggle_params, &settings_path) {
                    need_status_write = true;
                }
            }
        }

        let due = last_status_write.is_none_or(|time| time.elapsed() >= Duration::from_millis(750));
        if need_status_write || due {
            let mapping_ready = open_existing_mapping(pid).is_some_and(|mapping| unsafe {
                mapping.read(40) == INIT_READY
                    && mapping.read(44) == EXPECTED_HOOK_ABI
                    && mapping.read(48) != 0
            });
            let document = status_document(pid, enabled, invalid.as_deref(), &statuses, mapping_ready);
            let mut text = document.to_string();
            text.push('\n');
            if previous_status.as_deref() != Some(text.as_str()) || due {
                write_atomic(&status_path, &text);
                previous_status = Some(text);
            }
            last_status_write = Some(Instant::now());
            need_status_write = false;
        }

        std::thread::sleep(Duration::from_millis(25));
    }

    unregister_ids(&mut registered_ids);
    Ok(())
}

pub fn run(args: &[String]) -> Result<(), BridgeError> {
    let pid = parse_arg(args, "--pid")?
        .parse::<u32>()
        .map_err(|_| BridgeError::new("invalid_argument", "--pid must be a positive integer"))?;
    if pid == 0 {
        return Err(BridgeError::new("invalid_argument", "--pid must not be zero"));
    }

    let name: Vec<u16> = format!(r"Local\BaeLocalizerHotkeys.{pid}")
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let mutex = unsafe { CreateMutexW(std::ptr::null(), 0, name.as_ptr()) };
    if mutex.is_null() {
        return Err(BridgeError::new(
            "hotkey_helper_failed",
            format!("CreateMutexW failed (Windows error {})", unsafe { GetLastError() }),
        ));
    }
    let mutex = Handle(mutex);
    if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS {
        // A daemon for this BAE process is already running.
        return Ok(());
    }
    let process = unsafe { OpenProcess(PROCESS_ALL_ACCESS, 0, pid) };
    if process.is_null() {
        return Err(BridgeError::new(
            "target_not_found",
            format!("cannot open BAE process {pid} (Windows error {})", unsafe { GetLastError() }),
        ));
    }
    let process = Handle(process);
    let data_dir = data_directory()
        .ok_or_else(|| BridgeError::new("config_unavailable", "cannot determine BAE_HOME/APPDATA"))?;
    let _ = std::fs::create_dir_all(&data_dir);
    let result = daemon_loop(pid, &process, &data_dir);
    drop(process);
    drop(mutex);
    result
}
