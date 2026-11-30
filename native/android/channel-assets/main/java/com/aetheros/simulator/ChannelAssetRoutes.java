package com.aetheros.simulator;

import android.content.res.AssetManager;
import com.getcapacitor.ProcessedRoute;
import com.getcapacitor.RouteProcessor;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;

/** Resolve only the exact local URLs identified by the packaging task. */
public final class ChannelAssetRoutes implements RouteProcessor {
    private final Set<String> shared = new HashSet<>();

    public ChannelAssetRoutes(AssetManager assets) {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                assets.open("channel-assets.json"), StandardCharsets.UTF_8))) {
            StringBuilder json = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) json.append(line);
            JSONArray paths = new JSONArray(json.toString());
            for (int i = 0; i < paths.length(); i++) shared.add(paths.getString(i));
        } catch (java.io.IOException | org.json.JSONException error) {
            throw new IllegalStateException("Invalid packaged channel asset index", error);
        }
    }

    @Override
    public ProcessedRoute process(String basePath, String path) {
        ProcessedRoute route = new ProcessedRoute();
        route.setAsset(true);
        // Capacitor passes its asset root for the SPA index and an empty base for ordinary requests.
        route.setPath(basePath + (shared.contains(path) ? path.substring("/canary".length()) : path));
        return route;
    }
}
