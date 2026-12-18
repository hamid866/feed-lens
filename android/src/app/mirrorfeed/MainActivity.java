package app.mirrorfeed;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.text.InputType;
import android.webkit.WebResourceError;
import android.widget.EditText;
import android.widget.Toast;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import android.net.Uri;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
import android.content.ClipData;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Mirror Feed. Two ways to run:
 *  - offline demo: the pages inside this package (assets/mirror) are shown, nothing is sent anywhere;
 *  - study server: the pages of ONE server are shown. For testing the address is typed at the start;
 *    a study build carries it in assets/server.txt.
 * No other website is shown inside the app. A link the person taps opens in the phone's browser or app.
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.mirror";
    private static final int PICK_FILES = 7;
    private WebView web;
    private ValueCallback<Uri[]> pending;   // waiting for the files the person picks
    private Uri server;                     // null = offline demo

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(0xFF5B3DF5);

        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setSupportZoom(false);
        WebView.setWebContentsDebuggingEnabled(false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (server != null && sameOrigin(uri, server)) return null;   // the study server: load normally
                if (!"https".equals(uri.getScheme()) || !HOST.equals(uri.getHost())) {
                    return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
                }
                String path = uri.getPath() == null || uri.getPath().equals("/") ? "/index.html" : uri.getPath();
                try {
                    InputStream in = getAssets().open("mirror" + path);
                    Map<String, String> headers = new HashMap<String, String>();
                    headers.put("Cache-Control", "no-store");
                    return new WebResourceResponse(mime(path), "utf-8", 200, "OK", headers, in);
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getHost())) return false;
                if (server != null && sameOrigin(uri, server)) return false;
                boolean web = "http".equals(uri.getScheme()) || "https".equals(uri.getScheme());
                // another website is never shown inside the app; a link the person taps opens outside it
                if (web && !(request.hasGesture() && request.isForMainFrame())) return true;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));   // links in posts, mailto: and the like
                } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (server != null && request.isForMainFrame()) {
                    Toast.makeText(MainActivity.this, "The study server cannot be reached.", Toast.LENGTH_LONG).show();
                    server = null;
                    askForServer();
                }
            }
        });

        // Opens the phone's file picker for the "Choose JSON files" button. The files are read by the page on the phone only.
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pending != null) pending.onReceiveValue(null);
                pending = callback;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                pick.setType("*/*");   // many phones label .json files as plain or unknown type, so do not filter here
                pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    startActivityForResult(Intent.createChooser(pick, "Choose your Instagram JSON files"), PICK_FILES);
                } catch (Exception e) {
                    pending = null;
                    return false;
                }
                return true;
            }
        });

        Uri built = asServer(builtInServer());
        if (built != null) {
            server = built;
            web.loadUrl(server.toString());
        } else if (savedInstanceState != null) {
            server = asServer(getPreferences(MODE_PRIVATE).getString("open", ""));
            web.restoreState(savedInstanceState);
        } else {
            askForServer();
        }
    }

    /** The test build asks once at each start: type the study server's address, or look at the offline demo. */
    private void askForServer() {
        final SharedPreferences prefs = getPreferences(MODE_PRIVATE);
        final EditText field = new EditText(this);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        field.setHint("for example 192.168.0.26:8081");
        field.setText(prefs.getString("address", ""));
        new AlertDialog.Builder(this)
            .setTitle("Study server")
            .setMessage("Type the server address to join a study, or choose the offline demo (nothing is sent).")
            .setView(field)
            .setCancelable(false)
            .setPositiveButton("Connect", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    String text = field.getText().toString().trim();
                    server = asServer(text);
                    if (server == null) {
                        Toast.makeText(MainActivity.this, "Use https, or a home network address such as 192.168.0.26:8081.", Toast.LENGTH_LONG).show();
                        askForServer();
                        return;
                    }
                    prefs.edit().putString("address", text).putString("open", text).apply();
                    web.loadUrl(server.toString());
                }
            })
            .setNegativeButton("Offline demo", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    server = null;
                    prefs.edit().putString("open", "").apply();
                    web.loadUrl("https://" + HOST + "/index.html");
                }
            })
            .show();
    }

    /** "192.168.0.26:8081" or "https://study.example.de" -> an address, or null if it is not allowed. */
    private static Uri asServer(String text) {
        if (text == null || text.trim().isEmpty()) return null;
        String t = text.trim();
        if (!t.contains("://")) t = (isHomeAddress(t.split("[:/]")[0]) ? "http://" : "https://") + t;
        Uri uri = Uri.parse(t);
        if (uri.getHost() == null) return null;
        if ("https".equals(uri.getScheme())) return uri;
        return "http".equals(uri.getScheme()) && isHomeAddress(uri.getHost()) ? uri : null;
    }

    private static boolean isHomeAddress(String host) {
        return host.matches("(192\\.168\\.\\d{1,3}\\.\\d{1,3})|(10\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3})|(172\\.(1[6-9]|2\\d|3[01])\\.\\d{1,3}\\.\\d{1,3})");
    }

    private static boolean sameOrigin(Uri a, Uri b) {
        return a.getScheme() != null && a.getScheme().equals(b.getScheme()) && a.getHost() != null && a.getHost().equals(b.getHost()) && a.getPort() == b.getPort();
    }

    private String builtInServer() {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(getAssets().open("server.txt"), "UTF-8"))) {
            return reader.readLine();
        } catch (IOException e) {
            return null;
        }
    }

    private static String mime(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".webmanifest")) return "application/manifest+json";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".svg")) return "image/svg+xml";
        return "application/octet-stream";
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PICK_FILES || pending == null) return;
        Uri[] picked = null;
        if (resultCode == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                picked = new Uri[clip.getItemCount()];
                for (int i = 0; i < clip.getItemCount(); i++) picked[i] = clip.getItemAt(i).getUri();
            } else if (data.getData() != null) {
                picked = new Uri[] { data.getData() };
            }
        }
        pending.onReceiveValue(picked);   // null = cancelled, so the button works again next time
        pending = null;
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
