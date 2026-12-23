package com.aetheros.simulator;

import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.app.AppOpsManager;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Insets;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.hardware.display.DisplayManager;
import android.hardware.input.InputManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.text.TextUtils;
import android.view.Display;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.WindowMetrics;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.ImageView;
import android.widget.TextView;
import android.net.Uri;
import android.graphics.BitmapFactory;
import android.util.Base64;
import com.getcapacitor.JSObject;
import java.lang.ref.WeakReference;
import java.util.UUID;
import org.json.JSONObject;
import org.json.JSONArray;

import androidx.core.graphics.PathParser;

import java.util.Collections;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.DoubleSupplier;

/** One process-local pet. Only the plugin can supply frames, never an Intent or a file. */
public final class DesktopPetService extends Service {
    private static final String CHANNEL = "desktop_pet";
    private static final int NOTICE = 0x504554;
    private static final String STOP = "desktop_pet.stop";
    private static final String SUMMON = "desktop_pet.summon";
    private static final String[] STANDING_ACTS = {"wave", "think", "stretch", "jump"};
    private static final String[] BOTTOM_ACTS = {"peek", "doze", "hideTap"};

    // Only the two preceding releases matter for a sliding three-tap window.
    static final class TapSeries {
        private long first = -1, second = -1;
        void clear() { first = second = -1; }
        boolean tap(long now) {
            if (first >= 0 && now - first <= 1200) {
                clear();
                return true;
            }
            first = second;
            second = now;
            return false;
        }
    }

    static final class Frame {
        final Bitmap bitmap;
        final Rect ink;
        final int side;
        final Rect bounds;

        Frame(Bitmap bitmap, Rect ink) {
            this(bitmap,ink,bitmap.getWidth(),new Rect(0,0,bitmap.getWidth(),bitmap.getHeight()));
        }

        private Frame(Bitmap bitmap, Rect ink, int side, Rect bounds) {
            this.bitmap = bitmap;
            this.ink = ink;
            this.side = side;
            this.bounds = bounds;
        }

        // Retain just the painted region and a transparent filtering border.
        // Ink and the view's grip stay in the original artboard coordinates.
        static Frame trim(Bitmap source, Rect ink) {
            int side = source.getWidth();
            Rect box = new Rect(ink);
            box.inset(-1,-1);
            box.intersect(0,0,side,side);
            Bitmap cropped = Bitmap.createBitmap(source,box.left,box.top,box.width(),box.height());
            if (cropped != source) source.recycle();
            return new Frame(cropped,ink,side,box);
        }
    }

    // Resolve the complete sequence once. No string building, allocation or
    // window resizing when the next frame comes into view.
    static final class Cycle {
        static String[] keys(String name) {
            return new String[]{name, name + "1", name + "2", name + "3",
                    name + "Alt", name + "5", name + "6", name + "7"};
        }

        static String[] denseKeys(String name) {
            int stride = "lift".equals(name) || "pat".equals(name) ? 3 : 2;
            String[] base = keys(name), dense = new String[base.length * stride];
            for (int i=0;i<dense.length;i++)
                dense[i] = i%stride == 0 ? base[i/stride] : name + "_" + i;
            return dense;
        }

        private static Frame[] resolve(Map<String, Frame> frames,String[] names) {
            Frame[] result = new Frame[names.length];
            for (int i=0;i<names.length;i++) {
                result[i]=frames.get(names[i]);
                if (result[i]==null) return null;
            }
            return result;
        }

        final Frame[] poses;
        final int period;
        final Rect ink;

        Cycle(Map<String, Frame> frames, String name, int ms, int legacyMs, String fallback) {
            String[] keys = keys(name);
            Frame[] sequence = resolve(frames,denseKeys(name));
            if (sequence==null) sequence=resolve(frames,keys);
            if (sequence==null) {
                Frame backup = frames.getOrDefault(fallback, frames.get("idle"));
                sequence = new Frame[]{frames.getOrDefault(keys[0], backup),
                        frames.getOrDefault(keys[4], backup)};
                ms = legacyMs;
            }
            poses = sequence;
            period = ms;
            ink = new Rect();
            for (Frame entry : poses) ink.union(entry.ink);
        }

        Frame at(long elapsed) {
            return poses[(int) ((elapsed % period) * poses.length / period)];
        }
    }

    private static final class Pet {
        final String id;
        Map<String, Frame> frames;
        Cycle lift, wave, walk, pat;
        String look;
        Map<String, String[]> lines;
        String roamMode, lastAct;
        int dp, scale;
        float ratio;
        boolean returning, canShare, picking;
        String menu;
        Care care;
        WeakReference<DesktopPetPlugin> bridge = new WeakReference<>(null);
        DesktopPetScreenshots shots;
        java.util.function.Consumer<Boolean> awaitingFolder;
        String ticket, command, authorized, image;
        int item, price;
        boolean claimed, manualShot;
        long issued, consent;

        boolean emit(String kind, String token) {
            DesktopPetPlugin plugin = bridge.get();
            return plugin != null && plugin.command(id, kind, token);
        }

        void forgetImage() { forgetImage("cancel"); }

        void forgetImage(String reason) {
            String token = authorized;
            authorized = null;
            image = null;
            manualShot = false;
            if (running != null && running.current == this) {
                running.main.removeCallbacks(running.expireReading);
                if (running.view != null) running.view.clearPhotoSession();
            }
            if (token != null) emit(reason, token);
        }

        void closeShots() {
            forgetImage();
            if (shots != null) shots.close();
            shots = null;
            folderReady(false);
        }

        void folderReady(boolean ok) {
            java.util.function.Consumer<Boolean> callback = awaitingFolder;
            awaitingFolder = null;
            if (callback != null) callback.accept(ok);
        }

        Pet(String id, Map<String, Frame> frames, int sizeDp, int scalePx, String mode,
            Map<String, String[]> lines) {
            this.id = id;
            setFrames(frames);
            configure(sizeDp, scalePx, mode, lines);
        }

        void setFrames(Map<String, Frame> frames) {
            this.frames = frames;
            lift = new Cycle(frames, "lift", 1050, 900, "lift");
            wave = new Cycle(frames, "wave", 450, 620, "wave");
            walk = new Cycle(frames, "walk", 616, 460, "idle");
            pat = new Cycle(frames, "pat", 900, 660, "happy");
        }

        void configure(int sizeDp, int scalePx, String mode, Map<String, String[]> lines) {
            this.lines = lines;
            roamMode = mode;
            dp = Math.max(40, Math.min(360, sizeDp));
            scale = scalePx;
            ratio = scalePx == 0 ? 1 : dp / (float) scalePx;
        }
    }

    // All changes run on the main thread. Only activePetId may be read on a plugin thread.
    private static volatile Pet requested;
    private static DesktopPetService running;
    private static boolean inApp = true;

    static String activePetId() {
        Pet pet = requested;
        return pet == null ? null : pet.id;
    }

    static int scalePx() { return requested == null ? 0 : requested.scale; }

    static String consumeMenu(String id) {
        Pet pet = requested;
        if (pet == null || !pet.id.equals(id)) return null;
        String menu = pet.menu;
        pet.menu = null;
        return menu;
    }

    // This projection never contains profile, journal or chat data.
    static final class Care {
        final String health, skills, task, bag, title;
        final int price, coins, mood, satiety, energy;
        final boolean fresh;
        final long ends, choiceAt, energyNextAt, energyIntervalMs;
        final boolean voyage, studying;
        final String[] food, work, study, choices;
        final int[] costs = new int[8];
        private static String[] labels(JSONObject data, String name) {
            JSONArray array = data.optJSONArray(name);
            String[] list = new String[array == null ? 0 : Math.min(8, array.length())];
            for (int i = 0; i < list.length; i++) list[i] = array.optString(i);
            return list;
        }
        private static long positiveMillis(Object raw) {
            if (!(raw instanceof Number)) return 0;
            double value = ((Number)raw).doubleValue();
            return value > 0 && value <= 9_007_199_254_740_991L && value == (long)value ? (long)value : 0;
        }
        Care(JSONObject data) {
            health = data.optString("health");
            skills = data.optString("skills");
            task = data.optString("task");
            bag = data.optString("bag");
            price = data.optInt("price");
            coins = data.optInt("coins");
            mood = data.optInt("mood", -1);
            satiety = data.optInt("satiety", -1);
            energy = data.optInt("energy", -1);
            energyNextAt = positiveMillis(data.opt("energyNextAt"));
            energyIntervalMs = positiveMillis(data.opt("energyIntervalMs"));
            fresh = data.optBoolean("fresh");
            title = data.optString("title");
            ends = data.optLong("ends");
            choiceAt = data.optLong("choiceAt");
            voyage = data.optBoolean("voyage");
            studying = data.optBoolean("studying");
            food = labels(data,"food");
            JSONArray prices=data.optJSONArray("costs");
            for (int i=0;i<food.length;i++) costs[i]=prices == null ? -1 : prices.optInt(i,-1);
            work = labels(data,"work");
            study = labels(data,"study");
            choices = labels(data,"choices");
        }

        // The WebView may be asleep. Project on demand for menus and idle turns.
        // The next committed snapshot remains the sole source of truth.
        int energyAt(long now) {
            if (energy < 0 || energy >= 100 || energyNextAt == 0 || energyIntervalMs == 0 || now < energyNextAt)
                return energy;
            long ticks = 1 + (now - energyNextAt) / energyIntervalMs;
            return energy + (int)Math.min(100 - energy, ticks);
        }
    }

    // Keep thresholds in sync with interaction.ts. Quiet time measures this
    // floating window only. We never observe touches in another application.
    static String tiredAct(Care care, long now, boolean quiet, boolean bottom, String last, DoubleSupplier random) {
        int energy = care == null ? -1 : care.energyAt(now);
        if (!"doze".equals(last) && (quiet || (energy >= 0 && energy <= 36 && random.getAsDouble() < .3)))
            return "doze";
        if (!bottom && !"sigh".equals(last) && care != null
                && ((care.mood >= 0 && care.mood <= 34) || (care.satiety >= 0 && care.satiety <= 34))
                && random.getAsDouble() < .2) return "sigh";
        return null;
    }

    static void care(String id, DesktopPetPlugin bridge, boolean canShare, JSONObject data) {
        Pet p = requested;
        if (p == null || !p.id.equals(id)) return;
        p.bridge = new WeakReference<>(bridge);
        p.canShare = canShare;
        if (!canShare) p.closeShots();
        if (data != null) setCare(p, data);
        else if (p.care != null) {
            p.care = null;
            if (visible(p)) running.view.voyageChanged();
        }
    }

    private static void setCare(Pet p, JSONObject data) {
        Care old = p.care;
        p.care = new Care(data);
        if (running == null || running.current != p || running.view == null) return;
        if (old == null || old.voyage != p.care.voyage || old.studying != p.care.studying || old.ends != p.care.ends)
            running.view.voyageChanged();
        if (running.view != null) running.view.scheduleReturn();
    }

    private static boolean visible(Pet p) {
        return p != null && p == requested && running != null && p == running.current &&
                running.view != null && running.mayShow() && Settings.canDrawOverlays(running);
    }

    private static final int CARE_TIMEOUT_MS = 8000;

    static JSObject claim(String id, String ticket) {
        JSObject result = new JSObject();
        Pet p = requested;
        if (!visible(p) || !p.id.equals(id) || ticket == null || !ticket.equals(p.ticket) || p.claimed) return result;
        long remaining = CARE_TIMEOUT_MS - (SystemClock.elapsedRealtime() - p.issued);
        if (remaining > 0) {
            p.claimed = true;
            // The WebView can be suspended again between this reply and the IDB write.
            result.put("expiresAt",System.currentTimeMillis()+remaining);
            result.put("kind",p.command);
            result.put("index",p.item);
            result.put("price",p.price);
        }
        return result;
    }

    static void finishCare(String id,String ticket,JSONObject data,String error) {
        Pet p = requested;
        if (p == null || !p.id.equals(id) || ticket == null || !ticket.equals(p.ticket) || !p.claimed) return;
        p.ticket = null;
        if (data != null) setCare(p, data);
        if (visible(p)) running.view.careDone(p.issued,error,null);
    }

    static void status(JSObject result) {
        Pet p = requested;
        if (p == null) return;
        result.put("screenshots",p.shots != null);
        result.put("canShare",p.canShare);
    }

    static boolean folder(String id, boolean picking) {
        Pet p = requested;
        if (p == null || !p.id.equals(id) || !p.canShare) return false;
        p.picking = picking;
        if (!picking) p.closeShots();
        return true;
    }

