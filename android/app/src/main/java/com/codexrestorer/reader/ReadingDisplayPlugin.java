package com.codexrestorer.reader;

import android.content.pm.ActivityInfo;
import android.graphics.Color;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ReadingDisplay")
public class ReadingDisplayPlugin extends Plugin {
    @PluginMethod
    public void orient(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            getActivity().setRequestedOrientation(Boolean.TRUE.equals(call.getBoolean("landscape"))
                ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
            call.resolve();
        });
    }
    @PluginMethod
    public void chrome(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            boolean dark = Boolean.TRUE.equals(call.getBoolean("dark"));
            getBridge().getWebView().setBackgroundColor(dark ? Color.BLACK : Color.rgb(247,248,244));
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getActivity().getWindow(), getBridge().getWebView());
            controller.setAppearanceLightStatusBars(!dark);
            controller.setAppearanceLightNavigationBars(!dark);
            call.resolve();
        });
    }
}
