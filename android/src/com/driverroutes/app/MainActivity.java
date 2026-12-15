package com.driverroutes.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;
import java.net.URI;
import org.json.JSONObject;

/** غلاف بسيط: بيفتح تطبيق السواق من السيرفر جوه WebView. */
public class MainActivity extends Activity {
    private static final String SETUP = "file:///android_asset/setup.html";
    private static final int REQ_FILE = 1, REQ_LOC = 2, REQ_TRACK_LOC = 3, REQ_TRACK_NOTICE = 4;

    private WebView web;
    private SharedPreferences prefs;
    private volatile boolean onSetupPage;
    private ValueCallback<Uri[]> fileCallback;
    private File cameraFile;
    private WebMessagePort locationPort;
    private String pendingLocationToken;
    private boolean resumed;
    private boolean trackingPermissionPending;
    private String geoOrigin;
    private GeolocationPermissions.Callback geoCallback;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        prefs = getSharedPreferences("cfg", MODE_PRIVATE);
        if (Build.VERSION.SDK_INT >= 21) getWindow().setStatusBarColor(Color.parseColor("#0d47a1"));

        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setGeolocationEnabled(true);
        s.setAllowFileAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(s.getUserAgentString() + " DriverRoutesApp/1");
        web.addJavascriptInterface(new Bridge(), "AndroidApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());

        if (Build.VERSION.SDK_INT >= 23
                && !hasLocationPermission()) {
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOC);
        }

