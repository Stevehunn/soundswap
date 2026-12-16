/// Soundswap core services shared by the desktop application.
pub mod audio_service;
pub mod config;
pub mod diagnostics;
pub mod updater;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_configuration_contains_expected_preferences() {
        let config = config::Configuration::default();

        assert_eq!(config.theme, "system");
        assert_eq!(config.language, "en");
        assert!(config.check_for_updates);
        assert!(config.notify_on_profile_change);
        assert!(config.start_with_windows);
        assert!(config.active_profile.is_none());
    }

    #[test]
    fn update_options_target_the_project_release_repository() {
        let options = updater::UpdateOptions::default();

        assert_eq!(options.owner, "Stevehunn");
        assert_eq!(options.repository, "soundswap");
        assert_eq!(options.check_interval_seconds, 43_200);
        assert!(options.releases_page_url().contains("Stevehunn/soundswap"));
    }
}
