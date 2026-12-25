package com.vanipy.daya;

import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.webkit.WebView;

/**
 * The phone's own motion sensors, handed to the page.
 *
 * The WebView's devicemotion event is not used at all: on Android it is absent
 * or silent depending on the build, and it gives no say over the rate. Here the
 * accelerometer, the linear acceleration and the gyroscope are read at the
 * game rate and pushed into the page as the same shape of event the page
 * already listens for, about fifty times a second.
 */
final class MotionFeed implements SensorEventListener {

    private final SensorManager sensors;
    private final WebView web;
    private final Handler ui = new Handler(Looper.getMainLooper());

    private Sensor accel;
    private Sensor linear;
    private Sensor gyro;

    private volatile boolean running = false;

    // Latest reading, written on the sensor thread, read on the main thread.
    private volatile float ax, ay, az;      // with gravity, m/s^2
    private volatile float lx, ly, lz;      // without gravity, m/s^2
    private volatile float gx, gy, gz;      // deg/s
    private final float[] gravity = new float[3];
    private boolean haveLinear = false;

    private long lastPost = 0L;
    private static final long MIN_GAP_MS = 20L;   // ~50 Hz

    MotionFeed(WebView web, SensorManager sensors) {
        this.web = web;
        this.sensors = sensors;
        if (sensors != null) {
            accel = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            linear = sensors.getDefaultSensor(Sensor.TYPE_LINEAR_ACCELERATION);
            gyro = sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE);
            haveLinear = linear != null;
        }
    }

    boolean available() {
        return accel != null || gyro != null;
    }

    void start() {
        if (running || sensors == null) return;
        if (accel != null) sensors.registerListener(this, accel, SensorManager.SENSOR_DELAY_GAME);
        if (linear != null) sensors.registerListener(this, linear, SensorManager.SENSOR_DELAY_GAME);
        if (gyro != null) sensors.registerListener(this, gyro, SensorManager.SENSOR_DELAY_GAME);
        running = true;
    }

    void stop() {
        if (sensors != null) sensors.unregisterListener(this);
        running = false;
    }

    @Override
    public void onSensorChanged(SensorEvent e) {
        if (!running) return;
        switch (e.sensor.getType()) {
            case Sensor.TYPE_ACCELEROMETER:
                ax = e.values[0];
                ay = e.values[1];
                az = e.values[2];
                if (!haveLinear) {
                    // No linear acceleration sensor: subtract a low-passed gravity estimate.
                    final float alpha = 0.8f;
                    gravity[0] = alpha * gravity[0] + (1 - alpha) * ax;
                    gravity[1] = alpha * gravity[1] + (1 - alpha) * ay;
                    gravity[2] = alpha * gravity[2] + (1 - alpha) * az;
                    lx = ax - gravity[0];
                    ly = ay - gravity[1];
                    lz = az - gravity[2];
                }
                break;
            case Sensor.TYPE_LINEAR_ACCELERATION:
                lx = e.values[0];
                ly = e.values[1];
                lz = e.values[2];
                break;
            case Sensor.TYPE_GYROSCOPE:
                gx = (float) Math.toDegrees(e.values[0]);
                gy = (float) Math.toDegrees(e.values[1]);
                gz = (float) Math.toDegrees(e.values[2]);
                break;
            default:
                return;
        }

        long now = SystemClock.elapsedRealtime();
        if (now - lastPost < MIN_GAP_MS) return;
        lastPost = now;

        final String js = "window.__dayaMotion&&window.__dayaMotion({"
                + "ag:{x:" + f(ax) + ",y:" + f(ay) + ",z:" + f(az) + "},"
                + "a:{x:" + f(lx) + ",y:" + f(ly) + ",z:" + f(lz) + "},"
                + "rr:{alpha:" + f(gx) + ",beta:" + f(gy) + ",gamma:" + f(gz) + "},"
                + "interval:" + MIN_GAP_MS + "})";
        ui.post(new Runnable() {
            public void run() {
                try { web.evaluateJavascript(js, null); } catch (Exception ignored) { }
            }
        });
    }

    private static String f(float v) {
        if (Float.isNaN(v) || Float.isInfinite(v)) return "0";
        return String.format(java.util.Locale.US, "%.4f", v);
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
        // Nothing to do: the page shows the reading, not an accuracy claim.
    }
}
