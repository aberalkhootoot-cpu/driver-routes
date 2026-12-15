package com.driverroutes.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import org.json.JSONObject;

import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class LocationSharingService extends Service implements LocationListener {
    static final String START = "com.driverroutes.app.START_LOCATION";
    static final String STOP = "com.driverroutes.app.STOP_LOCATION";
    static volatile String phase = "off";
    private static final long PERIOD_MS = 20000;
    private static final int NOTIFICATION_ID = 101;
    private static final String CHANNEL = "driver_location";

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private LocationManager manager;
    private volatile Location latest;
    private volatile boolean active;
    private boolean sending;
    private boolean registered;
    private long lastPublished;
    private String trackingId;
    private String endpoint;
    private String token;

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!active) return;
            if (!sending) {
                sending = true;
                network.execute(() -> {
                    try { publish(); }
                    finally { main.post(() -> sending = false); }
                });
            }
            main.postDelayed(this, PERIOD_MS);
        }
    };

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || STOP.equals(intent.getAction())) {
            finishSharing();
            return START_NOT_STICKY;
        }
        if (active) return START_NOT_STICKY;
        endpoint = intent.getStringExtra("server");
        token = intent.getStringExtra("token");
        if (!START.equals(intent.getAction()) || endpoint == null || !endpoint.startsWith("https://")
                || token == null || !token.matches("[0-9a-f]{48}")) {
            phase = "error";
            stopSelf();
            return START_NOT_STICKY;
        }

        trackingId = UUID.randomUUID().toString();
        try {
            Notification notice = notification();
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(NOTIFICATION_ID, notice);

            manager = (LocationManager) getSystemService(LOCATION_SERVICE);
            if (Build.VERSION.SDK_INT >= 28 && !manager.isLocationEnabled()) {
                phase = "location_disabled";
                stopSelf();
                return START_NOT_STICKY;
            }
            boolean gps = subscribe(LocationManager.GPS_PROVIDER);
            boolean approximate = subscribe(LocationManager.NETWORK_PROVIDER);
            if (!gps && !approximate) {
                phase = "location_disabled";
                stopSelf();
                return START_NOT_STICKY;
            }
            active = true;
            phase = "waiting";
            main.post(tick);
        } catch (RuntimeException failure) {
            phase = "error";
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private Notification notification() {
        NotificationManager notifications = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            notifications.createNotificationChannel(new NotificationChannel(CHANNEL,
                getString(R.string.tracking_title), NotificationManager.IMPORTANCE_LOW));
        }
        int immutable = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), immutable);
        Intent stopIntent = new Intent(this, LocationSharingService.class).setAction(STOP);
        PendingIntent stop = PendingIntent.getService(this, 1, stopIntent, immutable);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        return builder.setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle(getString(R.string.tracking_title))
            .setContentText(getString(R.string.tracking_notification))
            .setVisibility(Notification.VISIBILITY_PRIVATE).setOngoing(true).setOnlyAlertOnce(true)
            .setContentIntent(open)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, getString(R.string.tracking_stop), stop)
            .build();
    }

    private boolean subscribe(String provider) {
        try {
            manager.requestLocationUpdates(provider, PERIOD_MS, 0f, this, Looper.getMainLooper());
            if (manager.isProviderEnabled(provider)) {
                Location cached = manager.getLastKnownLocation(provider);
                if (cached != null && ageOf(cached) <= 30000) onLocationChanged(cached);
            }
            return true;
        } catch (IllegalArgumentException | SecurityException failure) {
            return false;
        }
    }

    private static long ageOf(Location point) {
        return Math.max(0, (SystemClock.elapsedRealtimeNanos() - point.getElapsedRealtimeNanos()) / 1000000);
    }

    @Override public void onLocationChanged(Location point) {
        if (point == null || ageOf(point) > 60000) return;
        Location previous = latest;
        boolean better = previous == null || !previous.hasAccuracy() ||
            (point.hasAccuracy() && point.getAccuracy() <= previous.getAccuracy() * 2);
        if (previous == null || (point.getElapsedRealtimeNanos() > previous.getElapsedRealtimeNanos()
                && (better || ageOf(previous) > 35000))) latest = point;
    }

    @Override public void onProviderDisabled(String provider) {
        Location point = latest;
        if (point != null && provider.equals(point.getProvider())) latest = null;
    }
    @Override public void onProviderEnabled(String provider) {}
    @Override public void onStatusChanged(String provider, int status, Bundle extras) {}

    private void publish() {
        if (!active) return;
        try {
            if (!registered) {
                if (!check(post("start", new JSONObject()))) return;
                registered = true;
            }
            if (!active) return;
            Location point = latest;
            if (point == null || ageOf(point) > 60000) {
                phase = "waiting";
                return;
            }
            if (point.getElapsedRealtimeNanos() <= lastPublished) {
                phase = "live";
                return;
            }
            JSONObject sample = new JSONObject().put("lat", point.getLatitude()).put("lng", point.getLongitude())
                .put("age_ms", ageOf(point));
            if (point.hasAccuracy()) sample.put("accuracy", point.getAccuracy());
            if (check(post("location", sample))) {
                lastPublished = point.getElapsedRealtimeNanos();
                if (active) phase = "live";
            }
        } catch (Exception failure) {
            if (active) phase = "offline";
        }
    }

    private boolean check(int code) {
        if (code == 204) return true;
        if (!active) return false;
        if (code == 401 || code == 403 || code == 409) {
            main.post(() -> {
                if (active) {
                    finishSharing();
                    phase = "ended";
                }
            });
        } else {
            phase = "offline";
        }
        return false;
    }

    private int post(String action, JSONObject data) throws Exception {
        byte[] bytes = data.put("tracking_id", trackingId).toString().getBytes(StandardCharsets.UTF_8);
        HttpURLConnection connection = (HttpURLConnection) new URL(endpoint + "/api/driver/tracking/" + action).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Authorization", "Bearer " + token);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setConnectTimeout(7000);
            connection.setReadTimeout(7000);
            connection.setFixedLengthStreamingMode(bytes.length);
            connection.setDoOutput(true);
            try (java.io.OutputStream output = connection.getOutputStream()) { output.write(bytes); }
            return connection.getResponseCode();
        } finally { connection.disconnect(); }
    }

    private void finishSharing() {
        active = false;
        phase = "off";
        stopSelf();
    }

    @Override public void onDestroy() {
        active = false;
        main.removeCallbacks(tick);
        if (manager != null) {
            try { manager.removeUpdates(this); } catch (SecurityException ignored) {}
        }
        if (trackingId != null) network.execute(() -> {
            try { post("stop", new JSONObject()); } catch (Exception ignored) {}
        });
        network.shutdown();
        if ("live".equals(phase) || "waiting".equals(phase) || "offline".equals(phase)) phase = "off";
        stopForeground(true);
        super.onDestroy();
    }
}