    static void watch(Context context, String id, Uri folder, boolean restore, java.util.function.Consumer<Boolean> done) {
        Pet p = requested;
        // startForegroundService may not have reached onStartCommand yet. The
        // app resolver can already establish the initial, metadata-only baseline.
        if (p == null || !p.id.equals(id) || !p.canShare
                || (restore ? p.picking || p.shots != null || p.authorized != null : !p.picking)) {
            done.accept(false);
            return;
        }
        p.picking = false;
        p.closeShots();
        p.awaitingFolder = done;
        p.shots = new DesktopPetScreenshots(context,folder,new DesktopPetScreenshots.Listener() {
            public void ready() {
                p.folderReady(p == requested && p.shots != null);
            }
            public void unavailable() {
                p.closeShots();
                if (visible(p)) running.view.say("未找到截图文件夹，请重新选择");
            }
            public void detected(String token) {
                if (visible(p) && p.authorized == null && running.view.photoTicket == null) running.view.invite(token);
                else if (p.shots != null) p.shots.dismiss(token);
            }
        });
        p.shots.setVisible(visible(p));
        p.shots.start();
    }

    static boolean pendingPhoto(String ticket) {
        Pet p = requested;
        return ticket != null && visible(p) && p.canShare && p.authorized == null
                && ticket.equals(running.view.photoTicket)
                && SystemClock.elapsedRealtime() < running.view.photoExpiry;
    }

    static boolean openPhoto(String ticket) {
        if (!pendingPhoto(ticket)) return false;
        // Stay visible until the private activity actually starts. A denied
        // background launch must never strand the user with an invisible pet.
        running.view.setVisibility(View.INVISIBLE);
        return true;
    }

    static void pickedPhoto(String ticket, String data, String error) {
        if (!pendingPhoto(ticket)) return;
        PetView target = running.view;
        target.cancelPhoto();
        if (error != null) target.say(error);
        else if (data != null) target.previewImage(ticket, data, null);
    }

    // Keep in sync with androidPet.ts. Vision and dialogue can each take
    // 60s, plus the local read, context assembly and chat write.
    private static final int SHOT_TIMEOUT_MS = 150_000;
    private static final String READING = "正在识图中…";
    private enum PhotoPanel { INVITE, PREVIEW, READING }

    private static boolean validShot(Pet p,String id,String ticket) {
        // Only the already confirmed, one-use ticket follows its owner into
        // the app. Invitations, the picker and previews still require visible(p).
        return p != null && p == requested && running != null && running.current == p
                && (inApp || running.view != null) && running.screenActive() && Settings.canDrawOverlays(running)
                && p.canShare && (p.manualShot || p.shots != null) && p.id.equals(id) && ticket != null
                && ticket.equals(p.authorized) && SystemClock.elapsedRealtime()-p.consent < SHOT_TIMEOUT_MS;
    }

    static String readScreenshot(String id,String ticket) {
        Pet p = requested;
        if (!validShot(p,id,ticket)) return null;
        String image = p.image;
        p.image = null;
        return image;
    }

    static void finishScreenshot(String id,String ticket,String line) {
        finishScreenshot(id,ticket,line,null);
    }

    static void finishScreenshot(String id,String ticket,String line,String motion) {
        Pet p = requested;
        if (!validShot(p,id,ticket)) return;
        p.authorized = p.image = null;
        p.manualShot = false;
        running.main.removeCallbacks(running.expireReading);
        if (running.view != null) running.view.clearPhotoSession();
        if (visible(p)) running.view.reply(line,motion);
    }

    static void update(String id, int sizeDp, int scalePx, String mode, Map<String, String[]> lines) {
        Pet pet = requested;
        if (pet == null || !pet.id.equals(id)) return;
        pet.configure(sizeDp, scalePx, mode, lines);
        if (running != null && running.current == pet && running.view != null)
            running.view.reconfigure();
    }

    // A wardrobe save changes only the actor's art. Keep the active service,
    // docking, care receipts, screenshot grant and any pending consent intact.
    static boolean changeLook(String id, Map<String, Frame> frames, String look, int sizeDp, int scalePx) {
        Pet pet = requested;
        if (pet == null || !pet.id.equals(id) || frames.get("idle") == null || scalePx <= 0) return false;
        pet.setFrames(frames);
        pet.look = look;
        // The size may have changed during the asynchronous frame render.
        pet.ratio = sizeDp / (float) scalePx;
        pet.dp = Math.max(40, Math.min(360, Math.round(pet.scale * pet.ratio)));
        if (running != null && running.current == pet && running.view != null)
            running.view.changeLook();
        return true;
    }

    static void start(Context context, String petId, Map<String, Frame> frames, int sizeDp, int scalePx,
                      String mode, Map<String, String[]> lines) {
        start(context,petId,frames,sizeDp,scalePx,mode,lines,null);
    }

    static void start(Context context, String petId, Map<String, Frame> frames, int sizeDp, int scalePx,
                      String mode, Map<String, String[]> lines, String look) {
        if (Build.VERSION.SDK_INT < 26 || !Settings.canDrawOverlays(context))
            throw new SecurityException("请先允许显示在其他应用上层");
        if (!inApp) throw new IllegalStateException("请回到应用后重试");
        if (frames.get("idle") == null) throw new IllegalArgumentException("缺少站立造型");
        Pet next = new Pet(petId, frames, sizeDp, scalePx, mode, lines);
        next.look = look;
        if (context.startForegroundService(new Intent(context, DesktopPetService.class)) == null)
            throw new IllegalStateException("无法启动桌宠服务");
        if (requested != null) requested.closeShots();
        requested = next;
    }

    static void stop(Context context) {
        if (requested != null) requested.closeShots();
        requested = null;
        if (running != null) running.finishPet();
        else context.stopService(new Intent(context, DesktopPetService.class));
    }

