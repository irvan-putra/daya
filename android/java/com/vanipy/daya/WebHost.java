package com.vanipy.daya;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Serves the bundled pages, and only the bundled pages.
 *
 * The pages are the repository's own docs/ files, copied into assets at build
 * time and untouched here: the shim is added as a script tag as the page is
 * handed to the WebView, so what is on disk stays exactly what the web version
 * publishes. Model files are answered from the app's store, which is what makes
 * them listable and deletable.
 */
final class WebHost extends WebViewClient {

    static final String HOST = "daya.local";
    private static final String ORIGIN = "https://" + HOST;

    private final ModelStore store;
    private final MainActivity activity;
    private final Map<String, String> mime = new HashMap<>();

    WebHost(MainActivity activity, ModelStore store) {
        this.activity = activity;
        this.store = store;
        mime.put("html", "text/html");
        mime.put("css", "text/css");
        mime.put("js", "application/javascript");
        mime.put("mjs", "application/javascript");
        mime.put("json", "application/json");
        mime.put("png", "image/png");
        mime.put("jpg", "image/jpeg");
        mime.put("svg", "image/svg+xml");
        mime.put("wasm", "application/wasm");
        mime.put("onnx", "application/octet-stream");
        mime.put("task", "application/octet-stream");
        mime.put("txt", "text/plain");
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri u = request.getUrl();
        if (u == null || !HOST.equals(u.getHost())) return null;
        String path = u.getPath();
        if (path == null || path.isEmpty()) path = "/";

        if (path.startsWith("/store/")) {
            String rest = path.substring("/store/".length());
            int slash = rest.indexOf('/');
            if (slash <= 0) return notFound();
            File f = store.storeFile(rest.substring(0, slash), rest.substring(slash + 1));
            if (f == null || !f.isFile()) return notFound();
            return fileResponse(f, rest);
        }
        if (path.equals("/__daya/shim.js")) return asset("shim/shim.js", "application/javascript", false);
        if (path.equals("/__daya/models.html")) return asset("models.html", "text/html", true);

        String rel = path.substring(1);
        if (rel.isEmpty()) rel = "small-models.html";
        if (rel.endsWith(".html")) return asset("www/" + rel, "text/html", true);
        return asset("www/" + rel, mimeFor(rel), false);
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri u = request.getUrl();
        if (u == null) return false;
        if (HOST.equals(u.getHost())) return false;
        // Every other link belongs to the phone's browser, not to this app.
        try {
            activity.startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (Exception ignored) {
        }
        return true;
    }

    static String pageUrl(String name) {
        return ORIGIN + "/" + name;
    }

    private String mimeFor(String rel) {
        int dot = rel.lastIndexOf('.');
        if (dot < 0) return "application/octet-stream";
        String ext = rel.substring(dot + 1).toLowerCase();
        String m = mime.get(ext);
        return m == null ? "application/octet-stream" : m;
    }

    private WebResourceResponse asset(String name, String type, boolean injectShim) {
        try {
            InputStream raw = activity.getAssets().open(name);
            if (!injectShim) {
                return new WebResourceResponse(type, "utf-8", raw);
            }
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            int n;
            while ((n = raw.read(b)) > 0) buf.write(b, 0, n);
            raw.close();
            String html = new String(buf.toByteArray(), "UTF-8");
            html = inject(html);
            return new WebResourceResponse(type, "utf-8",
                    new ByteArrayInputStream(html.getBytes("UTF-8")));
        } catch (Exception e) {
            return notFound();
        }
    }

    /**
     * Adds the shim to a page as it is served. The shim is what routes model
     * requests to the store, feeds the phone's sensors in, and marks the pages
     * whose model is already downloaded. The file on disk is not changed.
     */
    private String inject(String html) {
        String tag = "<meta name=\"daya-app\" content=\"" + activity.versionName() + "\">"
                + "<script src=\"/__daya/shim.js\"></script>";
        int head = html.indexOf("<head>");
        if (head >= 0) {
            int at = head + "<head>".length();
            return html.substring(0, at) + tag + html.substring(at);
        }
        return tag + html;
    }

    private WebResourceResponse fileResponse(File f, String name) {
        try {
            FileInputStream in = new FileInputStream(f);
            WebResourceResponse r = new WebResourceResponse(mimeFor(name), null, in);
            if (android.os.Build.VERSION.SDK_INT >= 21) {
                r.setStatusCodeAndReasonPhrase(200, "OK");
            }
            return r;
        } catch (Exception e) {
            return notFound();
        }
    }

    private WebResourceResponse notFound() {
        WebResourceResponse r = new WebResourceResponse("text/plain", "utf-8",
                new ByteArrayInputStream("not found".getBytes()));
        if (android.os.Build.VERSION.SDK_INT >= 21) {
            r.setStatusCodeAndReasonPhrase(404, "Not Found");
        }
        return r;
    }
}
