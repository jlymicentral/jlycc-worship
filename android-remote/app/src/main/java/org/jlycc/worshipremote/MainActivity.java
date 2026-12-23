package org.jlycc.worshipremote;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;
import org.json.JSONTokener;

public class MainActivity extends Activity {
    private static final String PREFS_NAME = "my_worship_remote_prefs";
    private static final String KEY_IP = "laptop_ip";
    private static final String KEY_PORT = "laptop_port";
    private static final String KEY_CODE = "pairing_code";
    private static final String DEFAULT_PORT = "8780";

    private SharedPreferences prefs;
    private View setupPanel;
    private View remotePanel;
    private EditText inputLink;
    private EditText inputIp;
    private EditText inputPort;
    private EditText inputCode;
    private TextView setupError;
    private TextView labelEndpoint;
    private WebView webView;
    private boolean linkHelperLoaded = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        setupPanel = findViewById(R.id.setup_panel);
        remotePanel = findViewById(R.id.remote_panel);
        inputLink = findViewById(R.id.input_link);
        inputIp = findViewById(R.id.input_ip);
        inputPort = findViewById(R.id.input_port);
        inputCode = findViewById(R.id.input_code);
        setupError = findViewById(R.id.setup_error);
        labelEndpoint = findViewById(R.id.label_endpoint);
        webView = findViewById(R.id.webview);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setCacheMode(WebSettings.LOAD_NO_CACHE);
        webView.setWebViewClient(new WebViewClient());

        Button btnFillLink = findViewById(R.id.btn_fill_link);
        btnFillLink.setOnClickListener(v -> onFillLinkClicked());

        Button btnConnect = findViewById(R.id.btn_connect);
        btnConnect.setOnClickListener(v -> onConnectClicked());

        Button btnChange = findViewById(R.id.btn_change);
        btnChange.setOnClickListener(v -> showSetup());

        String savedIp = prefs.getString(KEY_IP, "");
        String savedPort = prefs.getString(KEY_PORT, DEFAULT_PORT);
        String savedCode = prefs.getString(KEY_CODE, "");

        inputIp.setText(savedIp);
        inputPort.setText(savedPort);
        inputCode.setText(savedCode);

        if (!savedIp.isEmpty() && !savedCode.isEmpty()) {
            openRemote(savedIp, savedPort, savedCode);
        } else {
            showSetup();
        }
    }

    private boolean isAllowedRemoteIp(String ip) {
        String[] parts = ip.split("\\.");
        if (parts.length != 4) return false;
        int[] n = new int[4];
        for (int i = 0; i < 4; i++) {
            try {
                n[i] = Integer.parseInt(parts[i]);
            } catch (NumberFormatException e) {
                return false;
            }
            if (n[i] < 0 || n[i] > 255) return false;
        }
        // Tailscale CGNAT (100.64.0.0/10)
        if (n[0] == 100 && n[1] >= 64 && n[1] <= 127) return true;
        // Private IPv4 for hotspot / Bluetooth tethering (10/8, 172.16/12, 192.168/16)
        if (n[0] == 10) return true;
        if (n[0] == 172 && n[1] >= 16 && n[1] <= 31) return true;
        if (n[0] == 192 && n[1] == 168) return true;
        return false;
    }

    private void showConnectionError() {
        showSetup();
        setupError.setText("Connection timed out. Is the hotspot on? Same network?");
    }

    private WebViewClient createRemoteWebViewClient() {
        return new WebViewClient() {
            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    showConnectionError();
                }
            }

            @Override
            @SuppressWarnings("deprecation")
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                showConnectionError();
            }
        };
    }

    private void onConnectClicked() {
        String ip = inputIp.getText().toString().trim();
        String port = inputPort.getText().toString().trim();
        String code = inputCode.getText().toString().trim();

        if (ip.isEmpty()) {
            setupError.setText("Enter Laptop IP (Tailscale or hotspot/tethering).");
            return;
        }
        if (!isAllowedRemoteIp(ip)) {
            setupError.setText("Enter a Tailscale (100.64-127.x.x) or private IP (10.x, 172.16-31.x, 192.168.x).");
            return;
        }
        if (port.isEmpty()) {
            port = DEFAULT_PORT;
        }
        if (code.isEmpty()) {
            setupError.setText("Enter Pairing code.");
            return;
        }

        try {
            int portNum = Integer.parseInt(port);
            if (portNum < 1024 || portNum > 65535) {
                setupError.setText("Port must be between 1024 and 65535.");
                return;
            }
        } catch (NumberFormatException e) {
            setupError.setText("Invalid port number.");
            return;
        }

        setupError.setText("");
        prefs.edit()
                .putString(KEY_IP, ip)
                .putString(KEY_PORT, port)
                .putString(KEY_CODE, code)
                .apply();

        openRemote(ip, port, code);
    }

    private void ensureLinkHelperLoaded(Runnable onReady) {
        if (linkHelperLoaded) {
            onReady.run();
            return;
        }
        try (InputStream is = getAssets().open("remote-link.js");
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[2048];
            int n;
            while ((n = is.read(buf)) != -1) out.write(buf, 0, n);
            String js = out.toString(StandardCharsets.UTF_8.name());
            webView.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView view, String url) {
                    webView.setWebViewClient(new WebViewClient());
                    linkHelperLoaded = true;
                    onReady.run();
                }
            });
            webView.loadDataWithBaseURL(null, "<script>" + js + "</script>", "text/html", "utf-8", null);
        } catch (Exception e) {
            setupError.setText("Could not load link parser.");
        }
    }

    private void onFillLinkClicked() {
        String raw = inputLink.getText().toString().trim();
        if (raw.isEmpty()) {
            setupError.setText("Paste a pairing link first.");
            return;
        }
        // Reuse shared src/core/remote-link.js parser via WebView so parsing lives in one place.
        ensureLinkHelperLoaded(() -> {
            String expr = "JSON.stringify(window.RemoteLink ? window.RemoteLink.parsePairingLink("
                    + JSONObject.quote(raw) + ") : null)";
            webView.evaluateJavascript(expr, value -> {
                try {
                    Object decoded = new JSONTokener(value).nextValue();
                    if (!(decoded instanceof String) || "null".equals(decoded)) {
                        setupError.setText("Invalid pairing link.");
                        return;
                    }
                    JSONObject obj = new JSONObject((String) decoded);
                    String ip = obj.optString("ip", "");
                    String port = obj.optString("port", "");
                    String code = obj.optString("code", "");
                    if (ip.isEmpty() && code.isEmpty()) {
                        setupError.setText("Invalid pairing link.");
                        return;
                    }
                    if (!ip.isEmpty()) inputIp.setText(ip);
                    if (!port.isEmpty()) inputPort.setText(port);
                    if (!code.isEmpty()) inputCode.setText(code);
                    setupError.setText("");
                } catch (Exception e) {
                    setupError.setText("Invalid pairing link.");
                }
            });
        });
    }

    private void showSetup() {
        linkHelperLoaded = false;
        remotePanel.setVisibility(View.GONE);
        setupPanel.setVisibility(View.VISIBLE);
    }

    private void openRemote(String ip, String port, String code) {
        linkHelperLoaded = false;
        setupPanel.setVisibility(View.GONE);
        remotePanel.setVisibility(View.VISIBLE);
        labelEndpoint.setText("http://" + ip + ":" + port + "/");
        webView.setWebViewClient(createRemoteWebViewClient());
        // Pass pairing code via URL hash fragment so it is never sent in HTTP request logs.
        String url = "http://" + ip + ":" + port + "/#code=" + Uri.encode(code);
        webView.loadUrl(url);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
