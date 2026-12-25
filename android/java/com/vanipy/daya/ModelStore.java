package com.vanipy.daya;

import android.content.Context;
import android.os.StatFs;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * The app's own store for model files.
 *
 * A page never writes its model into the WebView's HTTP cache. The page asks
 * for a URL, this class answers with a file in filesDir/models, and the shim
 * fetches the file over the app's local host instead. So every byte a page
 * downloads is a byte this store owns, can list, and can delete.
 */
final class ModelStore {

    private static final String TAG = "DayaStore";
    private static final String MANIFEST_ASSET = "shim/models.json";

    static final class Model {
        String id = "";
        String name = "";
        String page = "";
        long bytes = 0L;
        final List<String> entry = new ArrayList<>();
        final List<String> match = new ArrayList<>();
    }

    static final class Progress {
        volatile String state = "idle"; // idle, downloading, ready, failed
        volatile long loaded = 0L;
        volatile long total = 0L;
        volatile String error = null;
    }

    private final Context ctx;
    private final File root;
    private final File indexFile;
    private final List<Model> models = new ArrayList<>();
    private final Map<String, Progress> running = new HashMap<>();
    private final Map<String, Long> fetchedAt = new HashMap<>();

    ModelStore(Context ctx) {
        this.ctx = ctx.getApplicationContext();
        this.root = new File(this.ctx.getFilesDir(), "models");
        this.indexFile = new File(root, "index.json");
        loadManifest();
        loadIndex();
    }

    // ---------------------------------------------------------------- manifest

