package com.aipulse.mobile;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/** Runs on a stock JDK, using exactly the networking class included in the APK. */
public final class TransportTest {
    static void require(boolean ok) { if (!ok) throw new AssertionError("Unexpected transport policy"); }
    public static void main(String[] args) throws Exception {
        String feed = "https://news.example.org/rss.xml";
        Transport transport = new Transport(new HashSet<>(Arrays.asList(feed)));
        require(transport.allowed(feed));
        require(!transport.allowed(feed + "?unknown"));
        require(!transport.allowed("https://www.youtube.com/@sample"));
        require(transport.allowed("https://www.youtube.com/feeds/videos.xml?channel_id=UC1234567890123456789012"));
        require(transport.allowed("https://livebench.ai/data/20261106/table.csv"));
        require(!transport.allowed("https://artificialanalysis.ai/leaderboards/models?_rsc=1"));
        require(transport.allowed("https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=example.org&limit=15&filter=posts_no_replies"));
        for (String url : Arrays.asList("javascript:alert(1)", "data:text/html,x", "file:///sdcard/file", "content://secret",
            "intent://link", "http://www.youtube.com/", "https://www.youtube.com@other.org/", "https://x.com:8383/",
            "https://127.0.0.1/", "https://[::1]/", "https://home.local/", "https://localhost/", "https://user@x.com/",
            "https://example.org\\@youtube.com/")) {
            require(!Transport.external(url));
            require(!transport.allowed(url));
        }
        for (String url : Arrays.asList("https://www.youtube.com.fake.org/@a", "https://livebench.ai/other",
            "https://www.youtube.com/@foo/../bar", "https://www.youtube.com/@a%2fb", "https://www.youtube.com/@foo?cookie=x",
            "https://appassets.androidplatform.net/bridge/read", "https://www.youtube.com/feeds/videos.xml?channel_id=UC123")) {
            require(!transport.allowed(url));
        }
        require(Transport.bounded(new ByteArrayInputStream(new byte[32]),32).length == 32);
        try {
            Transport.bounded(new ByteArrayInputStream(new byte[33]),32);
            throw new AssertionError("Oversized input was accepted");
        } catch (IOException expected) { /* required failure */ }
        System.out.println("Java transport policy and byte bounds OK");
        if (args.length == 0) return;
        List<String> feeds = Files.readAllLines(Paths.get(args[0]), StandardCharsets.UTF_8);
        List<String> targets = Files.readAllLines(Paths.get(args[1]), StandardCharsets.UTF_8);
        Transport real = new Transport(new HashSet<>(feeds));
        AtomicInteger failed = new AtomicInteger();
        ExecutorService workers = Executors.newFixedThreadPool(3);
        for (int i = 0; i < targets.size(); i++) {
            int index = i;
            workers.execute(() -> {
                try {
                    byte[] bytes = real.read(targets.get(index));
                    if (bytes.length == 0) throw new IOException("Empty");
                    Files.write(Paths.get(args[2], index + ".data"), bytes);
                    System.out.println("OK " + index + " " + bytes.length);
                } catch (Exception e) {
                    failed.incrementAndGet();
                    System.err.println("FAILED " + index + " " + e);
                }
            });
        }
        workers.shutdown();
        if (!workers.awaitTermination(5,TimeUnit.MINUTES) || failed.get() > 0) throw new AssertionError("Source failures " + failed.get());
    }
}
