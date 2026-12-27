package com.vanipy.daya;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.content.ContextWrapper;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowStatFs;
import org.robolectric.util.ReflectionHelpers;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class ModelStoreTest {

  private Context app;
  private TestServer server;

  @Before
  public void setUp() throws Exception {
    app = RuntimeEnvironment.getApplication();
    // Robolectric's StatFs answers 0 for a path nobody registered; register the app's own
    // files directory so the free-space numbers the app reports are the ones it read.
    ShadowStatFs.registerStats(app.getFilesDir().getAbsolutePath(), 4096, 1000, 500);
    server = new TestServer();
  }

  @After
  public void tearDown() {
    server.close();
    ShadowStatFs.reset();
  }

  // ------------------------------------------------------------------ fixtures

  private String manifest(String... entries) {
    return Fixtures.models(
        Fixtures.model("m1", "Model one", "p1.html", 3L, server.url("/m1/"), entries));
  }

  private String oneFile() {
    return manifest(server.url("/m1/a.bin"));
  }

  private ModelStore store(String manifest) {
    return new ModelStore(app, manifest);
  }

  private static File file(ModelStore store, String id, String url) {
    return new File(store.dir(id), ModelStore.relFor(url));
  }

  private static void write(File f, String text) throws Exception {
    File parent = f.getParentFile();
    if (parent != null) assertTrue(parent.isDirectory() || parent.mkdirs());
    try (FileOutputStream out = new FileOutputStream(f)) {
      out.write(text.getBytes(StandardCharsets.UTF_8));
    }
  }

  private static String state(ModelStore store, String id) throws Exception {
    return new JSONObject(store.statusJson(id)).getString("state");
  }

  private static String awaitDone(ModelStore store, String id) throws Exception {
    long end = System.currentTimeMillis() + 15000;
    String state = "downloading";
    while (System.currentTimeMillis() < end) {
      state = state(store, id);
      if (!"downloading".equals(state)) {
        return state;
      }
      Thread.sleep(5);
    }
    return state;
  }

  private static List<String> ids(ModelStore store) throws Exception {
    JSONArray arr = new JSONObject(store.listJson()).getJSONArray("models");
    List<String> out = new ArrayList<>();
    for (int i = 0; i < arr.length(); i++) {
      out.add(arr.getJSONObject(i).getString("id"));
    }
    return out;
  }

  // ------------------------------------------------------------------ manifest

  @Test
  public void theModelsComeFromTheAssetManifest() throws Exception {
    ModelStore real = new ModelStore(app);
    assertTrue(ids(real).contains("piper-voice-id"));
    assertTrue(real.freeBytes() > 0);
  }

  @Test
  public void aManifestThatCannotBeReadLeavesNoModels() throws Exception {
    assertEquals(0, ids(store("{not json")).size());
  }

  @Test
  public void aManifestWithNoModelsArrayLeavesNoModels() throws Exception {
    assertEquals(0, ids(store("{\"other\":1}")).size());
  }

  @Test
  public void aModelWithNoIdIsDropped() throws Exception {
    assertEquals(0, ids(store(Fixtures.models(Fixtures.model("", "x", "p", 1L, null)))).size());
  }

  @Test
  public void aModelWithNoMatchAndNoEntryIsStillListed() throws Exception {
    ModelStore s = store(Fixtures.models(Fixtures.model("m", "n", "p", 1L, null)));
    assertEquals(1, ids(s).size());
    assertTrue(s.pagesJson().contains("\"p\""));
  }

  // --------------------------------------------------------------------- index

  @Test
  public void anIndexThatCannotBeReadIsIgnored() throws Exception {
    write(new File(new File(app.getFilesDir(), "models"), "index.json"), "{nope");
    ModelStore s = store(oneFile());
    assertTrue(s.listJson().contains("\"fetchedAt\":0"));
  }

  @Test
  public void anIndexEntryThatIsNotAnObjectIsIgnored() throws Exception {
    write(new File(new File(app.getFilesDir(), "models"), "index.json"), "{\"m1\":5}");
    ModelStore s = store(oneFile());
    assertTrue(s.listJson().contains("\"fetchedAt\":0"));
  }

  @Test
  public void aStoredModelKeepsTheDateItWasFetched() throws Exception {
    server.body("/m1/a.bin", "abc");
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    assertEquals("ready", awaitDone(s, "m1"));
    ModelStore again = store(oneFile());
    JSONObject row = new JSONObject(again.listJson()).getJSONArray("models").getJSONObject(0);
    assertTrue(row.getLong("fetchedAt") > 0L);
    assertTrue(row.getBoolean("downloaded"));
  }

  @Test
  public void anIndexThatCannotBeWrittenIsNotFatal() throws Exception {
    File root = new File(app.getFilesDir(), "models");
    assertTrue(root.createNewFile());
    ModelStore s = store(oneFile());
    assertTrue(s.delete("m1"));
  }

  // ------------------------------------------------------------------- relFor

  @Test
  public void aUrlBecomesAPathInsideTheStore() {
    assertEquals("127.0.0.1/m1/a.bin", ModelStore.relFor(server.url("/m1/a.bin")));
    assertEquals("unknown", ModelStore.relFor("not a url"));
    assertEquals("unknown/a/b/c", ModelStore.relFor("file:/a/./b/../c"));
    assertEquals("unknown/a_b", ModelStore.relFor("mailto:a@b"));
    assertEquals("h/a_20b", ModelStore.relFor("http://h/a%20b"));
  }

  // ---------------------------------------------------------------- storeFile

  @Test
  public void aStorePathCannotReachOutOfTheStore() {
    ModelStore s = store(oneFile());
    assertNull(s.storeFile("m1", "../x"));
    assertNull(s.storeFile("m1", ""));
    assertNull(s.storeFile("m1", null));
    assertNull(s.storeFile("nope", "a.bin"));
    assertNotNull(s.storeFile("m1", "a.bin"));
  }

  // --------------------------------------------------------------- ensureJson

  @Test
  public void aFetchOfSomethingElseIsPassedThrough() {
    assertTrue(store(oneFile()).ensureJson("https://example.com/x").contains("\"pass\""));
  }

  @Test
  public void aFetchOfAStoredFileIsAnsweredFromTheStore() throws Exception {
    ModelStore s = store(oneFile());
    write(file(s, "m1", server.url("/m1/a.bin")), "abc");
    String json = s.ensureJson(server.url("/m1/a.bin"));
    assertTrue(json.contains("\"ready\""));
    assertTrue(json.contains("https://daya.local/store/m1/127.0.0.1/m1/a.bin"));
  }

  @Test
  public void aFetchWhileADownloadRunsIsAnsweredWithTheDownload() throws Exception {
    server.body("/m1/a.bin", "abc").delay("/m1/a.bin", 2000);
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    String json = s.ensureJson(server.url("/m1/a.bin"));
    assertEquals("downloading", new JSONObject(json).getString("state"));
  }

  @Test
  public void aFileTheFirstDownloadDidNotCarryIsAnExtra() throws Exception {
    ModelStore s = store(oneFile());
    write(new File(s.dir("m1"), "something.bin"), "x");
    String json = s.ensureJson(server.url("/m1/a.bin"));
    assertTrue(json.contains("\"extra\""));
    assertTrue(json.contains("\"name\":\"Model one\""));
  }

  @Test
  public void aFetchWithNothingStoredIsAQuestion() throws Exception {
    ModelStore s = store(oneFile());
    JSONObject json = new JSONObject(s.ensureJson(server.url("/m1/a.bin")));
    assertEquals("prompt", json.getString("state"));
    assertEquals(3L, json.getLong("bytes"));
    assertEquals("p1.html", json.getString("page"));
    assertTrue(json.getLong("free") > 0L);
  }

  // ---------------------------------------------------------------- downloads

  @Test
  public void aDownloadStoresEveryFileOfTheModel() throws Exception {
    server.body("/m1/a.bin", "abc");
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    assertEquals("ready", awaitDone(s, "m1"));
    assertTrue(file(s, "m1", server.url("/m1/a.bin")).isFile());
    JSONObject status = new JSONObject(s.statusJson("m1"));
    assertEquals(3L, status.getLong("loaded"));
    assertEquals(3L, status.getLong("total"));
  }

  @Test
  public void aDownloadOfAnUnknownModelDoesNothing() throws Exception {
    ModelStore s = store(oneFile());
    s.startDownload("nope");
    assertEquals("idle", state(s, "nope"));
  }

  @Test
  public void aSecondStartWhileTheFirstRunsIsIgnored() throws Exception {
    server.body("/m1/a.bin", "abc").delay("/m1/a.bin", 1500);
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    s.startDownload("m1");
    assertEquals("downloading", state(s, "m1"));
    assertEquals("ready", awaitDone(s, "m1"));
  }

  @Test
  public void aDownloadThatCannotMakeItsFolderFails() throws Exception {
    File root = new File(app.getFilesDir(), "models");
    assertTrue(root.createNewFile());
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    assertEquals("failed", awaitDone(s, "m1"));
    assertTrue(s.statusJson("m1").contains("cannot create the model folder"));
  }

  @Test
  public void aDownloadTheServerRefusesFails() throws Exception {
    server.code("/m1/a.bin", 500);
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    assertEquals("failed", awaitDone(s, "m1"));
    assertTrue(s.statusJson("m1").contains("HTTP 500"));
  }

  @Test
  public void anEmptyDownloadFails() throws Exception {
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    assertEquals("failed", awaitDone(s, "m1"));
    assertTrue(s.statusJson("m1").contains("empty download"));
  }

  @Test
  public void aDownloadThatCannotBeKeptFails() throws Exception {
    server.body("/m1/a.bin", "abc");
    ModelStore s = store(oneFile());
    File out = file(s, "m1", server.url("/m1/a.bin"));
    assertTrue(out.mkdirs());
    write(new File(out, "keep"), "x");
    s.startDownload("m1");
    assertEquals("failed", awaitDone(s, "m1"));
    assertTrue(s.statusJson("m1").contains("cannot keep a.bin"));
  }

  @Test
  public void aStreamedDownloadIsMeasuredAsItArrives() throws Exception {
    server.body("/m1/a.bin", "abcdef").chunked("/m1/a.bin");
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    assertEquals("ready", awaitDone(s, "m1"));
    JSONObject status = new JSONObject(s.statusJson("m1"));
    assertEquals(6L, status.getLong("loaded"));
    assertEquals(6L, status.getLong("total"));
  }

  @Test
  public void aSecondDownloadReplacesTheFirst() throws Exception {
    server.body("/m1/a.bin", "abc");
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    assertEquals("ready", awaitDone(s, "m1"));
    s.delete("m1");
    s.startDownload("m1");
    assertEquals("ready", awaitDone(s, "m1"));
  }

  // ------------------------------------------------------------------- extras

  @Test
  public void anExtraFileIsFetchedIntoTheModelsFolder() throws Exception {
    server.body("/m1/b.json", "{}");
    ModelStore s = store(oneFile());
    write(new File(s.dir("m1"), "something.bin"), "x");
    s.startExtra("m1", server.url("/m1/b.json"));
    assertEquals("ready", awaitDone(s, "m1"));
    assertTrue(file(s, "m1", server.url("/m1/b.json")).isFile());
  }

  @Test
  public void anExtraForAnUnknownModelIsIgnored() throws Exception {
    ModelStore s = store(oneFile());
    s.startExtra("nope", server.url("/m1/b.json"));
    assertEquals("idle", state(s, "nope"));
  }

  @Test
  public void anExtraWithNoUrlIsIgnored() throws Exception {
    ModelStore s = store(oneFile());
    s.startExtra("m1", null);
    assertEquals("idle", state(s, "m1"));
  }

  @Test
  public void anExtraWhileADownloadRunsIsIgnored() throws Exception {
    server.body("/m1/a.bin", "abc").delay("/m1/a.bin", 1500);
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    s.startExtra("m1", server.url("/m1/b.json"));
    assertEquals("downloading", state(s, "m1"));
    assertEquals("ready", awaitDone(s, "m1"));
  }

  @Test
  public void anExtraTheServerRefusesFails() throws Exception {
    server.code("/m1/b.json", 404);
    ModelStore s = store(oneFile());
    write(new File(s.dir("m1"), "something.bin"), "x");
    s.startExtra("m1", server.url("/m1/b.json"));
    assertEquals("failed", awaitDone(s, "m1"));
    assertTrue(s.statusJson("m1").contains("HTTP 404"));
  }

  // ------------------------------------------------------------------- status

  @Test
  public void aModelIsIdleUntilItsFilesAreThere() throws Exception {
    ModelStore s = store(oneFile());
    assertTrue(s.statusJson("m1").contains("\"idle\""));
    write(file(s, "m1", server.url("/m1/a.bin")), "abc");
    assertTrue(s.statusJson("m1").contains("\"ready\""));
  }

  @Test
  public void theStatusOfAModelTheAppDoesNotKnowIsEmpty() throws Exception {
    ModelStore s = store(oneFile());
    assertTrue(s.statusJson("nope").contains("\"total\":0"));
    assertTrue(s.statusJson("nope").contains("\"idle\""));
  }

  // --------------------------------------------------------------- list/pages

  @Test
  public void theListCountsWhatIsOnDisk() throws Exception {
    ModelStore s = store(oneFile());
    JSONObject empty = new JSONObject(s.listJson()).getJSONArray("models").getJSONObject(0);
    assertEquals(0L, empty.getLong("onDisk"));
    assertFalse(empty.getBoolean("downloaded"));
    write(file(s, "m1", server.url("/m1/a.bin")), "abc");
    JSONObject full = new JSONObject(s.listJson()).getJSONArray("models").getJSONObject(0);
    assertEquals(3L, full.getLong("onDisk"));
    assertTrue(full.getBoolean("downloaded"));
    assertTrue(new JSONObject(s.listJson()).getLong("used") >= 3L);
  }

  @Test
  public void aPageIsMarkedStoredWhenItsModelIs() throws Exception {
    ModelStore s = store(oneFile());
    JSONObject before = new JSONObject(s.pagesJson()).getJSONObject("p1.html");
    assertEquals(0L, before.getLong("stored"));
    write(file(s, "m1", server.url("/m1/a.bin")), "abc");
    JSONObject after = new JSONObject(s.pagesJson()).getJSONObject("p1.html");
    assertEquals(1L, after.getLong("stored"));
    assertEquals(3L, after.getLong("bytes"));
  }

  @Test
  public void aFolderThatCannotBeReadCountsAsEmpty() throws Exception {
    ModelStore s = store(oneFile());
    File sub = new File(s.dir("m1"), "sub");
    assertTrue(sub.mkdirs());
    assertTrue(sub.setReadable(false, false));
    assertTrue(s.pagesJson().contains("\"stored\":0"));
    assertTrue(s.listJson().contains("\"onDisk\":0"));
    assertTrue(s.ensureJson(server.url("/m1/a.bin")).contains("\"prompt\""));
  }

  // ----------------------------------------------------------------- deleting

  @Test
  public void deletingAModelRemovesItsFiles() throws Exception {
    server.body("/m1/a.bin", "abc");
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    assertEquals("ready", awaitDone(s, "m1"));
    assertTrue(s.delete("m1"));
    assertFalse(s.dir("m1").exists());
    JSONObject row = new JSONObject(s.listJson()).getJSONArray("models").getJSONObject(0);
    assertFalse(row.getBoolean("downloaded"));
  }

  @Test
  public void deletingAModelTheAppDoesNotKnowIsFalse() {
    assertFalse(store(oneFile()).delete("nope"));
  }

  @Test
  public void deletingWhileADownloadRunsStopsIt() throws Exception {
    server.body("/m1/a.bin", "abc").delay("/m1/a.bin", 1500);
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    assertTrue(s.delete("m1"));
    JSONObject status = new JSONObject(s.statusJson("m1"));
    assertEquals("failed", status.getString("state"));
    assertEquals("deleted", status.getString("error"));
  }

  @Test
  public void deletingEverythingEmptiesTheStore() throws Exception {
    server.body("/m1/a.bin", "abc");
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    assertEquals("ready", awaitDone(s, "m1"));
    assertTrue(s.deleteAll());
    assertFalse(s.dir("m1").exists());
  }

  // -------------------------------------------------------------------- space

  @Test
  public void freeSpaceIsZeroWhenItCannotBeRead() {
    ModelStore s = store(oneFile());
    assertTrue(s.freeBytes() > 0L);
    ReflectionHelpers.setField(
        s,
        "ctx",
        new ContextWrapper(app) {
          @Override
          public File getFilesDir() {
            throw new IllegalStateException("no storage");
          }
        });
    assertEquals(0L, s.freeBytes());
  }

  // --------------------------------------------------------------------- json

  @Test
  public void namesAreQuotedForJson() throws Exception {
    String name = "a\"b\\c\nd\re\tf\u0001g";
    ModelStore s = store(Fixtures.models(Fixtures.model("m1", name, "p", 1L, null)));
    JSONObject row = new JSONObject(s.listJson()).getJSONArray("models").getJSONObject(0);
    assertEquals(name, row.getString("name"));
    assertEquals(
        "null",
        ReflectionHelpers.callStaticMethod(
            ModelStore.class, "q", ReflectionHelpers.ClassParameter.from(String.class, null)));
  }

  // ------------------------------------------------------------------ helpers

  @Test
  public void theHelpersTreatAMissingPathAsEmpty() {
    assertEquals(
        Long.valueOf(0L),
        ReflectionHelpers.callStaticMethod(
            ModelStore.class, "dirBytes", ReflectionHelpers.ClassParameter.from(File.class, null)));
    ReflectionHelpers.callStaticMethod(
        ModelStore.class, "deleteTree", ReflectionHelpers.ClassParameter.from(File.class, null));
    assertEquals(
        Boolean.FALSE,
        ReflectionHelpers.callStaticMethod(
            ModelStore.class,
            "anyFile",
            ReflectionHelpers.ClassParameter.from(
                File.class, new File(app.getFilesDir(), "not-there"))));
  }

  @Test
  public void aFetchWithNoUrlIsPassedThrough() {
    assertTrue(store(oneFile()).ensureJson(null).contains("\"pass\""));
  }

  @Test
  public void anEmptyFileIsNotAStoredFile() throws Exception {
    ModelStore s = store(oneFile());
    write(file(s, "m1", server.url("/m1/a.bin")), "");
    assertTrue(s.ensureJson(server.url("/m1/a.bin")).contains("\"prompt\""));
  }

  @Test
  public void aFinishedDownloadDoesNotBlockTheNextQuestion() throws Exception {
    server.body("/m1/a.bin", "abc");
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    assertEquals("ready", awaitDone(s, "m1"));
    assertTrue(s.delete("m1"));
    assertTrue(s.ensureJson(server.url("/m1/a.bin")).contains("\"prompt\""));
  }

  @Test
  public void anExtraAfterADownloadFinishedIsFetched() throws Exception {
    server.body("/m1/a.bin", "abc");
    server.body("/m1/sub/c.json", "{}");
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    assertEquals("ready", awaitDone(s, "m1"));
    s.startExtra("m1", server.url("/m1/sub/c.json"));
    assertEquals("ready", awaitDone(s, "m1"));
    assertTrue(file(s, "m1", server.url("/m1/sub/c.json")).isFile());
  }

  @Test
  public void aFolderWithNoFilesIsIdle() throws Exception {
    ModelStore s = store(oneFile());
    File empty = new File(s.dir("m1"), "empty");
    assertTrue(empty.mkdirs());
    assertTrue(s.statusJson("m1").contains("\"idle\""));
    write(new File(empty, "zero"), "");
    assertTrue(s.ensureJson(server.url("/m1/a.bin")).contains("\"prompt\""));
  }

  @Test
  public void pagesAreCountedTogether() throws Exception {
    String manifest =
        Fixtures.models(
            Fixtures.model("m1", "one", "p1.html", 1L, null),
            Fixtures.model("m2", "two", "p1.html", 1L, null),
            Fixtures.model("m3", "three", "p2.html", 1L, null));
    ModelStore s = store(manifest);
    write(new File(s.dir("m1"), "x"), "abc");
    JSONObject pages = new JSONObject(s.pagesJson());
    assertEquals(1L, pages.getJSONObject("p1.html").getLong("stored"));
    assertEquals(0L, pages.getJSONObject("p2.html").getLong("stored"));
  }

  @Test
  public void aServerAnswerBelowTwoHundredIsAFailure() throws Exception {
    server.code("/m1/a.bin", 199);
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    assertEquals("failed", awaitDone(s, "m1"));
    assertTrue(s.statusJson("m1").contains("HTTP 199"));
  }

  @Test
  public void aPathWithNoValidCharactersIsRefused() {
    ModelStore s = store(oneFile());
    assertNull(s.storeFile("m1", "a\u0000b"));
  }

  @Test
  public void aFailureWithNoMessageSaysWhatItWas() {
    assertEquals("java.lang.Exception", ModelStore.messageOf(new Exception()));
    assertEquals("bad", ModelStore.messageOf(new Exception("bad")));
  }

  @Test
  public void aModelWithAnEmptyEntryListHasNothingToFetch() throws Exception {
    ModelStore s =
        store(
            Fixtures.models(
                Fixtures.model("m1", "one", "p1.html", 1L, server.url("/m1/")),
                Fixtures.model("m2", "two", "p2.html", 1L, null)));
    assertEquals(2, ids(s).size());
  }

  @Test
  public void anExtraBesideAStoredFileGoesIntoTheFolderThatIsThere() throws Exception {
    server.body("/m1/a.bin", "abc");
    server.body("/m1/d.json", "{}");
    ModelStore s = store(oneFile());
    s.startDownload("m1");
    assertEquals("ready", awaitDone(s, "m1"));
    s.startExtra("m1", server.url("/m1/d.json"));
    assertEquals("ready", awaitDone(s, "m1"));
    assertTrue(file(s, "m1", server.url("/m1/d.json")).isFile());
  }

  @Test
  public void aModelWithNoEntryKeyAtAllHasNothingToFetch() throws Exception {
    String manifest = "{\"models\":[{\"id\":\"m1\",\"name\":\"n\",\"page\":\"p\",\"bytes\":1}]}";
    ModelStore s = store(manifest);
    assertEquals(1, ids(s).size());
  }
}
