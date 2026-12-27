package com.vanipy.daya;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * A local HTTP server, so a download test reads a socket instead of the internet.
 *
 * <p>Written on a plain {@link ServerSocket} rather than com.sun.net.httpserver: the unit tests are
 * compiled against the Android SDK's own jar, which carries neither.
 */
final class TestServer implements AutoCloseable {

  private final ServerSocket socket;
  private final Map<String, byte[]> bodies = new ConcurrentHashMap<>();
  private final Map<String, Integer> codes = new ConcurrentHashMap<>();
  private final Map<String, Long> delays = new ConcurrentHashMap<>();
  private final Map<String, Boolean> chunked = new ConcurrentHashMap<>();
  private volatile boolean closed;

  TestServer() throws IOException {
    socket = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
    Thread acceptor = new Thread(this::accept, "test-server");
    acceptor.setDaemon(true);
    acceptor.start();
  }

  String url(String path) {
    return "http://127.0.0.1:" + socket.getLocalPort() + "/" + path;
  }

  TestServer body(String path, String text) {
    bodies.put(path, text.getBytes(StandardCharsets.UTF_8));
    return this;
  }

  TestServer code(String path, int code) {
    codes.put(path, code);
    return this;
  }

  TestServer delay(String path, long ms) {
    delays.put(path, ms);
    return this;
  }

  /** A response with no content length, the way a streamed body arrives. */
  TestServer chunked(String path) {
    chunked.put(path, true);
    return this;
  }

  private void accept() {
    while (!closed) {
      try {
        Socket s = socket.accept();
        Thread t = new Thread(() -> serve(s), "test-server-connection");
        t.setDaemon(true);
        t.start();
      } catch (IOException e) {
        return;
      }
    }
  }

  private void serve(Socket s) {
    try (Socket c = s) {
      InputStream in = c.getInputStream();
      String requestLine = readLine(in);
      if (requestLine == null) {
        return;
      }
      String path = requestLine.split(" ")[1];
      String line;
      while ((line = readLine(in)) != null && !line.isEmpty()) {
        // the headers are not read: the tests only choose a path, a code and a delay
      }
      Long delay = delays.get(path);
      if (delay != null) {
        Thread.sleep(delay);
      }
      int code = codes.getOrDefault(path, 200);
      byte[] body = bodies.getOrDefault(path, new byte[0]);
      OutputStream out = c.getOutputStream();
      StringBuilder head = new StringBuilder("HTTP/1.1 " + code + " Here\r\nConnection: close\r\n");
      if (Boolean.TRUE.equals(chunked.get(path))) {
        head.append("Transfer-Encoding: chunked\r\n\r\n");
        out.write(head.toString().getBytes(StandardCharsets.UTF_8));
        if (body.length > 0) {
          String size = Integer.toHexString(body.length) + "\r\n";
          out.write(size.getBytes(StandardCharsets.UTF_8));
          out.write(body);
          out.write("\r\n".getBytes(StandardCharsets.UTF_8));
        }
        out.write("0\r\n\r\n".getBytes(StandardCharsets.UTF_8));
      } else {
        head.append("Content-Length: ").append(body.length).append("\r\n\r\n");
        out.write(head.toString().getBytes(StandardCharsets.UTF_8));
        out.write(body);
      }
      out.flush();
    } catch (Exception e) {
      // a connection the app dropped is not a failure of the test
    }
  }

  private static String readLine(InputStream in) throws IOException {
    ByteArrayOutputStream line = new ByteArrayOutputStream();
    int c;
    while ((c = in.read()) != -1) {
      if (c == '\n') {
        String text = line.toString("UTF-8");
        return text.endsWith("\r") ? text.substring(0, text.length() - 1) : text;
      }
      line.write(c);
    }
    return line.size() == 0 ? null : line.toString("UTF-8");
  }

  @Override
  public void close() {
    closed = true;
    try {
      socket.close();
    } catch (IOException e) {
      // already closed
    }
  }
}
