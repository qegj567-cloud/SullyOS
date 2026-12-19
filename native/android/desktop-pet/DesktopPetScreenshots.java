package com.aetheros.simulator;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.ContentObserver;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.os.Process;
import android.os.SystemClock;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.util.Base64;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.LinkedHashSet;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.regex.Pattern;

/** One user-selected local screenshot directory, scoped to a single pet session. */
final class DesktopPetScreenshots {
    interface Listener {
        void ready();
        void detected(String token);
        void unavailable();
    }

    private static final String PROVIDER = "com.android.externalstorage.documents";
    private static final String LABEL = "(?:screen[ _-]?(?:shot|capture)s?|截屏|截图|屏幕截图|屏幕截屏|截圖|螢幕截圖|螢幕擷取畫面)";
    private static final Pattern FOLDER = Pattern.compile(
            "(?:primary|[0-9a-f]{4}-[0-9a-f]{4}):(?:(?:Pictures|DCIM)/)?" + LABEL,
            Pattern.CASE_INSENSITIVE);
    private static final Pattern FILE = Pattern.compile(
            LABEL + "(?=[ _().0-9-])[^/\\\\\\p{Cntrl}0-9]*[0-9][^/\\\\\\p{Cntrl}]*\\.(?:png|jpe?g|webp|heic|heif)",
            Pattern.CASE_INSENSITIVE);
    private static final String[] STAMP = {Document.COLUMN_LAST_MODIFIED};
    private static final long STAMP_INTERVAL_MS = 2500;
    // Some providers neither notify the cursor nor update the directory stamp.
    // Allow time for publication and two metadata samples inside the 15 s freshness limit.
    private static final long RECONCILE_MS = 3 * STAMP_INTERVAL_MS;
    private static final String[] IDS = {Document.COLUMN_DOCUMENT_ID};
    private static final String[] META = {Document.COLUMN_DOCUMENT_ID, Document.COLUMN_LAST_MODIFIED,
            Document.COLUMN_SIZE, Document.COLUMN_MIME_TYPE};
    private static final long MAX_BYTES = 32L * 1024 * 1024;
    private static final int MAX_EDGE = 1440;
    private static final long EXPIRE_MS = 30_000;

    static Intent picker() {
        return new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
                .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                .putExtra(DocumentsContract.EXTRA_INITIAL_URI,
                        DocumentsContract.buildDocumentUri(PROVIDER, "primary:Pictures/Screenshots"));
    }

    static boolean validFolder(Uri uri) {
        if (uri == null || !"content".equals(uri.getScheme()) || !PROVIDER.equals(uri.getAuthority())
                || !DocumentsContract.isTreeUri(uri) || uri.getPathSegments().size() != 2
                || uri.getQuery() != null || uri.getFragment() != null) return false;
        return FOLDER.matcher(DocumentsContract.getTreeDocumentId(uri)).matches();
    }

