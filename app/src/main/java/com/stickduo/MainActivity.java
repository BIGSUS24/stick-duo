package com.stickduo;

import android.app.Activity;
import android.content.Context;
import android.media.AudioManager;
import android.net.*;
import android.net.wifi.WifiManager;
import android.os.*;
import android.view.*;
import android.webkit.*;

/** Full-screen window that shows the game and gives it wifi access. */
public class MainActivity extends Activity {
    private final Net net = new Net();
    private WebView web;
    private WifiManager.WifiLock wifi;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        net.name = Build.MODEL;
        web = new WebView(this);
        web.setBackgroundColor(0xff000000);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100); // a big system font must not break the menus
        web.addJavascriptInterface(new Bridge(), "Net");
        web.loadUrl("file:///android_asset/index.html");
        setContentView(web);
        // Keeps wifi awake so the friend's moves arrive quickly.
        wifi = ((WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE)).createWifiLock(
                Build.VERSION.SDK_INT >= 29 ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF, "stickduo");
        wifi.setReferenceCounted(false);
    }

    class Bridge {
        @JavascriptInterface public void host() { useWifi(); net.host(); }
        @JavascriptInterface public void join(String ip) { useWifi(); net.join(ip); }
        @JavascriptInterface public void scan() { useWifi(); net.scan(); }
        @JavascriptInterface public void stop() { net.stop(); }
        @JavascriptInterface public void send(String m) { net.send(m); }
        @JavascriptInterface public String poll() { return net.poll(); }
        @JavascriptInterface public int backlog() { return net.backlog(); }
        @JavascriptInterface public String ips() { return String.join("  or  ", Net.addresses()); }
    }

    /** With mobile data on and a wifi that has no internet, Android would pick mobile data. Pick wifi instead. */
    private void useWifi() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        Network found = null;
        for (Network n : cm.getAllNetworks()) {
            NetworkCapabilities c = cm.getNetworkCapabilities(n);
            if (c != null && c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && !c.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) found = n;
        }
        cm.bindProcessToNetwork(found);
    }

    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    @Override protected void onResume() { super.onResume(); web.onResume(); wifi.acquire(); }
    @Override protected void onPause() { wifi.release(); web.onPause(); super.onPause(); }
    @Override protected void onDestroy() { net.stop(); web.destroy(); super.onDestroy(); }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("onBack()", r -> { if ("false".equals(r)) finish(); });
    }
}
