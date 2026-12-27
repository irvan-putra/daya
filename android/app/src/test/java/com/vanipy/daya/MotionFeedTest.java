package com.vanipy.daya;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorManager;
import android.os.Looper;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import java.time.Duration;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowSensor;
import org.robolectric.shadows.ShadowSensorManager;
import org.robolectric.shadows.ShadowSystemClock;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class MotionFeedTest {

  private Context app;
  private WebView web;
  private SensorManager sensors;

  @Before
  public void setUp() {
    app = RuntimeEnvironment.getApplication();
    web = new WebView(app);
    sensors = (SensorManager) app.getSystemService(Context.SENSOR_SERVICE);
  }

  private void addSensor(int type) {
    shadowOf(sensors).addSensor(ShadowSensor.newInstance(type));
  }

  private static SensorEvent event(int type, float... values) {
    SensorEvent e = ShadowSensorManager.createSensorEvent(values.length);
    e.sensor = ShadowSensor.newInstance(type);
    System.arraycopy(values, 0, e.values, 0, values.length);
    return e;
  }

  private String js() {
    shadowOf(Looper.getMainLooper()).idle();
    return shadowOf(web).getLastEvaluatedJavascript();
  }

  @Test
  public void aPhoneWithNoSensorsHasNoMotion() {
    MotionFeed feed = new MotionFeed(web, null);
    assertFalse(feed.available());
    feed.start();
    feed.stop();
    assertNull(js());
  }

  @Test
  public void theAccelerometerIsEnoughToCallItMotion() {
    addSensor(Sensor.TYPE_ACCELEROMETER);
    MotionFeed feed = new MotionFeed(web, sensors);
    assertTrue(feed.available());
    feed.start();
    assertTrue(shadowOf(sensors).hasListener(feed));
    feed.start();
    feed.stop();
    assertFalse(shadowOf(sensors).hasListener(feed));
  }

  @Test
  public void aReadingBeforeTheFeedStartsIsIgnored() {
    addSensor(Sensor.TYPE_ACCELEROMETER);
    MotionFeed feed = new MotionFeed(web, sensors);
    feed.onSensorChanged(event(Sensor.TYPE_ACCELEROMETER, 1f, 2f, 3f));
    assertNull(js());
  }

  @Test
  public void theAccelerometerIsSentWithGravity() {
    addSensor(Sensor.TYPE_ACCELEROMETER);
    MotionFeed feed = new MotionFeed(web, sensors);
    feed.start();
    feed.onSensorChanged(event(Sensor.TYPE_ACCELEROMETER, 1f, 2f, 3f));
    String js = js();
    assertTrue(js.contains("ag:{x:1.0000,y:2.0000,z:3.0000}"));
    ShadowSystemClock.advanceBy(Duration.ofMillis(30));
    feed.onSensorChanged(event(Sensor.TYPE_ACCELEROMETER, 0f, 0f, 10f));
    assertTrue(js().contains("ag:{x:0.0000,y:0.0000,z:10.0000}"));
  }

  @Test
  public void theLinearSensorIsUsedWhenThePhoneHasOne() {
    addSensor(Sensor.TYPE_ACCELEROMETER);
    addSensor(Sensor.TYPE_LINEAR_ACCELERATION);
    MotionFeed feed = new MotionFeed(web, sensors);
    feed.start();
    feed.onSensorChanged(event(Sensor.TYPE_LINEAR_ACCELERATION, 0.5f, -0.5f, 0f));
    assertTrue(js().contains("a:{x:0.5000,y:-0.5000,z:0.0000}"));
  }

  @Test
  public void theGyroscopeIsSentInDegrees() {
    addSensor(Sensor.TYPE_GYROSCOPE);
    MotionFeed feed = new MotionFeed(web, sensors);
    feed.start();
    feed.onSensorChanged(event(Sensor.TYPE_GYROSCOPE, (float) Math.PI, 0f, 0f));
    assertTrue(js().contains("rr:{alpha:180.0000,beta:0.0000,gamma:0.0000}"));
  }

  @Test
  public void anotherSensorIsIgnored() {
    addSensor(Sensor.TYPE_ACCELEROMETER);
    MotionFeed feed = new MotionFeed(web, sensors);
    feed.start();
    feed.onSensorChanged(event(Sensor.TYPE_LIGHT, 1f));
    assertNull(js());
  }

  @Test
  public void readingsFasterThanTheGameRateAreDropped() {
    addSensor(Sensor.TYPE_ACCELEROMETER);
    MotionFeed feed = new MotionFeed(web, sensors);
    feed.start();
    feed.onSensorChanged(event(Sensor.TYPE_ACCELEROMETER, 1f, 0f, 0f));
    assertTrue(js().contains("x:1.0000"));
    feed.onSensorChanged(event(Sensor.TYPE_ACCELEROMETER, 2f, 0f, 0f));
    assertTrue(js().contains("x:1.0000"));
    ShadowSystemClock.advanceBy(Duration.ofMillis(25));
    feed.onSensorChanged(event(Sensor.TYPE_ACCELEROMETER, 3f, 0f, 0f));
    assertTrue(js().contains("x:3.0000"));
  }

  @Test
  public void aReadingThatIsNotANumberIsSentAsZero() {
    addSensor(Sensor.TYPE_ACCELEROMETER);
    MotionFeed feed = new MotionFeed(web, sensors);
    feed.start();
    feed.onSensorChanged(event(Sensor.TYPE_ACCELEROMETER, Float.NaN, Float.POSITIVE_INFINITY, 1f));
    String js = js();
    assertTrue(js.contains("ag:{x:0,y:0,z:1.0000}"));
  }

  @Test
  public void aPageThatIsGoneDoesNotStopTheFeed() {
    addSensor(Sensor.TYPE_ACCELEROMETER);
    WebView gone =
        new WebView(app) {
          @Override
          public void evaluateJavascript(String js, ValueCallback<String> callback) {
            throw new IllegalStateException("the page is gone");
          }
        };
    MotionFeed feed = new MotionFeed(gone, sensors);
    feed.start();
    feed.onSensorChanged(event(Sensor.TYPE_ACCELEROMETER, 1f, 0f, 0f));
    shadowOf(Looper.getMainLooper()).idle();
  }

  @Test
  public void accuracyIsNotSomethingThisFeedClaims() {
    addSensor(Sensor.TYPE_ACCELEROMETER);
    MotionFeed feed = new MotionFeed(web, sensors);
    feed.onAccuracyChanged(ShadowSensor.newInstance(Sensor.TYPE_ACCELEROMETER), 3);
  }

  @Test
  public void aGyroscopeAloneIsStillMotion() {
    addSensor(Sensor.TYPE_GYROSCOPE);
    MotionFeed feed = new MotionFeed(web, sensors);
    assertTrue(feed.available());
    assertEquals(true, feed.available());
  }

  @Test
  public void theAccelerometerIsNotFilteredWhenThePhoneHasALinearSensor() {
    addSensor(Sensor.TYPE_ACCELEROMETER);
    addSensor(Sensor.TYPE_LINEAR_ACCELERATION);
    MotionFeed feed = new MotionFeed(web, sensors);
    feed.start();
    feed.onSensorChanged(event(Sensor.TYPE_ACCELEROMETER, 0f, 0f, 9.8f));
    assertTrue(js().contains("a:{x:0.0000,y:0.0000,z:0.0000}"));
  }
}
