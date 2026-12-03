// Keep profile activation events and their asynchronous configuration snapshots in order.
function createProfileActivationHandler({
  loadConfiguration,
  updateActiveProfile,
  showProfileToast,
  reconcileConfiguration,
  reportError
}) {
  let latestRevision = 0;

  return async function handleProfileActivated(event) {
    const revision = ++latestRevision;
    const profileName = String(event.payload);

    if (updateActiveProfile(profileName)) {
      showProfileToast(profileName);
    }

    try {
      const latestConfiguration = await loadConfiguration();

      // A newer activation event arrived while this snapshot was loading.
      // Never let an older response replace the newer active profile in the UI.
      if (revision !== latestRevision) return;

      reconcileConfiguration(latestConfiguration);
    } catch (error) {
      if (revision === latestRevision) {
        reportError(error);
      }
    }
  };
}
