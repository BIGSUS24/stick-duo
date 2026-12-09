package com.stickduo;

import java.util.*;

/** Run: javac -d build/nt app/src/main/java/com/stickduo/Net.java test/NetTest.java && java -cp build/nt com.stickduo.NetTest */
public class NetTest {
    static String want(Net n, String what) throws Exception {
        StringBuilder all = new StringBuilder();
        for (int i = 0; i < 1500; i++) {
            String s = n.poll();
            if (!s.isEmpty()) all.append(s).append('\n');
            if (all.indexOf(what) >= 0) return all.toString();
            Thread.sleep(10);
        }
        throw new AssertionError("no '" + what + "' in: " + all);
    }

    public static void main(String[] x) throws Exception {
        Net h = new Net(), c = new Net(), third = new Net();
        h.name = "Host Phone";
        h.host();
        Thread.sleep(300);
        c.scan(List.of("127.0.0.200"));
        want(c, "!found 127.0.0.1 Host Phone");
        c.join("127.0.0.1");
        want(c, "!linked");
        want(h, "!linked");
        third.join("127.0.0.1");
        want(third, "!closed full");
        c.send("{\"t\":\"p\"}");
        want(h, ">{\"t\":\"p\"}");
        String big = "z".repeat(20000);
        for (int i = 0; i < 50; i++) { h.send(big + i); Thread.sleep(2); }
        want(c, big + "49");
        Thread.sleep(9000); // stays connected while both are quiet
        h.send("still");
        want(c, ">still");
        c.stop();
        want(h, "!closed");
        c.join("127.0.0.1"); // friend can come back
        want(c, "!linked");
        want(h, "!linked");
        h.stop();
        want(c, "!closed");
        c.join("127.0.0.1");
        want(c, "!closed failed");
        System.out.println("net ok, my addresses: " + Net.addresses());
    }
}
