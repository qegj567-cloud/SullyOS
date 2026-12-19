package com.aetheros.simulator;

import android.app.Instrumentation;
import android.content.ContentProvider;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.ContextWrapper;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.util.Base64;

import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;

/** Uses a fake directory and a synthetic PNG in test cache. No gallery or storage permission. */
public class DesktopPetScreenshotsTest {
    private static final String DIRECTORY = "primary:Pictures/Screenshots";
    private static final String SHOT = DIRECTORY + "/Screenshot_20261218_1108";
    private static Uri tree(String path) {
        return DocumentsContract.buildTreeDocumentUri("com.android.externalstorage.documents", path);
    }

    @Test public void onlyLocalScreenshotFolders() {
        Intent picker = DesktopPetScreenshots.picker();
        assertEquals(Intent.ACTION_OPEN_DOCUMENT_TREE, picker.getAction());
        assertTrue(picker.getBooleanExtra(Intent.EXTRA_LOCAL_ONLY, false));
        assertEquals(0, picker.getFlags() & Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        assertNotEquals(0, picker.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION);
        assertNotEquals(0, picker.getFlags() & Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        assertTrue(DesktopPetScreenshots.validFolder(tree(DIRECTORY)));
        assertTrue(DesktopPetScreenshots.validFolder(tree("primary:DCIM/Screenshots")));
        assertTrue(DesktopPetScreenshots.validFolder(tree("primary:Pictures/截屏")));
        assertFalse(DesktopPetScreenshots.validFolder(null));
        for (String id : new String[]{"primary:", "primary:Pictures", "primary:DCIM/Camera",
                "primary:Pictures/../Screenshots", "primary:Download/Screenshots", DIRECTORY + "/Old"})
            assertFalse(id, DesktopPetScreenshots.validFolder(tree(id)));
        assertFalse(DesktopPetScreenshots.validFolder(
                DocumentsContract.buildTreeDocumentUri("other.provider", DIRECTORY)));
        assertFalse(DesktopPetScreenshots.validFolder(
                DocumentsContract.buildDocumentUriUsingTree(tree(DIRECTORY), SHOT + "00.png")));
    }

    @Test public void savedFoldersRequireAnOptInPerSpaceAndAValidReadGrant() {
        Context context = ins.getTargetContext();
        android.content.SharedPreferences prefs = context.getSharedPreferences(
                "desktop_pet_screenshot_folders", Context.MODE_PRIVATE);
        String first = java.util.UUID.randomUUID().toString(), second = java.util.UUID.randomUUID().toString();
        String folder = tree("b0b0-43f2:Pictures/Screenshots").toString();
        try {
            assertFalse(DesktopPetScreenshots.rememberFolder(context, first, tree("primary:Download")));
            assertNull(DesktopPetScreenshots.savedFolder(context, "invalid"));
            prefs.edit().putString(first, folder).putString(second, folder).apply();
            DesktopPetScreenshots.forgetFolder(context, first);
            assertFalse(prefs.contains(first));
            assertTrue(prefs.contains(second));
            assertNull(DesktopPetScreenshots.savedFolder(context, second));
            assertFalse(prefs.contains(second));
        } finally {
            prefs.edit().remove(first).remove(second).apply();
        }
    }

    @Test public void onePhotoUsesAnIsolatedPrivateTaskAndNoPersistentGrants() {
        Intent launch = DesktopPetPhotoActivity.launch(ins.getTargetContext(), "ticket");
        assertEquals(DesktopPetPhotoActivity.class.getName(), launch.getComponent().getClassName());
        assertNotEquals(0, launch.getFlags() & Intent.FLAG_ACTIVITY_NEW_TASK);
        assertNotEquals(0, launch.getFlags() & Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS);
        for (boolean modern : new boolean[]{true, false}) {
            Intent pick = DesktopPetPhotoActivity.picker(modern);
            assertEquals(modern && Build.VERSION.SDK_INT >= 33 ? android.provider.MediaStore.ACTION_PICK_IMAGES
                    : Intent.ACTION_OPEN_DOCUMENT, pick.getAction());
            assertEquals("image/*", pick.getType());
            assertFalse(pick.getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE, false));
            assertEquals(0, pick.getFlags() & (Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION));
        }
    }

    @Test public void singleImageNeedsNoDirectoryAndRejectsFilePathsAndExpiredSessions() throws Exception {
        assumeTrue(Build.VERSION.SDK_INT >= 29);
        File file = File.createTempFile("pet-picked", ".png", ins.getTargetContext().getCacheDir());
        try {
            Files files = new Files(file);
            ContentResolver resolver = ContentResolver.wrap(files);
            try (FileOutputStream out = new FileOutputStream(file)) {
                Bitmap bitmap = Bitmap.createBitmap(1600, 400, Bitmap.Config.ARGB_8888);
                bitmap.eraseColor(0xff503311);
                assertTrue(bitmap.compress(Bitmap.CompressFormat.PNG, 100, out));
                bitmap.recycle();
            }
            Uri single = DocumentsContract.buildDocumentUri("test.photos", "picked");
            assertNull(DesktopPetScreenshots.pickedImage(resolver, Uri.fromFile(file), () -> true));
            assertNull(DesktopPetScreenshots.pickedImage(resolver, single, () -> false));
            assertEquals(0, files.opens.get());
            String data = DesktopPetScreenshots.pickedImage(resolver, single, () -> true);
            assertNotNull(data);
            assertTrue(data.startsWith("data:image/jpeg;base64,"));
            assertEquals(1, files.opens.get());
            assertEquals("picked", files.opened);
            assertNull(files.watch);
            byte[] jpeg = Base64.decode(data.substring(data.indexOf(',') + 1), Base64.DEFAULT);
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(jpeg, 0, jpeg.length, bounds);
            assertEquals(1440, bounds.outWidth);
            assertEquals(360, bounds.outHeight);
        } finally {
            file.delete();
        }
    }

    static class Directory extends MatrixCursor {
        Directory(String[] projection) { super(projection); }
        void changed() { onChange(false); }
    }

    static class Files extends ContentProvider {
        final Map<String, Long> dates = new LinkedHashMap<>();
        final AtomicInteger opens = new AtomicInteger();
        final AtomicInteger directoryQueries = new AtomicInteger();
        final AtomicInteger stampQueries = new AtomicInteger();
        long directoryTime = 1;
        int notReady;
        final File file;
        volatile Directory watch;
        volatile String opened;
        volatile Runnable beforeListing;

        Files(File file) { this.file = file; }

        @Override public boolean onCreate() { return true; }
        @Override public String getType(Uri uri) { return "image/png"; }
        @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
        @Override public int update(Uri uri, ContentValues v, String s, String[] a) { throw new UnsupportedOperationException(); }
        @Override public int delete(Uri uri, String s, String[] a) { throw new UnsupportedOperationException(); }

        @Override public synchronized Cursor query(Uri uri, String[] projection, String s, String[] args, String order) {
            Directory rows = new Directory(projection);
            boolean all = "children".equals(uri.getLastPathSegment());
            if (all) {
                if (beforeListing != null) {
                    Runnable callback = beforeListing;
                    beforeListing = null;
                    callback.run();
                }
                directoryQueries.incrementAndGet();
                if (watch == null) watch = rows;
            } else if (DIRECTORY.equals(DocumentsContract.getDocumentId(uri))) {
                assertArrayEquals(new String[]{DocumentsContract.Document.COLUMN_LAST_MODIFIED}, projection);
                stampQueries.incrementAndGet();
                rows.addRow(new Object[]{directoryTime});
                return rows;
            } else if (notReady > 0) {
                notReady--;
                return rows;
            }
            for (Map.Entry<String, Long> entry : dates.entrySet()) {
                String id = entry.getKey();
                if (!all && !id.equals(DocumentsContract.getDocumentId(uri))) continue;
                if (projection.length == 1) rows.addRow(new Object[]{id});
                else rows.addRow(new Object[]{id, entry.getValue(), file.length(), "image/png"});
            }
            return rows;
        }

        @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
            opens.incrementAndGet();
            opened = DocumentsContract.getDocumentId(uri);
            return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
        }

        synchronized void add(String id, long modified) {
            publish(id, modified);
            if (watch != null) watch.changed();
        }

        synchronized void publish(String id, long modified) {
            dates.put(id, modified);
            directoryTime++;
        }
    }