    static void setForeground(boolean foreground) {
        // A real return from the app, not the initial launch or a repaired window.
        if (foreground && !inApp && running != null && running.view != null)
            running.view.pet.returning = true;
        inApp = foreground;
        if (running != null) running.refresh();
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    // Screen-on can precede keyguard dismissal. Retry only after a transition
    // or window loss, never poll a healthy overlay or keep the screen awake.
    private static final int[] RECHECK_MS = {180, 550, 1400, 3200};
    private final Runnable recheck = this::refresh;
    private int attempts;
    private long addedAt;
    private final AppOpsManager.OnOpChangedListener permission = (op, pkg) -> main.post(this::refresh);
    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            cancelRecheck();
            if (Intent.ACTION_SCREEN_OFF.equals(intent.getAction())) {
                if (view != null) view.pet.returning = true;
                hide();
            }
            else refresh();
        }
    };
    private boolean listening;
    private Pet current;
    private PetView view;
    // Normalized within the usable area, kept across rotation and screen-off only for this session.
    private float x = .88f, y = .64f;
    private static final int LEFT = -1, FREE = 0, RIGHT = 1, BOTTOM = 2;
    private int edge = FREE;

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        running = this;
        if (intent != null && (SUMMON.equals(intent.getAction()) || STOP.equals(intent.getAction()))) {
            // Pending actions from an old notification cannot affect a replacement pet.
            if (requested == null) finishPet();
            else if (current == requested && current.id.equals(intent.getStringExtra("session"))) {
                if (STOP.equals(intent.getAction())) finishPet();
                else summon();
            }
            return START_NOT_STICKY;
        }
        if (requested != null && requested != current) {
            edge = FREE;
            x = .88f;
            y = "edge".equals(requested.roamMode) ? .92f : .64f;
        }
        current = requested;
        if (current == null || intent == null) {
            finishPet();
            return START_NOT_STICKY;
        }
        try {
            showNotification();
            cancelRecheck();
            if (!listening) {
                IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
                filter.addAction(Intent.ACTION_SCREEN_ON);
                filter.addAction(Intent.ACTION_USER_PRESENT);
                if (Build.VERSION.SDK_INT >= 33) registerReceiver(screen, filter, RECEIVER_NOT_EXPORTED);
                else registerReceiver(screen, filter);
                listening = true;
                getSystemService(AppOpsManager.class).startWatchingMode(
                        AppOpsManager.OPSTR_SYSTEM_ALERT_WINDOW, getPackageName(), permission);
            }
            hide();
            refresh();
        } catch (RuntimeException unavailable) {
            finishPet();
        }
        return START_NOT_STICKY;
    }

    private void summon() {
        cancelRecheck();
        x = y = .5f;
        edge = FREE;
        // An abandoned picker can leave the old window invisible indefinitely.
        // Rebuild its window context and player, preserving the pet, purchases,
        // folder observer and any already confirmed request in this session.
        current.picking = false;
        detachWindow();
        refresh(); // Still respects foreground, keyguard, screen and permission.
    }

    private PendingIntent notificationAction(String action) {
        Intent intent = new Intent(this, DesktopPetService.class).setAction(action).putExtra("session", current.id);
        return PendingIntent.getService(this, NOTICE, intent,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_CANCEL_CURRENT);
    }

    private void showNotification() {
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL, "随行桌宠", NotificationManager.IMPORTANCE_LOW));
        Notification.Builder builder = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.btn_star_big_on)
                .setContentTitle("随行桌宠已开启")
                .setContentText("「召回」回到屏幕中央，「收回」结束陪伴")
                .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
                .addAction(new Notification.Action.Builder(null, "召回", notificationAction(SUMMON)).build())
                .addAction(new Notification.Action.Builder(null, "收回", notificationAction(STOP)).build());
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (open != null) builder.setContentIntent(PendingIntent.getActivity(this, NOTICE, open,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        if (Build.VERSION.SDK_INT >= 31)
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        if (Build.VERSION.SDK_INT >= 34)
            startForeground(NOTICE, builder.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(NOTICE, builder.build());
    }

    private boolean screenActive() {
        return getSystemService(PowerManager.class).isInteractive()
                && !getSystemService(KeyguardManager.class).isKeyguardLocked();
    }

    private boolean mayShow() {
        return !inApp && screenActive();
    }

    // The consent deadline belongs to the session. Its window can be removed
    // and recreated any number of times while a single response is pending.
    private final Runnable expireReading = this::timeOutPhoto;

    private void timeOutPhoto() {
        main.removeCallbacks(expireReading);
        Pet p = current;
        if (running != this || p == null || p != requested || p.authorized == null) return;
        long remaining = SHOT_TIMEOUT_MS - (SystemClock.elapsedRealtime() - p.consent);
        if (remaining > 0) { main.postDelayed(expireReading,remaining); return; }
        p.forgetImage("timeout");
        if (visible(p)) view.reply("识图超时，未收到回复","tilt");
    }

    private void cancelRecheck() {
        main.removeCallbacks(recheck);
        attempts = 0;
    }

    private void recheckLater(boolean windowLost) {
        if (running != this || current == null || current != requested || inApp) return;
        main.removeCallbacks(recheck);
        if (attempts < RECHECK_MS.length) {
            main.postDelayed(recheck, RECHECK_MS[attempts++]);
        } else if (windowLost) {
            // A permanently unavailable window should not leave an empty service.
            finishPet();
        }
    }

    private void windowLost() {
        if (view != null && SystemClock.uptimeMillis() - addedAt > 5000) cancelRecheck();
        hide();
        recheckLater(true);
    }

    private void refresh() {
        if (running != this || current == null || current != requested) return;
        try {
            if (!Settings.canDrawOverlays(this)) {
                finishPet();
            } else if (!screenActive()) {
                // SCREEN_ON can arrive before PowerManager reports interactive.
                // Use the same bounded retry as a keyguard transition.
                hide();
                recheckLater(false);
            } else if (inApp || current.picking) {
                cancelRecheck();
                pauseOverlay();
            } else if (view == null) {
                Context visual = this;
                if (Build.VERSION.SDK_INT >= 30) {
                    Display display = getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
                    visual = createDisplayContext(display).createWindowContext(
                            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, null);
                }
                view = new PetView(visual, current);
                addedAt = SystemClock.uptimeMillis();
                view.manager.addView(view, view.layout);
                if (current.shots != null) current.shots.setVisible(true);
                main.removeCallbacks(recheck);
            }
        } catch (SecurityException revoked) {
            finishPet();
        } catch (RuntimeException unavailable) {
            windowLost();
        }
    }

    private void hide() {
        if (current != null) current.forgetImage();
        pauseOverlay();
    }

    private void pauseOverlay() {
        if (current != null && current.shots != null) current.shots.setVisible(false);
        detachWindow();
    }

    private void detachWindow() {
        PetView old = view;
        view = null;
        if (old == null) return;
        old.cancelCallbacks();
        try { old.manager.removeViewImmediate(old); }
        catch (RuntimeException alreadyRemoved) { /* Window may be gone after permission revocation. */ }
    }

    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        cancelRecheck();
        pauseOverlay();
        refresh();
    }

    private void finishPet() {
        if (current != null) current.closeShots();
        requested = current = null;
        cancelRecheck();
        hide();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override public void onDestroy() {
        if (current != null) current.closeShots();
        if (running == this) {
            running = null;
            if (requested == current) requested = null;
        }
        hide();
        if (listening) {
            unregisterReceiver(screen);
            getSystemService(AppOpsManager.class).stopWatchingMode(permission);
        }
        main.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    // Both layers of PetSailing.tsx's PaperSkiff, rasterized only once on the
    // first voyage. One window moves the sail, passenger, and folded bow.
    private static final class PaperSkiff {
        static final Bitmap SAIL = draw(true);
        static final Bitmap BOW = draw(false);

        private static void fill(Canvas c, Paint paint, int color, String data) {
            paint.setColor(color);
            c.drawPath(PathParser.createPathFromPathData(data), paint);
        }

        private static void gleam(Canvas c, Paint p, float x, float y, float scale) {
            c.save();
            c.translate(x, y);
            c.scale(scale, scale);
            fill(c, p, 0xfffff5ca, "M0 -10Q.8 -1 7 0Q.8 1 0 10Q-.8 1 -7 0Q-.8 -1 0 -10Z");
            c.restore();
        }

        private static Bitmap draw(boolean sail) {
            Bitmap layer = Bitmap.createBitmap(400, 280, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(layer);
            c.scale(2, 2);
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
            if (sail) {
                p.setColor(0x7a78b5ce);
                c.drawOval(16, 120, 186, 132, p);
                fill(c, p, 0xffb9e6ed, "M4 125Q39 119 85 123T196 124Q159 128 99 126T4 125");
                fill(c, p, 0xff79618d, "M18 99Q90 87 182 96L133 119H57Z");
                fill(c, p, 0xffad7b68, "M53 20H55V103H53Z");
                fill(c, p, 0xffed876d, "M55 18Q45 13 38 20T20 23L26 27L21 32Q31 34 39 27T55 26Z");
                fill(c, p, 0xfffff9e9, "M51 28Q38 55 12 88L51 83Z");
                fill(c, p, 0xffffdf9d, "M51 28L35 85L51 83Z");
                fill(c, p, 0xffe8ae73, "M57 54L75 85L57 82Z");
                p.setColor(0xffffcd78);
                c.drawCircle(54, 17, 2.7f, p);
            } else {
                fill(c, p, 0xfffef6df, "M11 94L98 103L188 90L148 122H53Z");
                fill(c, p, 0xffadaad9, "M11 94L98 103L126 122H53Z");
                fill(c, p, 0xff7d79af, "M11 94L98 103L53 122Z");
                fill(c, p, 0xffffcc85, "M53 122L101 95L148 122Z");
                fill(c, p, 0xffffeabb, "M53 122L101 95L94 122Z");
                fill(c, p, 0xffffffff, "M14 119Q28 120 41 118Q59 125 116 123Q145 123 161 118L181 118Q157 123 153 125Q81 129 52 125Z");
                gleam(c, p, 162, 109, .87f);
                gleam(c, p, 29, 114, .5f);
                gleam(c, p, 173, 104, .36f);
            }
            return layer;
        }
    }

    /** The input window follows the painted pose, never the transparent 544-unit canvas. */
    private final class PetView extends android.widget.FrameLayout {
        private DesktopPetPlayer player;
        private boolean live;
        private int cue;
        private int walkDirection;

        // Native touch, bounds and menus remain independent of the renderer.
        @Override public boolean onInterceptTouchEvent(MotionEvent event) { return true; }

        private void loadPlayer() {
            if (view != this || player != null || pet.look == null || !isAttachedToWindow()
                    || !isHardwareAccelerated() || !ValueAnimator.areAnimatorsEnabled()) return;
            try {
                player = new DesktopPetPlayer(this, pet.look, size, new DesktopPetPlayer.Listener() {
                    public void ready() {
                        if (view != PetView.this || player == null) return;
                        if ("blink".equals(action)) stopAction();
                        live = true;
                        // A gesture can start before the rig is available.
                        if (moving) { measurePose(); applyPosition(); invalidate(); }
                        else play(action, duration);
                    }
                    public void failed() {
                        if (view != PetView.this) return;
                        disposePlayer();
                        if (!moving) { play("idle",0); return; }
                        measurePose();
                        applyPosition();
                        invalidate();
                    }
                    public void finished(int id, float stride) {
                        if (view != PetView.this || id != cue || !live || moving || duration == 0) return;
                        if ("walk".equals(action) && !"stay".equals(pet.roamMode)) {
                            x = Math.max(0,Math.min(1,x + stride * size / 544f / Math.max(1,rangeX)));
                        }
                        finishAction();
                    }
                });
            } catch (RuntimeException unsupported) { disposePlayer(); }
        }

        private void disposePlayer() {
            live = false;
            if (player != null) player.close();
            player = null;
        }

        private boolean playing() {
            return live && ValueAnimator.areAnimatorsEnabled();
        }

        private boolean studying() {
            return pet.care != null && pet.care.studying && pet.care.ends > System.currentTimeMillis();
        }

        private String motion() {
            if (moving) return "lift";
            return edge == FREE && "idle".equals(action) && studying() ? "study" : action;
        }

        private void syncPlayer() {
            if (player == null || !live) return;
            boolean show = playing();
            player.position(size, edge == RIGHT ? size - crop.width() : crop.left, crop.top, skiff.isEmpty() ? 0 : seatX,
                    skiff.isEmpty() ? 0 : seatY, !skiff.isEmpty(), show);
            if (show) player.play(++cue, motion(), edge,
                    "walk".equals(action) ? walkDirection : "point".equals(action) && x > .5f ? -1 : 1,
                    gripX * 544f / size - 36, gripY * 544f / size - 36);
            else player.pause();
        }
        final WindowManager manager;
        final WindowManager.LayoutParams layout;
        private final Pet pet;
        private final Point usable = new Point();
        private final Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
        private final ObjectAnimator breathing = ObjectAnimator.ofFloat(this, View.SCALE_Y, 1f, .988f);
        private final Rect target = new Rect(), rest = new Rect(), crop = new Rect();
        private final RectF skiff = new RectF(), frameTarget = new RectF();
        private float seatX, seatY;
        private final float density;
        private int size, rangeX, rangeY;
        private float downX, downY, startX, startY, lastX, revealX, revealY, gripX, gripY;
        private float walkX, walkY, goalX, goalY, peekTravel;
        private int origin, direction, reversals;
        private boolean touching, moving, held, stroking, crown, dragPending;
        private int previousDx, previousDy;
        private String action = "idle";
        private final TapSeries taps = new TapSeries();
        private long began, lifted, lastMove, nextAct, lastInteraction;
        private int duration;
        private View popup;
        private PhotoPanel photoPanel;
        private ObjectAnimator readingPulse;
        private WindowManager.LayoutParams popupLayout;

        PetView(Context context, Pet pet) {
            super(context);
            this.pet = pet;
            setWillNotDraw(false);
            breathing.setDuration(1500);
            breathing.setRepeatCount(ValueAnimator.INFINITE);
            breathing.setRepeatMode(ValueAnimator.REVERSE);
            density = getResources().getDisplayMetrics().density;
            manager = context.getSystemService(WindowManager.class);
            setContentDescription("随行桌宠");
            setClickable(true);
            setLongClickable(true);
            layout = window(0);
            if (Build.VERSION.SDK_INT >= 30) {
                WindowMetrics metrics = manager.getCurrentWindowMetrics();
                Insets bars = metrics.getWindowInsets().getInsetsIgnoringVisibility(layout.getFitInsetsTypes());
                usable.x = metrics.getBounds().width() - bars.left - bars.right;
                usable.y = metrics.getBounds().height() - bars.top - bars.bottom;
            } else {
                manager.getDefaultDisplay().getSize(usable);
                usable.y -= dp(24);
            }
            measurePet();
            position();
        }

        private int dp(int value) { return Math.round(value * density); }

        private WindowManager.LayoutParams window(int extra) {
            int flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                    | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED | extra;
            WindowManager.LayoutParams params = new WindowManager.LayoutParams(0, 0,
                    WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, flags, PixelFormat.TRANSLUCENT);
            params.gravity = Gravity.LEFT | Gravity.TOP;
            // The pet supplies its own motion. Never ease the window towards an
            // old finger position while newer touch samples are already arriving.
            if (Build.VERSION.SDK_INT >= 34) params.setCanPlayMoveAnimation(false);
            if (Build.VERSION.SDK_INT >= 30) {
                params.setFitInsetsTypes(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                params.setFitInsetsIgnoringVisibility(true);
            }
            return params;
        }

        private Rect pixels(String name) {
            Frame frame = pet.frames.get(name);
            return pixels(frame.ink, frame.side);
        }

        private Rect pixels(Rect ink, int sourceWidth) {
            float ratio = size / (float) sourceWidth;
            return new Rect((int) (ink.left * ratio), (int) (ink.top * ratio),
                    (int) Math.ceil(ink.right * ratio), (int) Math.ceil(ink.bottom * ratio));
        }

        private void measurePet() {
            size = Math.max(1, Math.min(Math.min(usable.x, usable.y), dp(pet.dp)));
            target.set(0, 0, size, size);
            rest.set(pixels("idle"));
            rest.inset(-dp(1), -dp(1));
            rest.intersect(target);
            rangeX = Math.max(0, usable.x - rest.width());
            rangeY = Math.max(0, usable.y - rest.height());
            measurePose();
        }

        void voyageChanged() {
            if (taskActive() && "walk".equals(action)) {
                play("idle", 0);
                return;
            }
            measurePose();
            applyPosition();
            invalidate();
            if (!touching && !moving && duration == 0) scheduleIdle();
        }

        private void measureSkiff() {
            // The stage uses a 260×472 slot inside each 544-unit puppet frame.
            // Still images and portraits use their entire square instead.
            boolean puppet = pet.frames.size() > 1;
            float w = puppet ? size * 260f / 544f : size;
            float h = puppet ? size * 472f / 544f : size;
            float feet = (size + h) * .5f, bottom = feet - h * .07f;
            skiff.set((size - w) * .5f, bottom - w * .7f, (size + w) * .5f, bottom);
            // Mirror .pet-at[data-voyage] in petSailing.css, scaling about the feet.
            seatX = size * .1f + w * .04f;
            seatY = feet * .2f - h * .16f;
            crop.set((int) (seatX + crop.left * .8f), (int) (seatY + crop.top * .8f),
                    (int) Math.ceil(seatX + crop.right * .8f), (int) Math.ceil(seatY + crop.bottom * .8f));
            crop.union((int) skiff.left, (int) skiff.top, (int) Math.ceil(skiff.right), (int) Math.ceil(skiff.bottom));
        }

        private void measurePose() {
            boolean peeking = !"idle".equals(action);
            peekTravel = 0;
            crop.set(rest);
            if (edge != FREE) {
                String tucked = edge == BOTTOM ? "hideChat" : "peek";
                String out = edge == BOTTOM ? "hideOut" : "peekOut";
                if (pet.frames.containsKey(tucked)) {
                    crop.set(pixels(tucked));
                    if (peeking) {
                        int from = edge == BOTTOM ? crop.top : crop.right;
                        if (pet.frames.containsKey(out)) crop.union(pixels(out));
                        // "peek" is the side image. A bottom peek actually draws
                        // hideOut. Including the side sprite here creates an
                        // invisible touch strip and a second horizontal resize.
                        if (edge == BOTTOM && !"peek".equals(action) && pet.frames.containsKey(action))
                            crop.union(pixels(action));
                        peekTravel = edge == BOTTOM ? from - crop.top : crop.right - from;
                    }
                    // Side art is cut at x=0. Both bottom poses share the same ledge.
                    if (edge != BOTTOM) crop.left = 0;
                    else if (pet.frames.containsKey(out))
                        crop.bottom = Math.max(crop.bottom, pixels(out).bottom);
                } else if (edge == BOTTOM) {
                    crop.bottom = rest.top + Math.round(rest.height() * (peeking ? .73f : .39f));
                    peekTravel = rest.height() * .34f;
                } else {
                    crop.left = rest.left + Math.round(rest.width() * (peeking ? .13f : .44f));
                    peekTravel = rest.width() * .31f;
                }
                // Leave an easy grip even if only a fingertip is drawn.
                int grip = Math.min(dp(40), size);
                if (edge == BOTTOM) crop.top = Math.max(0, Math.min(crop.top, crop.bottom - grip));
                else crop.right = Math.min(size, Math.max(crop.right, crop.left + grip));
            } else if (moving || !"idle".equals(action)) {
                // Expand only for the poses in this action. Keep the same window throughout a drag.
                String key = moving ? "lift" : eating() ? "happy" : action;
                Cycle cycle = moving ? pet.lift : "wave".equals(key) ? pet.wave :
                        "walk".equals(key) ? pet.walk : "pat".equals(key) ? pet.pat : null;
                if ("doze".equals(key) && pet.frames.containsKey(key)) crop.set(pixels(key));
                else if (cycle != null) crop.union(pixels(cycle.ink, cycle.poses[0].side));
                else if (pet.frames.containsKey(key)) crop.union(pixels(key));
                if ("happy".equals(key)) {
                    if (pet.frames.containsKey("touchIn")) crop.union(pixels("touchIn"));
                    if (pet.frames.containsKey("touchOut")) crop.union(pixels("touchOut"));
                } else if ("land".equals(key) && pet.frames.containsKey("landUp")) crop.union(pixels("landUp"));
                int padding = "blink".equals(key) ? 0 : Math.round(size * .045f);
                crop.inset(-padding, -padding);
                if ("jump".equals(key)) crop.top -= Math.round(size * .06f);
                crop.intersect(target);
            }
            if (edge == FREE && sailing()) measureSkiff();
            else skiff.setEmpty();
            if (playing()) {
                // Animated headwear and fingers can extend beyond the sample.
                int pad = Math.max(2, Math.round(size * .035f));
                crop.inset(-pad,-pad);
                if (edge == BOTTOM || "doze".equals(action)) {
                    crop.bottom = size; // include fingers below the ledge
                    if ("doze".equals(action) || "hideTap".equals(action)) crop.top -= pad * 3;
                } else if ("point".equals(action) && x > .5f) {
                    // The sampled pointing arm extends right. The live rig can reach left instead.
                    crop.left = Math.min(crop.left, size - crop.right);
                } else if (edge == FREE && "walk".equals(action)) {
                    int stride = Math.round(size * 48f / 544);
                    if (walkDirection < 0) crop.left -= stride;
                    else crop.right += stride;
                } else if ("hang".equals(action)) {
                    crop.set(Math.max(0,rest.left-pad*3),0,Math.min(size,rest.right+pad*3),size);
                } else if ("study".equals(motion())) {
                    crop.bottom = Math.min(size,Math.round(size * .87f));
                }
                crop.intersect(target);
            }
            syncPlayer();
            syncBreathing();
            if (Build.VERSION.SDK_INT >= 29) {
                // Reserve only the grip for inward swipes. Everywhere else Back still works.
                int width = Math.min(crop.width(), dp(40)), start = edge == RIGHT ? crop.width() - width : 0;
                setSystemGestureExclusionRects(edge == LEFT || edge == RIGHT
                        ? Collections.singletonList(new Rect(start, 0, start + width, Math.min(dp(160), crop.height())))
                        : Collections.emptyList());
            }
        }

        // Animate the cached display list about the feet. No repeated bitmap
        // recording on the 85 ms timer, and blinking keeps the same phase.
        private void syncBreathing() {
            if (playing() || !isAttachedToWindow() || !isHardwareAccelerated() || !ValueAnimator.areAnimatorsEnabled()
                    || moving || edge != FREE || !("idle".equals(action) || "blink".equals(action))) {
                stopBreathing();
                return;
            }
            setPivotY((skiff.isEmpty() ? rest.bottom : skiff.bottom) - crop.top);
            if (!breathing.isStarted()) breathing.start();
        }

        private void stopBreathing() {
            if (breathing.isStarted()) breathing.cancel();
            setScaleY(1f);
        }

        private int inside(int value, int limit) { return Math.max(0, Math.min(value, limit)); }

        private void position() {
            layout.width = Math.max(1, crop.width());
            layout.height = Math.max(1, crop.height());
            int maxX = usable.x - layout.width, maxY = usable.y - layout.height;
            layout.x = edge == LEFT ? 0 : edge == RIGHT ? maxX
                    : inside(Math.round(rangeX * x) + crop.left - rest.left, maxX);
            layout.y = "hang".equals(action) ? 0 : edge == BOTTOM ? maxY
                    : inside(Math.round(rangeY * y) + crop.top - rest.top, maxY);
        }

        private void applyPosition() {
            if (view != this) return;
            int oldX = layout.x, oldY = layout.y, oldWidth = layout.width, oldHeight = layout.height;
            position();
            if (moving && playing()) {
                player.offset(Math.round(rangeX*x) - rest.left - layout.x + (skiff.isEmpty() ? 0 : seatX),
                        Math.round(rangeY*y) - rest.top - layout.y + (skiff.isEmpty() ? 0 : seatY));
            }
            if (oldX != layout.x || oldY != layout.y
                    || oldWidth != layout.width || oldHeight != layout.height) {
                try {
                    manager.updateViewLayout(this, layout);
                } catch (RuntimeException removed) {
                    windowLost();
                    return;
                }
            } else if (photoPanel != PhotoPanel.READING) return;
            // The reading indicator stays still during a drag. Realign once
            // at release even if the last MOVE already set this position.
            if (popup != null && !moving) {
                try {
                    int prevX = popupLayout.x, prevY = popupLayout.y;
                    positionPopup();
                    if (prevX == popupLayout.x && prevY == popupLayout.y) return;
                    manager.updateViewLayout(popup, popupLayout);
                } catch (RuntimeException removed) {
                    dismissPopup();
                }
            }
        }

        private void changeLook() {
            // Usually no window is mounted while the wardrobe is open. If the
            // user returned home during decode, refresh the existing window.
            disposePlayer();
            measurePet();
            applyPosition();
            invalidate();
            loadPlayer();
        }

        private void reconfigure() {
            if (photoPanel == null) dismissPopup();
            if ("walk".equals(action)) stopAction();
            measurePet();
            applyPosition();
            invalidate();
            scheduleObserve();
            if (!moving && duration == 0) scheduleIdle();
        }

        // A fast digitizer can deliver several MOVEs before traversal. Keep
        // all direction changes for the dizziness gesture, but submit only
        // the newest position to WindowManager in the animation phase.
        private final Runnable dragFrame = () -> {
            dragPending = false;
            if (view != PetView.this || !touching || !moving || !isAttachedToWindow()) return;
            applyPosition();
            if (!ValueAnimator.areAnimatorsEnabled()) invalidate();
            // A stationary grip may have a speech bubble. Never drag both
            // windows or remeasure that label in the middle of a swipe.
            if (popup instanceof TextView && photoPanel != PhotoPanel.READING) dismissPopup();
        };

        private void endDrag() {
            if (dragPending) {
                removeCallbacks(dragFrame);
                dragPending = false;
            }
            removeCallbacks(liftLine);
            if (moving && popup instanceof TextView && photoPanel != PhotoPanel.READING) dismissPopup();
        }

        // One line per lift, after the grip has really come to rest. There
        // is no deadline forcing an addView during a long continuous drag.
        private static final int GRIP_REST_MS = 120;
        private final Runnable liftLine = new Runnable() {
            @Override public void run() {
                if (view != PetView.this || !moving || !touching || popup != null) return;
                long wait = lastMove + GRIP_REST_MS - SystemClock.uptimeMillis();
                if (wait > 0) postDelayed(this, wait);
                else if (dragPending) postOnAnimation(this);
                else if (mayShow()) speak("lift");
            }
        };

        private void move(float dx, float dy, long elapsed) {
            if (held) return;
            boolean pickup = !moving;
            if (pickup) {
                int slop = dp(4);
                if (dx * dx + dy * dy <= slop * slop) return;
                taps.clear();
                removeCallbacks(hold);
                // Reserve short, gentle horizontal strokes for pats. A fast
                // pull from the head must not wait for half a head of travel.
                if (crown && origin == FREE && Math.abs(dx) > Math.abs(dy) * 1.6f
                        && Math.abs(dx) <= Math.min(dp(28), rest.width() * .5f) && Math.abs(dy) < dp(12)
                        && (stroking || Math.abs(dx) <= density * .34f * elapsed)) {
                    if (!stroking) {
                        stroking = true;
                        play("pat", 1800);
                    }
                    return;
                }
                moving = true;
                stroking = false;
                lifted = SystemClock.uptimeMillis();
                revealX = origin == LEFT || origin == RIGHT ? origin * (rest.width() - layout.width) : 0;
                revealY = origin == BOTTOM ? rest.height() - layout.height : 0;
                edge = FREE;
                stopAction();
                measurePose();
            }
            float delta = dx - lastX;
            if (Math.abs(delta) > dp(12)) {
                int sign = delta > 0 ? 1 : -1;
                if (direction == -sign) reversals++;
                direction = sign;
                lastX = dx;
            }
            x = Math.max(0, Math.min(1, (startX + dx) / Math.max(1, rangeX)));
            y = Math.max(0, Math.min(1, (startY + dy) / Math.max(1, rangeY)));
            if (!touching) return;
            int px = Math.round(dx), py = Math.round(dy);
            if (!pickup && px == previousDx && py == previousDy) return;
            previousDx = px;
            previousDy = py;
            lastMove = SystemClock.uptimeMillis();
            if (pickup) {
                applyPosition();
                if (view != this) return;
                if (pet.lines.containsKey("lift")) postDelayed(liftLine, GRIP_REST_MS);
                invalidate();
            } else if (!dragPending) {
                dragPending = true;
                postOnAnimation(dragFrame);
            }
        }

        private int destination(float dx, float dy) {
            // The first inward drag must escape the grab zone, even on a short flick.
            float margin = Math.max(dp(26), Math.min(dp(48), rest.width() * .33f));
            float bottom = Math.max(dp(24), Math.min(dp(46), rest.height() * .24f));
            boolean left = origin == LEFT ? dx <= dp(2) : x * rangeX <= margin;
            boolean right = origin == RIGHT ? dx >= -dp(2) : (1 - x) * rangeX <= margin;
            boolean low = origin == BOTTOM ? dy >= -dp(2) : (1 - y) * rangeY <= bottom;
            if (origin == BOTTOM && Math.abs(dx) <= dp(5)) left = right = false;
            if ((origin == LEFT || origin == RIGHT) && Math.abs(dy) <= dp(5)) low = false;
            if (low && ((!left && !right) || dy > Math.abs(dx))) return BOTTOM;
            if (left && right) return dx < 0 ? LEFT : RIGHT;
            return left ? LEFT : right ? RIGHT : FREE;
        }

        private void dock(int to) {
            edge = to;
            nextAct = -1;
            if (edge == LEFT) x = 0;
            if (edge == RIGHT) x = 1;
            if (edge == BOTTOM) y = 1;
            play("idle", 0);
        }

        private final Runnable hold = () -> {
            if (touching && !moving && !stroking) performLongClick();
        };

        @Override public boolean onTouchEvent(MotionEvent event) {
            int type = event.getActionMasked();
            if (type != MotionEvent.ACTION_DOWN && !touching) return true;
            if (type == MotionEvent.ACTION_POINTER_UP && event.getActionIndex() == 0)
                type = MotionEvent.ACTION_UP;
            float dx = event.getRawX() - downX, dy = event.getRawY() - downY;
            switch (type) {
                case MotionEvent.ACTION_DOWN:
                    lastInteraction = SystemClock.uptimeMillis();
                    if (photoPanel != PhotoPanel.READING && !"pout".equals(action)) dismissPopup();
                    // The live window stays put until the stride finishes. When
                    // grabbing mid-step, carry the current travel into the grip.
                    float walked = 0;
                    if ("walk".equals(action)) {
                        if (playing()) {
                            float phase = Math.min(1, (SystemClock.uptimeMillis()-began) / 2088f);
                            walked = walkDirection * phase * 45 * size / 544f;
                            x = Math.max(0,Math.min(1,x + walked / Math.max(1,rangeX)));
                        }
                        stopAction();
                        syncPlayer();
                        applyPosition();
                        invalidate();
                    }
                    touching = true;
                    held = moving = stroking = false;
                    origin = edge;
                    direction = reversals = 0;
                    lastX = 0;
                    downX = event.getRawX();
                    downY = event.getRawY();
                    // A wave can expand the crop against a display edge. Grab
                    // the painted position, not its unclamped idle destination.
                    startX = origin == FREE ? layout.x + rest.left - crop.left : x * rangeX;
                    startY = origin == FREE ? layout.y + rest.top - crop.top : y * rangeY;
                    gripX = origin == FREE ? event.getX() + crop.left - walked : rest.exactCenterX();
                    gripY = origin == FREE ? event.getY() + crop.top : rest.top;
                    crown = event.getY() < getHeight() * .36f;
                    removeCallbacks(idle);
                    removeCallbacks(stretchOnReturn);
                    postDelayed(hold, 500);
                    break;
                case MotionEvent.ACTION_MOVE:
                    move(dx, dy, event.getEventTime() - event.getDownTime());
                    break;
                case MotionEvent.ACTION_UP:
                    removeCallbacks(hold);
                    touching = false;
                    move(dx, dy, event.getEventTime() - event.getDownTime());
                    if (held) return true;
                    if (moving) {
                        // move() already consumed the UP coordinate. The
                        // landing/dock below commits it immediately.
                        endDrag();
                        moving = false;
                        int to = destination(dx, dy);
                        boolean dizzy = reversals >= 3;
                        if (to != FREE) dock(to);
                        else if (!dizzy && origin == FREE && playing() && y < .1f && !sailing()) play("hang",5400);
                        else play(dizzy ? "dizzy" : "land", dizzy ? 1950 : 1050);
                        speak(dizzy ? "dizzy" : "release");
                    } else if (stroking) {
                        if (!"pat".equals(action)) scheduleIdle();
                        speak("pat");
                    } else return performClick();
                    break;
                case MotionEvent.ACTION_CANCEL:
                    taps.clear();
                    removeCallbacks(hold);
                    endDrag();
                    touching = moving = false;
                    if (photoPanel != PhotoPanel.READING) dismissPopup();
                    play("idle", 0);
                    break;
            }
            return true;
        }

        @Override public boolean performClick() {
            super.performClick();
            if ("pout".equals(action)) return true;
            if ("doze".equals(action)) {
                taps.clear();
                if (edge == FREE) play("stretch", 2350);
                else play("peek", 2550);
                speak("wake");
            } else if (edge != FREE) {
                taps.clear();
                play("peek", 2550);
                speak("pat");
            } else if (taps.tap(SystemClock.uptimeMillis())) {
                play("pout", 800);
                speak("pout");
            } else {
                play("happy", 900);
                speak("pat");
            }
            return true;
        }

        @Override public boolean performLongClick() {
            if (view != this || moving || !mayShow()) return false;
            taps.clear();
            held = true;
            performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS);
            play("idle", 0);
            showMenu();
            return true;
        }

        // A single short-lived companion window: either a touch-through line or the menu itself.
        private final Runnable dismiss = this::dismissPopup;

        private void dismissPopup() {
            removeCallbacks(dismiss);
            if (popup == null) return;
            if (readingPulse != null) {
                readingPulse.cancel();
                readingPulse = null;
            }
            View old = popup;
            popup = null;
            photoPanel = null;
            popupLayout = null;
            try { manager.removeViewImmediate(old); }
            catch (RuntimeException removed) { /* The system may have removed both windows. */ }
            // A menu or drag can temporarily borrow the bubble's window.
            if (pet.authorized != null) post(restoreReading);
        }

        private void positionPopup() {
            int gap = dp(6), w = popupLayout.width, h = popupLayout.height;
            int top = layout.y - gap - h, below = layout.y + layout.height + gap;
            if (photoPanel != null && edge != FREE) {
                // Keep controls out of the back/home gesture strips. Anchor
                // to the rail rather than the changing width of a peeking pet.
                int margin = dp(12);
                if (edge == BOTTOM) {
                    popupLayout.x = inside(layout.x + (layout.width - w) / 2, usable.x - w);
                    popupLayout.y = inside(usable.y - h - Math.max(dp(84), layout.height + margin), usable.y - h);
                } else {
                    int inset = Math.min(dp(94), Math.max(0, usable.x - w - margin));
                    popupLayout.x = edge == LEFT ? inset : usable.x - w - inset;
                    popupLayout.y = inside(layout.y + (layout.height - h) / 2, usable.y - h);
                }
                return;
            }
            if (popup instanceof MenuCard) {
                // PetCardMenu places the card on the roomier side of its anchor.
                int center = layout.x + (layout.width - w) / 2;
                popupLayout.x = Math.max(0, Math.min(usable.x - w - gap, Math.max(gap, center)));
                popupLayout.y = inside(layout.y > usable.y - layout.y - layout.height ? top : below, usable.y - h);
                return;
            }
            popupLayout.x = inside(layout.x + (layout.width - w) / 2, usable.x - w);
            popupLayout.y = top >= 0 ? top : inside(below, usable.y - h);
            if (top < 0 && below + h > usable.y) {
                if (layout.x >= w + gap) popupLayout.x = layout.x - w - gap;
                else if (layout.x + layout.width + gap + w <= usable.x)
                    popupLayout.x = layout.x + layout.width + gap;
            }
        }

        private GradientDrawable surface(int color, int radius) {
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(color);
            bg.setCornerRadius(dp(radius));
            bg.setStroke(Math.max(1, dp(1)), 0xffd3a5b7);
            return bg;
        }

        private void showPopup(View content, boolean menu, int timeout) {
            showPopup(content,menu,timeout,null);
        }

        private void showPopup(View content, boolean menu, int timeout, PhotoPanel purpose) {
            if (view != this || !mayShow() || !isAttachedToWindow() || getVisibility()!=VISIBLE) return;
            dismissPopup();
            // Keep the reply/decline controls reachable on short landscape screens.
            if (menu && !(content instanceof MenuCard)) {
                content.measure(MeasureSpec.makeMeasureSpec(Math.min(dp(248),usable.x), MeasureSpec.AT_MOST),
                        MeasureSpec.makeMeasureSpec(0,MeasureSpec.UNSPECIFIED));
                if (content.getMeasuredHeight() > usable.y) {
                    android.widget.ScrollView scroll = new android.widget.ScrollView(getContext());
                    scroll.addView(content,-2,-2);
                    content = scroll;
                }
            }
            popup = content;
            photoPanel = purpose;
            if (!(content instanceof MenuCard)) content.setBackground(surface(0xfffff8f4, 15));
            content.setImportantForAutofill(IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
            if (Build.VERSION.SDK_INT >= 29)
                content.setImportantForContentCapture(IMPORTANT_FOR_CONTENT_CAPTURE_NO_EXCLUDE_DESCENDANTS);
            int flags = (menu
                    ? WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH
                    : WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE);
            popupLayout = window(flags);
            if (menu) {
                long shownAt = SystemClock.uptimeMillis();
                content.setOnTouchListener((v, event) -> {
                    if (event.getActionMasked() != MotionEvent.ACTION_OUTSIDE) return false;
                    // Ignore the trailing touch of a system screenshot gesture.
                    if (purpose == PhotoPanel.INVITE && SystemClock.uptimeMillis() - shownAt < 1200) return true;
                    post(() -> { if (popup == v) dismissPopup(); });
                    return true;
                });
            } else {
                // Android 12+ also tests window opacity before delivering a touch to another UID.
                float cap = Build.VERSION.SDK_INT >= 31
                        ? getContext().getSystemService(InputManager.class).getMaximumObscuringOpacityForTouch()
                        : 1f;
                popupLayout.alpha = Math.max(0, Math.min(.96f, cap - .01f));
            }
            if (content instanceof MenuCard) ((MenuCard)content).measureCard();
            else content.measure(MeasureSpec.makeMeasureSpec(Math.min(dp(248), usable.x), MeasureSpec.AT_MOST),
                        MeasureSpec.makeMeasureSpec(usable.y, MeasureSpec.AT_MOST));
            popupLayout.width = content.getMeasuredWidth();
            popupLayout.height = content.getMeasuredHeight();
            positionPopup();
            try { manager.addView(content, popupLayout); }
            catch (RuntimeException unavailable) {
                dismissPopup();
                // A rejected WindowManager request must not repost itself.
                removeCallbacks(restoreReading);
                refresh();
                return;
            }
            if (timeout > 0) postDelayed(dismiss, timeout);
        }

        private String line(String key) {
            String[] lines = pet.lines.get(key);
            return lines == null ? null : lines[ThreadLocalRandom.current().nextInt(lines.length)];
        }

        private TextView label(String text) {
            TextView v = new TextView(getContext());
            v.setText(text);
            v.setTextColor(0xff452536);
            v.setTextSize(14);
            v.setGravity(Gravity.CENTER);
            v.setEllipsize(TextUtils.TruncateAt.END);
            return v;
        }

        private void speak(String key) {
            say(line(key));
        }

        private void say(String text) {
            if (photoPanel != null || pet.authorized != null) return;
            dismissPopup();
            if (text == null) return;
            bubble(text, Math.min(8500, 2700 + text.length() * 65), null);
        }

        private void bubble(String text, int timeout, PhotoPanel purpose) {
            TextView bubble = label(text);
            bubble.setPadding(dp(12), dp(8), dp(12), dp(8));
            bubble.setMaxLines(8);
            bubble.setMaxHeight(usable.y / 3);
            bubble.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            GradientDrawable dot = null;
            if (purpose == PhotoPanel.READING) {
                dot = new GradientDrawable();
                dot.setShape(GradientDrawable.OVAL);
                dot.setColor(0xffb34e77);
                dot.setSize(dp(7),dp(7));
                bubble.setCompoundDrawablePadding(dp(6));
                bubble.setCompoundDrawablesWithIntrinsicBounds(dot,null,null,null);
            }
            showPopup(bubble, false, timeout, purpose);
            if (popup == bubble && dot != null && ValueAnimator.areAnimatorsEnabled()) {
                // Animate only the dot, never move or remeasure a window.
                readingPulse = ObjectAnimator.ofInt(dot,"alpha",255,90);
                readingPulse.setDuration(780);
                readingPulse.setRepeatMode(ValueAnimator.REVERSE);
                readingPulse.setRepeatCount(ValueAnimator.INFINITE);
                readingPulse.start();
            }
        }

        private LinearLayout row(LinearLayout parent) {
            LinearLayout row = new LinearLayout(getContext());
            row.setGravity(Gravity.CENTER);
            parent.addView(row, Math.min(dp(232), usable.x - dp(12)), dp(40));
            return row;
        }

        private void button(LinearLayout row, String text, Runnable command) {
            TextView item = label(text);
            item.setMaxLines(1);
            if (command != null) {
                android.util.TypedValue ripple = new android.util.TypedValue();
                getContext().getTheme().resolveAttribute(android.R.attr.selectableItemBackground, ripple, true);
                if (ripple.resourceId != 0) item.setBackgroundResource(ripple.resourceId);
                item.setOnClickListener(v -> {
                    if (view != this || pet != requested || !v.isAttachedToWindow() || !mayShow()) return;
                    dismissPopup();
                    command.run();
                });
            } else item.setTextColor(0xff94546f);
            row.addView(item, new LinearLayout.LayoutParams(0, -1, 1f));
        }

        private void unfold() {
            if (edge == LEFT) x = .08f;
            if (edge == RIGHT) x = .92f;
            if (edge == BOTTOM) y = .92f;
            if (edge != FREE) nextAct = -1;
            edge = FREE;
        }

        private void resize(int delta) {
            if (pet.scale > 0) {
                pet.scale = Math.max(52, Math.min(140, pet.scale + delta));
                pet.dp = Math.max(40, Math.min(360, Math.round(pet.ratio * pet.scale)));
            } else pet.dp = Math.max(40, Math.min(360, pet.dp + delta));
            measurePet();
            applyPosition();
            invalidate();
        }

        private void more() {
            open("menu");
        }

        private void open(String tab) {
            Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
            if (open == null) return;
            pet.menu = tab;
            try { startActivity(open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)); }
            catch (RuntimeException unavailable) { pet.menu = null; say("请回应用打开"); }
        }

        private void perform(String pose, String cue, int ms) {
            unfold();
            play(pose, ms);
            if (cue != null) speak(cue);
        }

        private void atBottom(String pose, boolean manual) {
            if (edge != BOTTOM) dock(BOTTOM);
            play(pose, "doze".equals(pose) ? 3600 : 2550);
            if ("doze".equals(pose) && (manual || pet.lines.containsKey("observe"))) speak("sleepy");
        }

        private boolean taskActive() {
            return pet.care != null && pet.care.ends > System.currentTimeMillis();
        }

        private boolean sailing() {
            return pet.care != null && pet.care.voyage && pet.care.ends > System.currentTimeMillis();
        }

        private final Runnable returned = this::checkReturn;
        private void checkReturn() {
            if (view != this || pet.care == null || pet.care.ends <= 0) return;
            if (pet.care.ends > System.currentTimeMillis()) scheduleReturn();
            else if (touching || popup != null) postDelayed(this::scheduleReturn, 2000);
            else {
                voyageChanged();
                requestCare("settle",0,0);
            }
        }

        private void scheduleReturn() {
            removeCallbacks(returned);
            if (view == this && pet.care != null && pet.care.ends > 0)
                postDelayed(returned,Math.max(100,pet.care.ends - System.currentTimeMillis()));
        }

        private LinearLayout panel(String title) {
            LinearLayout panel = new LinearLayout(getContext());
            panel.setOrientation(LinearLayout.VERTICAL);
            panel.setPadding(dp(6),dp(6),dp(6),dp(6));
            caption(panel,title);
            return panel;
        }

        private void caption(LinearLayout panel,String text) {
            TextView v = label(text);
            v.setTextSize(13);
            v.setPadding(dp(6),dp(5),dp(6),dp(5));
            v.setTextColor(0xff825465);
            panel.addView(v,Math.min(dp(232),usable.x-dp(12)),-2);
        }

        private void requestCare(String kind,int index,int price) {
            if (view != this || !visible(pet)) return;
            long now = SystemClock.elapsedRealtime();
            if (pet.ticket != null && now - pet.issued < CARE_TIMEOUT_MS) {
                if (!"settle".equals(kind)) {
                    if ("feed".equals(pet.command)) say("正在投喂点心，不会重复投喂。");
                    else say("正在处理上一项操作，请稍后再试。");
                }
                return;
            }
            pet.command = kind;
            pet.item = index;
            pet.price = price;
            pet.issued = now;
            pet.claimed = false;
            String ticket = pet.ticket = UUID.randomUUID().toString();
            boolean feed = "feed".equals(kind);
            if (!pet.emit("care",ticket)) {
                pet.ticket = null;
                if (feed) careDone(now,"无法连接糯米机，此点心尚未投喂。","snacks");
                else say("请回应用打开伙伴菜单");
                return;
            }
            if (feed && pet.authorized == null && photoPanel == null) bubble("正在投喂…",CARE_TIMEOUT_MS,null);
            main.postDelayed(()->{
                if (!ticket.equals(pet.ticket)) return;
                pet.ticket = null;
                if (!visible(pet)) return;
                // Once claimed, a write could have committed without its receipt. Never replay it.
                if (!feed) view.careDone(now,"请回应用核对进度",null);
                else if (pet.claimed) view.careDone(now,"尚未收到投喂结果，请先核对手记。","journal");
                else view.careDone(now,"糯米机未响应，此点心尚未投喂。","snacks");
            },CARE_TIMEOUT_MS);
        }

        private void careDone(long issued,String error,String fallback) {
            if (view != this || pet.issued != issued || !visible(pet)) return;
            // A status bubble is replaceable. Do not interrupt a drag, menu or photo prompt.
            if (touching || moving || photoPanel != null || pet.authorized != null || photoTicket != null
                    || (popup != null && !(popup instanceof TextView))) {
                postDelayed(()->careDone(issued,error,fallback),400);
                return;
            }
            if (fallback != null) {
                LinearLayout box = panel(error), actions = row(box);
                button(actions,"知道了",()->{});
                button(actions,"snacks".equals(fallback) ? "去点心铺" : "查看手记",()->open(fallback));
                showPopup(box,true,15000);
                return;
            }
            if (error != null) { say(error); return; }
            String command = pet.command;
            if ("travel".equals(command)) {
                unfold();
                play("wave",1800);
                say("出发啦！回来给你带明信片。");
            } else if ("feed".equals(command)) {
                play(edge == FREE ? (pet.item == 7 ? "snack" : "eatOther") : "peek",1200);
                String message = line("snack");
                say(message != null ? message : "啊呜，好吃！");
            } else if ("settle".equals(command)) say("我回来啦！去手记看看吧。");
            else if ("choice".equals(command)) say("好，就这么办！");
            else say("study".equals(command) ? "我去上课啦！" : "我去打工啦！");
        }


        private String photoTicket;
        private long photoExpiry;
        private String previewTicket;
        private final Runnable restoreReading = this::showReading;

        private void clearPhotoSession() {
            cancelPhoto();
            removeCallbacks(restoreReading);
            if (photoPanel != null) dismissPopup();
            if (popup instanceof MenuCard) ((MenuCard)popup).refreshPhotoButton();
        }

        private void showReading() {
            removeCallbacks(restoreReading);
            if (view != this || pet.authorized == null || popup != null) return;
            if (touching || moving) {
                // Keep the drag path to one window. Restore the line on release.
                postDelayed(restoreReading, 150);
                return;
            }
            if (visible(pet)) bubble(READING, 0, PhotoPanel.READING);
        }

        private void cancelPhoto() {
            previewTicket = null;
            if (photoTicket == null) return;
            photoTicket = null;
            setVisibility(VISIBLE);
        }

        private void pickPhoto() {
            if (view != this || !visible(pet) || !pet.canShare) return;
            if (pet.authorized != null) { showReading(); return; }
            previewTicket = null;
            String ticket = photoTicket = UUID.randomUUID().toString();
            photoExpiry = SystemClock.elapsedRealtime() + 120000;
            try {
                DesktopPetService.this.startActivity(DesktopPetPhotoActivity.launch(DesktopPetService.this, ticket));
                postDelayed(() -> {
                    if (ticket.equals(photoTicket) && getVisibility() == VISIBLE) {
                        cancelPhoto();
                        if (view == this && visible(pet)) say("无法打开系统选图，请检查悬浮窗权限");
                    }
                }, 4000);
                postDelayed(() -> { if (ticket.equals(photoTicket)) cancelPhoto(); }, 120000);
            } catch (RuntimeException unavailable) {
                cancelPhoto();
                say("无法打开系统选图，请稍后重试");
            }
        }

        private void invite(String token) {
            invite(token, true);
        }

        private void invite(String token, boolean canRetry) {
            if (view != this || !visible(pet) || photoTicket != null || pet.authorized != null
                    || pet.shots == null || !pet.shots.pending(token)) return;
            // A new capture supersedes an unopened invitation, never the
            // already selected image or a preview awaiting confirmation.
            if (previewTicket != null || photoPanel == PhotoPanel.PREVIEW) {
                pet.shots.dismiss(token);
                return;
            }
            if (touching || moving || (popup != null && !(popup instanceof TextView) && photoPanel != PhotoPanel.INVITE)) {
                postDelayed(()->invite(token,canRetry),800);
                return;
            }
            if (edge != FREE) play("peek",2550);
            LinearLayout box=panel("刚截的图，可以给我看看吗？");
            LinearLayout options=row(box);
            button(options,"不给看",()->{
                if (pet.shots != null) pet.shots.dismiss(token);
                pet.emit("decline",token);
            });
            button(options,"预览",()->preview(token));
            int remaining = pet.shots == null ? 0 : pet.shots.remainingMs(token);
            if (remaining == 0) return;
            showPopup(box,true,Math.min(15000,remaining),PhotoPanel.INVITE);
            if (!canRetry || view != this) return;
            // The system screenshot UI can temporarily reject or remove the
            // companion window. Retry once, only for this still-pending offer.
            if (photoPanel != PhotoPanel.INVITE || popup == null) {
                postDelayed(() -> invite(token, false), 800);
                return;
            }
            popup.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener() {
                @Override public void onViewAttachedToWindow(View v) {}
                @Override public void onViewDetachedFromWindow(View v) {
                    // Normal dismissal clears popup before removing the view.
                    if (popup == v && photoPanel == PhotoPanel.INVITE)
                        PetView.this.postDelayed(() -> invite(token, false), 800);
                }
            });
        }

        private void preview(String token) {
            DesktopPetScreenshots source=pet.shots;
            if (source == null || !visible(pet)) return;
            previewTicket=token;
            source.read(token,data->{
                if (view != this || !visible(pet) || source != pet.shots || !token.equals(previewTicket)) return;
                if (data == null) { previewTicket=null; say("无法读取此图片，可长按桌宠重新选图"); return; }
                previewImage(token,data,source);
            });
        }

        private boolean previewValid(String token, DesktopPetScreenshots source) {
            return view == this && visible(pet) && pet.canShare && pet.authorized == null &&
                    token.equals(previewTicket) && (source == null || source == pet.shots);
        }

        private void previewImage(String token, String data, DesktopPetScreenshots source) {
                previewTicket=token;
                java.util.concurrent.CompletableFuture.supplyAsync(()->{
                    try {
                        byte[] bytes=Base64.decode(data.substring(data.indexOf(',')+1),Base64.DEFAULT);
                        BitmapFactory.Options options=new BitmapFactory.Options();
                        options.inSampleSize=2;
                        return BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
                    } catch (RuntimeException | OutOfMemoryError invalid) { return null; }
                }).thenAccept(bitmap->main.post(()->{
                    if (!previewValid(token,source)) return;
                    previewTicket=null;
                    if (touching || popup instanceof MenuCard) return;
                    if (bitmap == null) { say("无法预览，未发送"); return; }
                    LinearLayout box=panel("仅分享此图片");
                    ImageView image=new ImageView(getContext());
                    image.setImageBitmap(bitmap);
                    image.setScaleType(ImageView.ScaleType.FIT_CENTER);
                    image.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
                    box.addView(image,-1,Math.max(dp(70),Math.min(dp(214),usable.y/3)));
                    caption(box,"图片交给识图或对话 API，角色会结合私聊回复，可能产生费用。短评存入私聊和手记，原图不存入应用。");
                    LinearLayout options=row(box);
                    button(options,"不给看",()->pet.emit("decline",token));
                    button(options,"发给TA",()->{
                        if (!visible(pet) || !pet.canShare || pet.authorized != null ||
                                (source != null && source != pet.shots)) return;
                        pet.manualShot=source == null;
                        pet.consent=SystemClock.elapsedRealtime();
                        pet.image=data;
                        pet.authorized=token;
                        if (!pet.emit(pet.manualShot ? "photo" : "shot",token)) {
                            pet.forgetImage();
                            say("请回应用检查桌宠设置");
                            return;
                        }
                        if (token.equals(pet.authorized)) {
                            timeOutPhoto();
                            showReading();
                        }
                    });
                    showPopup(box,true,30000,PhotoPanel.PREVIEW);
                }));
        }

        private void reply(String text, String motion) {
            if (!visible(pet) || view != this || pet.authorized != null || photoTicket != null) return;
            if (touching || (popup != null && !(popup instanceof TextView))) {
                postDelayed(()->reply(text,motion),500);
                return;
            }
            boolean failed = text == null || text.isEmpty();
            if (edge != FREE) play("peek",2400);
            else if (failed) play("think",1800);
            else switch (motion == null ? "" : motion) {
                case "idle": play("idle",0); break;
                case "happy": play("happy",900); break;
                case "tilt": play("think",1800); break;
                case "sigh": play("sigh",900); break;
                case "jump": play("jump",1150); break;
                case "observe": play("point",1800); break;
                case "pout": play("pout",800); break;
                case "wave": default: play("wave",1800);
            }
            say(failed ? "识图失败，请回应用检查解锁状态和 API 设置" : text);
        }

        private void showMenu() {
            showPopup(new MenuCard(), true, 25000);
        }

        /**
         * The same dossier, actions and four drawers as PetCardMenu. The
         * window stays attached while switching tabs and changing size. Only
         * the card accepts input, including on short landscape screens.
         */
        private final class MenuCard extends ScrollView {
            static final int PAPER = 0xfffffaf2, INK = 0xff4d392f, SOFT = 0xfff5ede3;
            static final int PRIMARY = 0xff83624f, SELECTED = 0xff4d3629;
            private final LinearLayout content, drawer;
            private final TextView[] tabs = new TextView[4];
            private final String[] pages = {"snacks", "out", "journal", "growth"};
            private final TextView scaleText, shrink, enlarge, tricks;
            private TextView photoButton;
            private String page = "";

            private void refreshPhotoButton() {
                if (photoButton != null) photoButton.setText(pet.authorized == null ? "给TA看图" : READING);
            }

            MenuCard() {
                super(PetView.this.getContext());
                setVerticalScrollBarEnabled(false);
                setOverScrollMode(OVER_SCROLL_NEVER);
                setClipToOutline(true);
                GradientDrawable paper = rounded(PAPER, 18);
                paper.setStroke(Math.max(1,dp(1)),0xffdccbbb);
                setBackground(paper);
                setPadding(dp(1),dp(1),dp(1),dp(1));
                content = stack();
                addView(content, -1, -2);
                dossier(pet.care);
                divider();

                LinearLayout hero = strip(content, 8, 5);
                if (pet.canShare) {
                    photoButton = action(hero, "给TA看图", 1.35f, PRIMARY, PetView.this::pickPhoto);
                    refreshPhotoButton();
                    action(hero, "去私聊", 1, 0xfff5ebdc, () -> open("chat"));
                } else {
                    chip(hero, "自己的桌宠无法借眼", 2, SOFT, null);
                }
                action(hero, edge == FREE ? "贴边藏好" : "展开桌宠", 1, 0xfff8f2e9, () -> {
                    if (edge == FREE) dock(x < .5f ? LEFT : RIGHT);
                    else { unfold(); play("land", 1050); }
                });

                LinearLayout row = strip(content, 8, 0);
                String[] labels = {"点心铺", "出门", "手记", "成长"};
                for (int i=0;i<tabs.length;i++) {
                    String tab = pages[i];
                    tabs[i] = chip(row,labels[i],1,SOFT,()->select(tab));
                    if ("journal".equals(tab)) action(row,"衣柜",1,SOFT,()->open("closet"));
                }
                Care c = pet.care;
                if (c != null && (c.fresh || (c.choiceAt > 0 && System.currentTimeMillis() >= c.choiceAt))) {
                    GradientDrawable dot = rounded(0xffdf8970,3);
                    dot.setSize(dp(6),dp(6));
                    tabs[1].setCompoundDrawablesRelativeWithIntrinsicBounds(null,null,dot,null);
                    tabs[1].setContentDescription("出门，有新动态");
                }
                drawer = stack();
                drawer.setVisibility(GONE);
                drawer.setPadding(dp(8),dp(4),dp(8),dp(2));
                content.addView(drawer,-1,-2);
                LinearLayout tools = strip(content,8,6);
                shrink = chip(tools,"−",.64f,SOFT,()->changeSize(-8));
                shrink.setContentDescription("缩小桌宠");
                scaleText = chip(tools,"",.72f,PAPER,null);
                enlarge = chip(tools,"＋",.64f,SOFT,()->changeSize(8));
                enlarge.setContentDescription("放大桌宠");
                tricks = chip(tools,"逗TA玩",1.36f,SOFT,()->select("tricks"));
                action(tools,"更多",1,SOFT,PetView.this::more).setContentDescription("更多，打开应用内快捷操作");
                action(tools,"收回",1,SOFT,DesktopPetService.this::finishPet);
                changeSize(0);
            }

            private LinearLayout stack() {
                LinearLayout column = new LinearLayout(getContext());
                column.setOrientation(LinearLayout.VERTICAL);
                return column;
            }

            private LinearLayout strip(LinearLayout parent,int sides,int vertical) {
                LinearLayout row = new LinearLayout(getContext());
                row.setGravity(Gravity.CENTER_VERTICAL);
                row.setPadding(dp(sides),dp(vertical),dp(sides),dp(vertical));
                parent.addView(row,-1,-2);
                return row;
            }

            private void divider() {
                View line = new View(getContext());
                line.setBackgroundColor(0xffe8dcd0);
                content.addView(line,-1,Math.max(1,dp(1)));
            }

            private GradientDrawable rounded(int color,int radius) {
                GradientDrawable fill = new GradientDrawable();
                fill.setCornerRadius(dp(radius));
                fill.setColor(color);
                return fill;
            }

            private TextView text(String value,int sp,boolean bold) {
                TextView v = label(value);
                v.setTextColor(INK);
                v.setTextSize(sp);
                v.setMaxLines(1);
                if (bold) v.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
                return v;
            }

            private void dossier(Care c) {
                LinearLayout row = strip(content,10,7);
                row.setGravity(Gravity.TOP);
                LinearLayout left = stack();
                row.addView(left,new LinearLayout.LayoutParams(0,-2,1.12f));
                LinearLayout title = strip(left,0,0);
                title.addView(text("随行桌宠",13,true),-2,-2);
                TextView badge = text(c!=null && !c.title.isEmpty()?c.title:"初来乍到",11,false);
                badge.setPadding(dp(5),0,0,0);
                title.addView(badge,-2,-2);
                TextView coins = text(c==null?"":("团子币 "+c.coins),11,false);
                coins.setPadding(0,dp(3),0,dp(3));
                left.addView(coins,-2,-2);
                String state = c==null || c.task.isEmpty() ? (c!=null && c.fresh?"收到新明信片！":"闲逛中") : c.task;
                TextView status = text(state,10,false);
                status.setBackground(rounded(0xfff0e5d5,7));
                status.setPadding(dp(6),dp(2),dp(6),dp(2));
                left.addView(status,-2,-2);

                LinearLayout meters = stack();
                row.addView(meters,new LinearLayout.LayoutParams(0,-2,.94f));
                meter(meters,"心情",c==null?-1:c.mood,0xffde9298);
                meter(meters,"饱食",c==null?-1:c.satiety,0xffd6a667);
                meter(meters,"元气",c==null?-1:c.energyAt(System.currentTimeMillis()),0xff88b7a2);
                TextView close = text("×",19,false);
                close.setGravity(Gravity.TOP | Gravity.END);
                close.setContentDescription("收起快捷操作");
                close.setOnClickListener(v -> { if (popup==this) dismissPopup(); });
                row.addView(close,dp(30),dp(34));
            }

            private void meter(LinearLayout column,String name,int amount,int color) {
                LinearLayout row = strip(column,0,1);
                row.addView(text(name,10,true),dp(30),-2);
                LinearLayout track = new LinearLayout(getContext());
                track.setBackground(rounded(0xffece3da,3));
                track.setWeightSum(100);
                View fill = new View(getContext());
                fill.setBackground(rounded(color,3));
                track.addView(fill,new LinearLayout.LayoutParams(0,-1,Math.min(100,Math.max(0,amount))));
                row.addView(track,new LinearLayout.LayoutParams(0,dp(5),1));
                row.addView(text(amount<0?"–":String.valueOf(amount),10,true),dp(27),-2);
            }

            private void paintChip(TextView item,int color) {
                item.setTextColor(color==PRIMARY || color==SELECTED ? PAPER : INK);
                item.setBackground(new RippleDrawable(android.content.res.ColorStateList.valueOf(0x3072543a),
                        rounded(color,8),null));
            }

            private TextView chip(LinearLayout row,String value,float weight,int color,Runnable press) {
                TextView item = text(value,12,true);
                item.setMaxLines(2);
                item.setMinHeight(dp(34));
                item.setPadding(dp(2),dp(3),dp(2),dp(3));
                paintChip(item,color);
                if (press!=null) item.setOnClickListener(v->{
                    if (popup!=this || view!=PetView.this || pet!=requested || !mayShow()) return;
                    renewTimeout();
                    press.run();
                });
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0,-2,weight);
                if (row.getChildCount()>0) lp.leftMargin=dp(4);
                row.addView(item,lp);
                return item;
            }

            private TextView action(LinearLayout row,String value,float weight,int color,Runnable run) {
                return chip(row,value,weight,color,()->{
                    dismissPopup();
                    run.run();
                });
            }

            private void renewTimeout() {
                PetView.this.removeCallbacks(dismiss);
                PetView.this.postDelayed(dismiss,25000);
            }

            void measureCard() {
                int w = Math.max(1,Math.min(dp(324),usable.x-dp(12)));
                int room = Math.max(layout.y,usable.y-layout.y-layout.height)-dp(12);
                int h = Math.min(usable.y,Math.max(dp(172),room));
                measure(MeasureSpec.makeMeasureSpec(w,MeasureSpec.EXACTLY),
                        MeasureSpec.makeMeasureSpec(h,MeasureSpec.AT_MOST));
            }

            private void changeSize(int delta) {
                if (delta!=0) resize(delta);
                scaleText.setText(String.valueOf(pet.scale>0?pet.scale:pet.dp));
                shrink.setEnabled(pet.scale>0?pet.scale>52:pet.dp>40);
                enlarge.setEnabled(pet.scale>0?pet.scale<140:pet.dp<360);
                shrink.setAlpha(shrink.isEnabled()?1:.48f);
                enlarge.setAlpha(enlarge.isEnabled()?1:.48f);
                if (delta!=0) resizeWindow();
            }

            private void resizeWindow() {
                if (popup!=this) return;
                measureCard();
                popupLayout.width=getMeasuredWidth();
                popupLayout.height=getMeasuredHeight();
                positionPopup();
                try { manager.updateViewLayout(this,popupLayout); }
                catch (RuntimeException removed) { dismissPopup(); }
            }

            private void select(String tab) {
                page=page.equals(tab)?"":tab;
                String active=("travel".equals(page)||"work".equals(page)||"study".equals(page))?"out":page;
                for (int i=0;i<tabs.length;i++) {
                    boolean chosen=pages[i].equals(active);
                    tabs[i].setSelected(chosen);
                    paintChip(tabs[i],chosen?SELECTED:SOFT);
                }
                paintChip(tricks,"tricks".equals(page)?SELECTED:SOFT);
                drawer.removeAllViews();
                drawer.setVisibility(page.isEmpty()?GONE:VISIBLE);
                if ("tricks".equals(page)) actions();
                else if (!page.isEmpty()) care();
                resizeWindow();
                if (!page.isEmpty()) post(()->{
                    if (popup==this) scrollTo(0,Math.max(0,drawer.getBottom()-getHeight()+dp(6)));
                });
            }

            private void note(String value) {
                TextView label=text(value,12,false);
                label.setMaxLines(4);
                label.setPadding(dp(4),dp(4),dp(4),dp(4));
                drawer.addView(label,-1,-2);
            }

            private void care() {
                Care c=pet.care;
                if ("journal".equals(page)) {
                    note("手记仅在糯米机内查看");
                    action(strip(drawer,0,2),"打开手记",1,SOFT,()->open("journal"));
                } else if (c==null) {
                    note("请回到应用确认伙伴状态");
                    action(strip(drawer,0,2),"打开伙伴菜单",1,SOFT,PetView.this::more);
                } else if ("growth".equals(page)) {
                    note(c.skills);
                    action(strip(drawer,0,2),"查看称号与成长",1,SOFT,()->open("growth"));
                } else if ("out".equals(page)) {
                    long now=System.currentTimeMillis();
                    if (c.ends>0 && c.ends<=now) {
                        dismissPopup();
                        requestCare("settle",0,0);
                        return;
                    }
                    if (c.ends>0) {
                        note(c.task+" · 还有 "+((c.ends-now+59999)/60000)+" 分钟");
                        if (c.choiceAt>0 && now>=c.choiceAt) {
                            for (int i=0;i<c.choices.length;i++) {
                                final int index=i;
                                action(strip(drawer,0,2),c.choices[i],1,SOFT,()->requestCare("choice",index,0));
                            }
                        }
                    } else {
                        LinearLayout options=strip(drawer,0,2);
                        chip(options,"旅行",1,SOFT,()->select("travel"));
                        chip(options,"打工",1,SOFT,()->select("work"));
                        chip(options,"学习",1,SOFT,()->select("study"));
                    }
                    if (c.ends>0 || c.fresh)
                        action(strip(drawer,0,2),"行程与明信片",1,SOFT,()->open("outing"));
                } else if ("travel".equals(page)) {
                    note("独自旅行 · 15 或 30 分钟\n带上"+c.bag+"，回来带明信片。本次旅行不调用 API 写信。");
                    action(strip(drawer,0,2),"出发 · "+(c.price==0?"免费":c.price+" 团子币"),1,PRIMARY,()->requestCare("travel",0,c.price));
                    LinearLayout more=strip(drawer,0,2);
                    chip(more,"返回",1,SOFT,()->select("out"));
                    action(more,"换行囊或约伴",1,SOFT,()->open("outing"));
                } else {
                    String kind=page;
                    boolean food="snacks".equals(kind);
                    String[] labels=food?c.food:"study".equals(kind)?c.study:c.work;
                    LinearLayout row=null;
                    for (int i=0;i<labels.length;i++) {
                        final int index=i;
                        if (i%2==0) row=strip(drawer,0,2);
                        action(row,labels[i],1,SOFT,()->requestCare(food?"feed":kind,index,food?c.costs[index]:0));
                    }
                }
            }

            private void actions() {
                LinearLayout top=strip(drawer,0,2),bottom=strip(drawer,0,2),docked=strip(drawer,0,2);
                action(top,"挥手",1,SOFT,()->perform("wave","hello",2250));
                action(top,"摸头",1,SOFT,()->perform("pat","pat",2200));
                action(top,"蹦一下",1,SOFT,()->perform("jump","pat",1100));
                action(top,"晕乎乎",1,SOFT,()->perform("dizzy","dizzy",1950));
                action(bottom,"想想",1,SOFT,()->perform("think",null,2450));
                action(bottom,"伸腰",1,SOFT,()->perform("stretch",null,2350));
                action(bottom,"指一指",1,SOFT,()->perform("point",null,1900));
                action(bottom,"stay".equals(pet.roamMode)?"踏步":"走走",1,SOFT,PetView.this::startWalk);
                action(docked,"探头",1,SOFT,()->{
                    if (edge==FREE) dock(BOTTOM);
                    play("peek",2550);
                });
                action(docked,"趴睡",1,SOFT,()->atBottom("doze",true));
                action(docked,"敲敲",1,SOFT,()->atBottom("hideTap",true));
                chip(docked,"返回",1,SOFT,()->select(""));
            }
        }

        private final Runnable observe = new Runnable() {
            @Override public void run() {
                if (view != PetView.this || !pet.lines.containsKey("observe")) return;
                if (!taskActive() && !touching && (edge == FREE || edge == BOTTOM) && duration == 0 && popup == null && mayShow()) {
                    if (edge == FREE) play("wave", 2250);
                    speak("observe");
                }
                scheduleObserve();
            }
        };

        private void scheduleObserve() {
            removeCallbacks(observe);
            if (pet.lines.containsKey("observe")) postDelayed(observe, 60000);
        }

        private final Runnable stretchOnReturn = this::stretchAfterReturn;
        private void stretchAfterReturn() {
            if (view != this || touching || !mayShow() || edge != FREE || duration > 0
                    || popup != null || taskActive() || !ValueAnimator.areAnimatorsEnabled()) return;
            pet.lastAct = "stretch";
            play("stretch", 2350);
        }

        private void startWalk() {
            unfold();
            ThreadLocalRandom random = ThreadLocalRandom.current();
            int dir = x < .23f ? 1 : x > .77f ? -1 : random.nextBoolean() ? 1 : -1;
            walkX = x;
            walkY = y;
            boolean stay = "stay".equals(pet.roamMode) || !ValueAnimator.areAnimatorsEnabled();
            goalX = stay ? x : Math.max(.05f, Math.min(.95f, x + dir * (.11f + random.nextFloat() * .16f)));
            goalY = stay ? y : "edge".equals(pet.roamMode) ? .92f
                    : Math.max(.18f, Math.min(.92f, y + (random.nextFloat() - .5f) * .1f));
            pet.lastAct = "walk";
            walkDirection = stay ? 0 : dir;
            play("walk", 2200);
            if (!stay && !playing()) postOnAnimation(walkStep);
        }

        // Interrupt a stroll at its last painted location, never jump to the old destination.
        private final Runnable walkStep = new Runnable() {
            @Override public void run() {
                if (view != PetView.this || !"walk".equals(action) || touching || popup != null
                        || !ValueAnimator.areAnimatorsEnabled()) return;
                float t = Math.min(1, (SystemClock.uptimeMillis() - began) / 1850f);
                float progress = t * t * (3 - 2 * t);
                x = walkX + (goalX - walkX) * progress;
                y = walkY + (goalY - walkY) * progress;
                applyPosition();
                if (t < 1) postOnAnimation(this);
            }
        };

        private void scheduleIdle() {
            removeCallbacks(idle);
            if ((edge != FREE && edge != BOTTOM) || !ValueAnimator.areAnimatorsEnabled() || taskActive()) return;
            long now = SystemClock.uptimeMillis();
            ThreadLocalRandom random = ThreadLocalRandom.current();
            if (nextAct <= 0) {
                int max = edge == BOTTOM && nextAct < 0 ? 30000 : 60000;
                nextAct = now + random.nextInt(20000, max + 1);
            }
            long delay = nextAct - now;
            if (edge == FREE && !playing()) delay = Math.min(delay, random.nextInt(3000, 6200));
            postDelayed(idle, Math.max(400, delay));
        }

        private final Runnable idle = new Runnable() {
            @Override public void run() {
                if (view != PetView.this || !ValueAnimator.areAnimatorsEnabled()
                        || (edge != FREE && edge != BOTTOM) || !mayShow() || taskActive()) return;
                if (touching || moving || popup != null || duration > 0) {
                    postDelayed(this, 1000);
                    return;
                }
                if (SystemClock.uptimeMillis() < nextAct) {
                    if (edge == FREE) play("blink", 135);
                    else scheduleIdle();
                    return;
                }
                nextAct = 0;
                ThreadLocalRandom random = ThreadLocalRandom.current();
                long now = SystemClock.uptimeMillis();
                String name = tiredAct(pet.care, System.currentTimeMillis(), now - lastInteraction >= 90000,
                        edge == BOTTOM, pet.lastAct, random::nextDouble);
                if (name == null && edge == FREE && !"stay".equals(pet.roamMode) && !"walk".equals(pet.lastAct)
                        && random.nextFloat() < .27f) {
                    startWalk();
                    return;
                }
                if (name == null) {
                    String[] choices = edge == BOTTOM ? BOTTOM_ACTS : STANDING_ACTS;
                    do { name = choices[random.nextInt(choices.length)]; } while (name.equals(pet.lastAct));
                }
                if ("doze".equals(name)) lastInteraction = now;
                pet.lastAct = name;
                if (edge == BOTTOM) {
                    atBottom(name, false);
                    return;
                }
                switch (name) {
                    case "wave":
                        play(name, 2250);
                        if (pet.lines.containsKey("observe")) speak("hello");
                        break;
                    case "doze":
                        play(name, 4000);
                        if (pet.lines.containsKey("observe")) speak("sleepy");
                        break;
                    case "stretch": play(name, 2350); break;
                    case "think": play(name, 2450); break;
                    case "sigh": play(name, 900); break;
                    default: play(name, 1100);
                }
            }
        };

        private boolean eating() {
            return "snack".equals(action) || "eatOther".equals(action);
        }

        // One completion path for both the live cue and PNG timeout. A new
        // gesture replaces the action and cancels the follow-up with it.
        private void finishAction() {
            if (eating() && edge == FREE && !touching && photoPanel == null && pet.authorized == null
                    && ValueAnimator.areAnimatorsEnabled()) play("jump", 1100);
            else play("idle", 0);
        }

        private final Runnable settle = this::finishAction;

        private void stopAction() {
            removeCallbacks(settle);
            removeCallbacks(idle);
            removeCallbacks(walkStep);
            action = "idle";
            duration = 0;
        }

        private void play(String name, int ms) {
            if (view != this) return;
            stopAction();
            action = name;
            began = SystemClock.uptimeMillis();
            // The shared player signals one-shots when its authored timeline
            // ends. A lost signal must never strand a pet in a busy state.
            if (playing() && ms > 0 && !"hang".equals(name)) ms = 8500;
            duration = ms;
            measurePose();
            applyPosition();
            invalidate();
            if (ms > 0) postDelayed(settle, ms);
            else scheduleIdle();
        }

        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            if (pet.look != null) post(this::loadPlayer);
            syncBreathing();
            nextAct = -1;
            lastInteraction = SystemClock.uptimeMillis();
            boolean returning = pet.returning;
            pet.returning = false;
            if (pet.authorized != null) {
                // Back from the app or summoned. Restore the status only.
                main.removeCallbacks(expireReading);
                main.post(expireReading);
                post(restoreReading);
            } else if (returning) {
                postDelayed(stretchOnReturn, 150);
            }
            scheduleIdle();
            scheduleObserve();
            scheduleReturn();
        }

        @Override protected void onDetachedFromWindow() {
            stopBreathing();
            super.onDetachedFromWindow();
            // hide() clears view first. On an external detach wait for the
            // window manager to finish removing this exact view before repair.
            if (view == this) main.post(() -> {
                if (view == this && !isAttachedToWindow()) windowLost();
            });
        }

        void cancelCallbacks() {
            disposePlayer();
            stopBreathing();
            removeCallbacks(restoreReading);
            removeCallbacks(returned);
            stopAction();
            endDrag();
            removeCallbacks(hold);
            removeCallbacks(stretchOnReturn);
            removeCallbacks(observe);
            dismissPopup();
        }

        private Frame frame(String pose, String fallback) {
            Frame frame = pet.frames.get(pose);
            if (frame == null) frame = pet.frames.get(fallback);
            return frame != null ? frame : pet.frames.get("idle");
        }

        private Frame pose(long elapsed, float t) {
            if (edge != FREE) {
                boolean out = t >= .04f && t < .96f;
                if (edge != BOTTOM) return out ? frame("peekOut", "peek") : frame("peek", "idle");
                if (!out) return frame("hideChat", "idle");
                if ("doze".equals(action)) return frame("doze", "hideChat");
                if ("hideTap".equals(action) && t > .34f && t < .77f && elapsed % 430 < 215)
                    return frame("hideTap", "hideChat");
                return frame("hideOut", "hideChat");
            }
            if (moving) return pet.lift.at(elapsed);
            switch (action) {
                case "snack": case "eatOther":
                case "happy": return frame(t < .19f ? "touchIn" : t > .76f ? "touchOut" : "happy", "happy");
                case "doze": return frame("doze", "blink");
                case "pout": case "sigh": return frame(t < .85f ? "blink" : "idle", "idle");
                case "land": return frame(t < .28f ? "land" : t < .71f ? "landUp" : "idle", "idle");
                case "pat": return pet.pat.at(elapsed);
                case "dizzy": return frame(t < .87f ? "dizzy" : "blink", "blink");
                case "wave": return pet.wave.at(elapsed);
                case "walk": return t >= .84f ? frame("idle", "idle") : pet.walk.at(elapsed);
                case "jump": return t < .17f || t >= .79f ? frame("land", "idle") : frame("jump", "happy");
                case "think": case "stretch": case "point":
                    return t < .1f || t > .89f ? frame("idle", "idle") : frame(action, "idle");
                default: return frame(action, "idle");
            }
        }

        @Override protected void onDraw(Canvas canvas) {
            if (playing()) {
                if (!skiff.isEmpty()) {
                    canvas.save();
                    canvas.translate(-crop.left,-crop.top);
                    canvas.drawBitmap(PaperSkiff.SAIL, null, skiff, paint);
                    canvas.restore();
                }
                return;
            }
            canvas.save();
            drawFrames(canvas);
            canvas.restore();
        }

        @Override protected void dispatchDraw(Canvas canvas) {
            super.dispatchDraw(canvas);
            if (playing() && !skiff.isEmpty()) {
                canvas.save();
                canvas.translate(-crop.left,-crop.top);
                canvas.drawBitmap(PaperSkiff.BOW, null, skiff, paint);
                canvas.restore();
            }
        }

        private void drawFrames(Canvas canvas) {
            // Anchor the whole body and sampled limbs to the same vsync even
            // when the input or relayout phase of one frame runs late.
            long now = getDrawingTime();
            long elapsed = Math.max(0L, now - (moving ? lifted : began));
            boolean animate = ValueAnimator.areAnimatorsEnabled();
            float t = duration == 0 ? 0 : animate ? Math.min(1f, elapsed / (float) duration) : .5f;
            Frame frame = pose(animate ? elapsed : 0, t);
            if (edge == RIGHT || ("walk".equals(action) && goalX < walkX) || ("point".equals(action) && x > .5f)) {
                canvas.translate(getWidth(), 0);
                canvas.scale(-1, 1);
            }
            if (moving) {
                // The larger lift window may reach an edge before the painted
                // body does. Keep tracking inside that last strip of padding.
                canvas.translate(Math.round(rangeX * x) - rest.left - layout.x,
                        Math.round(rangeY * y) - rest.top - layout.y);
            } else canvas.translate(-crop.left, -crop.top);
            if (animate && moving) {
                float left = Math.max(0, 1 - elapsed / 135f);
                canvas.translate(revealX * left * left, revealY * left * left);
                canvas.rotate((float) (5 * Math.sin(elapsed * 2 * Math.PI / pet.lift.period)), gripX, gripY);
                postInvalidateOnAnimation();
            }
            if (!skiff.isEmpty()) {
                canvas.drawBitmap(PaperSkiff.SAIL, null, skiff, paint);
                canvas.save();
                canvas.translate(seatX, seatY);
                canvas.scale(.8f, .8f);
            }
            if (animate && !moving) {
                float middle = rest.exactCenterX();
                float feet = rest.bottom;
                float beat = (float) Math.sin(Math.PI * t);
                if (edge != FREE && duration > 0) {
                    // Slide from the same resting cut line as the rolled-up pose.
                    float peek = Math.max(0, Math.min(1, (Math.min(t, 1 - t) - .04f) * 4.5f));
                    float travel = (1 - peek * peek * (3 - 2 * peek)) * peekTravel;
                    if (peek == 0 && pet.frames.containsKey(edge == BOTTOM ? "hideChat" : "peek")) travel = 0;
                    if (edge == BOTTOM) {
                        if ("doze".equals(action)) travel += size * .012f * (1 + Math.sin(t * Math.PI * 4));
                        canvas.translate(0, travel);
                    } else {
                        canvas.translate(-travel, 0);
                        canvas.rotate(3 * beat, crop.left, crop.exactCenterY());
                    }
                } else if ("walk".equals(action)) {
                    if (t < .84f) {
                        float pace = Math.min(1f, Math.min(t, .84f - t) * 12);
                        double step = Math.cos(elapsed * 2 * Math.PI / pet.walk.period);
                        canvas.translate(0, (float) (-size * .019 * pace * Math.abs(step)));
                    }
                } else if ("jump".equals(action)) {
                    float height = (float) Math.max(0, Math.sin((t - .17f) * Math.PI / .62f));
                    canvas.translate(0, -size * .045f * height);
                } else if ("think".equals(action) || "point".equals(action)) {
                    canvas.rotate(4 * beat, middle, feet);
                } else if ("stretch".equals(action)) {
                    canvas.scale(1 - beat * .025f, 1 + beat * .035f, middle, feet);
                } else if ("sigh".equals(action) || "doze".equals(action)) {
                    canvas.scale(1, 1 - beat * .06f, middle, feet);
                } else if ("pout".equals(action)) {
                    canvas.translate((float)(size * .025 * beat * Math.sin(8 * Math.PI * t)), 0);
                } else if ("happy".equals(action) || eating()) {
                    canvas.translate(0, (float) (-size * .036 * Math.abs(Math.sin(2 * Math.PI * t))));
                } else if ("land".equals(action) || "pat".equals(action)) {
                    float press = (float) (.057 * Math.sin(Math.PI * t * 4) * (1 - t));
                    canvas.scale(1 + press, 1 - press, middle, feet);
                } else if ("wave".equals(action) || "dizzy".equals(action)) {
                    double tilt = "wave".equals(action)
                            ? 3 * Math.sin(elapsed * 2 * Math.PI / pet.wave.period)
                            : 7 * Math.sin(8 * Math.PI * t);
                    canvas.rotate((float) (tilt * beat), middle, feet);
                } else if (edge == FREE && "idle".equals(action) && !isHardwareAccelerated()) {
                    // Software-only windows cannot reuse a display list.
                    canvas.scale(1, (float) (1 - .006 * (1 + Math.sin(now * Math.PI / 1500))), middle, feet);
                    postInvalidateDelayed(32);
                }
                if (duration > 0 && !"blink".equals(action)) postInvalidateOnAnimation();
            }
            float unit = size / (float)frame.side;
            Rect box = frame.bounds;
            frameTarget.set(unit*box.left,unit*box.top,unit*box.right,unit*box.bottom);
            canvas.drawBitmap(frame.bitmap, null, frameTarget, paint);
            if (!skiff.isEmpty()) {
                canvas.restore();
                canvas.drawBitmap(PaperSkiff.BOW, null, skiff, paint);
            }
        }
    }
}
