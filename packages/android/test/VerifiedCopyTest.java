package com.aipulse.mobile;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import static java.nio.charset.StandardCharsets.UTF_8;

public final class VerifiedCopyTest {
    private static final String SHA_ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

    public static void main(String[] args) throws Exception {
        Path root = Files.createTempDirectory("pulse-private-");
        File model = root.resolve("selected.gguf").toFile();
        try {
            Files.write(model.toPath(), "old".getBytes(UTF_8));
            for (String invalid : Arrays.asList("ab", "abd", "abcd")) {
                try {
                    VerifiedCopy.install(new ByteArrayInputStream(invalid.getBytes(UTF_8)), model, 3, SHA_ABC);
                    throw new AssertionError("Invalid file replaced a verified copy");
                } catch (IOException expected) {
                    if (Files.exists(root.resolve("import.part")) ||
                        !Arrays.equals("old".getBytes(UTF_8),Files.readAllBytes(model.toPath()))) {
                        throw new AssertionError("Previous model was not preserved");
                    }
                }
            }
            VerifiedCopy.install(new ByteArrayInputStream("abc".getBytes(UTF_8)), model, 3, SHA_ABC);
            if (!Arrays.equals("abc".getBytes(UTF_8),Files.readAllBytes(model.toPath())))
                throw new AssertionError("Valid model failed to import");
            System.out.println("GGUF private copy, SHA-256, bounds and rollback OK");
        } finally {
            Files.deleteIfExists(model.toPath());
            Files.deleteIfExists(root.resolve("import.part"));
            Files.deleteIfExists(root);
        }
    }
}