    private final Instrumentation ins = InstrumentationRegistry.getInstrumentation();

    private String read(DesktopPetScreenshots source, String token) throws Exception {
        ArrayBlockingQueue<String> results = new ArrayBlockingQueue<>(1);
        ins.runOnMainSync(() -> source.read(token, url -> results.add(url == null ? "" : url)));
        String result = results.poll(5, TimeUnit.SECONDS);
        assertNotNull("missing read callback", result);
        return result;
    }

    private DesktopPetScreenshots source(Files files, ArrayBlockingQueue<String> events) {
        Context local = new ContextWrapper(ins.getTargetContext()) {
            @Override public ContentResolver getContentResolver() { return ContentResolver.wrap(files); }
        };
        return new DesktopPetScreenshots(local, tree(DIRECTORY),
                new DesktopPetScreenshots.Listener() {
                    public void ready() { events.add("ready"); }
                    public void unavailable() { events.add("unavailable"); }
                    public void detected(String token) { events.add(token); }
                });
    }

    @Test public void silentPublicationRequiresOnlyTheSelectedFolderStampWhileIdle() throws Exception {
        assumeTrue(Build.VERSION.SDK_INT >= 29);
        File file = File.createTempFile("pet-silent", ".png", ins.getTargetContext().getCacheDir());
        Files files = new Files(file);
        ArrayBlockingQueue<String> events = new ArrayBlockingQueue<>(10);
        DesktopPetScreenshots source = source(files, events);
        try {
            try (FileOutputStream out = new FileOutputStream(file)) { out.write(1); }
            ins.runOnMainSync(source::start);
            assertEquals("ready", events.poll(4, TimeUnit.SECONDS));
            assertNull(events.poll(3, TimeUnit.SECONDS));
            assertTrue(files.stampQueries.get() >= 2);
            assertEquals(1, files.directoryQueries.get());
            // The provider does not notify the cursor when a screenshot is published.
            files.publish(DIRECTORY + "/Screenshot_桌面_20261218-151505.png", System.currentTimeMillis());
            String key = events.poll(5, TimeUnit.SECONDS);
            assertNotNull(key);
            assertTrue(source.pending(key));
            ins.runOnMainSync(() -> source.setVisible(false));
            assertFalse(source.pending(key));
            int stamps = files.stampQueries.get();
            files.add(SHOT + "56.png", System.currentTimeMillis());
            assertNull(events.poll(3, TimeUnit.SECONDS));
            assertEquals(stamps, files.stampQueries.get());
            assertEquals(2, files.directoryQueries.get());
            ins.runOnMainSync(() -> source.setVisible(true));
            assertNull(events.poll(1, TimeUnit.SECONDS));
            files.publish(SHOT + "57.png", System.currentTimeMillis());
            assertNotNull(events.poll(5, TimeUnit.SECONDS));
            assertEquals(0, files.opens.get());
        } finally {
            ins.runOnMainSync(source::close);
            file.delete();
        }
    }

