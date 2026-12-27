package com.vanipy.daya;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorManager;
import android.webkit.WebView;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowSensor;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class DayaBridgeTest {

  private Context app;
  private MainActivity activity;
  private WebView web;
  private ModelStore store;
  private MotionFeed motion;

  /** A store whose answer throws, the way a broken filesystem would. */
  static final class ThrowingStore extends ModelStore {
    ThrowingStore(Context ctx) {
      super(ctx, Fixtures.models(Fixtures.model("m1", "n", "p.html", 1L, "https://h/")));
    }

    @Override
    String ensureJson(String url) {
      throw new IllegalStateException("boom");
    }
  }

  @Before
  public void setUp() {
    app = RuntimeEnvironment.getApplication();
    activity = Robolectric.buildActivity(MainActivity.class).create().get();
    web = new WebView(app);
    store =
        new ModelStore(app, Fixtures.models(Fixtures.model("m1", "n", "p.html", 1L, "https://h/")));
    SensorManager sensors = (SensorManager) app.getSystemService(Context.SENSOR_SERVICE);
    shadowOf(sensors).addSensor(ShadowSensor.newInstance(Sensor.TYPE_ACCELEROMETER));
    motion = new MotionFeed(web, sensors);
  }

  @Test
  public void everyCallReachesTheStore() {
    DayaBridge bridge = new DayaBridge(activity, store, motion, "0.1.0");
    assertEquals("0.1.0", bridge.version());
    assertTrue(bridge.ensure("https://example.com/x").contains("pass"));
    assertTrue(bridge.status("m1").contains("idle"));
    assertTrue(bridge.models().contains("m1"));
    assertTrue(bridge.pages().contains("p.html"));
    assertTrue(bridge.freeBytes() >= 0L);
    bridge.startDownload("m1");
    bridge.startExtra("m1", "https://h/b.bin");
    assertTrue(bridge.delete("m1"));
    assertTrue(bridge.deleteAll());
  }

  @Test
  public void aStoreThatThrowsIsAnsweredWithPass() {
    DayaBridge bridge = new DayaBridge(activity, new ThrowingStore(app), motion, "0.1.0");
    assertEquals("{\"state\":\"pass\"}", bridge.ensure("https://h/a.bin"));
  }

  @Test
  public void theMotionCallsReachTheFeed() {
    DayaBridge bridge = new DayaBridge(activity, store, motion, "0.1.0");
    assertTrue(bridge.motionAvailable());
    bridge.motionStart();
    assertTrue(
        shadowOf((SensorManager) app.getSystemService(Context.SENSOR_SERVICE)).hasListener(motion));
    bridge.motionStop();
    assertFalse(
        shadowOf((SensorManager) app.getSystemService(Context.SENSOR_SERVICE)).hasListener(motion));
  }

  @Test
  public void withoutAFeedTheMotionCallsDoNothing() {
    DayaBridge bridge = new DayaBridge(activity, store, null, "0.1.0");
    assertFalse(bridge.motionAvailable());
    bridge.motionStart();
    bridge.motionStop();
  }

  @Test
  public void theButtonsReachTheActivity() {
    DayaBridge bridge = new DayaBridge(activity, store, motion, "0.1.0");
    bridge.openModels();
    assertEquals(
        "https://daya.local/__daya/models.html", shadowOf(findWeb(activity)).getLastLoadedUrl());
    bridge.openPage("index.html");
    assertEquals("https://daya.local/index.html", shadowOf(findWeb(activity)).getLastLoadedUrl());
    assertNotNull(bridge);
  }

  private static WebView findWeb(android.app.Activity a) {
    android.view.ViewGroup root = a.findViewById(android.R.id.content);
    return web(root);
  }

  private static WebView web(android.view.View v) {
    if (v instanceof WebView) return (WebView) v;
    if (v instanceof android.view.ViewGroup) {
      android.view.ViewGroup g = (android.view.ViewGroup) v;
      for (int i = 0; i < g.getChildCount(); i++) {
        WebView found = web(g.getChildAt(i));
        if (found != null) return found;
      }
    }
    return null;
  }

  @Test
  public void aFeedWithNoSensorsIsNotAvailable() {
    MotionFeed quiet = new MotionFeed(web, null);
    DayaBridge bridge = new DayaBridge(activity, store, quiet, "0.1.0");
    assertFalse(bridge.motionAvailable());
  }
}
