package space.aisy.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.PluginHandle;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    private long backgroundRevision;
    private long deliveredBackgroundRevision;
    private boolean activityForeground;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        Intent launch = getIntent();
        Uri returnLink = returnData(launch);
        setIntent(withoutBrowserData(launch));
        registerPlugin(AisyStartupPlugin.class);
        super.onCreate(savedInstanceState);
        if (getBridge() == null) return;

        WebView webView = getBridge().getWebView();
        getBridge().setWebViewClient(new AisyReadingDraftStore(getBridge()));
        webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                Uri origin = request.getOrigin();
                String[] resources = request.getResources();
                if (origin != null && "https".equals(origin.getScheme())
                    && "localhost".equals(origin.getEncodedAuthority()) && resources.length == 1
                    && PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0])) {
                    super.onPermissionRequest(request);
                } else {
                    request.deny();
                }
            }
        });
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowContentAccess(false);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            private boolean webBackPending;

            @Override
            public void handleOnBackPressed() {
                String currentUrl = webView.getUrl();
                Uri page = currentUrl == null ? Uri.EMPTY : Uri.parse(currentUrl);
                boolean localPage = "https".equals(page.getScheme())
                    && "localhost".equals(page.getEncodedAuthority());
                if (localPage && "/privacy.html".equals(page.getEncodedPath())) {
                    if (webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        webView.loadUrl("https://localhost/");
                    }
                    return;
                }
                if (localPage && "/".equals(page.getEncodedPath())) {
                    if (webBackPending) return;
                    String fragment = page.getEncodedFragment();
                    String handler = "window.EasyBoostReadingDictionaryBack?.() === true";
                    if (fragment != null && fragment.matches("workshop-(door|room|map|lesson)")) {
                        handler += " || window.EasyBoostWorkshopBack?.() === true";
                    }
                    webBackPending = true;
                    webView.evaluateJavascript(handler, handled -> {
                        webBackPending = false;
                        if (!"true".equals(handled) && !isFinishing() && !isDestroyed()) delegateBack();
                    });
                    return;
                }
                delegateBack();
            }

            private void delegateBack() {
                setEnabled(false);
                try {
                    getOnBackPressedDispatcher().onBackPressed();
                } finally {
                    setEnabled(true);
                }
            }
        });
        acceptReturn(returnLink);
    }

    @Override
    public void onPause() {
        activityForeground = false;
        // The permission dialog can pause this Activity before any audio is captured.
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            backgroundRevision++;
            deliverActivityLifecycle();
        }
        super.onPause();
    }

    @Override
    public void onResume() {
        super.onResume();
        activityForeground = true;
        // A paused WebView may defer the script; replay its background event before foregrounding.
        deliverActivityLifecycle();
    }

    private void deliverActivityLifecycle() {
        if (getBridge() == null || backgroundRevision == 0) return;
        long revision = backgroundRevision;
        boolean pending = revision > deliveredBackgroundRevision;
        if (!pending && !activityForeground) return;
        String script = String.format(Locale.ROOT, """
            (() => {
                if (location.origin !== 'https://localhost' || location.pathname !== '/') return false;
                const revision = %d;
                if (%s) document.dispatchEvent(new CustomEvent('aisy:background', { detail: revision }));
                if (%s) document.dispatchEvent(new CustomEvent('aisy:foreground', { detail: revision }));
                return true;
            })()
            """, revision, pending, activityForeground);
        getBridge().getWebView().evaluateJavascript(script, result -> {
                if ("true".equals(result)) deliveredBackgroundRevision = Math.max(deliveredBackgroundRevision, revision);
            });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        Uri returnLink = returnData(intent);
        Intent sanitized = withoutBrowserData(intent);
        super.onNewIntent(sanitized);
        setIntent(sanitized);
        acceptReturn(returnLink);
    }

    private static Uri returnData(Intent intent) {
        return intent != null && Intent.ACTION_VIEW.equals(intent.getAction()) ? intent.getData() : null;
    }

    private static Intent withoutBrowserData(Intent intent) {
        // The ticket may be used only by the native plugin, so Capacitor and the
        // WebView must never see an incoming browser URI.
        if (intent != null && (Intent.ACTION_VIEW.equals(intent.getAction()) || intent.getData() != null)) {
            return new Intent(Intent.ACTION_MAIN);
        }
        return intent;
    }

    private void acceptReturn(Uri returnLink) {
        if (returnLink == null || getBridge() == null) return;
        PluginHandle handle = getBridge().getPlugin("AisyStartup");
        if (handle != null && handle.getInstance() instanceof AisyStartupPlugin plugin) {
            plugin.acceptReturn(returnLink);
        }
    }
}