    @Test public void silentListingBacksOffBySizeAndCostButStaysInsideFreshnessWindow() {
        assertEquals(7500, DesktopPetScreenshots.reconcileDelay(5, 7));
        assertEquals(10000, DesktopPetScreenshots.reconcileDelay(1500, 8));
        assertEquals(12000, DesktopPetScreenshots.reconcileDelay(10000, 50));
        assertEquals(10800, DesktopPetScreenshots.reconcileDelay(40, 900));
        assertEquals(12000, DesktopPetScreenshots.reconcileDelay(10000, 3000));
    }

    @Test public void interruptedListingDoesNotConsumeFirstShotAfterReturning() throws Exception {
        assumeTrue(Build.VERSION.SDK_INT >= 29);
        File file = File.createTempFile("pet-turn", ".png", ins.getTargetContext().getCacheDir());
        Files files = new Files(file);
        ArrayBlockingQueue<String> events = new ArrayBlockingQueue<>(10);
        DesktopPetScreenshots source = source(files,events);
        try {
            try (FileOutputStream out = new FileOutputStream(file)) { out.write(1); }
            ins.runOnMainSync(source::start);
            assertEquals("ready", events.poll(4, TimeUnit.SECONDS));
            files.beforeListing = () -> {
                ins.runOnMainSync(() -> {
                    source.setVisible(false);
                    source.setVisible(true);
                });
                files.dates.put(SHOT + "61.png",System.currentTimeMillis());
            };
            files.watch.changed();
            String key = events.poll(5, TimeUnit.SECONDS);
            assertNotNull(key);
            assertTrue(source.pending(key));
            assertEquals(0, files.opens.get());
        } finally {
            ins.runOnMainSync(source::close);
            file.delete();
        }
    }

