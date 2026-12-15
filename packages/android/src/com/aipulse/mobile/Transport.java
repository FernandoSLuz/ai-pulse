package com.aipulse.mobile;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;
import javax.net.ssl.HttpsURLConnection;

/** No cookies, credentials, general-purpose proxy or remote JS execution. */
final class Transport {
    private static final int LIMIT = 8 * 1024 * 1024;
    private static final String SWE =
        "https://raw.githubusercontent.com/SWE-bench/swe-bench.github.io/master/data/leaderboards.json";
    private static final Pattern LIVE = Pattern.compile(
        "https://livebench\\.ai/(?:static/js/main\\.[a-f0-9]{6,64}\\.js|data/20\\d{6}/(?:table\\.csv|categories\\.json))?");
    private static final Pattern YOUTUBE = Pattern.compile(
        "https://www\\.youtube\\.com/feeds/videos\\.xml\\?channel_id=UC[A-Za-z0-9_-]{22}");
    private static final Pattern BLUESKY = Pattern.compile(
        "https://public\\.api\\.bsky\\.app/xrpc/app\\.bsky\\.feed\\.getAuthorFeed\\?actor=[a-z0-9.-]{3,253}&limit=15&filter=posts_no_replies");
    private final Set<String> feeds;

    Transport(Set<String> bundledUrls) {
        feeds = new HashSet<>(bundledUrls);
        if (!feeds.stream().allMatch(Transport::external)) throw new IllegalArgumentException("Invalid feed URL");
    }

    static boolean external(String value) {
        if (value == null || value.length() > 4096 || value.indexOf('\\') >= 0) return false;
        try {
            URI uri = new URI(value);
            String host = uri.getHost();
            return "https".equals(uri.getScheme()) && uri.getRawUserInfo() == null &&
                uri.getPort() == -1 && host != null && host.matches("(?i)[a-z0-9.-]+\\.[a-z]{2,63}") &&
                !host.matches("(?i).*\\.(?:local|localhost|internal|lan|home)");
        } catch (URISyntaxException e) {
            return false;
        }
    }

    boolean allowed(String target) {
        return external(target) && (feeds.contains(target)
            || target.equals(SWE) || LIVE.matcher(target).matches() || YOUTUBE.matcher(target).matches()
            || BLUESKY.matcher(target).matches());
    }

    byte[] read(String target) throws IOException {
        if (!allowed(target)) throw new SecurityException("Unsupported source");
        HttpsURLConnection connection = (HttpsURLConnection) URI.create(target).toURL().openConnection();
        connection.setConnectTimeout(8000);
        connection.setReadTimeout(15000);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setRequestProperty("User-Agent", "AI-Pulse/2.1 (public feed reader)");
        connection.setRequestProperty("Accept-Encoding", "gzip");
        try {
            int status = connection.getResponseCode();
            if (status != 200) throw new IOException("Source returned HTTP " + status);
            if (connection.getContentLengthLong() > LIMIT) throw new IOException("Source too large");
            try (InputStream input = connection.getInputStream();
                 InputStream decoded = "gzip".equalsIgnoreCase(connection.getContentEncoding())
                     ? new GZIPInputStream(input) : input) {
                return bounded(decoded, LIMIT);
            }
        } finally {
            connection.disconnect();
        }
    }

    static byte[] bounded(InputStream input, int limit) throws IOException {
        ByteArrayOutputStream result = new ByteArrayOutputStream();
        byte[] block = new byte[16 * 1024];
        long until = System.nanoTime() + 30000000000L;
        int count;
        while ((count = input.read(block)) != -1) {
            if (count > limit - result.size()) throw new IOException("Source too large");
            if (System.nanoTime() > until) throw new IOException("Source timed out");
            result.write(block, 0, count);
        }
        return result.toByteArray();
    }
}
