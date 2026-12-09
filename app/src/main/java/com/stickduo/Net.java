package com.stickduo;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

/**
 * Connects two phones on the same wifi. Plain Java, so it can be tested on a PC.
 * poll() gives lines: ">text" came from the friend, "!text" is news from this phone
 * (linked, closed, found ip name, scanned).
 */
public class Net {
    static final int PORT = 47655, MAX_LINE = 256 * 1024;
    static final String HELLO = "STICKDUO1";

    private final LinkedBlockingDeque<String> in = new LinkedBlockingDeque<>(400);
    private final Object lock = new Object();
    private ServerSocket server;
    private Link link;
    private int scanId; // a newer scan or stop() cancels older scans
    String name = "Phone";

    private static class Link {
        final Socket s;
        final LinkedBlockingQueue<String> out = new LinkedBlockingQueue<>(200);
        Link(Socket s) { this.s = s; }
    }

    private void tell(String line) {
        while (!in.offer(line)) in.poll(); // full (screen off): forget the oldest
    }

    public String poll() {
        if (in.isEmpty()) return "";
        List<String> l = new ArrayList<>();
        in.drainTo(l);
        return String.join("\n", l);
    }

    public void send(String msg) {
        Link l = link;
        if (l != null) l.out.offer(msg.replace('\n', ' '));
    }

    public int backlog() {
        Link l = link;
        return l == null ? 0 : l.out.size();
    }

    public void stop() {
        synchronized (lock) {
            scanId++;
            close(server);
            server = null;
            Link l = link;
            link = null;
            if (l != null) close(l.s);
            in.clear();
        }
    }

    public void host() {
        stop();
        start(() -> {
            ServerSocket ss = new ServerSocket();
            ss.setReuseAddress(true);
            synchronized (lock) { server = ss; }
            try {
                ss.bind(new InetSocketAddress(PORT));
                while (true) {
                    Socket s = ss.accept();
                    start(() -> greet(s, ss));
                }
            } finally { close(ss); }
        });
    }

    private void greet(Socket s, ServerSocket ss) throws IOException {
        try {
            s.setSoTimeout(3000);
            s.setTcpNoDelay(true);
            InputStream is = new BufferedInputStream(s.getInputStream());
            String q = line(is);
            if ((HELLO + " PING").equals(q)) { write(s, HELLO + " " + name); return; }
            if (!(HELLO + " JOIN").equals(q)) return;
            Link l = new Link(s);
            synchronized (lock) {
                if (server != ss) return;
                if (link != null) l = null; else link = l;
            }
            if (l == null) { write(s, "FULL"); return; }
            run(l, is, "OK");
        } finally { close(s); }
    }

    public void join(String ip) {
        synchronized (lock) { scanId++; }
        final int id = scanId;
        start(() -> {
            Socket s = new Socket();
            try {
                s.connect(new InetSocketAddress(ip, PORT), 4000);
                s.setSoTimeout(4000);
                s.setTcpNoDelay(true);
                InputStream is = new BufferedInputStream(s.getInputStream());
                write(s, HELLO + " JOIN");
                String a = line(is);
                if (!"OK".equals(a)) { tell("!closed " + ("FULL".equals(a) ? "full" : "bad")); return; }
                Link l = new Link(s);
                synchronized (lock) {
                    if (scanId != id || link != null) return;
                    link = l;
                }
                run(l, is, null);
            } catch (IOException e) {
                boolean current;
                synchronized (lock) { current = scanId == id && link == null; }
                if (current) tell("!closed failed");
            } finally { close(s); }
        });
    }

    /** Talks to the friend until one side leaves. */
    private void run(Link l, InputStream is, String first) {
        try {
            if (first != null) write(l.s, first);
            l.s.setSoTimeout(8000);
            tell("!linked");
            start(() -> {
                try {
                    while (link == l) {
                        String m = l.out.poll(1500, TimeUnit.MILLISECONDS);
                        write(l.s, m == null ? "" : m); // empty line = still here
                    }
                } finally { close(l.s); }
            });
            String m;
            while ((m = line(is)) != null) if (!m.isEmpty()) tell(">" + m);
        } catch (IOException e) {
            // friend gone: handled below
        } finally {
            close(l.s);
            synchronized (lock) {
                if (link == l) { link = null; tell("!closed"); }
            }
        }
    }

    /** Looks for a hosting phone on every local network. */
    public void scan() {
        List<String> all = addresses();
        scan(all);
    }

    void scan(List<String> mine) {
        final int id;
        synchronized (lock) { id = ++scanId; }
        start(() -> {
            ExecutorService pool = Executors.newFixedThreadPool(64);
            for (String me : mine) {
                String base = me.substring(0, me.lastIndexOf('.') + 1);
                for (int i = 1; i < 255; i++) {
                    String ip = base + i;
                    if (!ip.equals(me)) pool.execute(() -> probe(ip, id));
                }
            }
            pool.shutdown();
            pool.awaitTermination(30, TimeUnit.SECONDS);
            synchronized (lock) { if (scanId == id) tell("!scanned"); }
        });
    }

    private void probe(String ip, int id) {
        if (scanId != id) return;
        try (Socket s = new Socket()) {
            s.connect(new InetSocketAddress(ip, PORT), 900);
            s.setSoTimeout(1500);
            write(s, HELLO + " PING");
            String a = line(s.getInputStream());
            if (a != null && a.startsWith(HELLO + " "))
                synchronized (lock) {
                    if (scanId == id) tell("!found " + ip + " " + a.substring(HELLO.length() + 1).replaceAll("[^\\w .-]", ""));
                }
        } catch (IOException e) { /* nobody there */ }
    }

    /** This phone's wifi / hotspot addresses, best guess first. Mobile data and VPN are skipped. */
    public static List<String> addresses() {
        List<String> r = new ArrayList<>();
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback() || n.isPointToPoint() || n.getName().matches("(rmnet|ccmni|tun|ppp|dummy|v4-|clat).*")) continue;
                for (InterfaceAddress a : n.getInterfaceAddresses())
                    if (a.getAddress() instanceof Inet4Address && a.getAddress().isSiteLocalAddress())
                        r.add(n.getName().startsWith("wlan") || n.getName().contains("ap") ? 0 : r.size(), a.getAddress().getHostAddress());
            }
        } catch (SocketException e) { /* no network */ }
        return r;
    }

    // ---------- small helpers ----------
    private static void write(Socket s, String line) throws IOException {
        s.getOutputStream().write((line + "\n").getBytes(StandardCharsets.UTF_8));
    }

    /** Reads one line, with a size limit so a bad sender cannot fill memory. */
    private static String line(InputStream is) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream(256);
        int c;
        while ((c = is.read()) != '\n') {
            if (c < 0) return null;
            if (c != '\r') b.write(c);
            if (b.size() > MAX_LINE) throw new IOException("line too long");
        }
        return new String(b.toByteArray(), StandardCharsets.UTF_8);
    }

    private static void close(Closeable c) {
        try { if (c != null) c.close(); } catch (IOException e) { /* already closed */ }
    }

    private interface Job { void run() throws Exception; }

    private static void start(Job j) {
        Thread t = new Thread(() -> {
            try { j.run(); } catch (Exception e) { /* connection ended */ }
        });
        t.setDaemon(true);
        t.start();
    }
}
