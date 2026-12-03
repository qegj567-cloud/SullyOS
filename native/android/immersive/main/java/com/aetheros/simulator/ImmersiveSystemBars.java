package com.aetheros.simulator;

import android.app.Activity;
import android.view.View;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

final class ImmersiveSystemBars {
    private ImmersiveSystemBars() {}

    static void install(Activity activity) {
        Window window = activity.getWindow();
        View decor = window.getDecorView();
        Runnable hideBars = () -> {
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
            controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            controller.hide(WindowInsetsCompat.Type.systemBars());
        };
        decor.getViewTreeObserver().addOnWindowFocusChangeListener(focused -> {
            if (focused) hideBars.run();
        });
        if (decor.hasWindowFocus()) hideBars.run();
    }
}
