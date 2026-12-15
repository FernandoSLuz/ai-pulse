package com.aipulse.mobile;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.net.ConnectivityManager;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;
import static java.nio.charset.StandardCharsets.UTF_8;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ORIGIN = "https://" + HOST;
    private static final int IMPORT = 3201;
    private static final String CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        + "img-src 'self' data:; connect-src 'self'; frame-src 'none'; base-uri 'none'; "
        + "form-action 'none'; object-src 'none'; frame-ancestors 'none'";
    private WebView web;
    private Transport transport;
    private ModelStore models;

    private JSONObject bundled(String file) throws Exception {
        try (InputStream input = getAssets().open(file)) {
            return new JSONObject(new String(Transport.bounded(input, 256 * 1024), UTF_8));
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        try {
            Set<String> urls = new HashSet<>();
            JSONArray feeds = bundled("sources.json").getJSONArray("feeds");
            for (int i = 0; i < feeds.length(); i++) urls.add(feeds.getJSONObject(i).getString("url"));
            transport = new Transport(urls);
            models = new ModelStore(getApplicationContext(), bundled("profiles.json"));
        } catch (Exception e) {
            throw new IllegalStateException("Invalid bundled configuration", e);
        }
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(12,16,24));
        WebSettings settings = web.getSettings();
        // JavaScript runs only in packaged assets. No JS interface is attached.
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setGeolocationEnabled(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        CookieManager.getInstance().setAcceptCookie(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new Client());
        web.setDownloadListener((url, agent, disposition, mime, length) -> unavailable());
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(12,16,24));
        root.addView(web, new FrameLayout.LayoutParams(-1,-1));
        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets edges = insets.getInsets(WindowInsets.Type.systemBars() |
                    WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(edges.left, edges.top, edges.right, edges.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);
        web.loadUrl(ORIGIN + "/index.html");
    }

    private void unavailable() {
        Toast.makeText(this, "Cannot open this link. Check your browser.", Toast.LENGTH_SHORT).show();
    }

    private final class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (request.isForMainFrame() && request.hasGesture() && !request.isRedirect()
                    && !HOST.equals(url.getHost()) && Transport.external(url.toString())) {
                try {
                    Intent browser = new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE);
                    startActivity(browser);
                } catch (ActivityNotFoundException | SecurityException e) { unavailable(); }
            }
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String path = url.getEncodedPath();
            if (!"https".equals(url.getScheme()) || !HOST.equals(url.getEncodedAuthority())
                || !"GET".equals(request.getMethod()) || path == null || url.getEncodedQuery() != null
                || url.getEncodedFragment() != null || (request.isForMainFrame() && !"/index.html".equals(path))) {
                return denied();
            }
            if (path.startsWith("/device/")) {
                if (request.isForMainFrame() || !"v1".equals(header(request, "X-Pulse"))) return denied();
                String encoded = header(request, "X-Pulse-Input");
                if (encoded.length() > 24576) return denied();
                return device(path, Uri.decode(encoded));
            }
            if (!path.matches("/(?:shared/)?[a-zA-Z0-9_-]+\\.(?:js|css|html|png|json|txt)")) return denied();
            String mime = path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css"
                : path.endsWith(".png") ? "image/png" : path.endsWith(".json") ? "application/json"
                : path.endsWith(".html") ? "text/html" : "text/plain";
            try {
                return response(200, mime, getAssets().open(path.substring(1)));
            } catch (IOException missing) { return denied(); }
        }
    }

    private static String header(WebResourceRequest request, String name) {
        for (Map.Entry<String,String> entry : request.getRequestHeaders().entrySet())
            if (name.equalsIgnoreCase(entry.getKey())) return entry.getValue();
        return "";
    }

    private WebResourceResponse device(String path, String value) {
        try {
            switch (path) {
                case "/device/network":
                    boolean online = getSystemService(ConnectivityManager.class).getActiveNetwork() != null;
                    return text(200, online ? "true" : "false");
                case "/device/read":
                    return response(200,"text/plain",new ByteArrayInputStream(transport.read(value)));
                case "/device/import":
                    models.select(value);
                    runOnUiThread(this::chooseFile);
                    break;
                case "/device/pause":
                case "/device/resume":
                    models.pause(path.endsWith("pause"));
                    break;
                case "/device/ask":
                    return text(200, new JSONObject().put("reply",models.ask(value)).toString());
                case "/device/status": break;
                default: return denied();
            }
            return text(200, models.status().toString());
        } catch (IOException e) {
            String message = e.getMessage();
            return text(502, message != null && message.startsWith("Source ") ? message : "Network unavailable or request timed out");
        } catch (IllegalArgumentException | IllegalStateException e) {
            return text(400, e.getMessage() == null ? "Invalid request" : e.getMessage());
        } catch (Exception e) { return denied(); }
    }

    private static WebResourceResponse response(int status, String mime, InputStream input) {
        Map<String,String> headers = new HashMap<>();
        headers.put("Content-Security-Policy", CSP);
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Referrer-Policy", "no-referrer");
        return new WebResourceResponse(mime, "UTF-8", status, status == 200 ? "OK" : "Unavailable", headers, input);
    }
    private static WebResourceResponse text(int status, String message) {
        return response(status, "text/plain", new ByteArrayInputStream(message.getBytes(UTF_8)));
    }
    private static WebResourceResponse denied() { return text(403, "Request blocked"); }

    private void chooseFile() {
        try {
            Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*").putExtra(Intent.EXTRA_LOCAL_ONLY, true);
            startActivityForResult(picker, IMPORT);
        } catch (ActivityNotFoundException | SecurityException e) { models.importFile(null); }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == IMPORT) models.importFile(result == RESULT_OK && data != null ? data.getData() : null);
    }

    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override protected void onResume() {
        super.onResume();
        web.onResume();
        web.evaluateJavascript("window.dispatchEvent(new Event('pulse-resume'))", null);
    }
    @Override protected void onDestroy() {
        web.stopLoading();
        web.destroy();
        super.onDestroy();
    }
}