    @Test public void queuedPreviewCannotReadAcrossVisibilityTurns() throws Exception {
        assumeTrue(Build.VERSION.SDK_INT >= 29);
        File file = File.createTempFile("pet-queue", ".png", ins.getTargetContext().getCacheDir());
        Files files = new Files(file);
        ArrayBlockingQueue<String> events = new ArrayBlockingQueue<>(10);
        DesktopPetScreenshots source = source(files,events);
        CountDownLatch hold = new CountDownLatch(1);
        try {
            try (FileOutputStream out = new FileOutputStream(file)) { out.write(1); }
            ins.runOnMainSync(source::start);
            assertEquals("ready",events.poll(4, TimeUnit.SECONDS));
            files.add(SHOT + "63.png",System.currentTimeMillis());
            String key = events.poll(4,TimeUnit.SECONDS);
            assertNotNull(key);
            assertTrue(source.remainingMs(key) > 0);
            CountDownLatch listing = new CountDownLatch(1);
            files.beforeListing = () -> {
                listing.countDown();
                try { hold.await(4, TimeUnit.SECONDS); }
                catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            };
            files.watch.changed();
            assertTrue(listing.await(3, TimeUnit.SECONDS));
            ins.runOnMainSync(() -> {
                source.read(key, data -> events.add(data == null ? "cancelled" : "unexpected"));
                source.setVisible(false);
                source.setVisible(true);
            });
            hold.countDown();
            assertEquals("cancelled",events.poll(3,TimeUnit.SECONDS));
            assertEquals(0,files.opens.get());
            assertEquals(0,source.remainingMs(key));
        } finally {
            hold.countDown();
            ins.runOnMainSync(source::close);
            file.delete();
        }
    }

    @Test public void unchangedStampAndMissingNotificationStillOfferOneNewShotWithoutReadingIt() throws Exception {
        assumeTrue(Build.VERSION.SDK_INT >= 29);
        File file = File.createTempFile("pet-stale", ".png", ins.getTargetContext().getCacheDir());
        Files files = new Files(file);
        ArrayBlockingQueue<String> events = new ArrayBlockingQueue<>(10);
        DesktopPetScreenshots source = source(files, events);
        try {
            try (FileOutputStream out = new FileOutputStream(file)) { out.write(1); }
            files.publish(SHOT + "10.png", System.currentTimeMillis());
            ins.runOnMainSync(source::start);
            assertEquals("ready", events.poll(4, TimeUnit.SECONDS));
            synchronized (files) {
                // The file is published with neither a cursor callback nor a directory mtime change.
                files.dates.put(SHOT + "11.png", System.currentTimeMillis());
                files.dates.put(DIRECTORY + "/IMG_1112.jpg", System.currentTimeMillis());
            }
            assertNull(events.poll(3, TimeUnit.SECONDS));
            assertEquals(1, files.directoryQueries.get());
            String token = events.poll(9, TimeUnit.SECONDS);
            assertNotNull(token);
            assertTrue(source.pending(token));
            assertEquals(2, files.directoryQueries.get());
            files.watch.changed();
            assertNull(events.poll(2, TimeUnit.SECONDS));
            assertTrue(source.pending(token));
            assertEquals(0, files.opens.get());
        } finally {
            ins.runOnMainSync(source::close);
            file.delete();
        }
    }

