use crate::launcher;
use reqwest::StatusCode;
use serde::Serialize;
use serde_json::{json, Value};
use std::time::Duration;

const DEV_CONFIG_PATH: &str = "/api/v2/launcher/dev-config";

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum DevConfigResponse {
    Allowed { config: Value },
    Denied,
    Unavailable,
}

#[cfg(any(windows, test))]
fn hwid_from_machine_guid(raw: &str) -> Option<String> {
    use sha2::{Digest, Sha256};

    let guid = raw.trim();
    let well_formed = guid.len() == 36
        && guid.bytes().enumerate().all(|(i, byte)| match i {
            8 | 13 | 18 | 23 => byte == b'-',
            _ => byte.is_ascii_hexdigit(),
        });
    if !well_formed || guid == "00000000-0000-0000-0000-000000000000" {
        return None;
    }
    let input = format!("riv-launcher:windows:v1:{}", guid.to_ascii_lowercase());
    Some(format!("{:x}", Sha256::digest(input.as_bytes())))
}

#[cfg(windows)]
fn device_hwid() -> Option<String> {
    let key = windows_registry::LOCAL_MACHINE
        .open(r"SOFTWARE\Microsoft\Cryptography")
        .ok()?;
    hwid_from_machine_guid(&key.get_string("MachineGuid").ok()?)
}

#[cfg(not(windows))]
fn device_hwid() -> Option<String> {
    None
}

#[tauri::command]
pub async fn fetch_dev_config(api_token: String) -> DevConfigResponse {
    let token = api_token.trim();
    if token.is_empty() {
        return DevConfigResponse::Unavailable;
    }
    let Some(hwid) = device_hwid() else {
        return DevConfigResponse::Unavailable;
    };

    // URL не берётся из публичного конфига. Не пересылаем HWID и токен на редиректы.
    let Ok(client) = launcher::http_client_builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .build()
    else {
        return DevConfigResponse::Unavailable;
    };
    let url = format!("{}{DEV_CONFIG_PATH}", launcher::DRASL_API_SERVER);
    let Ok(response) = client
        .post(url)
        .bearer_auth(token)
        .header(reqwest::header::CACHE_CONTROL, "no-store")
        .json(&json!({ "hwid": hwid }))
        .send()
        .await
    else {
        return DevConfigResponse::Unavailable;
    };

    match response.status() {
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => DevConfigResponse::Denied,
        StatusCode::OK => match response.json::<Value>().await {
            Ok(config)
                if config["launcher_name"].is_string()
                    && config["server_packs"].is_array()
                    && config["wiki"].is_array() =>
            {
                DevConfigResponse::Allowed { config }
            }
            _ => DevConfigResponse::Unavailable,
        },
        _ => DevConfigResponse::Unavailable,
    }
}

#[cfg(test)]
mod tests {
    use super::hwid_from_machine_guid;

    #[test]
    fn hashes_the_canonical_guid() {
        assert_eq!(
            hwid_from_machine_guid(" 01234567-89AB-CDEF-0123-456789ABCDEF ").as_deref(),
            Some("8dd1637fb1580adc451f30f723dccac36ad8afd8308241342593cb567d22fd37"),
        );
    }

    #[test]
    fn rejects_missing_or_invalid_hardware_id() {
        for guid in ["", "machine", "00000000-0000-0000-0000-000000000000"] {
            assert_eq!(hwid_from_machine_guid(guid), None);
        }
    }
}
