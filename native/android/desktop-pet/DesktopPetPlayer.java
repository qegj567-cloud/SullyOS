package com.aetheros.simulator;

import android.graphics.Color;
import android.net.Uri;
import android.view.View;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import org.json.JSONObject;

/** Small, local-only rendering surface. No Capacitor, JS interface or access to the app origin. */
final class DesktopPetPlayer {
    interface Listener {
        void ready();
        void failed();
        void finished(int cue, float stride);
    }

    private static final String ROOT = "https://pet.invalid/";
    private static final String DIR = "public/like520/vector-studio/";
    private static final String PAGE =
            "<!doctype html><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
            "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'self'; " +
            "style-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'\">" +
            "<body style=\"margin:0;overflow:hidden\"><script type=module src=\"androidOverlay.js\"></script>";
    private final FrameLayout host;
    private final WebView web;
    private final Listener listener;
    private boolean closed, ready;
    private final Runnable timeout = () -> { if (!ready && !closed) fail(); };

    private static WebResourceResponse response(String mime, InputStream input) {
        return new WebResourceResponse(mime, "UTF-8", 200, "OK",
                Collections.singletonMap("Cache-Control","no-store"), input);
    }

    private static WebResourceResponse text(String mime, String data) {
        return response(mime, new ByteArrayInputStream(data.getBytes(StandardCharsets.UTF_8)));
    }

    @android.annotation.SuppressLint("SetJavaScriptEnabled")
    DesktopPetPlayer(FrameLayout host, String look, int side, Listener listener) {
        this.host = host;
        this.listener = listener;
        web = new WebView(host.getContext());
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setFocusable(false);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setAlpha(.001f);
        WebSettings settings = web.getSettings();
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setJavaScriptEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }

            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                if ("GET".equals(request.getMethod()) && uri.toString().startsWith(ROOT) && path != null) {
                    if ("/".equals(path) && request.isForMainFrame()) return text("text/html", PAGE);
                    if ("/look.json".equals(path)) return text("application/json", look);
                    if (path.matches("/[A-Za-z0-9_/-]+\\.(js|json|webp|png|jpg)")) {
                        String type = path.endsWith(".js") ? "text/javascript" : path.endsWith(".json")
                                ? "application/json" : path.endsWith(".jpg") ? "image/jpeg" :
                                path.endsWith(".png") ? "image/png" : "image/webp";
                        try { return response(type,host.getContext().getAssets().open(DIR + path.substring(1))); }
                        catch (IOException ignored) { /* Missing asset falls back to the native frames. */ }
                    }
                }
                return new WebResourceResponse("text/plain","UTF-8",null);
            }

            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                fail();
                return true;
            }
        });
        // The renderer can only acknowledge readiness, failure or the end of a
        // particular animation. It has no interface to actions, files or menus.
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onReceivedTitle(WebView view, String title) {
                if (closed || title == null) return;
                if ("failed".equals(title)) fail();
                else if ("ready".equals(title) && !ready) {
                    ready = true;
                    host.removeCallbacks(timeout);
                    listener.ready();
                } else if (title.startsWith("done:") && title.length() < 64) {
                    String[] parts = title.split(":");
                    if (parts.length != 3) return;
                    try {
                        int id = Integer.parseInt(parts[1]);
                        float stride = Float.parseFloat(parts[2]);
                        if (Math.abs(stride) <= 48) listener.finished(id, stride);
                    } catch (NumberFormatException ignored) { }
                }
            }
        });
        try {
            host.addView(web, new FrameLayout.LayoutParams(side, side, android.view.Gravity.TOP | android.view.Gravity.LEFT));
            web.loadUrl(ROOT);
            host.postDelayed(timeout, 6500);
        } catch (RuntimeException error) {
            close();
            throw error;
        }
    }

    private void fail() {
        if (!closed) listener.failed();
    }

    void position(int side, int left, int top, float seatX, float seatY, boolean sailing, boolean show) {
        if (web.getLayoutParams().width != side) {
            FrameLayout.LayoutParams params = (FrameLayout.LayoutParams) web.getLayoutParams();
            params.width = params.height = side;
            web.setLayoutParams(params);
        }
        web.setPivotX(0);
        web.setPivotY(0);
        web.setScaleX(sailing ? .8f : 1);
        web.setScaleY(sailing ? .8f : 1);
        offset(seatX-left, seatY-top);
        web.setAlpha(show ? 1 : 0);
    }

    void offset(float x, float y) {
        web.setTranslationX(x);
        web.setTranslationY(y);
    }

    void play(int cue, String name, int edge, int dir, float x, float y) {
        // Only on pose changes. Pointer movement never crosses to JS.
        web.evaluateJavascript("window.playPet(" + cue + "," + JSONObject.quote(name) + "," +
                edge + "," + dir + "," + x + "," + y + ")", null);
    }

    void pause() { web.evaluateJavascript("window.pausePet()",null); }

    void close() {
        closed = true;
        host.removeCallbacks(timeout);
        host.removeView(web);
        web.destroy();
    }
}
