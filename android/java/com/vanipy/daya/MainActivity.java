package com.vanipy.daya;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

/**
 * One WebView, the bundled pages inside it, and a bar with the way back, the
 * models screen, and the version.
 *
 * Microphone and camera are asked for by this activity, on the page's behalf,
 * the first time a page wants them.
 */
public class MainActivity extends Activity {

    private static final String HOME_PAGE = "small-models.html";
    private static final int REQ_MEDIA = 41;

    private WebView web;
    private TextView title;
    private ModelStore store;
    private MotionFeed motion;
    private PermissionRequest pendingRequest;
    private String versionName = "0.0.0";

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        try {
            versionName = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception ignored) {
        }

        store = new ModelStore(this);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#fafafa"));

        root.addView(buildBar());

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setLoadWithOverviewMode(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (android.os.Build.VERSION.SDK_INT >= 21) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        }
        web.setBackgroundColor(Color.parseColor("#fafafa"));

        motion = new MotionFeed(web, (android.hardware.SensorManager)
                getSystemService(android.content.Context.SENSOR_SERVICE));
        web.addJavascriptInterface(new DayaBridge(this, store, motion, versionName), "Daya");

        web.setWebViewClient(new WebHost(this, store));
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    public void run() { answerPermission(request); }
                });
            }

            @Override
            public void onReceivedTitle(WebView view, String t) {
                if (title != null && t != null) title.setText(t);
            }
        });

        root.addView(web, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);

        if (saved != null) {
            web.restoreState(saved);
        } else {
            web.loadUrl(WebHost.pageUrl(HOME_PAGE));
        }
    }

    private View buildBar() {
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(Color.parseColor("#ffffff"));
        int pad = dp(8);
        bar.setPadding(pad, dp(6), pad, dp(6));

        bar.addView(button("\u2039", new View.OnClickListener() {
            public void onClick(View v) { goBack(); }
        }));

        title = new TextView(this);
        title.setText("daya " + versionName);
        title.setTextColor(Color.parseColor("#1f2933"));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        title.setSingleLine(true);
        title.setPadding(dp(10), 0, dp(10), 0);
        title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        bar.addView(title, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        bar.addView(button("pages", new View.OnClickListener() {
            public void onClick(View v) { openPage(HOME_PAGE); }
        }));
        bar.addView(button("models", new View.OnClickListener() {
            public void onClick(View v) { openModels(); }
        }));
        return bar;
    }

    private TextView button(String label, View.OnClickListener click) {
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextColor(Color.parseColor("#4f46e5"));
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        t.setPadding(dp(12), dp(8), dp(12), dp(8));
        t.setOnClickListener(click);
        return t;
    }

    private int dp(int v) {
        return Math.round(getResources().getDisplayMetrics().density * v);
    }

    // ------------------------------------------------------------- permissions

    private void answerPermission(PermissionRequest request) {
        List<String> needed = new ArrayList<>();
        for (String r : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)
                    && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.RECORD_AUDIO);
            }
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)
                    && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.CAMERA);
            }
        }
        if (needed.isEmpty()) {
            request.grant(request.getResources());
            return;
        }
        pendingRequest = request;
        requestPermissions(needed.toArray(new String[0]), REQ_MEDIA);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != REQ_MEDIA || pendingRequest == null) return;
        boolean all = results.length > 0;
        for (int r : results) if (r != PackageManager.PERMISSION_GRANTED) all = false;
        if (all) pendingRequest.grant(pendingRequest.getResources());
        else pendingRequest.deny();
        pendingRequest = null;
    }

    // --------------------------------------------------------------- navigation

    void openModels() {
        web.loadUrl(WebHost.pageUrl("__daya/models.html"));
    }

    void openPage(String name) {
        web.loadUrl(WebHost.pageUrl(name));
    }

    void goBack() {
        if (web.canGoBack()) web.goBack();
        else finish();
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (motion != null) motion.stop();
        if (web != null) web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        if (motion != null) motion.stop();
        if (web != null) {
            web.removeJavascriptInterface("Daya");
            web.destroy();
        }
        super.onDestroy();
    }

    String versionName() {
        return versionName;
    }
}