    private void loadManifest() {
        try {
            String json = readAsset(MANIFEST_ASSET);
            JSONObject top = new JSONObject(json);
            JSONArray arr = top.optJSONArray("models");
            if (arr == null) return;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                Model m = new Model();
                m.id = o.optString("id");
                m.name = o.optString("name");
                m.page = o.optString("page");
                m.bytes = o.optLong("bytes", 0L);
                JSONArray e = o.optJSONArray("entry");
                if (e != null) for (int k = 0; k < e.length(); k++) m.entry.add(e.getString(k));
                JSONArray p = o.optJSONArray("match");
                if (p != null) for (int k = 0; k < p.length(); k++) m.match.add(p.getString(k));
                if (!m.id.isEmpty()) models.add(m);
            }
        } catch (Exception e) {
            Log.w(TAG, "manifest unreadable: " + e);
        }
    }

    private String readAsset(String name) throws Exception {
        InputStream in = ctx.getAssets().open(name);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return new String(out.toByteArray(), "UTF-8");
        } finally {
            in.close();
        }
    }

    private void loadIndex() {
        try {
            if (!indexFile.isFile()) return;
            String json = readFile(indexFile);
            JSONObject top = new JSONObject(json);
            Iterator<String> keys = top.keys();
            while (keys.hasNext()) {
                String id = keys.next();
                JSONObject o = top.optJSONObject(id);
                if (o != null) fetchedAt.put(id, o.optLong("fetchedAt", 0L));
            }
        } catch (Exception e) {
            Log.w(TAG, "index unreadable: " + e);
        }
    }

    private void saveIndex() {
        try {
            if (!root.exists()) root.mkdirs();
            JSONObject top = new JSONObject();
            for (Map.Entry<String, Long> e : fetchedAt.entrySet()) {
                JSONObject o = new JSONObject();
                o.put("fetchedAt", e.getValue());
                top.put(e.getKey(), o);
            }
            File tmp = new File(root, "index.json.tmp");
            FileOutputStream out = new FileOutputStream(tmp);
            out.write(top.toString().getBytes("UTF-8"));
            out.close();
            if (indexFile.exists()) indexFile.delete();
            tmp.renameTo(indexFile);
        } catch (Exception e) {
            Log.w(TAG, "index write failed: " + e);
        }
    }

    // ------------------------------------------------------------------ lookup

    private Model modelById(String id) {
        for (Model m : models) if (m.id.equals(id)) return m;
        return null;
    }

    private Model modelFor(String url) {
        if (url == null) return null;
        String u = url.toLowerCase();
        for (Model m : models) {
            for (String prefix : m.match) {
                if (u.startsWith(prefix.toLowerCase())) return m;
            }
        }
        return null;
    }

    /** host/path of a URL, with no scheme, no query, and no way back out of the store. */
    static String relFor(String url) {
        try {
            URL u = new URL(url);
            String host = u.getHost() == null ? "unknown" : u.getHost();
            String path = u.getPath() == null ? "/" : u.getPath();
            StringBuilder sb = new StringBuilder();
            for (String part : (host + path).split("/")) {
                if (part.isEmpty() || part.equals(".") || part.equals("..")) continue;
                if (sb.length() > 0) sb.append('/');
                sb.append(part.replaceAll("[^A-Za-z0-9._-]", "_"));
            }
            return sb.toString();
        } catch (Exception e) {
            return "unknown";
        }
    }

    File dir(String id) {
        return new File(root, id);
    }

    /** The file behind a /store/<id>/<rel> request, or null. */
    File storeFile(String id, String rel) {
        Model m = modelById(id);
        if (m == null || rel == null || rel.isEmpty()) return null;
        File base = dir(id).getAbsoluteFile();
        File f = new File(base, rel).getAbsoluteFile();
        String basePath = base.getPath();
        if (!f.getPath().startsWith(basePath + File.separator)) return null;
        return f;
    }

    // ---------------------------------------------------------------- the API

    /** What the page's fetch needs to know about one URL. */
    synchronized String ensureJson(String url) {
        Model m = modelFor(url);
        if (m == null) return "{\"state\":\"pass\"}";
        String rel = relFor(url);
        File f = new File(dir(m.id), rel);
        if (f.isFile() && f.length() > 0) {
            return "{\"state\":\"ready\",\"id\":" + q(m.id) + ",\"local\":"
                    + q("https://daya.local/store/" + m.id + "/" + rel) + "}";
        }
        Progress p = running.get(m.id);
        if (p != null && "downloading".equals(p.state)) {
            return "{\"state\":\"downloading\",\"id\":" + q(m.id) + "}";
        }
        // A file this model needs that the first download did not carry: small
        // sidecars the library asks for by name. It belongs to the same model,
        // so it goes into the same folder without asking again.
        if (dir(m.id).isDirectory() && anyFile(dir(m.id))) {
            return "{\"state\":\"extra\",\"id\":" + q(m.id) + ",\"url\":" + q(url)
                    + ",\"name\":" + q(m.name) + "}";
        }
        return "{\"state\":\"prompt\",\"id\":" + q(m.id) + ",\"name\":" + q(m.name)
                + ",\"bytes\":" + m.bytes + ",\"free\":" + freeBytes()
                + ",\"page\":" + q(m.page) + "}";
    }

    synchronized void startDownload(String id) {
        final Model m = modelById(id);
        if (m == null) return;
        Progress existing = running.get(id);
        if (existing != null && "downloading".equals(existing.state)) return;
        final Progress p = new Progress();
        p.state = "downloading";
        p.total = m.bytes;
        running.put(id, p);
        Thread t = new Thread(new Runnable() {
            public void run() { runDownload(m, p); }
        }, "daya-download-" + id);
        t.start();
    }

    /** One more file for a model that is already here. */
    synchronized void startExtra(String id, String url) {
        final Model m = modelById(id);
        if (m == null || url == null) return;
        Progress existing = running.get(id);
        if (existing != null && "downloading".equals(existing.state)) return;
        final Progress p = new Progress();
        p.state = "downloading";
        final String target = url;
        final File out = new File(dir(m.id), relFor(target));
        running.put(id, p);
        Thread t = new Thread(new Runnable() {
            public void run() {
                try {
                    File parent = out.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    fetchToFile(target, out, p);
                    p.state = "ready";
                } catch (Exception e) {
                    p.error = e.getMessage() == null ? e.toString() : e.getMessage();
                    p.state = "failed";
                }
            }
        }, "daya-extra-" + id);
        t.start();
    }

    synchronized String statusJson(String id) {
        Progress p = running.get(id);
        Model m = modelById(id);
        long bytes = m == null ? 0L : m.bytes;
        if (p == null) {
            boolean have = m != null && dir(m.id).isDirectory() && anyFile(dir(m.id));
            return "{\"state\":" + q(have ? "ready" : "idle") + ",\"loaded\":0,\"total\":" + bytes + "}";
        }
        return "{\"state\":" + q(p.state) + ",\"loaded\":" + p.loaded + ",\"total\":" + p.total
                + (p.error == null ? "" : ",\"error\":" + q(p.error)) + "}";
    }

    synchronized String listJson() {
        StringBuilder sb = new StringBuilder("{\"free\":").append(freeBytes()).append(",\"used\":")
                .append(usedBytes()).append(",\"models\":[");
        boolean first = true;
        for (Model m : models) {
            File d = dir(m.id);
            long onDisk = dirBytes(d);
            boolean have = onDisk > 0;
            if (!first) sb.append(',');
            first = false;
            Long when = fetchedAt.get(m.id);
            sb.append("{\"id\":").append(q(m.id))
              .append(",\"name\":").append(q(m.name))
              .append(",\"page\":").append(q(m.page))
              .append(",\"bytes\":").append(m.bytes)
              .append(",\"onDisk\":").append(onDisk)
              .append(",\"downloaded\":").append(have)
              .append(",\"fetchedAt\":").append(when == null ? 0L : when.longValue())
              .append('}');
        }
        sb.append("]}");
        return sb.toString();
    }

    /** Per page: does it already have its model, so the hub can say so. */
    synchronized String pagesJson() {
        Map<String, long[]> byPage = new HashMap<>();
        for (Model m : models) {
            long onDisk = dirBytes(dir(m.id));
            long[] agg = byPage.get(m.page);
            if (agg == null) { agg = new long[] { 0L, 0L }; byPage.put(m.page, agg); }
            if (onDisk > 0) { agg[0] += 1; agg[1] += onDisk; }
        }
        StringBuilder sb = new StringBuilder("{");
        boolean first = true;
        for (Map.Entry<String, long[]> e : byPage.entrySet()) {
            if (!first) sb.append(',');
            first = false;
            sb.append(q(e.getKey())).append(":{\"stored\":").append(e.getValue()[0])
              .append(",\"bytes\":").append(e.getValue()[1]).append('}');
        }
        sb.append('}');
        return sb.toString();
    }

    synchronized boolean delete(String id) {
        Model m = modelById(id);
        if (m == null) return false;
        deleteTree(dir(m.id));
        fetchedAt.remove(id);
        Progress p = running.get(id);
        if (p != null && "downloading".equals(p.state)) { p.state = "failed"; p.error = "deleted"; }
        saveIndex();
        return true;
    }

    synchronized boolean deleteAll() {
        for (Model m : models) deleteTree(dir(m.id));
        fetchedAt.clear();
        saveIndex();
        return true;
    }

    long freeBytes() {
        try {
            StatFs s = new StatFs(ctx.getFilesDir().getAbsolutePath());
            return s.getAvailableBytes();
        } catch (Exception e) {
            return 0L;
        }
    }

    long usedBytes() {
        return dirBytes(root);
    }

    // -------------------------------------------------------------- downloads

    private void runDownload(Model m, Progress p) {
        try {
            File d = dir(m.id);
            if (!d.exists() && !d.mkdirs()) throw new Exception("cannot create the model folder");
            long total = 0L;
            for (String u : m.entry) {
                File out = new File(d, relFor(u));
                File parent = out.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();
                fetchToFile(u, out, p);
                total += out.length();
            }
            p.loaded = total;
            p.total = total;
            p.state = "ready";
            synchronized (this) {
                fetchedAt.put(m.id, System.currentTimeMillis());
                saveIndex();
            }
        } catch (Exception e) {
            Log.w(TAG, "download failed for " + m.id + ": " + e);
            p.error = e.getMessage() == null ? e.toString() : e.getMessage();
            p.state = "failed";
            deleteTree(dir(m.id));
        }
    }

    private void fetchToFile(String url, File out, Progress p) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setInstanceFollowRedirects(true);
        c.setConnectTimeout(20000);
        c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent", "daya-android/0.1.0");
        try {
            int code = c.getResponseCode();
            if (code < 200 || code >= 300) throw new Exception("HTTP " + code + " for " + url);
            long len = c.getContentLengthLong();
            File tmp = new File(out.getPath() + ".part");
            InputStream in = c.getInputStream();
            OutputStream os = new FileOutputStream(tmp);
            byte[] buf = new byte[65536];
            long got = 0L;
            try {
                int n;
                while ((n = in.read(buf)) > 0) {
                    os.write(buf, 0, n);
                    got += n;
                    p.loaded = got;
                    if (len > 0) p.total = len;
                }
            } finally {
                try { os.flush(); } catch (Exception ignored) { }
                os.close();
                in.close();
            }
            if (tmp.length() == 0) { tmp.delete(); throw new Exception("empty download for " + url); }
            if (out.exists()) out.delete();
            if (!tmp.renameTo(out)) throw new Exception("cannot keep " + out.getName());
        } finally {
            c.disconnect();
        }
    }

    // ----------------------------------------------------------------- helpers

    private static boolean anyFile(File d) {
        File[] kids = d.listFiles();
        if (kids == null) return false;
        for (File k : kids) {
            if (k.isFile() && k.length() > 0) return true;
            if (k.isDirectory() && anyFile(k)) return true;
        }
        return false;
    }

    private static long dirBytes(File d) {
        if (d == null || !d.exists()) return 0L;
        if (d.isFile()) return d.length();
        File[] kids = d.listFiles();
        if (kids == null) return 0L;
        long total = 0L;
        for (File k : kids) total += dirBytes(k);
        return total;
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        f.delete();
    }

    private static String readFile(File f) throws Exception {
        FileInputStream in = new FileInputStream(f);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return new String(out.toByteArray(), "UTF-8");
        } finally {
            in.close();
        }
    }

    /** JSON string quoting, good enough for ids, names and paths. */
    static String q(String s) {
        if (s == null) return "null";
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
                    else sb.append(c);
            }
        }
        return sb.append('"').toString();
    }
}
