package com.aipulse.mobile;

import android.app.ActivityManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.File;
import java.io.InputStream;
import java.util.concurrent.atomic.AtomicBoolean;

final class ModelStore {
    private static final long GIB = 1L << 30;
    private final Context context;
    private final File model;
    private final File backend;
    private final JSONObject catalog;
    private final SharedPreferences prefs;
    private final AtomicBoolean busy = new AtomicBoolean();
    private volatile String pending;
    private volatile String error;
    private volatile boolean importing;

    ModelStore(Context app, JSONObject catalog) {
        context = app;
        this.catalog = catalog;
        model = new File(app.getNoBackupFilesDir(), "selected.gguf");
        backend = new File(app.getApplicationInfo().nativeLibraryDir, "libggml-cpu-android_armv8.0_1.so");
        prefs = app.getSharedPreferences("model", Context.MODE_PRIVATE);
    }

    private ActivityManager.MemoryInfo memory() {
        ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
        context.getSystemService(ActivityManager.class).getMemoryInfo(info);
        return info;
    }

    private boolean enough(String id) throws JSONException {
        ActivityManager.MemoryInfo info = memory();
        long required = catalog.getJSONObject(id).getLong("minRamBytes");
        // Android reports usable RAM, usually lower than the marketed capacity.
        long free = "standard".equals(id) ? 3 * GIB : (3 * GIB) / 2;
        return info.totalMem >= required && info.availMem >= free && !info.lowMemory;
    }

    private String installed() {
        String id = prefs.getString("selected", "");
        JSONObject entry = catalog.optJSONObject(id);
        return entry != null && model.isFile() && model.length() == entry.optLong("sizeBytes")
            && entry.optString("sha256").equals(prefs.getString("sha256", "")) ? id : "";
    }

    JSONObject status() throws JSONException {
        ActivityManager.MemoryInfo info = memory();
        return new JSONObject()
            .put("arch", Build.SUPPORTED_ABIS[0]).put("supported", backend.isFile())
            .put("ram", info.totalMem).put("available", info.availMem)
            .put("installed", installed()).put("paused", prefs.getBoolean("paused", false))
            .put("busy", importing || pending != null).put("error", error);
    }

    synchronized void select(String id) throws JSONException {
        if (!catalog.has(id) || !backend.isFile()) throw new IllegalArgumentException("Unsupported profile");
        if (pending != null || busy.get()) throw new IllegalStateException("Model is busy");
        if (!enough(id)) throw new IllegalStateException("Insufficient memory. Use basic curation.");
        if (model.getParentFile().getUsableSpace() < catalog.getJSONObject(id).getLong("sizeBytes") + GIB / 2)
            throw new IllegalStateException("Not enough storage for a private copy.");
        error = null;
        pending = id;
    }

    synchronized void importFile(Uri uri) {
        if (pending == null) return;
        String id = pending;
        pending = null;
        if (uri == null || !"content".equals(uri.getScheme())) {
            error = "Import cancelled. The previous model is unchanged.";
            return;
        }
        if (!busy.compareAndSet(false, true)) {
            error = "Model is busy. Try importing again.";
            return;
        }
        importing = true;
        new Thread(() -> {
            try (InputStream input = context.getContentResolver().openInputStream(uri)) {
                JSONObject entry = catalog.getJSONObject(id);
                VerifiedCopy.install(input, model, entry.getLong("sizeBytes"), entry.getString("sha256"));
                prefs.edit().putString("selected", id).putString("sha256", entry.getString("sha256"))
                     .putBoolean("paused", false).commit();
            } catch (Exception e) {
                error = "Import failed. Choose the exact GGUF listed here and check free space.";
            } finally {
                importing = false;
                busy.set(false);
            }
        }, "pulse-verify").start();
    }

    void pause(boolean paused) {
        if (!paused && !installed().isEmpty()) error = null;
        prefs.edit().putBoolean("paused", paused).apply();
    }

    String ask(String question) throws JSONException {
        if (!busy.compareAndSet(false, true)) throw new IllegalStateException("Model is busy");
        try {
            String id = installed();
            if (pending != null || id.isEmpty() || prefs.getBoolean("paused", false)) {
                throw new IllegalStateException("Select a local model under Sources first.");
            }
            if (!enough(id)) throw new IllegalStateException("Low memory. Close other apps or use basic curation.");
            return LocalModel.ask(backend.getAbsolutePath(), model.getAbsolutePath(), question);
        } catch (LinkageError e) {
            throw new IllegalStateException("Native runtime unavailable for this device");
        } finally {
            busy.set(false);
        }
    }
}
