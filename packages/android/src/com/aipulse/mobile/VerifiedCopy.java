package com.aipulse.mobile;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;

final class VerifiedCopy {
    // Only call with a private destination. The document name never becomes a path.
    static void install(InputStream input, File destination, long size, String sha256)
            throws IOException, NoSuchAlgorithmException {
        if (input == null) throw new IOException("Document unavailable");
        File partial = new File(destination.getParentFile(), "import.part");
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            long total = 0;
            byte[] buffer = new byte[128 * 1024];
            try (FileOutputStream output = new FileOutputStream(partial)) {
                int count;
                while ((count = input.read(buffer)) != -1) {
                    total += count;
                    if (total > size) throw new IOException("File exceeds expected size");
                    digest.update(buffer, 0, count);
                    output.write(buffer, 0, count);
                }
                output.getFD().sync();
            }
            StringBuilder actual = new StringBuilder(64);
            for (byte b : digest.digest()) actual.append(String.format(Locale.ROOT, "%02x", b & 255));
            if (total != size || !sha256.equals(actual.toString())) throw new IOException("Wrong GGUF size or SHA-256");
            Files.move(partial.toPath(), destination.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(partial.toPath());
        }
    }
}
