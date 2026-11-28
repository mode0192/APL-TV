package com.knikt.apltv;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.provider.DocumentsContract;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * The Storage Access Framework lets the user choose a local file, USB storage or
 * another document provider, with no broad storage permission. Some Android TVs
 * ship without DocumentsUI; use a dedicated app-owned backup folder in that case.
 * The WebView bridge streams UTF-8 chunks so large catalogs never cross in one IPC.
 */
final class BackupFiles {
    interface Result { void picked(String status, String detail); }
    private static final int CREATE = 7430, OPEN = 7431;
    private final Activity activity;
    private final Result result;
    private Uri uri;
    private File file;
    private boolean saving;
    private Writer writer;
    private Reader reader;

    BackupFiles(Activity activity, Result result) {
        this.activity = activity;
        this.result = result;
    }

    void choose(boolean save, String requestedName) {
        finish(false);
        saving = save;
        String name = requestedName != null && requestedName.matches("APL-TV-Backup-[0-9TZ-]+\\.apltv-backup") ?
            requestedName : "APL-TV-Backup-" + System.currentTimeMillis() + ".apltv-backup";
        Intent intent = new Intent(save ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(save ? "application/octet-stream" : "*/*");
        if (save) intent.putExtra(Intent.EXTRA_TITLE, name);
        try {
            activity.startActivityForResult(intent, save ? CREATE : OPEN);
            return;
        } catch (RuntimeException ignored) { /* Android TV may not ship a document picker. */ }
        if (!save) {
            try {
                Intent get = new Intent(Intent.ACTION_GET_CONTENT);
                get.addCategory(Intent.CATEGORY_OPENABLE);
                get.setType("*/*");
                activity.startActivityForResult(get, OPEN);
                return;
            } catch (RuntimeException ignored) {}
        }
        fallback(save, name);
    }

    void onResult(int code, int status, Intent data) {
        if (code != CREATE && code != OPEN) return;
        if (status != Activity.RESULT_OK || data == null || data.getData() == null) {
            finish(false);
            result.picked("cancel", "");
            return;
        }
        saving = code == CREATE;
        uri = data.getData();
        if (!"content".equals(uri.getScheme()) && !"file".equals(uri.getScheme())) {
            uri = null;
            result.picked("error", "");
            return;
        }
        result.picked("ready", "");
    }

    private void fallback(boolean save, String name) {
        File parent = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (parent == null) parent = activity.getFilesDir();
        File dir = new File(parent, "APL-TV-Backups");
        if (!dir.isDirectory() && !dir.mkdirs()) { result.picked("error", dir.getAbsolutePath()); return; }
        if (save) {
            try {
                File target = new File(dir, name);
                if (!target.createNewFile()) {
                    target = new File(dir, "APL-TV-Backup-" + System.currentTimeMillis() + ".apltv-backup");
                    if (!target.createNewFile()) throw new IOException("File already exists");
                }
                file = target;
                result.picked("ready", target.getAbsolutePath());
            } catch (IOException | SecurityException e) { result.picked("error", dir.getAbsolutePath()); }
            return;
        }
        File[] found = dir.listFiles(f -> f.isFile() && f.getName().endsWith(".apltv-backup"));
        if (found == null || found.length == 0) { result.picked("error", dir.getAbsolutePath()); return; }
        Arrays.sort(found, (a, b) -> b.getName().compareTo(a.getName()));
        String[] names = new String[found.length];
        for (int i = 0; i < found.length; i++) names[i] = found[i].getName();
        new AlertDialog.Builder(activity).setTitle(dir.getAbsolutePath())
            .setItems(names, (dialog, index) -> { file = found[index]; result.picked("ready", file.getAbsolutePath()); })
            .setOnCancelListener(dialog -> result.picked("cancel", "")).show();
    }

    synchronized boolean write(String chunk) {
        if (!saving || (uri == null && file == null) || chunk == null || chunk.length() > 32768) return false;
        try {
            if (writer == null) {
                OutputStream stream = file != null ? new FileOutputStream(file) : activity.getContentResolver().openOutputStream(uri, "wt");
                if (stream == null) return false;
                writer = new BufferedWriter(new OutputStreamWriter(stream, StandardCharsets.UTF_8));
            }
            writer.write(chunk);
            return true;
        } catch (IOException | RuntimeException e) { return false; }
    }

    synchronized String read() {
        if (saving || (uri == null && file == null)) return null;
        try {
            if (reader == null) {
                InputStream stream = file != null ? new FileInputStream(file) : activity.getContentResolver().openInputStream(uri);
                if (stream == null) return null;
                reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8));
            }
            char[] chunk = new char[32768];
            int n;
            do { n = reader.read(chunk); } while (n == 0);
            return n < 0 ? "" : new String(chunk, 0, n);
        } catch (IOException | RuntimeException e) { return null; }
    }

    synchronized boolean finish(boolean success) {
        boolean ok = success;
        if (writer != null) {
            try { writer.close(); } catch (IOException | RuntimeException e) { ok = false; }
            writer = null;
        }
        if (reader != null) {
            try { reader.close(); } catch (IOException | RuntimeException ignored) {}
            reader = null;
        }
        // Only a newly created export may be removed on failure; never remove an imported file.
        if (saving && !ok) {
            try {
                if (file != null) file.delete();
                else if (uri != null && "content".equals(uri.getScheme())) DocumentsContract.deleteDocument(activity.getContentResolver(), uri);
            } catch (Exception ignored) {}
        }
        uri = null; file = null; saving = false;
        return ok;
    }
}