    // Only an opaque, device-local opt-in handle crosses the WebView bridge.
    // The directory stays native. A different space must choose its own folder.
    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("desktop_pet_screenshot_folders", Context.MODE_PRIVATE);
    }

    private static boolean validScope(String scope) {
        return scope != null && scope.matches("[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}");
    }

    static Uri savedFolder(Context context, String scope) {
        if (!validScope(scope)) return null;
        SharedPreferences prefs = preferences(context);
        String value = prefs.getString(scope, null);
        if (value == null) return null;
        Uri folder = Uri.parse(value);
        if (validFolder(folder)) {
            for (UriPermission grant : context.getContentResolver().getPersistedUriPermissions()) {
                if (grant.isReadPermission() && folder.equals(grant.getUri())) return folder;
            }
        }
        prefs.edit().remove(scope).apply();
        return null;
    }

    // Android grants access per app. Multiple local spaces may use the same tree.
    private static void releaseUnused(Context context, String previous) {
        if (previous == null || preferences(context).getAll().containsValue(previous)) return;
        Uri folder = Uri.parse(previous);
        if (!validFolder(folder)) return;
        try {
            context.getContentResolver().releasePersistableUriPermission(folder, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (RuntimeException revoked) { /* Already revoked or provider gone. */ }
    }

    static void forgetFolder(Context context, String scope) {
        if (!validScope(scope)) return;
        SharedPreferences prefs = preferences(context);
        String previous = prefs.getString(scope, null);
        prefs.edit().remove(scope).apply();
        releaseUnused(context, previous);
    }

    // Called only after a successful initial listing. If an OEM picker grants
    // just session access the current observer still works until recall.
    static boolean rememberFolder(Context context, String scope, Uri folder) {
        if (!validScope(scope) || !validFolder(folder)) return false;
        try {
            context.getContentResolver().takePersistableUriPermission(folder, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (RuntimeException temporaryOnly) {
            forgetFolder(context, scope);
            return false;
        }
        SharedPreferences prefs = preferences(context);
        String previous = prefs.getString(scope, null);
        prefs.edit().putString(scope, folder.toString()).apply();
        releaseUnused(context, previous);
        return true;
    }

    private final ContentResolver resolver;
    private final Uri folder;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean closed;
    private Handler worker;
    // Only the main thread issues and consumes a one-use offer.
    private String token;
    private Shot pending;
    private long expires;
    private final Runnable expire = () -> dismiss(token);

    // All directory and bitmap work, including cursor teardown, is serialized off the UI thread.
    private Uri directory, children;
    private String prefix;
    private long since, stamp;
    private Cursor watch;
    private final Set<String> seen = new HashSet<>();
    private int batch;
    private boolean scheduled, checkAgain;
    private volatile boolean visible = true;
    private volatile int visibility;
    private long reconcileAt, nextScan;
    private boolean interruptedScan;
    private final Runnable scanTask = this::scan;
    private final Runnable checkTask = this::checkStamp;

    DesktopPetScreenshots(Context context, Uri folder, Listener listener) {
        this.resolver = context.getContentResolver();
        this.folder = folder;
        this.listener = listener;
    }

    void start() {
        if (closed || worker != null) return;
        if (!validFolder(folder)) { fail(); return; }
        HandlerThread thread = new HandlerThread("PetScreenshots", Process.THREAD_PRIORITY_BACKGROUND);
        thread.start();
        worker = new Handler(thread.getLooper());
        worker.post(() -> {
            if (closed) return;
            String id = DocumentsContract.getTreeDocumentId(folder);
            prefix = id + "/";
            directory = document(id);
            children = DocumentsContract.buildChildDocumentsUriUsingTree(folder, id);
            since = System.currentTimeMillis() - 1000;
            try {
                stamp = folderStamp();
                // The local provider watches a directory only while a child cursor stays open.
                long started = SystemClock.uptimeMillis();
                watch = query(children, IDS);
                watch.registerContentObserver(new ContentObserver(worker) {
                    @Override public void onChange(boolean self) { changed(); }
                });
                while (!closed && watch.moveToNext()) {
                    String entry = watch.getString(0);
                    if (newScreenshot(entry)) seen.add(entry);
                }
                if (closed) return;
                deferReconciliation(started, watch.getCount());
                if (visible && !closed) worker.postDelayed(checkTask, STAMP_INTERVAL_MS);
                main.post(() -> { if (!closed) listener.ready(); });
            } catch (RuntimeException unavailable) { fail(); }
        });
    }

    // The system screenshot writer can publish a file without notifying the
    // open child cursor. Check just the selected directory's own timestamp.
    // Only reconcile IDs periodically if both signals stay silent. Never open an image here.
    private long folderStamp() {
        try (Cursor row = query(directory, STAMP)) {
            return row.moveToFirst() ? row.getLong(0) : 0;
        } catch (SecurityException revoked) { throw revoked; }
        catch (RuntimeException missing) { return 0; }
    }

    // Leave a quiet period after a large or slow listing. Cap it below
    // the 15 s freshness limit so a silent publication still has a chance.
    static long reconcileDelay(int count, long elapsed) {
        long bySize = count >= 5000 ? 12_000 : count >= 1000 ? 10_000 : RECONCILE_MS;
        return Math.min(12_000, Math.max(bySize, elapsed * 12));
    }

    private void deferReconciliation(long started, int count) {
        long now = SystemClock.uptimeMillis();
        reconcileAt = now + reconcileDelay(count, now - started);
    }

    private boolean active(int turn) {
        return !closed && visible && turn == visibility;
    }

    private void checkStamp() {
        int turn = visibility;
        if (!active(turn)) return;
        try {
            long current = folderStamp();
            if (!active(turn)) return;
            if (interruptedScan || (current != 0 && current != stamp)) changed();
            else if (!scheduled && SystemClock.uptimeMillis() >= reconcileAt) {
                // No change signal: no debounce or automatic trailing rescan.
                scan(current, turn);
            }
        } catch (SecurityException revoked) { fail(); return; }
        if (!active(turn)) return;
        long untilCheck = reconcileAt - SystemClock.uptimeMillis();
        worker.postDelayed(checkTask, scheduled || untilCheck <= 0 ? STAMP_INTERVAL_MS :
                Math.min(STAMP_INTERVAL_MS, untilCheck));
    }

    // Called on the main thread as the external overlay appears or hides.
    void setVisible(boolean showing) {
        if (closed || visible == showing) return;
        visible = showing;
        visibility++;
        if (!showing) dismiss(token);
        long now = System.currentTimeMillis();
        if (worker != null) worker.post(() -> {
            worker.removeCallbacks(checkTask);
            worker.removeCallbacks(scanTask);
            batch++;
            scheduled = checkAgain = false;
            if (!closed && showing && visible) {
                since = now - 1000; // Some providers round modification dates to seconds.
                checkStamp();
            }
        });
    }

    private void changed() {
        if (closed || !visible) return;
        checkAgain = true;
        if (scheduled) return;
        scheduled = true;
        worker.postAtTime(scanTask, Math.max(nextScan, SystemClock.uptimeMillis() + 320));
    }

    private Cursor query(Uri uri, String[] projection) {
        Cursor cursor = resolver.query(uri, projection, null, null, null);
        if (cursor == null) throw new IllegalStateException();
        return cursor;
    }

    private boolean newScreenshot(String id) {
        return id != null && id.startsWith(prefix) && !seen.contains(id)
                && FILE.matcher(id.substring(prefix.length())).matches();
    }

    private static final class Shot {
        final String id;
        final long modified, size;

        Shot(String id, long modified, long size) {
            this.id = id;
            this.modified = modified;
            this.size = size;
        }

        boolean matches(Shot other) {
            return other != null && id.equals(other.id) && modified == other.modified && size == other.size;
        }
    }

    private void scan() {
        int turn = visibility;
        if (!active(turn)) return;
        try { scan(folderStamp(), turn); }
        catch (SecurityException revoked) { fail(); }
    }

    private void scan(long current, int turn) {
        scheduled = false;
        // A listing can return after the overlay hid and came back. Never
        // consume the new session's first shot in the old visibility turn.
        interruptedScan = true;
        if (!active(turn)) return;
        // Android's local provider reports only that *something* changed. Asking for
        // timestamps and sizes here would stat every old file again. Query IDs only,
        // then inspect just the additions. Ignore bulk imports.
        long started = SystemClock.uptimeMillis();
        Set<String> additions = new LinkedHashSet<>();
        int count;
        try (Cursor rows = query(children, IDS)) {
            count = rows.getCount();
            while (active(turn) && rows.moveToNext()) {
                String id = rows.getString(0);
                if (newScreenshot(id)) additions.add(id);
            }
        } catch (RuntimeException unavailable) { fail(); return; }
        long ended = SystemClock.uptimeMillis();
        nextScan = ended + Math.max(600, Math.min(3000, ended - started));
        if (!active(turn)) return;
        seen.addAll(additions);
        if (!active(turn)) {
            seen.removeAll(additions);
            return;
        }
        interruptedScan = false;
        if (current != 0) stamp = current;
        deferReconciliation(started, count);
        // A create notification may refer to a temporary file before rename.
        // Allow one trailing scan, even if the final rename has no callback.
        if (additions.isEmpty() && checkAgain) {
            scheduled = true;
            worker.postAtTime(scanTask, Math.max(nextScan, ended + 1000));
        }
        checkAgain = false;
        if (additions.isEmpty()) return;
        batch++;
        if (additions.size() <= 8) checkNew(additions, turn, batch, null, 0);
    }

    private void checkNew(Set<String> additions, int turn, int group, Shot previous, int attempt) {
        if (closed || !visible || turn != visibility || group != batch) return;
        Shot newest = null;
        boolean incomplete = false;
        long now = System.currentTimeMillis();
        for (String id : additions) {
            if (closed) return;
            try {
                Shot item = metadata(id);
                if (item == null || item.modified <= 0 || item.size <= 0) {
                    incomplete = true;
                    continue;
                }
                if (item.size > MAX_BYTES || item.modified < since || item.modified < now - 15_000
                        || item.modified > now + 2000) continue;
                if (newest == null || item.modified >= newest.modified) newest = item;
            } catch (SecurityException revoked) { fail(); return; }
            catch (RuntimeException gone) { incomplete = true; }
        }
        // Once an ID enters seen, another directory notification won't list
        // it as new again. Retry that small batch until its metadata settles.
        Shot current = newest;
        if (current != null && current.matches(previous)) {
            main.post(() -> { if (visible && turn == visibility) offer(current); });
        } else if (attempt < 8 && (current != null || incomplete)) {
            worker.postDelayed(() -> checkNew(additions, turn, group, current, attempt + 1), 360);
        }
    }

    private Uri document(String id) {
        return DocumentsContract.buildDocumentUriUsingTree(folder, id);
    }

    private Shot metadata(String id) {
        try (Cursor row = query(document(id), META)) {
            if (!row.moveToFirst() || !id.equals(row.getString(0))) return null;
            String mime = row.getString(3);
            if (mime == null || !mime.startsWith("image/")) return null;
            return new Shot(id, row.getLong(1), row.getLong(2));
        }
    }

    private void offer(Shot shot) {
        if (closed) return;
        dismiss(token);
        pending = shot;
        expires = SystemClock.elapsedRealtime() + EXPIRE_MS;
        String key = token = UUID.randomUUID().toString();
        main.postDelayed(expire, EXPIRE_MS);
        listener.detected(key);
    }

    int remainingMs(String key) {
        if (closed || !visible || key == null || !key.equals(token)) return 0;
        return (int) Math.max(0, expires - SystemClock.elapsedRealtime());
    }

    boolean pending(String key) {
        return remainingMs(key) > 0;
    }

    void dismiss(String key) {
        if (key == null || !key.equals(token)) return;
        main.removeCallbacks(expire);
        pending = null;
        token = null;
    }

    // Called only after the user's positive choice. Never resolve an old token to a newer file.
    void read(String key, Consumer<String> callback) {
        int turn = visibility;
        if (!pending(key)) {
            main.post(() -> callback.accept(null));
            return;
        }
        Shot selected = pending;
        dismiss(key);
        worker.post(() -> {
            String image = null;
            try {
                if (active(turn) && selected.matches(metadata(selected.id))) image = encode(selected, turn);
            } catch (IOException | RuntimeException | OutOfMemoryError unavailable) {
                // Deleted, changed, too large or no longer granted. Never retry with another item.
            }
            String result = image;
            main.post(() -> callback.accept(active(turn) ? result : null));
        });
    }

    private String encode(Shot shot, int turn) throws IOException {
        String data = encode(resolver, document(shot.id), shot.size, () -> active(turn));
        return data != null && active(turn) && shot.matches(metadata(shot.id)) ? data : null;
    }

    static String pickedImage(ContentResolver resolver, Uri uri, BooleanSupplier active) {
        if (uri == null || !"content".equals(uri.getScheme()) || uri.getAuthority() == null || !active.getAsBoolean()) return null;
        try {
            String type = resolver.getType(uri);
            if (type == null || !type.startsWith("image/")) return null;
            return encode(resolver, uri, -1, active);
        } catch (IOException | RuntimeException | OutOfMemoryError unavailable) {
            return null;
        }
    }

    // Both paths preview exactly the compressed pixels that can be sent. The
    // incoming file, its location and its camera metadata never cross the bridge.
    private static String encode(ContentResolver resolver, Uri uri, long expectedSize,
                                 BooleanSupplier active) throws IOException {
        if (!active.getAsBoolean()) return null;
        Bitmap bitmap = null;
        try (ParcelFileDescriptor fd = resolver.openFileDescriptor(uri, "r")) {
            if (fd == null || !active.getAsBoolean()) return null;
            long size = fd.getStatSize();
            if (size <= 0 || size > MAX_BYTES || (expectedSize >= 0 && size != expectedSize)) return null;
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            BitmapFactory.decodeFileDescriptor(fd.getFileDescriptor(), null, opts);
            int edge = Math.max(opts.outWidth, opts.outHeight);
            if (!active.getAsBoolean() || opts.outWidth <= 0 || opts.outHeight <= 0 || edge > 65536
                    || (long) opts.outWidth * opts.outHeight > 128_000_000) return null;
            opts.inJustDecodeBounds = false;
            opts.inSampleSize = 1;
            while (edge / opts.inSampleSize > MAX_EDGE * 2) opts.inSampleSize *= 2;
            bitmap = BitmapFactory.decodeFileDescriptor(fd.getFileDescriptor(), null, opts);
            if (!active.getAsBoolean() || bitmap == null) return null;
            edge = Math.max(bitmap.getWidth(), bitmap.getHeight());
            if (edge > MAX_EDGE) {
                Bitmap scaled = Bitmap.createScaledBitmap(bitmap,
                        Math.max(1, bitmap.getWidth() * MAX_EDGE / edge),
                        Math.max(1, bitmap.getHeight() * MAX_EDGE / edge), true);
                bitmap.recycle();
                bitmap = scaled;
            }
            if (expectedSize < 0 && "image/jpeg".equals(opts.outMimeType)) {
                int orientation = new ExifInterface(fd.getFileDescriptor())
                        .getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
                Matrix correction = new Matrix();
                switch (orientation) {
                    case ExifInterface.ORIENTATION_ROTATE_90: correction.setRotate(90); break;
                    case ExifInterface.ORIENTATION_ROTATE_180: correction.setRotate(180); break;
                    case ExifInterface.ORIENTATION_ROTATE_270: correction.setRotate(-90); break;
                    case ExifInterface.ORIENTATION_FLIP_HORIZONTAL: correction.setScale(-1, 1); break;
                    case ExifInterface.ORIENTATION_FLIP_VERTICAL: correction.setScale(1, -1); break;
                    case ExifInterface.ORIENTATION_TRANSPOSE: correction.setScale(-1, 1); correction.postRotate(-90); break;
                    case ExifInterface.ORIENTATION_TRANSVERSE: correction.setScale(-1, 1); correction.postRotate(90); break;
                }
                if (!correction.isIdentity()) {
                    Bitmap fixed = Bitmap.createBitmap(bitmap, 0, 0, bitmap.getWidth(), bitmap.getHeight(), correction, true);
                    bitmap.recycle();
                    bitmap = fixed;
                }
            }
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 86, bytes)
                    || !active.getAsBoolean()) return null;
            return "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
        } finally {
            if (bitmap != null) bitmap.recycle();
        }
    }

    private void fail() {
        main.post(() -> {
            if (closed) return;
            close();
            listener.unavailable();
        });
    }

    void close() {
        if (closed) return;
        closed = true;
        dismiss(token);
        if (worker != null) worker.post(() -> {
            try { if (watch != null) watch.close(); }
            catch (RuntimeException gone) { /* Provider unavailable. */ }
            finally {
                watch = null;
                seen.clear();
                worker.getLooper().quit();
            }
        });
    }
}
