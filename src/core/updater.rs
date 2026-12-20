//! GitHub release checking and SHA-256 verification.

use reqwest::Client;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::time::Duration;

/// Maximum time spent waiting for the GitHub latest-release response.
pub const UPDATE_CHECK_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Debug, Clone, Deserialize, Default)]
pub struct ReleaseAsset {
    pub name: String,
    #[serde(default, rename = "browser_download_url")]
    pub download_url: String,
    #[serde(default)]
    pub size: Option<i64>,
    #[serde(default, deserialize_with = "deserialize_sha256")]
    pub sha256_hash: Option<String>,
}

fn deserialize_sha256<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = Option::<String>::deserialize(deserializer)?;
    Ok(value.map(|digest| {
        digest
            .strip_prefix("sha256:")
            .unwrap_or(&digest)
            .to_ascii_lowercase()
    }))
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct ReleaseInfo {
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub tag_name: String,
    #[serde(default, rename = "name")]
    pub title: String,
    #[serde(default, rename = "html_url")]
    pub url: String,
    #[serde(default)]
    pub assets: Vec<ReleaseAsset>,
}

#[derive(Debug, Clone)]
pub struct UpdateOptions {
    pub owner: String,
    pub repository: String,
    pub check_interval_seconds: i64,
}

impl Default for UpdateOptions {
    fn default() -> Self {
        Self {
            owner: "Stevehunn".to_string(),
            repository: "soundswap".to_string(),
            check_interval_seconds: 43_200,
        }
    }
}

impl UpdateOptions {
    pub fn latest_release_api_url(&self) -> String {
        format!(
            "https://api.github.com/repos/{}/{}/releases/latest",
            self.owner, self.repository
        )
    }

    pub fn releases_page_url(&self) -> String {
        format!(
            "https://github.com/{}/{}/releases",
            self.owner, self.repository
        )
    }
}

/// Fetch and deserialize the latest published GitHub release.
pub async fn check_for_updates(
    options: &UpdateOptions,
    client: Client,
) -> Result<ReleaseInfo, reqwest::Error> {
    fetch_release_from_url(&options.latest_release_api_url(), client).await
}

async fn fetch_release_from_url(url: &str, client: Client) -> Result<ReleaseInfo, reqwest::Error> {
    fetch_release_from_url_with_timeout(url, client, UPDATE_CHECK_TIMEOUT).await
}

async fn fetch_release_from_url_with_timeout(
    url: &str,
    client: Client,
    timeout: Duration,
) -> Result<ReleaseInfo, reqwest::Error> {
    let response = client
        .get(url)
        .header(reqwest::header::USER_AGENT, "Soundswap")
        .timeout(timeout)
        .send()
        .await?
        .error_for_status()?;

    let mut release: ReleaseInfo = response.json().await?;
    if release.version.is_empty() {
        release.version = release.tag_name.trim_start_matches('v').to_string();
    }
    Ok(release)
}

/// Returns true when the latest release is newer than the installed version.
pub fn is_outdated(current_version: &str, release_tag_name: &str) -> bool {
    matches!(
        compare_versions(current_version, release_tag_name),
        Some(std::cmp::Ordering::Less)
    )
}

/// Compare two semantic versions, accepting the conventional Git tag `v` prefix.
fn compare_versions(a: &str, b: &str) -> Option<std::cmp::Ordering> {
    fn parse(value: &str) -> Option<semver::Version> {
        let value = value.trim();
        let value = value.strip_prefix('v').unwrap_or(value);
        semver::Version::parse(value).ok()
    }

    Some(parse(a)?.cmp_precedence(&parse(b)?))
}

/// Verify a downloaded file against a hexadecimal SHA-256 digest.
pub fn verify_sha256(file_data: &[u8], expected_hash: &str) -> bool {
    let expected = expected_hash
        .trim()
        .strip_prefix("sha256:")
        .unwrap_or(expected_hash.trim());
    if expected.len() != 64 || !expected.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return false;
    }
    let actual = format!("{:x}", Sha256::digest(file_data));
    actual.eq_ignore_ascii_case(expected)
}

/// Check whether a release newer than the installed version is available.
pub async fn check_updates(
    options: &UpdateOptions,
    client: Client,
    current_version: &str,
) -> Option<String> {
    check_updates_from_url(&options.latest_release_api_url(), client, current_version).await
}