    @Test public void earlyNotificationAndLateMetadataDoNotLoseOrRepeatTheInvitation() throws Exception {
        assumeTrue(Build.VERSION.SDK_INT >= 29);
        File file = File.createTempFile("pet-early", ".png", ins.getTargetContext().getCacheDir());
        Files files = new Files(file);
        ArrayBlockingQueue<String> events = new ArrayBlockingQueue<>(10);
        DesktopPetScreenshots source = source(files, events);
        try {
            try (FileOutputStream out = new FileOutputStream(file)) { out.write(1); }
            ins.runOnMainSync(source::start);
            assertEquals("ready", events.poll(4, TimeUnit.SECONDS));
            files.watch.changed();
            assertNull(events.poll(700, TimeUnit.MILLISECONDS));
            synchronized (files) {
                files.notReady = 2; // the ID appears before metadata is available
                files.dates.put(SHOT + "58.png", System.currentTimeMillis());
            }
            String key = events.poll(4, TimeUnit.SECONDS);
            assertNotNull(key);
            assertTrue(source.pending(key));
            files.watch.changed();
            ins.runOnMainSync(() -> source.dismiss(key));
            assertNull(events.poll(2, TimeUnit.SECONDS));
            assertEquals(0, files.opens.get());
        } finally {
            ins.runOnMainSync(source::close);
            file.delete();
        }
    }

    @Test public void detectionNeverOpensPixelsAndConsentIsForOneUnchangedImage() throws Exception {
        assumeTrue(Build.VERSION.SDK_INT >= 29);
        Context app = ins.getTargetContext();
        File file = File.createTempFile("pet-fixture", ".png", app.getCacheDir());
        Files files = new Files(file);
        ArrayBlockingQueue<String> events = new ArrayBlockingQueue<>(10);
        DesktopPetScreenshots source = source(files, events);
        try {
            try (FileOutputStream out = new FileOutputStream(file)) {
                Bitmap bitmap = Bitmap.createBitmap(900, 1800, Bitmap.Config.ARGB_8888);
                bitmap.eraseColor(0xff239933);
                assertTrue(bitmap.compress(Bitmap.CompressFormat.PNG, 100, out));
                bitmap.recycle();
            }
            files.add(SHOT + "00.png", System.currentTimeMillis());
            ins.runOnMainSync(source::start);
            assertEquals("ready", events.poll(4, TimeUnit.SECONDS));
            files.add(DIRECTORY + "/IMG_0001.png", System.currentTimeMillis());
            files.add(SHOT + "01.png", System.currentTimeMillis() - 60000);
            files.add(DIRECTORY + "/sub/Screenshot_01.png", System.currentTimeMillis());
            assertNull(events.poll(1, TimeUnit.SECONDS));
            files.add(SHOT + "28.png", System.currentTimeMillis());
            String first = events.poll(4, TimeUnit.SECONDS);
            assertNotNull(first);
            files.add(SHOT + "53.png", System.currentTimeMillis());
            String second = events.poll(4, TimeUnit.SECONDS);
            assertNotNull(second);
            assertNotEquals(first, second);
            assertEquals("", read(source, first));
            assertEquals(0, files.opens.get());
            String data = read(source, second);
            assertTrue(data.startsWith("data:image/jpeg;base64,"));
            assertEquals(SHOT + "53.png", files.opened);
            byte[] jpeg = Base64.decode(data.substring(data.indexOf(',') + 1), Base64.DEFAULT);
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(jpeg, 0, jpeg.length, bounds);
            assertEquals(720, bounds.outWidth);
            assertEquals(1440, bounds.outHeight);
            assertEquals("", read(source, second));
            files.add(SHOT + "54.png", System.currentTimeMillis());
            String declined = events.poll(4, TimeUnit.SECONDS);
            assertNotNull(declined);
            ins.runOnMainSync(() -> source.dismiss(declined));
            assertEquals("", read(source, declined));
            files.add(SHOT + "55.png", System.currentTimeMillis());
            String replaced = events.poll(4, TimeUnit.SECONDS);
            assertNotNull(replaced);
            files.add(SHOT + "55.png", System.currentTimeMillis() + 1000);
            assertEquals("", read(source, replaced));
            assertEquals(1, files.opens.get());
        } finally {
            ins.runOnMainSync(source::close);
            file.delete();
        }
    }
}
