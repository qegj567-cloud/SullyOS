package com.aetheros.simulator;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;

import java.util.concurrent.CompletableFuture;

/** Private, transparent relay. Its task has no affinity with MainActivity. */
public final class DesktopPetPhotoActivity extends Activity {
    private static final int PICK = 1;
    private static final String TOKEN = "photoTicket";
    private String ticket;
    private volatile boolean decoding;

    static Intent launch(Context context, String ticket) {
        return new Intent(context, DesktopPetPhotoActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS
                        | Intent.FLAG_ACTIVITY_NO_ANIMATION)
                .putExtra(TOKEN, ticket);
    }

    static Intent picker(boolean usePhotoPicker) {
        if (usePhotoPicker && Build.VERSION.SDK_INT >= 33) {
            return new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*");
        }
        return new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("image/*").putExtra(Intent.EXTRA_LOCAL_ONLY, true);
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        ticket = getIntent().getStringExtra(TOKEN);
        if (!DesktopPetService.openPhoto(ticket)) { finish(); return; }
        if (state != null) return;
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                try { startActivityForResult(picker(true), PICK); return; }
                catch (android.content.ActivityNotFoundException unsupported) { /* Use DocumentsUI below. */ }
            }
            startActivityForResult(picker(false), PICK);
        } catch (RuntimeException unavailable) {
            complete(null, "无法打开系统选图，请稍后重试");
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK || result != RESULT_OK || !DesktopPetService.pendingPhoto(ticket)) {
            complete(null, null);
            return;
        }
        Uri uri = data == null ? null : data.getData();
        if (uri == null || (data.getClipData() != null && data.getClipData().getItemCount() > 1)) {
            complete(null, "请选择一张图片");
            return;
        }
        // Read under the activity's temporary grant. Never persist the URI.
        decoding = true;
        CompletableFuture.supplyAsync(() -> DesktopPetScreenshots.pickedImage(getContentResolver(), uri, () -> decoding))
                .thenAccept(image -> runOnUiThread(() -> {
                    if (decoding) complete(image, image == null ? "无法读取此图片，请更换不超过 32 MB 的本地图片" : null);
                }));
    }

    private void complete(String image, String error) {
        decoding = false;
        String active = ticket;
        ticket = null;
        finish();
        DesktopPetService.pickedPhoto(active, image, error);
    }

    @Override protected void onStop() {
        if (decoding) complete(null, null);
        super.onStop();
    }

    @Override protected void onDestroy() {
        decoding = false;
        if (ticket != null && !isChangingConfigurations()) DesktopPetService.pickedPhoto(ticket, null, null);
        super.onDestroy();
    }
}
