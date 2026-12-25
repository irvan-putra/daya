package com.vanipy.daya;

import android.webkit.JavascriptInterface;

/**
 * The only surface the page can call.
 *
 * Everything here answers with a JSON string and touches no view: WebView calls
 * these on its own bridge thread, so the store does the locking and the UI work
 * is posted where it belongs.
 */
public final class DayaBridge {

    private final MainActivity activity;
    private final ModelStore store;
    private final MotionFeed motion;
    private final String version;

    DayaBridge(MainActivity activity, ModelStore store, MotionFeed motion, String version) {
        this.activity = activity;
        this.store = store;
        this.motion = motion;
        this.version = version;
    }

    @JavascriptInterface
    public String version() {
        return version;
    }

    /** What a page's fetch should do with this URL: pass it through, serve it, or ask about it. */
    @JavascriptInterface
    public String ensure(String url) {
        try {
            return store.ensureJson(url);
        } catch (Exception e) {
            return "{\"state\":\"pass\"}";
        }
    }

    @JavascriptInterface
    public void startDownload(String id) {
        store.startDownload(id);
    }

    @JavascriptInterface
    public void startExtra(String id, String url) {
        store.startExtra(id, url);
    }

    @JavascriptInterface
    public String status(String id) {
        return store.statusJson(id);
    }

    @JavascriptInterface
    public String models() {
        return store.listJson();
    }

    @JavascriptInterface
    public String pages() {
        return store.pagesJson();
    }

    @JavascriptInterface
    public long freeBytes() {
        return store.freeBytes();
    }

    @JavascriptInterface
    public boolean delete(String id) {
        return store.delete(id);
    }

    @JavascriptInterface
    public boolean deleteAll() {
        return store.deleteAll();
    }

    @JavascriptInterface
    public boolean motionAvailable() {
        return motion != null && motion.available();
    }

    @JavascriptInterface
    public void motionStart() {
        if (motion != null) motion.start();
    }

    @JavascriptInterface
    public void motionStop() {
        if (motion != null) motion.stop();
    }

    @JavascriptInterface
    public void openModels() {
        activity.openModels();
    }

    @JavascriptInterface
    public void openPage(String name) {
        activity.openPage(name);
    }
}
