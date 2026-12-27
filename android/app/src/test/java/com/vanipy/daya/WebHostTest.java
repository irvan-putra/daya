package com.vanipy.daya;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.File;
import java.io.FileOutputStream;
import java.util.HashMap;
import java.util.Map;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.util.ReflectionHelpers;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class WebHostTest {

  private MainActivity activity;
  private ModelStore store;
  private WebHost host;

  @Before
  public void setUp() {
    activity = Robolectric.buildActivity(MainActivity.class).create().get();
    store =
        new ModelStore(
            RuntimeEnvironment.getApplication(),
            Fixtures.models(
                Fixtures.model(
                    "m1",
                    "one",
                    "p.html",
                    3L,
                    "https://huggingface.co/m1/",
                    "https://huggingface.co/m1/a.bin")));
    host = new WebHost(activity, store);
  }

  private static WebResourceRequest request(Uri url) {
    return new WebResourceRequest() {
      @Override
      public Uri getUrl() {
        return url;
      }

      @Override
      public boolean isForMainFrame() {
        return true;
      }

      @Override
      public boolean isRedirect() {
        return false;
      }

      @Override
      public boolean hasGesture() {
        return false;
      }

      @Override
      public String getMethod() {
        return "GET";
      }

      @Override
      public Map<String, String> getRequestHeaders() {
        return new HashMap<>();
      }
    };
  }

  private WebResourceResponse get(String url) {
    return host.shouldInterceptRequest(null, request(Uri.parse(url)));
  }

  @Test
  public void aPageInTheAppIsServedFromTheBundledPages() {
    WebResourceResponse r = get("https://daya.local/small-models.html");
    assertEquals("text/html", r.getMimeType());
    assertNotNull(r.getData());
  }

  @Test
  public void aPageIsServedWithTheShimAdded() throws Exception {
    WebResourceResponse r = get("https://daya.local/index.html");
    String body = new String(r.getData().readAllBytes(), "UTF-8");
    assertTrue(body.contains("<script src=\"/__daya/shim.js\"></script>"));
    assertTrue(body.contains("<meta name=\"daya-app\" content=\"0.1.0\">"));
  }

  @Test
  public void aStylesheetKeepsItsTypeAndIsNotRewritten() throws Exception {
    WebResourceResponse r = get("https://daya.local/small-models.css");
    assertEquals("text/css", r.getMimeType());
    String body = new String(r.getData().readAllBytes(), "UTF-8");
    assertFalse(body.contains("__daya/shim.js"));
  }

  @Test
  public void theRootServesTheHomePage() {
    assertEquals("text/html", get("https://daya.local/").getMimeType());
  }

  @Test
  public void aPathWithNoHostServesTheHomePage() {
    assertEquals("text/html", get("https://daya.local").getMimeType());
  }

  @Test
  public void aFileWithAnUnknownTypeIsHandedOverAsBytes() {
    assertEquals("application/octet-stream", mimeFor("noext"));
    assertEquals("application/octet-stream", mimeFor("x.zzz"));
    assertEquals("application/wasm", mimeFor("x.wasm"));
    assertEquals("text/html", mimeFor("x.HTML"));
  }

  private String mimeFor(String rel) {
    return ReflectionHelpers.callInstanceMethod(
        host, "mimeFor", ReflectionHelpers.ClassParameter.from(String.class, rel));
  }

  @Test
  public void theShimAndTheModelsScreenAreServedFromTheAssetsRoot() {
    assertEquals("application/javascript", get("https://daya.local/__daya/shim.js").getMimeType());
    assertEquals("text/html", get("https://daya.local/__daya/models.html").getMimeType());
  }

  @Test
  public void aPageThatIsNotInTheApkIsNotFound() {
    assertEquals(404, get("https://daya.local/missing.html").getStatusCode());
  }

  @Test
  public void anotherHostIsNotThisAppSPage() {
    assertNull(get("https://example.com/small-models.html"));
  }

  @Test
  public void aRequestWithNoUrlIsNotThisAppSPage() {
    assertNull(host.shouldInterceptRequest(null, request(null)));
  }

  @Test
  public void aStoredModelFileIsServedFromTheStore() throws Exception {
    File dir = store.dir("m1");
    assertTrue(dir.mkdirs());
    File f = new File(dir, "a.bin");
    try (FileOutputStream out = new FileOutputStream(f)) {
      out.write(new byte[] {1, 2, 3});
    }
    WebResourceResponse r = get("https://daya.local/store/m1/a.bin");
    assertEquals(200, r.getStatusCode());
    assertEquals(3, r.getData().readAllBytes().length);
  }

  @Test
  public void aStoreRequestWithNoFileBehindItIsNotFound() {
    assertEquals(404, get("https://daya.local/store/m1/nothing.bin").getStatusCode());
  }

  @Test
  public void aStoreRequestForAModelTheAppDoesNotKnowIsNotFound() {
    assertEquals(404, get("https://daya.local/store/nope/a.bin").getStatusCode());
  }

  @Test
  public void aStoreRequestWithNoFileInItIsNotFound() {
    assertEquals(404, get("https://daya.local/store/m1").getStatusCode());
  }

  @Test
  public void aStorePathThatIsADirectoryIsNotFound() throws Exception {
    File dir = store.dir("m1");
    assertTrue(new File(dir, "sub").mkdirs());
    assertEquals(404, get("https://daya.local/store/m1/sub").getStatusCode());
  }

  @Test
  public void aLinkToAnotherSiteGoesToThePhoneSBrowser() {
    assertTrue(host.shouldOverrideUrlLoading(null, request(Uri.parse("https://example.com/x"))));
    assertNotNull(shadowOf(activity).getNextStartedActivity());
  }

  @Test
  public void aLinkWithNoBrowserToTakeItIsStillHandledHere() {
    shadowOf(RuntimeEnvironment.getApplication()).checkActivities(true);
    assertTrue(host.shouldOverrideUrlLoading(null, request(Uri.parse("https://example.com/x"))));
  }

  @Test
  public void aLinkInsideTheAppStaysInTheApp() {
    assertFalse(
        host.shouldOverrideUrlLoading(null, request(Uri.parse("https://daya.local/x.html"))));
  }

  @Test
  public void aLinkWithNoUrlIsLeftAlone() {
    assertFalse(host.shouldOverrideUrlLoading(null, request(null)));
  }

  @Test
  public void pageUrlIsTheAppsOwnOrigin() {
    assertEquals("https://daya.local/x.html", WebHost.pageUrl("x.html"));
  }

  @Test
  public void aPageWithNoHeadGetsTheShimInFront() {
    String injected =
        ReflectionHelpers.callInstanceMethod(
            host, "inject", ReflectionHelpers.ClassParameter.from(String.class, "<p>hi</p>"));
    assertTrue(injected.startsWith("<meta name=\"daya-app\""));
    assertTrue(injected.endsWith("<p>hi</p>"));
  }

  @Test
  public void aStoredFileThatCannotBeReadIsNotFound() throws Exception {
    File dir = store.dir("m1");
    assertTrue(dir.mkdirs());
    File f = new File(dir, "secret.bin");
    try (FileOutputStream out = new FileOutputStream(f)) {
      out.write(new byte[] {1});
    }
    assertTrue(f.setReadable(false, false));
    assertEquals(404, get("https://daya.local/store/m1/secret.bin").getStatusCode());
  }
}
