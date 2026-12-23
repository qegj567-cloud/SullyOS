package com.aetheros.simulator;

import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.webkit.WebViewFeature;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** One local pet, explicitly started by the user. The service owns the in-memory frames. */
@CapacitorPlugin(name = "DesktopPet")
public final class DesktopPetPlugin extends Plugin {
    private static final String[] POSES = allowedPoses();

    private static String[] allowedPoses() {
        ArrayList<String> names = new ArrayList<>();
        Collections.addAll(names, "idle", "blink", "happy", "touchIn", "touchOut", "land", "landUp",
                "peek", "peekOut", "hideChat", "hideOut", "dizzy", "think", "stretch", "jump",
                "point", "doze", "hideTap");
        for (String name : new String[]{"lift", "wave", "pat", "walk"})
            Collections.addAll(names, DesktopPetService.Cycle.denseKeys(name));
        return names.toArray(new String[0]);
    }
    private static final String[] REACTIONS = {"hello", "pat", "lift", "release", "dizzy", "observe",
            "pout", "sleepy", "wake", "snack"};
    private static final int LEGACY_SIDE = 256, MAX_SIDE = 576;
    private static final int MAX_BASE64_LENGTH = 1024 * 1024;
    private static final int MAX_HD_CHARS = 12 * 1024 * 1024;
    // Kept on the main thread. A stop or pause cancels a pending handoff.
    private boolean resumed;
    private int generation;

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        resumed = true;
        if (Build.VERSION.SDK_INT >= 26) DesktopPetService.setForeground(true);
    }

    @Override
    protected void handleOnPause() {
        resumed = false;
        generation++;
        super.handleOnPause();
    }

    @Override
    protected void handleOnStop() {
        if (Build.VERSION.SDK_INT >= 26) DesktopPetService.setForeground(false);
        super.handleOnStop();
    }

    private boolean trustedPage() {
        // Capacitor's legacy JavascriptInterface does not isolate subframes.
        if (getActivity().isDestroyed() || getActivity().isFinishing()
                || bridge.getConfig().isUsingLegacyBridge()
                || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                || bridge.getServerUrl() != null
                || !bridge.getAllowedOriginRules().equals(Collections.singleton("https://localhost"))) return false;
        String url = bridge.getWebView().getUrl();
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        if (!"https".equals(uri.getScheme()) || !"localhost".equals(uri.getEncodedAuthority())) return false;
        String path = uri.getEncodedPath();
        return "".equals(path) || "/".equals(path) || "/index.html".equals(path)
                || "/canary/".equals(path) || "/canary/index.html".equals(path);
    }

    private void onMain(PluginCall call, boolean needsForeground, Runnable action) {
        bridge.executeOnMainThread(() -> {
            try {
                if (Build.VERSION.SDK_INT < 26 || !trustedPage()) {
                    call.resolve(status(false, false, null));
                } else if (needsForeground && !resumed) {
                    call.reject("请回到应用前台后再试", "NOT_FOREGROUND");
                } else {
                    action.run();
                }
            } catch (RuntimeException error) {
                call.reject("系统桌宠操作失败，请检查悬浮窗权限后重试", "OVERLAY_FAILED");
            }
        });
    }

    private static JSObject status(boolean supported, boolean granted, String id) {
        JSObject result = new JSObject();
        result.put("supported", supported);
        result.put("granted", granted);
        result.put("activePetId", id == null ? JSONObject.NULL : id);
        if (id != null && DesktopPetService.scalePx() > 0)
            result.put("scalePx", DesktopPetService.scalePx());
        return result;
    }

    private int frameSideLimit() {
        android.app.ActivityManager manager=getContext().getSystemService(android.app.ActivityManager.class);
        if (manager==null || manager.isLowRamDevice() || manager.getMemoryClass()<128) return LEGACY_SIDE;
        android.app.ActivityManager.MemoryInfo info=new android.app.ActivityManager.MemoryInfo();
        manager.getMemoryInfo(info);
        long spare=info.availMem-info.threshold;
        if (info.lowMemory || spare<=48L*1024*1024) return LEGACY_SIDE;
        if (manager.getMemoryClass()>=256 && spare>160L*1024*1024) return MAX_SIDE;
        if (manager.getMemoryClass()>=192 && spare>96L*1024*1024) return 480;
        return 384;
    }

    private JSObject currentStatus() {
        boolean granted = Settings.canDrawOverlays(getContext());
        String id = DesktopPetService.activePetId();
        if (!granted && id != null) {
            DesktopPetService.stop(getContext());
            id = null;
        }
        JSObject result = status(true, granted, id);
        result.put("extendedReactions", true);
        result.put("persistentScreenshots", true);
        result.put("canChangeLook", true);
        if (granted) {
            int limit=frameSideLimit();
            result.put("livePuppet",limit>LEGACY_SIDE);
            result.put("denseFrames",limit>LEGACY_SIDE);
            result.put("frameSideLimit",limit);
            result.put("frameDensity",getContext().getResources().getDisplayMetrics().density);
        }
        DesktopPetService.status(result);
        return result;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        onMain(call, false, () -> call.resolve(currentStatus()));
    }

    // Side-docked pets live in the WebView. Without a grip, an inward
    // pull can become Back (particularly while the IME is visible).
    @PluginMethod public void setPetGrips(PluginCall call) {
        onMain(call, false, () -> {
            if (Build.VERSION.SDK_INT >= 29) {
                android.webkit.WebView view = bridge.getWebView();
                float dp = view.getResources().getDisplayMetrics().density;
                JSONArray list = call.getData().optJSONArray("grips");
                ArrayList<Rect> grips = new ArrayList<>();
                for (int i=0; list != null && i<Math.min(3,list.length()); i++) {
                    JSONObject item = list.optJSONObject(i);
                    if (item == null) continue;
                    Rect grip = new Rect(item.optInt("left"),item.optInt("top"),
                            item.optInt("right"),item.optInt("bottom"));
                    if (!grip.intersect(0,0,view.getWidth(),view.getHeight())) continue;
                    int strip = Math.round(32 * dp);
                    if (grip.left < strip) grip.right = Math.min(grip.right,strip);
                    else if (grip.right > view.getWidth()-strip)
                        grip.left = Math.max(grip.left,view.getWidth()-strip);
                    else continue;
                    int half = Math.round(48 * dp), center = grip.centerY();
                    grip.top = Math.max(grip.top,center-half);
                    grip.bottom = Math.min(grip.bottom,center+half);
                    grips.add(grip);
                }
                view.setSystemGestureExclusionRects(grips);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        onMain(call, true, () -> {
            JSObject before = currentStatus();
            if (!before.optBoolean("granted")) {
                Intent settings = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.fromParts("package", getContext().getPackageName(), null));
                getActivity().startActivity(settings);
            }
            // The page queries again on resume. Granting permission alone never starts a pet.
            call.resolve(before);
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        onMain(call, false, () -> {
            generation++;
            DesktopPetService.stop(getContext());
            call.resolve(currentStatus());
        });
    }

    private static int dimension(PluginCall call, String key, int min, int max) {
        Object raw = call.getData().opt(key);
        if (!(raw instanceof Number)) return -1;
        int value = ((Number) raw).intValue();
        return value >= min && value <= max && ((Number) raw).doubleValue() == value ? value : -1;
    }

    private static String roamMode(PluginCall call) {
        String mode = call.getString("roamMode");
        return "stroll".equals(mode) || "edge".equals(mode) ? mode : "stay";
    }

    @PluginMethod
    public void consumeMenu(PluginCall call) {
        onMain(call, false, () -> {
            JSObject result = new JSObject();
            String tab = DesktopPetService.consumeMenu(call.getString("petId"));
            result.put("open", tab != null && !"pick".equals(tab));
            if ("pick".equals(tab)) result.put("screenshot", "pick");
            else if (tab != null && !"menu".equals(tab)) result.put("tab",tab);
            call.resolve(result);
        });
    }

    boolean command(String petId,String kind,String ticket) {
        try {
            if (!trustedPage() || !hasListeners("petCommand")) return false;
            JSObject command = new JSObject();
            command.put("petId",petId);
            command.put("ticket",ticket);
            command.put("kind",kind);
            notifyListeners("petCommand",command);
            return true;
        } catch (RuntimeException detached) { return false; }
    }

    @PluginMethod public void care(PluginCall call) {
        onMain(call,false,()->{
            DesktopPetService.care(call.getString("petId"),this,Boolean.TRUE.equals(call.getBoolean("canShare")),
                    call.getData().optJSONObject("state"));
            call.resolve();
        });
    }

    @PluginMethod public void claim(PluginCall call) {
        onMain(call,false,()->call.resolve(DesktopPetService.claim(call.getString("petId"),call.getString("ticket"))));
    }

    @PluginMethod public void finishCare(PluginCall call) {
        onMain(call,false,()->{
            DesktopPetService.finishCare(call.getString("petId"),call.getString("ticket"),
                    call.getData().optJSONObject("state"),call.getString("error"));
            call.resolve();
        });
    }

    @PluginMethod public void screenshots(PluginCall call) {
        boolean restore = Boolean.TRUE.equals(call.getBoolean("restore"));
        onMain(call,!restore,()->{
            boolean enable = Boolean.TRUE.equals(call.getBoolean("enabled"));
            String id = call.getString("petId");
            String scope = call.getString("scope");
            if (restore) {
                // This path never opens the picker, including on permission loss.
                Uri folder = DesktopPetScreenshots.savedFolder(getContext(),scope);
                if (folder == null) {
                    JSObject response = currentStatus();
                    response.put("folderMissing",true);
                    call.resolve(response);
                } else {
                    DesktopPetService.watch(getContext(),id,folder,true,ok->call.resolve(currentStatus()));
                }
                return;
            }
            // Removing a different local user must not touch the active pet's observer.
            if (!enable && id == null && (DesktopPetService.activePetId() == null
                    || Boolean.TRUE.equals(call.getBoolean("forgetOnly")))) {
                DesktopPetScreenshots.forgetFolder(getContext(),scope);
                call.resolve(currentStatus());
                return;
            }
            if (!DesktopPetService.folder(id,enable)) {
                call.reject("请先开启角色桌宠"); return;
            }
            if (!enable) {
                DesktopPetScreenshots.forgetFolder(getContext(),scope);
                call.resolve(currentStatus());
                return;
            }
            try {
                startActivityForResult(call, DesktopPetScreenshots.picker(), "folderSelected");
            } catch (RuntimeException unavailable) {
                DesktopPetService.folder(id,false);
                call.reject("请长按桌宠，手动选择图片");
            }
        });
    }

    @ActivityCallback private void folderSelected(PluginCall call,ActivityResult result) {
        if (call == null) return;
        String id = call.getString("petId");
        Uri folder = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != android.app.Activity.RESULT_OK || folder == null) {
            DesktopPetService.folder(id,false);
            JSObject response = currentStatus();
            response.put("cancelled",true);
            call.resolve(response);
        } else if (!trustedPage() || !DesktopPetScreenshots.validFolder(folder)) {
            DesktopPetService.folder(id,false);
            call.reject("请选择本机的截图文件夹");
        } else {
            DesktopPetService.watch(getContext(),id,folder,false,ok->{
                if (!ok) { call.reject("无法监听这个目录，请改用手动选图"); return; }
                JSObject response = currentStatus();
                response.put("folderSaved", DesktopPetScreenshots.rememberFolder(getContext(),call.getString("scope"),folder));
                call.resolve(response);
            });
        }
    }

    @PluginMethod public void readScreenshot(PluginCall call) {
        onMain(call,false,()->{
            String image = DesktopPetService.readScreenshot(call.getString("petId"),call.getString("ticket"));
            JSObject result = new JSObject();
            if (image != null) result.put("image",image);
            call.resolve(result);
        });
    }

    @PluginMethod public void finishScreenshot(PluginCall call) {
        onMain(call,false,()->{
            DesktopPetService.finishScreenshot(call.getString("petId"),call.getString("ticket"),call.getString("line"),call.getString("motion"));
            call.resolve();
        });
    }

    @PluginMethod
    public void update(PluginCall call) {
        onMain(call, false, () -> {
            String id = call.getString("petId");
            int size = dimension(call, "sizeDp", 40, 360);
            int scale = dimension(call, "scalePx", 52, 140);
            if (id == null || size < 0 || scale < 0) {
                call.reject("请检查桌宠与尺寸", "INVALID_PET");
                return;
            }
            try {
                DesktopPetService.update(id, size, scale, roamMode(call), decodeLines(call.getData().opt("lines")));
            } catch (IllegalArgumentException invalid) {
                call.reject("请检查桌宠台词", "INVALID_LINES");
                return;
            }
            call.resolve(currentStatus());
        });
    }

    @PluginMethod
    public void start(PluginCall call) {
        handoffAppearance(call, false);
    }

    @PluginMethod
    public void changeLook(PluginCall call) {
        handoffAppearance(call, true);
    }

    private void handoffAppearance(PluginCall call, boolean replace) {
        // Starting a service is foreground-only. A wardrobe save may finish
        // after Home, but can only update its own still-running session.
        onMain(call, !replace, () -> {
            String id = call.getString("petId");
            int size = dimension(call, "sizeDp", 40, 360);
            int scale = call.getData().has("scalePx") ? dimension(call, "scalePx", 52, 140) : 0;
            JSONObject poses = call.getData().optJSONObject("frames");
            if (id == null || id.length() > 512 || id.trim().isEmpty()
                    || size < 0 || scale < 0 || (replace && scale == 0)
                    || poses == null || !poses.has("idle") || poses.length() > POSES.length) {
                call.reject("请检查桌宠、尺寸和形象", "INVALID_PET");
                return;
            }
            if (replace && !id.equals(DesktopPetService.activePetId())) {
                call.reject("桌宠已收回或更换", "CANCELLED");
                return;
            }
            if (!Settings.canDrawOverlays(getContext())) {
                call.reject("请先允许在其他应用上层显示", "OVERLAY_DENIED");
                return;
            }
            Map<String, String[]> lines;
            try {
                lines = decodeLines(call.getData().opt("lines"));
            } catch (IllegalArgumentException invalid) {
                call.reject("请检查桌宠台词", "INVALID_LINES");
                return;
            }
            int token = replace ? generation : ++generation;
            // Decode on Capacitor's task thread, then recheck foreground and permission at handoff.
            execute(() -> {
                Map<String, DesktopPetService.Frame> frames;
                try {
                    frames = decodeFrames(poses,frameSideLimit(),false);
                } catch (RuntimeException error) {
                    call.reject("无法读取桌宠形象，请重新生成", "INVALID_FRAMES");
                    return;
                }
                onMain(call, !replace, () -> {
                    if (!replace && token != generation) {
                        call.reject("启动已取消", "CANCELLED");
                    } else if (!Settings.canDrawOverlays(getContext())) {
                        call.reject("悬浮窗权限已关闭", "OVERLAY_DENIED");
                    } else {
                        String look = call.getString("look");
                        if (look != null && (look.length() > 2*1024*1024 || !frames.containsKey("lift"))) look = null;
                        if (replace) {
                            if (!DesktopPetService.changeLook(id, frames, look, size, scale)) {
                                call.reject("桌宠已收回或更换", "CANCELLED");
                                return;
                            }
                        } else {
                            DesktopPetService.start(getContext(), id, frames, size, scale, roamMode(call), lines, look);
                        }
                        call.resolve(currentStatus());
                    }
                });
            });
        });
    }

    // Reaction lines carry only short, known local cues.
    private static Map<String, String[]> decodeLines(Object raw) {
        if (raw == null) return Collections.emptyMap();
        if (!(raw instanceof JSONObject)) throw new IllegalArgumentException();
        JSONObject input = (JSONObject) raw;
        Map<String, String[]> lines = new HashMap<>();
        for (String key : REACTIONS) {
            if (!input.has(key)) continue;
            JSONArray values = input.optJSONArray(key);
            if (values == null || values.length() < 1 || values.length() > 6)
                throw new IllegalArgumentException();
            String[] text = new String[values.length()];
            for (int i = 0; i < text.length; i++) {
                Object value = values.opt(i);
                if (!(value instanceof String) || ((String) value).length() > 120)
                    throw new IllegalArgumentException();
                text[i] = ((String) value).replace('\n', ' ').replace('\r', ' ').trim();
                if (text[i].isEmpty()) throw new IllegalArgumentException();
            }
            lines.put(key, text);
        }
        if (lines.size() != input.length()) throw new IllegalArgumentException();
        return lines;
    }

    private static Map<String, DesktopPetService.Frame> decodeFrames(JSONObject poses,int limit,boolean retry) {
        Map<String, DesktopPetService.Frame> result = new HashMap<>();
        int[] pixels = null;
        int recognized = 0, sourceSide = 0, chars = 0, retained = 0;
        int budget = (limit>=MAX_SIDE ? 56 : limit>=480 ? 40 : 25)*1024*1024;
        // On retry even completely opaque bounding boxes must fit. Leave
        // headroom for aligned rows by rounding down to whole 16px blocks.
        int maxSide = retry ? Math.min(limit,16*((int)Math.sqrt(budget/(4*poses.length()))/16)) : limit;
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inPreferredConfig = Bitmap.Config.ARGB_8888;
        for (String key : POSES) {
            if (!poses.has(key)) continue;
            recognized++;
            Object raw = poses.opt(key);
            if (!(raw instanceof String) || ((String) raw).length() > MAX_BASE64_LENGTH)
                throw new IllegalArgumentException();
            chars += ((String) raw).length();
            if (limit==LEGACY_SIDE && key.indexOf('_')>=0) continue;
            byte[] png = Base64.getDecoder().decode((String) raw);
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(png, 0, png.length, bounds);
            if (!"image/png".equals(bounds.outMimeType) || bounds.outWidth != bounds.outHeight
                    || bounds.outWidth < LEGACY_SIDE || bounds.outWidth > MAX_SIDE
                    || (sourceSide!=0 && sourceSide!=bounds.outWidth))
                throw new IllegalArgumentException();
            sourceSide = bounds.outWidth;
            if (sourceSide==LEGACY_SIDE ? ((String) raw).length()>384*1024 : chars>MAX_HD_CHARS)
                throw new IllegalArgumentException();
            // Memory pressure may have changed since the WebView rendered the
            // poses. Keep a single pixel grid for all entries in each cycle.
            options.inScaled = sourceSide>maxSide;
            options.inDensity = sourceSide;
            options.inTargetDensity = Math.min(sourceSide,maxSide);
            Bitmap bitmap = BitmapFactory.decodeByteArray(png, 0, png.length, options);
            if (bitmap == null || !bitmap.hasAlpha()) throw new IllegalArgumentException();
            int side = bitmap.getWidth();
            if (pixels == null) pixels = new int[side * side];
            if (bitmap.getHeight()!=side || pixels.length!=side*side) throw new IllegalArgumentException();
            bitmap.getPixels(pixels, 0, side, 0, 0, side, side);
            boolean clear = false;
            int left = side, right = 0, top = side, bottom = 0;
            for (int i = 0; i < pixels.length; i++) {
                if ((pixels[i] >>> 24) == 0) {
                    clear = true;
                    continue;
                }
                int x = i % side, y = i / side;
                left = Math.min(left, x);
                top = Math.min(top, y);
                right = Math.max(right, x + 1);
                bottom = Math.max(bottom, y + 1);
            }
            if (!clear || right == 0) throw new IllegalArgumentException();
            DesktopPetService.Frame frame = DesktopPetService.Frame.trim(bitmap,new Rect(left,top,right,bottom));
            result.put(key, frame);
            retained += frame.bitmap.getAllocationByteCount();
            if (retained>budget) {
                // A custom look can fill most of the square. Release this
                // batch before retrying at the safe size, never fewer poses.
                for (DesktopPetService.Frame item : result.values()) item.bitmap.recycle();
                if (retry) throw new IllegalArgumentException();
                return decodeFrames(poses,limit,true);
            }
        }
        if (recognized != poses.length() || (sourceSide>LEGACY_SIDE && chars>MAX_HD_CHARS))
            throw new IllegalArgumentException();
        // Upload only after the entire trimmed sequence fits its budget.
        for (String key : result.keySet()) {
            if (key.equals("idle") || key.startsWith("lift") || key.startsWith("wave"))
                result.get(key).bitmap.prepareToDraw();
        }
        return result;
    }
}
