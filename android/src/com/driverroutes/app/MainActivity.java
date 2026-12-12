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
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;

/** غلاف بسيط: بيفتح تطبيق السواق من السيرفر جوه WebView. */
public class MainActivity extends Activity {
    private static final String SETUP = "file:///android_asset/setup.html";
    private static final int REQ_FILE = 1, REQ_LOC = 2;

    private WebView web;
    private SharedPreferences prefs;
    private volatile boolean onSetupPage;
    private ValueCallback<Uri[]> fileCallback;
    private File cameraFile;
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
                && checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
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
            onSetupPage = url != null && url.startsWith("file:///android_asset/");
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
                    && checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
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
            Uri out = Uri.parse("content://" + PhotoProvider.AUTHORITY + "/" + cameraFile.getName());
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

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] grants) {
        if (req == REQ_LOC && geoCallback != null) {
            boolean ok = grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED;
            geoCallback.invoke(geoOrigin, ok, false);
            geoCallback = null;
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
            prefs.edit().putString("server", u + "/").apply();
            runOnUiThread(new Runnable() { public void run() { openHome(); } });
        }

        @JavascriptInterface public void retry() {
            if (onSetupPage) runOnUiThread(new Runnable() { public void run() { openHome(); } });
        }
    }
}
