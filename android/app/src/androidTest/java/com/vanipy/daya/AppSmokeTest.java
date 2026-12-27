package com.vanipy.daya;

import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.TextView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * The one thing only a device can settle: the app starts, the bar is there, and the bundled pages
 * are really inside the APK the emulator installed.
 */
@RunWith(AndroidJUnit4.class)
public class AppSmokeTest {

  @Test
  public void theAppStartsAndServesItsOwnPages() {
    try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
      scenario.onActivity(
          activity -> {
            WebView web = find(activity.getWindow().getDecorView(), WebView.class);
            assertNotNull("no WebView in the app", web);
            String url = web.getUrl();
            assertNotNull(url);
            assertTrue("the home page was not loaded: " + url, url.endsWith("small-models.html"));
            TextView title = find(activity.getWindow().getDecorView(), TextView.class);
            assertNotNull(title);
          });
    }
  }

  @Test
  public void theModelsScreenOpens() {
    try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
      scenario.onActivity(MainActivity::openModels);
      InstrumentationRegistry.getInstrumentation().waitForIdleSync();
      scenario.onActivity(
          activity -> {
            WebView web = find(activity.getWindow().getDecorView(), WebView.class);
            assertNotNull(web);
            String url = web.getUrl();
            assertNotNull(url);
            assertTrue(
                "the models screen did not open: " + url, url.endsWith("__daya/models.html"));
          });
    }
  }

  private static <T extends View> T find(View v, Class<T> type) {
    if (type.isInstance(v)) {
      return type.cast(v);
    }
    if (v instanceof ViewGroup) {
      ViewGroup group = (ViewGroup) v;
      for (int i = 0; i < group.getChildCount(); i++) {
        T found = find(group.getChildAt(i), type);
        if (found != null) {
          return found;
        }
      }
    }
    return null;
  }
}