async fn check_updates_from_url(
    url: &str,
    client: Client,
    current_version: &str,
) -> Option<String> {
    match fetch_release_from_url(url, client).await {
        Ok(release) if is_outdated(current_version, &release.tag_name) => Some(release.tag_name),
        Ok(_) => None,
        Err(error) => {
            eprintln!("Failed to check for updates: {error}");
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mock_delayed_release_server(delay: Duration) -> String {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").expect("local server should bind");
        let address = listener
            .local_addr()
            .expect("server address should be available");

        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("request should connect");
            let mut request = [0; 1024];
            let _ = stream.read(&mut request);
            std::thread::sleep(delay);
            let body = r#"{"tag_name":"v1.5.0"}"#;
            let _ = write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
        });

        format!("http://{address}/latest")
    }

    fn mock_release_server(status: &str, body: &str) -> String {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").expect("local server should bind");
        let address = listener
            .local_addr()
            .expect("server address should be available");
        let body = body.to_string();
        let status = status.to_string();

        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("request should connect");
            let mut request = [0; 1024];
            let _ = stream.read(&mut request);
            write!(
                stream,
                "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            )
            .expect("mock response should be written");
        });

        format!("http://{address}/latest")
    }

    #[test]
    fn fetch_release_returns_timeout_when_server_does_not_respond_in_time() {
        let url = mock_delayed_release_server(Duration::from_millis(100));
        let result = tauri::async_runtime::block_on(fetch_release_from_url_with_timeout(
            &url,
            Client::new(),
            Duration::from_millis(10),
        ));

        assert!(result
            .expect_err("delayed response should time out")
            .is_timeout());
    }

    #[test]
    fn fetch_release_uses_local_http_response_and_normalizes_tag_version() {
        let url = mock_release_server("200 OK", r#"{"tag_name":"v1.5.0"}"#);
        let release = tauri::async_runtime::block_on(fetch_release_from_url(&url, Client::new()))
            .expect("valid release response should deserialize");

        assert_eq!(release.tag_name, "v1.5.0");
        assert_eq!(release.version, "1.5.0");
    }

    #[test]
    fn fetch_release_returns_error_for_non_success_http_status() {
        let url = mock_release_server("404 Not Found", r#"{"message":"not found"}"#);
        let result = tauri::async_runtime::block_on(fetch_release_from_url(&url, Client::new()));

        assert!(result.is_err());
    }

    #[test]
    fn fetch_release_returns_error_for_malformed_json() {
        let url = mock_release_server("200 OK", "{invalid json");
        let result = tauri::async_runtime::block_on(fetch_release_from_url(&url, Client::new()));

        assert!(result.is_err());
    }

    #[test]
    fn check_updates_returns_tag_only_when_release_is_newer() {
        let newer_url = mock_release_server("200 OK", r#"{"tag_name":"v1.5.0"}"#);
        let newer = tauri::async_runtime::block_on(check_updates_from_url(
            &newer_url,
            Client::new(),
            "1.4.0",
        ));
        assert_eq!(newer.as_deref(), Some("v1.5.0"));

        let current_url = mock_release_server("200 OK", r#"{"tag_name":"v1.4.0"}"#);
        let current = tauri::async_runtime::block_on(check_updates_from_url(
            &current_url,
            Client::new(),
            "1.4.0",
        ));
        assert_eq!(current, None);
    }

    #[test]
    fn check_updates_returns_none_when_http_request_fails() {
        let url = mock_release_server("500 Internal Server Error", "{}");
        let result =
            tauri::async_runtime::block_on(check_updates_from_url(&url, Client::new(), "1.4.0"));

        assert_eq!(result, None);
    }

    #[test]
    fn test_version_comparison() {
        assert!(is_outdated("v1.0.0", "v2.0.0"));
        assert!(!is_outdated("v2.0.0", "v1.0.0"));
        assert!(!is_outdated("v1.0.0", "v1.0.0"));
        assert!(is_outdated("1.9.9", "v1.10.0"));
    }

    #[test]
    fn test_sha256_verification() {
        let file_data = b"hello world";
        let expected = "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9";
        assert!(verify_sha256(file_data, expected));
        assert!(!verify_sha256(file_data, "abc123"));
    }

    #[test]
    fn test_default_options() {
        let options = UpdateOptions::default();
        assert_eq!(options.owner, "Stevehunn");
        assert_eq!(options.repository, "soundswap");
        assert_eq!(options.check_interval_seconds, 43_200);
        assert!(options.releases_page_url().contains("Stevehunn/soundswap"));
    }

    #[test]
    fn test_release_default_is_not_recursive() {
        assert!(ReleaseInfo::default().assets.is_empty());
    }

    #[test]
    fn version_comparison_accepts_optional_v_prefix_and_build_metadata() {
        assert_eq!(
            compare_versions("v1.2.3", "1.2.3+build.7"),
            Some(std::cmp::Ordering::Equal)
        );
    }

    #[test]
    fn version_comparison_orders_numeric_components_and_prereleases() {
        assert_eq!(
            compare_versions("1.9.9", "2.0.0"),
            Some(std::cmp::Ordering::Less)
        );
        assert_eq!(
            compare_versions("1.9.9", "1.10.0"),
            Some(std::cmp::Ordering::Less)
        );
        assert_eq!(
            compare_versions("1.2.9", "1.2.10"),
            Some(std::cmp::Ordering::Less)
        );
        assert_eq!(
            compare_versions("1.5.0-beta.2", "1.5.0-beta.10"),
            Some(std::cmp::Ordering::Less)
        );
        assert_eq!(
            compare_versions("1.5.0-beta.10", "1.5.0"),
            Some(std::cmp::Ordering::Less)
        );
    }

    #[test]
    fn invalid_semantic_versions_are_not_treated_as_zero() {
        assert_eq!(compare_versions("1.x.0", "1.0.0"), None);
        assert_eq!(compare_versions("1.0", "1.0.0"), None);
        assert_eq!(compare_versions("", "1.0.0"), None);
        assert!(!is_outdated("1.4.0", "not-a-version"));
    }

    #[test]
    fn stable_release_is_newer_than_same_version_prerelease() {
        assert!(is_outdated("1.5.0-beta.1", "v1.5.0"));
        assert!(!is_outdated("1.5.0", "v1.5.0-beta.2"));
        assert!(is_outdated("1.4.0", "v1.5.0-beta.1"));
    }

    #[test]
    fn update_options_build_latest_release_api_url_from_repository_fields() {
        let options = UpdateOptions {
            owner: "example-owner".to_string(),
            repository: "example-repo".to_string(),
            check_interval_seconds: 60,
        };

        assert_eq!(
            options.latest_release_api_url(),
            "https://api.github.com/repos/example-owner/example-repo/releases/latest"
        );
    }

    #[test]
    fn release_metadata_deserializes_github_fields_and_normalizes_sha256() {
        let payload = r#"{
            "tag_name": "v1.5.0",
            "name": "Soundswap 1.5.0",
            "html_url": "https://github.com/Stevehunn/soundswap/releases/tag/v1.5.0",
            "assets": [{
                "name": "Soundswap_1.5.0_x64_en-US.msi",
                "browser_download_url": "https://github.com/Stevehunn/soundswap/releases/download/v1.5.0/Soundswap_1.5.0_x64_en-US.msi",
                "size": 123456,
                "sha256_hash": "sha256:ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789"
            }]
        }"#;

        let release: ReleaseInfo = serde_json::from_str(payload).unwrap();
        assert_eq!(release.tag_name, "v1.5.0");
        assert_eq!(release.title, "Soundswap 1.5.0");
        assert_eq!(
            release.url,
            "https://github.com/Stevehunn/soundswap/releases/tag/v1.5.0"
        );
        assert_eq!(release.assets.len(), 1);

        let asset = &release.assets[0];
        assert_eq!(asset.name, "Soundswap_1.5.0_x64_en-US.msi");
        assert!(asset
            .download_url
            .ends_with("Soundswap_1.5.0_x64_en-US.msi"));
        assert_eq!(asset.size, Some(123456));
        assert_eq!(
            asset.sha256_hash.as_deref(),
            Some("abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789")
        );
    }

    #[test]
    fn release_metadata_defaults_missing_optional_fields() {
        let release: ReleaseInfo = serde_json::from_str(r#"{"tag_name":"v1.5.0"}"#).unwrap();

        assert_eq!(release.tag_name, "v1.5.0");
        assert!(release.version.is_empty());
        assert!(release.title.is_empty());
        assert!(release.url.is_empty());
        assert!(release.assets.is_empty());
    }

    #[test]
    fn sha256_verification_accepts_prefixed_and_uppercase_digests() {
        let file_data = b"hello world";
        let expected = "B94D27B9934D3E08A52E52D7DA7DABFAC484EFE37A5380EE9088F7ACE2EFCDE9";

        assert!(verify_sha256(file_data, expected));
        assert!(verify_sha256(file_data, &format!("sha256:{expected}")));
        assert!(!verify_sha256(
            file_data,
            &format!("sha256:{}", "g".repeat(64))
        ));
    }
}
