# Local performance profiling

SoundSwap includes opt-in frontend timing diagnostics to help investigate startup and Windows audio operation latency.

## Enable

1. Open SoundSwap.
2. Open the WebView developer tools (usually `Ctrl+Shift+I`).
3. In the Console, run:

   ```js
   localStorage.setItem('soundswap_perf', '1');
   location.reload();
   ```

4. Watch for messages prefixed with `[SoundSwap performance]`.

The timings include:
- `startup.version`: time to retrieve and display the app version.
- `startup.configuration-and-profiles`: time to load configuration, apply language/theme and render profiles (also includes the Windows startup preference lookup).
- `audio.list-devices.*` and `audio.get-default.*`: individual native audio-device requests.
- `audio.set-default.*`: time to change a Windows default audio endpoint.
- `audio.activate-profile`: total time for native profile activation, including both endpoint changes and persistence.

## Disable

Run this in the Console:

```js
localStorage.removeItem('soundswap_perf');
location.reload();
```

Diagnostics are disabled by default. They are calculated locally with the WebView Performance API, printed only to the developer console, and are not written to a file or transmitted anywhere. They do not change audio operations or application settings.