        if (saved != null) web.restoreState(saved);
        else openHome();
    }

    private String server() { return prefs.getString("server", ""); }

    private void openHome() {
        String srv = server();
        if (srv.isEmpty()) web.loadUrl(SETUP);
        else web.loadUrl(srv);
    }

    private void showSetup(boolean error) {
        web.loadUrl(SETUP + (error ? "?err=1" : ""));
    }

    private boolean isOurs(Uri u) {
        String srv = server();
        if (srv.isEmpty() || u.getHost() == null) return false;
        Uri s = Uri.parse(srv);
        return u.getHost().equalsIgnoreCase(s.getHost());
    }

    /** لينكات برة السيرفر (اتصال، واتساب، جوجل ماب) تتفتح في تطبيقاتها. */
    private boolean handleUrl(String url) {
        Uri u = Uri.parse(url);
        String scheme = u.getScheme() == null ? "" : u.getScheme();
        if (url.startsWith("file:///android_asset/")) return false;
        if ((scheme.equals("http") || scheme.equals("https")) && isOurs(u)) return false;
        try {
            Intent i;
            if (scheme.equals("intent")) {
                i = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
                i.addCategory(Intent.CATEGORY_BROWSABLE);
                i.setComponent(null);
                i.setSelector(null);
            } else {
                i = new Intent(Intent.ACTION_VIEW, u);
            }
            startActivity(i);
        } catch (ActivityNotFoundException | java.net.URISyntaxException e) {
            Toast.makeText(this, R.string.no_app, Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    private class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView v, String url) { return handleUrl(url); }

        @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap f) {
            closeLocationPort();
            onSetupPage = url != null && url.startsWith("file:///android_asset/");
        }

        @Override public void onPageFinished(WebView v, String url) {
            if (Build.VERSION.SDK_INT >= 23 && secureOrigin(url) != null &&
                    secureOrigin(url).equals(secureOrigin(server())) && url.equals(v.getUrl())) {
                connectLocationPort(v, secureOrigin(url));
            }
        }

        @Override public void onReceivedError(WebView v, int code, String desc, String url) {
            if (Build.VERSION.SDK_INT < 23 && url != null && url.equals(v.getUrl())) showSetup(true);
        }

        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame()) showSetup(true);
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
            if (Build.VERSION.SDK_INT >= 23
                    && !hasLocationPermission()) {
                geoOrigin = origin;
                geoCallback = cb;
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOC);
            } else {
                cb.invoke(origin, true, false);
            }
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = cb;

            Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            cameraFile = new File(PhotoProvider.dir(MainActivity.this), "cap_" + System.currentTimeMillis() + ".jpg");
            Uri out = Uri.parse("content://" + getPackageName() + ".photos" + "/" + cameraFile.getName());
            camera.putExtra(MediaStore.EXTRA_OUTPUT, out);
            camera.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            camera.setClipData(android.content.ClipData.newRawUri("", out));

            Intent gallery = new Intent(Intent.ACTION_GET_CONTENT);
            gallery.addCategory(Intent.CATEGORY_OPENABLE);
            gallery.setType("image/*");

            Intent chooser = Intent.createChooser(gallery, getString(R.string.choose_photo));
            chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
            try {
                startActivityForResult(params.isCaptureEnabled() ? camera : chooser, REQ_FILE);
            } catch (ActivityNotFoundException e) {
                try { startActivityForResult(chooser, REQ_FILE); }
                catch (ActivityNotFoundException e2) { fileCallback = null; return false; }
            }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req != REQ_FILE || fileCallback == null) { super.onActivityResult(req, res, data); return; }
        Uri[] result = null;
        if (res == RESULT_OK) {
            if (data != null && data.getData() != null) result = new Uri[]{data.getData()};
            else if (cameraFile != null && cameraFile.length() > 0) result = new Uri[]{Uri.fromFile(cameraFile)};
        }
        fileCallback.onReceiveValue(result);
        fileCallback = null;
    }

    private boolean hasLocationPermission() {
        return Build.VERSION.SDK_INT < 23 ||
            checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private static String secureOrigin(String url) {
        try {
            URI uri = new URI(url);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null) return null;
            int port = uri.getPort();
            return "https://" + uri.getHost() + (port < 0 || port == 443 ? "" : ":" + port);
        } catch (Exception invalid) { return null; }
    }

    private void closeLocationPort() {
        if (Build.VERSION.SDK_INT >= 23 && locationPort != null) {
            locationPort.close();
            locationPort = null;
        }
    }

    private void connectLocationPort(WebView view, String origin) {
        closeLocationPort();
        WebMessagePort[] channel = view.createWebMessageChannel();
        locationPort = channel[0];
        locationPort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort port, WebMessage message) {
                if (port != locationPort || !origin.equals(secureOrigin(view.getUrl()))) return;
                try {
                    JSONObject data = new JSONObject(message.getData());
                    switch (data.optString("action")) {
                        case "start":
                            if (resumed && data.optString("token").matches("[0-9a-f]{48}")) {
                                pendingLocationToken = data.optString("token");
                                startSharingWithPermission();
                            }
                            break;
                        case "stop":
                            pendingLocationToken = null;
                            if (resumed && !"off".equals(LocationSharingService.phase)) {
                                startService(new Intent(MainActivity.this, LocationSharingService.class)
                                    .setAction(LocationSharingService.STOP));
                            }
                            break;
                        default:
                            break;
                    }
                    sendLocationStatus();
                } catch (Exception ignored) { sendLocationStatus(); }
            }
        });
        view.postWebMessage(new WebMessage("driver-routes-location", new WebMessagePort[]{channel[1]}), Uri.parse(origin));
    }

    private void sendLocationStatus() {
        if (Build.VERSION.SDK_INT < 23 || locationPort == null) return;
        try { locationPort.postMessage(new WebMessage(LocationSharingService.phase)); }
        catch (IllegalStateException ignored) {}
    }

    private void startSharingWithPermission() {
        if (!resumed || pendingLocationToken == null || trackingPermissionPending) return;
        String phase = LocationSharingService.phase;
        if ("starting".equals(phase) || "waiting".equals(phase) || "live".equals(phase) || "offline".equals(phase)) {
            pendingLocationToken = null;
            return;
        }
        if (!hasLocationPermission()) {
            trackingPermissionPending = true;
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_TRACK_LOC);
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            trackingPermissionPending = true;
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_TRACK_NOTICE);
            return;
        }
        String origin = secureOrigin(server());
        String auth = pendingLocationToken;
        pendingLocationToken = null;
        if (origin == null || !origin.equals(secureOrigin(web.getUrl()))) return;
        LocationSharingService.phase = "starting";
        Intent job = new Intent(this, LocationSharingService.class).setAction(LocationSharingService.START)
            .putExtra("server", origin).putExtra("token", auth);
        try {
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(job);
            else startService(job);
        } catch (RuntimeException failure) { LocationSharingService.phase = "error"; }
        sendLocationStatus();
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (web != null) startSharingWithPermission();
    }

    @Override protected void onPause() {
        resumed = false;
        super.onPause();
    }

    @Override protected void onDestroy() {
        closeLocationPort();
        super.onDestroy();
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] grants) {
        super.onRequestPermissionsResult(req, perms, grants);
        if (req == REQ_LOC && geoCallback != null) {
            geoCallback.invoke(geoOrigin, hasLocationPermission(), false);
            geoCallback = null;
        }
        if (req == REQ_TRACK_LOC || req == REQ_TRACK_NOTICE) {
            trackingPermissionPending = false;
            boolean granted = req == REQ_TRACK_LOC ? hasLocationPermission() :
                grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED;
            if (granted) startSharingWithPermission();
            else {
                pendingLocationToken = null;
                LocationSharingService.phase = req == REQ_TRACK_LOC ? "location_permission" : "notification_permission";
                sendLocationStatus();
            }
        }
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack() && !onSetupPage) web.goBack();
        else super.onBackPressed();
    }

    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    /** متاح بس لصفحة الإعداد اللي جوه التطبيق. */
    private class Bridge {
        @JavascriptInterface public String getServer() { return onSetupPage ? server() : ""; }

        @JavascriptInterface public void setServer(String url) {
            if (!onSetupPage || url == null) return;
            String u = url.trim();
            if (!u.matches("(?i)https?://.*")) u = "https://" + u;
            while (u.endsWith("/")) u = u.substring(0, u.length() - 1);
            final String destination = u + "/";
            runOnUiThread(() -> {
                if (!destination.equals(server())) stopService(new Intent(MainActivity.this, LocationSharingService.class));
                prefs.edit().putString("server", destination).apply();
                openHome();
            });
        }

        @JavascriptInterface public void retry() {
            if (onSetupPage) runOnUiThread(new Runnable() { public void run() { openHome(); } });
        }
    }
}
