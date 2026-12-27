package com.vanipy.daya;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.TextView;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.util.ReflectionHelpers;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class MainActivityTest {

  private ActivityController<MainActivity> controller;
  private MainActivity activity;
  private WebView web;

  /** A page's permission request, answered by the activity instead of a real page. */
  static final class PageRequest extends PermissionRequest {
    final String[] resources;
    boolean granted;
    boolean denied;
    String[] grantedResources;

    PageRequest(String... resources) {
      this.resources = resources;
    }

    @Override
    public void deny() {
      denied = true;
    }

    @Override
    public Uri getOrigin() {
      return Uri.parse("https://daya.local");
    }

    @Override
    public String[] getResources() {
      return resources;
    }

    @Override
    public void grant(String[] r) {
      granted = true;
      grantedResources = r;
    }
  }

  @Before
  public void setUp() {
    controller = Robolectric.buildActivity(MainActivity.class).create();
    activity = controller.get();
    web = web(content(activity));
  }

  private static ViewGroup content(Activity a) {
    return a.findViewById(android.R.id.content);
  }

  private static WebView web(View v) {
    if (v instanceof WebView) {
      return (WebView) v;
    }
    if (v instanceof ViewGroup) {
      ViewGroup g = (ViewGroup) v;
      for (int i = 0; i < g.getChildCount(); i++) {
        WebView found = web(g.getChildAt(i));
        if (found != null) {
          return found;
        }
      }
    }
    return null;
  }

  private static TextView label(View v, String text) {
    if (v instanceof TextView && text.contentEquals(((TextView) v).getText())) {
      return (TextView) v;
    }
    if (v instanceof ViewGroup) {
      ViewGroup g = (ViewGroup) v;
      for (int i = 0; i < g.getChildCount(); i++) {
        TextView found = label(g.getChildAt(i), text);
        if (found != null) {
          return found;
        }
      }
    }
    return null;
  }

  private void click(String text) {
    TextView t = label(content(activity), text);
    assertNotNull(text, t);
    t.performClick();
  }

  private WebChromeClient chrome() {
    return shadowOf(web).getWebChromeClient();
  }

  private void ask(PageRequest request) {
    chrome().onPermissionRequest(request);
    shadowOf(Looper.getMainLooper()).idle();
  }

  private ShadowActivityPermissions lastRequest() {
    return new ShadowActivityPermissions(shadowOf(activity).getLastRequestedPermission());
  }

  /** The permission request the activity made, in the shape the test reads it. */
  static final class ShadowActivityPermissions {
    final int code;
    final String[] permissions;

    ShadowActivityPermissions(org.robolectric.shadows.ShadowActivity.PermissionsRequest r) {
      this.code = r == null ? -1 : r.requestCode;
      this.permissions = r == null ? new String[0] : r.requestedPermissions;
    }
  }

  // ---------------------------------------------------------------- the screen

  @Test
  public void itOpensThePagesAndSaysItsVersion() {
    assertEquals("https://daya.local/small-models.html", shadowOf(web).getLastLoadedUrl());
    assertEquals("daya 0.1.0", label(content(activity), "daya 0.1.0").getText().toString());
    assertEquals("0.1.0", activity.versionName());
  }

  @Test
  public void thePagesButtonGoesHome() {
    click("pages");
    assertEquals("https://daya.local/small-models.html", shadowOf(web).getLastLoadedUrl());
  }

  @Test
  public void theModelsButtonOpensTheModelsScreen() {
    click("models");
    assertEquals("https://daya.local/__daya/models.html", shadowOf(web).getLastLoadedUrl());
  }

  @Test
  public void backGoesBackWhenThereIsHistory() {
    shadowOf(web).setCanGoBack(true);
    click("\u2039");
    assertEquals(1, shadowOf(web).getGoBackInvocations());
    assertFalse(activity.isFinishing());
  }

  @Test
  public void backClosesTheAppWhenThereIsNowhereToGo() {
    shadowOf(web).setCanGoBack(false);
    click("\u2039");
    assertTrue(activity.isFinishing());
  }

  @Test
  public void theSystemBackButtonFollowsTheSameRule() {
    shadowOf(web).setCanGoBack(true);
    activity.onBackPressed();
    assertEquals(1, shadowOf(web).getGoBackInvocations());
    shadowOf(web).setCanGoBack(false);
    activity.onBackPressed();
    assertTrue(activity.isFinishing());
  }

  @Test
  public void aPageTitleReplacesTheBarTitle() {
    chrome().onReceivedTitle(web, "Speech out");
    assertEquals("Speech out", label(content(activity), "Speech out").getText().toString());
  }

  @Test
  public void aPageWithNoTitleLeavesTheBarAlone() {
    chrome().onReceivedTitle(web, null);
    assertEquals("daya 0.1.0", label(content(activity), "daya 0.1.0").getText().toString());
  }

  @Test
  public void theOpenCallsGoStraightToTheWebView() {
    activity.openPage("index.html");
    assertEquals("https://daya.local/index.html", shadowOf(web).getLastLoadedUrl());
    activity.openModels();
    assertEquals("https://daya.local/__daya/models.html", shadowOf(web).getLastLoadedUrl());
  }

  // ------------------------------------------------------------- permissions

  @Test
  public void aPageAskingForTheMicrophoneAsksTheUser() {
    PageRequest request = new PageRequest(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
    ask(request);
    ShadowActivityPermissions asked = lastRequest();
    assertEquals(41, asked.code);
    assertEquals(1, asked.permissions.length);
    assertEquals(Manifest.permission.RECORD_AUDIO, asked.permissions[0]);
    assertFalse(request.granted);
  }

  @Test
  public void aPageAskingForTheCameraAsksTheUser() {
    PageRequest request = new PageRequest(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
    ask(request);
    ShadowActivityPermissions asked = lastRequest();
    assertEquals(Manifest.permission.CAMERA, asked.permissions[0]);
  }

  @Test
  public void aPermissionAlreadyGivenIsGrantedAtOnce() {
    shadowOf(activity).grantPermissions(Manifest.permission.RECORD_AUDIO);
    PageRequest request = new PageRequest(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
    ask(request);
    assertTrue(request.granted);
    assertEquals(1, request.grantedResources.length);
    assertEquals(-1, lastRequest().code);
  }

  @Test
  public void somethingThatIsNeitherMicrophoneNorCameraIsGrantedAtOnce() {
    PageRequest request = new PageRequest(PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID);
    ask(request);
    assertTrue(request.granted);
  }

  @Test
  public void aGrantedAnswerLetsThePageUseTheMicrophone() {
    PageRequest request = new PageRequest(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
    ask(request);
    activity.onRequestPermissionsResult(
        41,
        new String[] {Manifest.permission.RECORD_AUDIO},
        new int[] {PackageManager.PERMISSION_GRANTED});
    assertTrue(request.granted);
  }

  @Test
  public void aRefusedAnswerTellsThePageNo() {
    PageRequest request = new PageRequest(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
    ask(request);
    activity.onRequestPermissionsResult(
        41,
        new String[] {Manifest.permission.RECORD_AUDIO},
        new int[] {PackageManager.PERMISSION_DENIED});
    assertTrue(request.denied);
  }

  @Test
  public void anEmptyAnswerIsARefusal() {
    PageRequest request = new PageRequest(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
    ask(request);
    activity.onRequestPermissionsResult(41, new String[0], new int[0]);
    assertTrue(request.denied);
  }

  @Test
  public void anAnswerToAnotherRequestIsIgnored() {
    PageRequest request = new PageRequest(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
    ask(request);
    activity.onRequestPermissionsResult(
        7, new String[0], new int[] {PackageManager.PERMISSION_GRANTED});
    assertFalse(request.granted);
    assertFalse(request.denied);
  }

  @Test
  public void anAnswerWithNoRequestWaitingIsIgnored() {
    activity.onRequestPermissionsResult(
        41,
        new String[] {Manifest.permission.CAMERA},
        new int[] {PackageManager.PERMISSION_GRANTED});
  }

  // --------------------------------------------------------------- lifecycle

  @Test
  public void pausingStopsThePageAndResumingStartsIt() {
    controller.pause();
    assertTrue(shadowOf(web).wasOnPauseCalled());
    controller.resume();
    assertTrue(shadowOf(web).wasOnResumeCalled());
  }

  @Test
  public void thePageIsSavedAndThenDestroyed() {
    controller.saveInstanceState(new Bundle());
    controller.destroy();
    assertTrue(shadowOf(web).wasDestroyCalled());
    assertNull(shadowOf(web).getJavascriptInterface("Daya"));
  }

  @Test
  public void aSavedStateIsRestoredInsteadOfThePages() {
    MainActivity restored =
        Robolectric.buildActivity(MainActivity.class).create(new Bundle()).get();
    assertNull(shadowOf(web(content(restored))).getLastLoadedUrl());
    assertNotNull(restored);
  }

  @Test
  public void anActivityThatNeverGotItsWebViewSurvivesTheLifecycleCalls() {
    ReflectionHelpers.setField(activity, "web", null);
    ReflectionHelpers.setField(activity, "motion", null);
    activity.onPause();
    activity.onResume();
    activity.onSaveInstanceState(new Bundle());
    activity.onDestroy();
  }

  @Test
  public void theVersionNameFallsBackWhenThePackageManagerCannotSay() {
    assertEquals(
        "0.1.0", MainActivity.versionNameOf(activity.getPackageManager(), "com.vanipy.daya"));
    assertEquals("0.0.0", MainActivity.versionNameOf(null, "com.vanipy.daya"));
  }

  @Test
  public void aCameraPermissionAlreadyGivenIsGrantedAtOnce() {
    shadowOf(activity).grantPermissions(Manifest.permission.CAMERA);
    PageRequest request = new PageRequest(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
    ask(request);
    assertTrue(request.granted);
  }

  @Test
  public void theSystemBackButtonWithNoWebViewClosesTheApp() {
    ReflectionHelpers.setField(activity, "web", null);
    activity.onBackPressed();
    assertTrue(activity.isFinishing());
  }
}
