package com.aetheros.simulator;

import android.net.Uri;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Base64;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.DefaultEncoderFactory;
import androidx.media3.transformer.EditedMediaItem;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.Transformer;
import androidx.media3.transformer.VideoEncoderSettings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.UUID;

@CapacitorPlugin(name = "CompanionVideo")
public class CompanionVideoPlugin extends Plugin {
    private static final int MAX_BYTES = 8 * 1024 * 1024;
    private static final String FILE_PREFIX = "clip-" + UUID.randomUUID() + "-";
    private HandlerThread thread;
    private Handler worker;
    // All job state and transformer calls are confined to the same looper.
    private Job active;

    @Override public void load() {
        thread = new HandlerThread("CompanionVideo");
        thread.start();
        worker = new Handler(thread.getLooper());
        worker.post(() -> {
            File[] leftovers = cache().listFiles();
            if (leftovers != null) for (File file : leftovers) {
                if (file.getName().startsWith("clip-") && !file.getName().startsWith(FILE_PREFIX)) file.delete();
            }
        });
    }

    private File cache() { return new File(getContext().getCacheDir(), "companion-video"); }

    @PluginMethod public void convert(PluginCall call) {
        worker.post(() -> {
            String id = call.getString("id"), data = call.getString("webm");
            if (active != null) { call.reject("手机正在转换上一段视频"); return; }
            if (id == null || data == null || data.isEmpty() || data.length() > ((MAX_BYTES + 2) / 3) * 4) {
                call.reject("WebM 片段大小无效，本段未发送"); return;
            }
            Job job = new Job(id, call);
            active = job;
            try {
                byte[] bytes = Base64.decode(data, Base64.NO_WRAP);
                call.getData().remove("webm");
                if (bytes.length < 4 || bytes.length > MAX_BYTES || bytes[0] != 0x1a || bytes[1] != 0x45 ||
                    bytes[2] != (byte) 0xdf || bytes[3] != (byte) 0xa3) throw new IOException("invalid WebM");
                File dir = cache();
                if (!dir.isDirectory() && !dir.mkdir()) throw new IOException("cache unavailable");
                job.input = File.createTempFile(FILE_PREFIX, ".webm", dir);
                job.output = File.createTempFile(FILE_PREFIX, ".mp4", dir);
                try (FileOutputStream file = new FileOutputStream(job.input)) { file.write(bytes); }
                job.start();
            } catch (Exception error) { job.finish(null, "手机未能转换这段 WebM，本段未发送"); }
        });
    }

    @PluginMethod public void cancel(PluginCall call) {
        worker.post(() -> {
            if (active != null && active.id.equals(call.getString("id"))) active.finish(null, "视频转换已取消");
            call.resolve();
        });
    }

    @Override protected void handleOnDestroy() {
        worker.post(() -> {
            if (active != null) active.finish(null, "同行已结束");
            thread.quitSafely();
        });
        super.handleOnDestroy();
    }

    private final class Job implements Transformer.Listener {
        final String id;
        final PluginCall call;
        File input, output;
        Transformer transformer;
        final Runnable timeout = () -> finish(null, "手机转换视频超时，本段未发送");
        Job(String id, PluginCall call) { this.id = id; this.call = call; }

        void start() {
            transformer = new Transformer.Builder(getContext()).setLooper(worker.getLooper())
                .setVideoMimeType(MimeTypes.VIDEO_H264)
                .setEncoderFactory(new DefaultEncoderFactory.Builder(getContext())
                    .setRequestedVideoEncoderSettings(new VideoEncoderSettings.Builder().setBitrate(700000).build()).build())
                .addListener(this).build();
            EditedMediaItem item = new EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(input))).setRemoveAudio(true).build();
            transformer.start(item, output.getAbsolutePath());
            worker.postDelayed(timeout, 45000L);
        }

        @Override public void onCompleted(Composition composition, ExportResult result) {
            if (active != this) return;
            transformer = null;
            long size = output.length();
            if (size <= 0 || size > MAX_BYTES || result.videoFrameCount < 1) {
                finish(null, "转换后的 H.264 视频无效或超过 8 MB，本段未发送"); return;
            }
            try (DataInputStream file = new DataInputStream(new FileInputStream(output))) {
                MediaExtractor extractor = new MediaExtractor();
                try {
                    extractor.setDataSource(output.getAbsolutePath());
                    if (extractor.getTrackCount() != 1 ||
                        !MimeTypes.VIDEO_H264.equals(extractor.getTrackFormat(0).getString(MediaFormat.KEY_MIME))) {
                        throw new IOException("invalid output track");
                    }
                } finally { extractor.release(); }
                byte[] bytes = new byte[(int) size];
                file.readFully(bytes);
                JSObject response = new JSObject();
                response.put("mp4", Base64.encodeToString(bytes, Base64.NO_WRAP));
                finish(response, null);
            } catch (IOException | RuntimeException error) { finish(null, "无法读取转换后的 MP4，本段未发送"); }
        }

        @Override public void onError(Composition composition, ExportResult result, ExportException error) {
            transformer = null;
            finish(null, "安卓视频编解码器未能完成转换，本段未发送");
        }

        void finish(JSObject response, String error) {
            if (active != this) return;
            active = null;
            worker.removeCallbacks(timeout);
            try { if (transformer != null) transformer.cancel(); }
            catch (RuntimeException ignored) { /* The encoder may already have released its resources. */ }
            finally {
                if (input != null) input.delete();
                if (output != null) output.delete();
                if (error != null) call.reject(error); else call.resolve(response);
            }
        }
    }
}
