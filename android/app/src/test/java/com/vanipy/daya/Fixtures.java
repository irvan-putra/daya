package com.vanipy.daya;

import org.json.JSONArray;
import org.json.JSONObject;

/** Models lists for the tests, built in the same shape as android/assets-src/models.json. */
final class Fixtures {

  private Fixtures() {}

  static String models(String... models) {
    return "{\"models\":[" + String.join(",", models) + "]}";
  }

  static String model(
      String id, String name, String page, long bytes, String match, String... entries) {
    try {
      JSONObject m = new JSONObject();
      m.put("id", id);
      m.put("name", name);
      m.put("page", page);
      m.put("bytes", bytes);
      if (match != null) m.put("match", new JSONArray().put(match));
      if (entries != null) {
        JSONArray e = new JSONArray();
        for (String u : entries) e.put(u);
        m.put("entry", e);
      }
      return m.toString();
    } catch (Exception e) {
      throw new AssertionError(e);
    }
  }
}
