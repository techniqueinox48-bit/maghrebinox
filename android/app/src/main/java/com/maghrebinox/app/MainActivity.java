package com.maghrebinox.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.pdf.PdfDocument;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.Settings;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.util.Base64;
import android.widget.EditText;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

public class MainActivity extends Activity {
    private static final int REQ_CAMERA = 101;
    private static final int REQ_FILE = 102;
    private static final int REQ_NOTIF = 103;
    private static final String NOTIF_CH = "maghrebinox_alerts";
    private WebView webView;
    private WebView pendingPdfView;
    private PermissionRequest pendingWebPerm;
    private ValueCallback<Uri[]> fileCallback;
    private long lastBackPress = 0L;

    private void ensureNotifChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    NotificationChannel ch = new NotificationChannel(NOTIF_CH, "Alertes Maghreb Inox", NotificationManager.IMPORTANCE_HIGH);
                    ch.setDescription("Notifications des messages, ordres de fabrication, stock et mises à jour");
                    ch.enableVibration(true);
                    nm.createNotificationChannel(ch);
                }
            } catch (Exception ignored) {}
        }
    }

    private void cleanupOldExports() {
        try {
            File pdfDir = new File(getCacheDir(), "pdfs");
            File[] files = pdfDir.listFiles();
            if (files != null) {
                long cutoff = System.currentTimeMillis() - 24L * 3600L * 1000L;
                for (File f : files) {
                    if (f.isFile() && f.lastModified() < cutoff) f.delete();
                }
            }
        } catch (Exception ignored) {}
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView.enableSlowWholeDocumentDraw();
        ensureNotifChannel();
        cleanupOldExports();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#080D18"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if ("file".equals(scheme)) {
                    return false;
                }
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    String host = uri.getHost();
                    if (host != null && host.contains("techniqueinox48-bit.github.io")) {
                        return false;
                    }
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    return true;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {}
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean needsCam = false;
                    for (String res : request.getResources()) {
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                            needsCam = true;
                            break;
                        }
                    }
                    if (!needsCam) {
                        request.grant(request.getResources());
                        return;
                    }
                    if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(request.getResources());
                    } else {
                        pendingWebPerm = request;
                        requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    startActivityForResult(params.createIntent(), REQ_FILE);
                    return true;
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
            }

            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message)
                        .setPositiveButton("OK", (d, w) -> result.confirm())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message)
                        .setPositiveButton("OK", (d, w) -> result.confirm())
                        .setNegativeButton("Annuler", (d, w) -> result.cancel())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, JsPromptResult result) {
                EditText input = new EditText(MainActivity.this);
                input.setText(defaultValue);
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message)
                        .setView(input)
                        .setPositiveButton("OK", (d, w) -> result.confirm(input.getText().toString()))
                        .setNegativeButton("Annuler", (d, w) -> result.cancel())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }
        });

        webView.loadUrl("file:///android_asset/index.html");
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_CAMERA && pendingWebPerm != null) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                pendingWebPerm.grant(pendingWebPerm.getResources());
            } else {
                pendingWebPerm.deny();
            }
            pendingWebPerm = null;
        } else if (requestCode == REQ_NOTIF) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            final String st = granted ? "granted" : "denied";
            if (webView != null) {
                webView.evaluateJavascript("(function(){if(window.miNotifPermResult)window.miNotifPermResult('" + st + "');})()", null);
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE && fileCallback != null) {
            Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            fileCallback.onReceiveValue(results);
            fileCallback = null;
        }
    }

    class AndroidBridge {
        @JavascriptInterface
        public String getNotificationPermissionStatus() {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (Build.VERSION.SDK_INT >= 24 && nm != null && !nm.areNotificationsEnabled()) {
                    return "denied";
                }
                if (Build.VERSION.SDK_INT >= 33) {
                    return checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED ? "granted" : "default";
                }
                return "granted";
            } catch (Exception e) {
                return "default";
            }
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(() -> {
                try {
                    ensureNotifChannel();
                    if (Build.VERSION.SDK_INT >= 33) {
                        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
                            if (webView != null) webView.evaluateJavascript("(function(){if(window.miNotifPermResult)window.miNotifPermResult('granted');})()", null);
                        } else {
                            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
                        }
                        return;
                    }
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (Build.VERSION.SDK_INT >= 24 && nm != null && !nm.areNotificationsEnabled()) {
                        Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                        i.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                        startActivity(i);
                        return;
                    }
                    if (webView != null) webView.evaluateJavascript("(function(){if(window.miNotifPermResult)window.miNotifPermResult('granted');})()", null);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void showSystemNotification(final String title, final String body, final String tag) {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        return;
                    }
                    ensureNotifChannel();
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm == null) return;
                    Intent launch = new Intent(MainActivity.this, MainActivity.class);
                    launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
                    PendingIntent pi = PendingIntent.getActivity(MainActivity.this, 0, launch, flags);
                    Notification.Builder b = Build.VERSION.SDK_INT >= 26
                            ? new Notification.Builder(MainActivity.this, NOTIF_CH)
                            : new Notification.Builder(MainActivity.this);
                    b.setSmallIcon(R.mipmap.ic_launcher)
                            .setContentTitle(title != null && !title.isEmpty() ? title : "Maghreb Inox")
                            .setContentText(body != null ? body : "")
                            .setStyle(new Notification.BigTextStyle().bigText(body != null ? body : ""))
                            .setAutoCancel(true)
                            .setContentIntent(pi);
                    if (Build.VERSION.SDK_INT < 26) {
                        b.setDefaults(Notification.DEFAULT_ALL);
                        b.setPriority(Notification.PRIORITY_HIGH);
                    }
                    int nid = tag != null && !tag.isEmpty() ? tag.hashCode() : (int) (System.currentTimeMillis() & 0x7fffffff);
                    nm.notify(nid, b.build());
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void printHtml(final String htmlContent, final String jobName) {
            runOnUiThread(() -> {
                WebView printView = new WebView(MainActivity.this);
                printView.getSettings().setJavaScriptEnabled(false);
                printView.getSettings().setAllowFileAccess(true);
                printView.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                        if (pm != null) {
                            String name = (jobName != null && !jobName.isEmpty()) ? jobName : "MaghrebInox-Document";
                            PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(name);
                            PrintAttributes attrs = new PrintAttributes.Builder()
                                    .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                                    .build();
                            pm.print(name, adapter, attrs);
                        }
                    }
                });
                printView.loadDataWithBaseURL("file:///android_asset/", htmlContent, "text/html", "UTF-8", null);
            });
        }

        @JavascriptInterface
        public void requestCameraPermission() {
            runOnUiThread(() -> {
                if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                }
            });
        }

        @JavascriptInterface
        public void shareText(final String subject, final String text) {
            runOnUiThread(() -> {
                try {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("text/plain");
                    if (subject != null && !subject.isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, subject);
                    send.putExtra(Intent.EXTRA_TEXT, text);
                    startActivity(Intent.createChooser(send, "Partager la Facture Proforma"));
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void openUri(final String url) {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        @SuppressLint("SetJavaScriptEnabled")
        public void sharePdf(final String htmlContent, final String fileName, final String mode, final String target, final String subject, final String bodyText) {
            runOnUiThread(() -> {
                try {
                    final int pageW = 794;
                    final int pageH = 1123;
                    final WebView pdfView = new WebView(MainActivity.this);
                    pendingPdfView = pdfView;
                    pdfView.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
                    pdfView.setBackgroundColor(Color.WHITE);
                    WebSettings ps = pdfView.getSettings();
                    ps.setJavaScriptEnabled(true);
                    ps.setAllowFileAccess(true);
                    ps.setUseWideViewPort(false);
                    ps.setLoadWithOverviewMode(false);
                    ps.setDefaultTextEncodingName("UTF-8");

                    int wSpec = View.MeasureSpec.makeMeasureSpec(pageW, View.MeasureSpec.EXACTLY);
                    int hSpec = View.MeasureSpec.makeMeasureSpec(pageH, View.MeasureSpec.EXACTLY);
                    pdfView.measure(wSpec, hSpec);
                    pdfView.layout(0, 0, pageW, pageH);

                    pdfView.setWebViewClient(new WebViewClient() {
                        private boolean exported = false;
                        @Override
                        public void onPageFinished(WebView view, String url) {
                            if (exported) return;
                            exported = true;
                            view.postDelayed(() -> view.evaluateJavascript(
                                "(function(){return Math.max(document.body?document.body.scrollHeight:0,document.documentElement?document.documentElement.scrollHeight:0);})()",
                                val -> {
                                    int contentH = pageH;
                                    try {
                                        if (val != null) {
                                            float parsed = Float.parseFloat(val.replace("\"", "").trim());
                                            if (parsed > 200) contentH = (int) Math.ceil(parsed) + 24;
                                        }
                                    } catch (Exception ignored) {}
                                    int totalH = Math.max(pageH, contentH);
                                    int msW = View.MeasureSpec.makeMeasureSpec(pageW, View.MeasureSpec.EXACTLY);
                                    int msH = View.MeasureSpec.makeMeasureSpec(totalH, View.MeasureSpec.EXACTLY);
                                    view.measure(msW, msH);
                                    view.layout(0, 0, pageW, totalH);
                                    view.postDelayed(() -> exportAndSharePdf(view, pageW, pageH, totalH, fileName, mode, target, subject, bodyText), 200);
                                }
                            ), 350);
                        }
                    });
                    pdfView.loadDataWithBaseURL("file:///android_asset/", htmlContent, "text/html", "UTF-8", null);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Erreur PDF: " + e.getMessage(), Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public String getWhatsAppStatus() {
            try {
                PackageManager pm = getPackageManager();
                boolean hasW4b = pm.getLaunchIntentForPackage("com.whatsapp.w4b") != null;
                boolean hasWa = pm.getLaunchIntentForPackage("com.whatsapp") != null;
                if (hasW4b && hasWa) return "both";
                if (hasW4b) return "w4b";
                if (hasWa) return "wa";
            } catch (Exception ignored) {}
            return "none";
        }

        @JavascriptInterface
        public void openWhatsAppChat(final String phone, final String text, final String appPref) {
            runOnUiThread(() -> {
                try {
                    String digits = phone != null ? phone.replaceAll("[^0-9]", "") : "";
                    String url = "https://api.whatsapp.com/send?" + (!digits.isEmpty() ? ("phone=" + digits + "&") : "")
                            + "text=" + Uri.encode(text != null ? text : "");
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    PackageManager pm = getPackageManager();
                    String pkg = resolveWhatsAppPackage(pm, appPref);
                    if (pkg != null) i.setPackage(pkg);
                    startActivity(i);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Impossible d'ouvrir WhatsApp", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public String getAppVersion() {
            try {
                PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                String vn = pi.versionName != null ? pi.versionName : "1.0.39";
                long vc = Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
                return "{\"version\":\"" + vn.replace("\"", "") + "\",\"build\":" + vc + ",\"platform\":\"android\"}";
            } catch (Exception e) {
                return "{\"version\":\"1.0.39\",\"build\":39,\"platform\":\"android\"}";
            }
        }

        @JavascriptInterface
        public void downloadAndInstallApk(final String apkUrl, final String version) {
            if (apkUrl == null || !apkUrl.startsWith("https://")) {
                notifyUpdateProgress(0, "error", "URL APK invalide");
                return;
            }
            new Thread(() -> {
                HttpURLConnection conn = null;
                try {
                    notifyUpdateProgress(2, "downloading", "Connexion au serveur de mise à jour...");
                    File dir = new File(getCacheDir(), "pdfs");
                    if (!dir.exists()) dir.mkdirs();
                    String safeVer = (version != null ? version : "latest").replaceAll("[^a-zA-Z0-9._-]", "_");
                    File outFile = new File(dir, "maghrebinox-update-" + safeVer + ".apk");
                    File tmpFile = new File(dir, "maghrebinox-update-" + safeVer + ".apk.part");

                    String curUrl = apkUrl;
                    for (int hop = 0; hop < 5; hop++) {
                        URL u = new URL(curUrl);
                        conn = (HttpURLConnection) u.openConnection();
                        conn.setInstanceFollowRedirects(true);
                        conn.setConnectTimeout(15000);
                        conn.setReadTimeout(30000);
                        conn.setRequestProperty("Cache-Control", "no-cache");
                        int code = conn.getResponseCode();
                        if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                            String loc = conn.getHeaderField("Location");
                            conn.disconnect();
                            if (loc == null || loc.isEmpty()) break;
                            curUrl = loc;
                            continue;
                        }
                        if (code < 200 || code >= 300) {
                            notifyUpdateProgress(0, "error", "Erreur téléchargement HTTP " + code);
                            return;
                        }
                        break;
                    }
                    if (conn == null) {
                        notifyUpdateProgress(0, "error", "Connexion impossible");
                        return;
                    }
                    int total = conn.getContentLength();
                    try (InputStream in = conn.getInputStream();
                         FileOutputStream fos = new FileOutputStream(tmpFile)) {
                        byte[] buf = new byte[16384];
                        long read = 0;
                        int lastPct = 2;
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            fos.write(buf, 0, n);
                            read += n;
                            int pct = total > 0 ? Math.min(98, (int) ((read * 98L) / total)) : Math.min(95, lastPct + 2);
                            if (pct - lastPct >= 4) {
                                lastPct = pct;
                                notifyUpdateProgress(pct, "downloading", "Téléchargement... " + pct + "% (" + (read / 1024) + " Ko)");
                            }
                        }
                    }
                    if (!tmpFile.exists() || tmpFile.length() < 50000L) {
                        if (tmpFile.exists()) tmpFile.delete();
                        notifyUpdateProgress(0, "error", "Fichier APK incomplet");
                        return;
                    }
                    if (outFile.exists()) outFile.delete();
                    if (!tmpFile.renameTo(outFile)) {
                        notifyUpdateProgress(0, "error", "Erreur écriture fichier APK");
                        return;
                    }
                    notifyUpdateProgress(100, "ready", "Téléchargement terminé — ouverture de l'installateur...");
                    runOnUiThread(() -> launchApkInstaller(outFile));
                } catch (Exception e) {
                    notifyUpdateProgress(0, "error", "Erreur: " + (e.getMessage() != null ? e.getMessage() : "Réseau indisponible"));
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }).start();
        }

        @JavascriptInterface
        @SuppressLint("SetJavaScriptEnabled")
        public void renderPdfBase64(final String htmlContent, final String fileName) {
            runOnUiThread(() -> {
                try {
                    final int pageW = 794;
                    final int pageH = 1123;
                    final WebView pdfView = new WebView(MainActivity.this);
                    pendingPdfView = pdfView;
                    pdfView.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
                    pdfView.setBackgroundColor(Color.WHITE);
                    WebSettings ps = pdfView.getSettings();
                    ps.setJavaScriptEnabled(true);
                    ps.setAllowFileAccess(true);
                    ps.setUseWideViewPort(false);
                    ps.setLoadWithOverviewMode(false);
                    ps.setDefaultTextEncodingName("UTF-8");

                    int wSpec = View.MeasureSpec.makeMeasureSpec(pageW, View.MeasureSpec.EXACTLY);
                    int hSpec = View.MeasureSpec.makeMeasureSpec(pageH, View.MeasureSpec.EXACTLY);
                    pdfView.measure(wSpec, hSpec);
                    pdfView.layout(0, 0, pageW, pageH);

                    pdfView.setWebViewClient(new WebViewClient() {
                        private boolean exported = false;
                        @Override
                        public void onPageFinished(WebView view, String url) {
                            if (exported) return;
                            exported = true;
                            view.postDelayed(() -> view.evaluateJavascript(
                                "(function(){return Math.max(document.body?document.body.scrollHeight:0,document.documentElement?document.documentElement.scrollHeight:0);})()",
                                val -> {
                                    int contentH = pageH;
                                    try {
                                        if (val != null) {
                                            float parsed = Float.parseFloat(val.replace("\"", "").trim());
                                            if (parsed > 200) contentH = (int) Math.ceil(parsed) + 24;
                                        }
                                    } catch (Exception ignored) {}
                                    int totalH = Math.max(pageH, contentH);
                                    int msW = View.MeasureSpec.makeMeasureSpec(pageW, View.MeasureSpec.EXACTLY);
                                    int msH = View.MeasureSpec.makeMeasureSpec(totalH, View.MeasureSpec.EXACTLY);
                                    view.measure(msW, msH);
                                    view.layout(0, 0, pageW, totalH);
                                    view.postDelayed(() -> exportPdfToBase64Callback(view, pageW, pageH, totalH), 200);
                                }
                            ), 350);
                        }
                    });
                    pdfView.loadDataWithBaseURL("file:///android_asset/", htmlContent, "text/html", "UTF-8", null);
                } catch (Exception e) {
                    deliverPdfBase64(null, e.getMessage());
                }
            });
        }

        @JavascriptInterface
        public void saveAndShareFile(final String content, final String fileName, final String mimeType) {
            runOnUiThread(() -> {
                try {
                    File outDir = new File(getCacheDir(), "pdfs");
                    if (!outDir.exists()) outDir.mkdirs();
                    String safeName = (fileName != null && !fileName.trim().isEmpty())
                            ? fileName.replaceAll("[^a-zA-Z0-9._-]", "_")
                            : "export_maghrebinox.txt";
                    File outFile = new File(outDir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write((content != null ? content : "").getBytes("UTF-8"));
                    }
                    Uri uri = PdfFileProvider.getUriForFile(outFile);
                    String mime = (mimeType != null && !mimeType.isEmpty()) ? mimeType.split(";")[0].trim() : "*/*";
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType(mime);
                    send.putExtra(Intent.EXTRA_STREAM, uri);
                    send.putExtra(Intent.EXTRA_SUBJECT, safeName);
                    send.setClipData(ClipData.newRawUri(safeName, uri));
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(send, "Exporter / Partager " + safeName));
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Erreur export: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public String getInstalledApps() {
            try {
                PackageManager pm = getPackageManager();
                String[][] catalog = new String[][]{
                        {"wa", "WhatsApp", "com.whatsapp", "msg"},
                        {"w4b", "WhatsApp Business", "com.whatsapp.w4b", "msg"},
                        {"tg", "Telegram", "org.telegram.messenger", "msg"},
                        {"viber", "Viber", "com.viber.voip", "msg"},
                        {"gmail", "Gmail", "com.google.android.gm", "mail"},
                        {"outlook", "Microsoft Outlook", "com.microsoft.office.outlook", "mail"},
                        {"gdrive", "Google Drive", "com.google.android.apps.docs", "cloud"},
                        {"gsheets", "Google Sheets", "com.google.android.apps.docs.editors.sheets", "office"},
                        {"gdocs", "Google Docs", "com.google.android.apps.docs.editors.docs", "office"},
                        {"excel", "Microsoft Excel", "com.microsoft.office.excel", "office"},
                        {"adobe", "Adobe Acrobat PDF", "com.adobe.reader", "office"},
                        {"wps", "WPS Office", "cn.wps.moffice_eng", "office"},
                        {"maps", "Google Maps", "com.google.android.apps.maps", "tools"},
                        {"cal", "Google Agenda", "com.google.android.calendar", "tools"},
                        {"chrome", "Google Chrome", "com.android.chrome", "tools"}
                };
                Set<String> seen = new HashSet<>();
                StringBuilder sb = new StringBuilder("[");
                boolean first = true;
                for (String[] item : catalog) {
                    String id = item[0], name = item[1], pkg = item[2], cat = item[3];
                    boolean inst = pm.getLaunchIntentForPackage(pkg) != null;
                    seen.add(pkg);
                    if (!first) sb.append(",");
                    first = false;
                    sb.append("{\"id\":\"").append(jsonEsc(id))
                            .append("\",\"name\":\"").append(jsonEsc(name))
                            .append("\",\"pkg\":\"").append(jsonEsc(pkg))
                            .append("\",\"cat\":\"").append(jsonEsc(cat))
                            .append("\",\"installed\":").append(inst ? "true" : "false")
                            .append(",\"pdf\":true}");
                }
                try {
                    Intent pdfProbe = new Intent(Intent.ACTION_SEND);
                    pdfProbe.setType("application/pdf");
                    List<ResolveInfo> ris = pm.queryIntentActivities(pdfProbe, PackageManager.MATCH_DEFAULT_ONLY);
                    String myPkg = getPackageName();
                    int extra = 0;
                    for (ResolveInfo ri : ris) {
                        if (ri == null || ri.activityInfo == null) continue;
                        String pkg = ri.activityInfo.packageName;
                        if (pkg == null || pkg.equals(myPkg) || seen.contains(pkg)) continue;
                        seen.add(pkg);
                        CharSequence lbl = ri.loadLabel(pm);
                        String nm = (lbl != null && lbl.length() > 0) ? lbl.toString() : pkg;
                        if (!first) sb.append(",");
                        first = false;
                        sb.append("{\"id\":\"ext_").append(extra++)
                                .append("\",\"name\":\"").append(jsonEsc(nm))
                                .append("\",\"pkg\":\"").append(jsonEsc(pkg))
                                .append("\",\"cat\":\"other\",\"installed\":true,\"pdf\":true}");
                        if (extra >= 20) break;
                    }
                } catch (Exception ignored) {}
                sb.append("]");
                return sb.toString();
            } catch (Exception e) {
                return "[]";
            }
        }

        @JavascriptInterface
        public boolean launchApp(final String pkg, final String fallbackUrl) {
            try {
                PackageManager pm = getPackageManager();
                if (pkg != null && !pkg.trim().isEmpty()) {
                    Intent launch = pm.getLaunchIntentForPackage(pkg.trim());
                    if (launch != null) {
                        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        runOnUiThread(() -> {
                            try { startActivity(launch); } catch (Exception ignored) {}
                        });
                        return true;
                    }
                }
                if (fallbackUrl != null && !fallbackUrl.trim().isEmpty()) {
                    runOnUiThread(() -> {
                        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(fallbackUrl.trim()))); } catch (Exception ignored) {}
                    });
                    return true;
                }
            } catch (Exception ignored) {}
            return false;
        }

        @JavascriptInterface
        public void sharePdfToPackage(final String htmlContent, final String fileName, final String pkgName, final String subject, final String bodyText) {
            String mode = (pkgName != null && !pkgName.trim().isEmpty()) ? ("pkg:" + pkgName.trim()) : "share";
            sharePdf(htmlContent, fileName, mode, "", subject, bodyText);
        }

        @JavascriptInterface
        public void shareTextToPackage(final String pkgName, final String subject, final String text) {
            runOnUiThread(() -> {
                try {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("text/plain");
                    if (subject != null && !subject.isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, subject);
                    send.putExtra(Intent.EXTRA_TEXT, text != null ? text : "");
                    if (pkgName != null && !pkgName.trim().isEmpty()) {
                        send.setPackage(pkgName.trim());
                        try {
                            startActivity(send);
                            return;
                        } catch (Exception ignored) {
                            send.setPackage(null);
                        }
                    }
                    startActivity(Intent.createChooser(send, "Partager via une application"));
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Aucune application compatible", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void openExternalAction(final String type, final String target, final String subject, final String body) {
            runOnUiThread(() -> {
                try {
                    String t = type != null ? type.toLowerCase().trim() : "";
                    String tgt = target != null ? target.trim() : "";
                    if ("tel".equals(t)) {
                        startActivity(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + tgt)));
                        return;
                    }
                    if ("sms".equals(t)) {
                        Intent i = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + tgt));
                        if (body != null && !body.isEmpty()) i.putExtra("sms_body", body);
                        startActivity(i);
                        return;
                    }
                    if ("mailto".equals(t)) {
                        Intent i = new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:" + tgt));
                        if (subject != null && !subject.isEmpty()) i.putExtra(Intent.EXTRA_SUBJECT, subject);
                        if (body != null && !body.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, body);
                        startActivity(Intent.createChooser(i, "Envoyer un Email"));
                        return;
                    }
                    if ("maps".equals(t) || "geo".equals(t)) {
                        Uri gUri = Uri.parse("geo:0,0?q=" + Uri.encode(tgt.isEmpty() ? "Zone Industrielle Sidi Khettab, Relizane, Algeria" : tgt));
                        Intent mapI = new Intent(Intent.ACTION_VIEW, gUri);
                        try { startActivity(mapI); return; } catch (Exception ignored) {}
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/maps/search/?api=1&query=" + Uri.encode(tgt))));
                        return;
                    }
                    if (!tgt.isEmpty()) {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(tgt)));
                    }
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Application indisponible", Toast.LENGTH_SHORT).show();
                }
            });
        }
    }

    private static String jsonEsc(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n").replace("\r", "").replace("\t", " ");
    }

    private String resolveWhatsAppPackage(PackageManager pm, String pref) {
        boolean hasW4b = pm.getLaunchIntentForPackage("com.whatsapp.w4b") != null;
        boolean hasWa = pm.getLaunchIntentForPackage("com.whatsapp") != null;
        if ("whatsapp_w4b".equals(pref) || "w4b".equals(pref)) {
            if (hasW4b) return "com.whatsapp.w4b";
            if (hasWa) return "com.whatsapp";
            return null;
        }
        if ("whatsapp_wa".equals(pref) || "wa".equals(pref)) {
            if (hasWa) return "com.whatsapp";
            if (hasW4b) return "com.whatsapp.w4b";
            return null;
        }
        if (hasW4b) return "com.whatsapp.w4b";
        if (hasWa) return "com.whatsapp";
        return null;
    }

    private void exportPdfToBase64Callback(WebView view, int pageW, int pageH, int totalH) {
        PdfDocument doc = new PdfDocument();
        try {
            int pageCount = Math.max(1, (int) Math.ceil((double) totalH / (double) pageH));
            float scale = 595f / (float) pageW;
            for (int p = 0; p < pageCount; p++) {
                PdfDocument.PageInfo info = new PdfDocument.PageInfo.Builder(595, 842, p + 1).create();
                PdfDocument.Page page = doc.startPage(info);
                Canvas canvas = page.getCanvas();
                canvas.drawColor(Color.WHITE);
                canvas.save();
                canvas.scale(scale, scale);
                canvas.translate(0, -p * pageH);
                view.draw(canvas);
                canvas.restore();
                doc.finishPage(page);
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            doc.writeTo(baos);
            doc.close();
            doc = null;
            pendingPdfView = null;
            String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
            deliverPdfBase64(b64, null);
        } catch (Exception e) {
            deliverPdfBase64(null, e.getMessage());
        } finally {
            if (doc != null) {
                try { doc.close(); } catch (Exception ignored) {}
            }
            pendingPdfView = null;
        }
    }

    private void deliverPdfBase64(final String b64, final String err) {
        runOnUiThread(() -> {
            if (webView == null) return;
            if (b64 != null) {
                webView.evaluateJavascript("(function(){if(window._onAndroidPdfReady)window._onAndroidPdfReady('" + b64 + "',null);})()", null);
            } else {
                String safeErr = (err != null ? err : "PDF error").replace("'", "\\'").replace("\n", " ");
                webView.evaluateJavascript("(function(){if(window._onAndroidPdfReady)window._onAndroidPdfReady(null,'" + safeErr + "');})()", null);
            }
        });
    }

    private void exportAndSharePdf(WebView view, int pageW, int pageH, int totalH, String fileName, String mode, String target, String subject, String bodyText) {
        PdfDocument doc = new PdfDocument();
        try {
            File pdfDir = new File(getCacheDir(), "pdfs");
            if (!pdfDir.exists()) pdfDir.mkdirs();
            String safeName = (fileName != null && !fileName.trim().isEmpty())
                    ? fileName.replaceAll("[^a-zA-Z0-9._-]", "_")
                    : "Facture_Proforma.pdf";
            if (!safeName.toLowerCase().endsWith(".pdf")) safeName += ".pdf";
            File outFile = new File(pdfDir, safeName);

            int pageCount = Math.max(1, (int) Math.ceil((double) totalH / (double) pageH));
            float scale = 595f / (float) pageW;
            for (int p = 0; p < pageCount; p++) {
                PdfDocument.PageInfo info = new PdfDocument.PageInfo.Builder(595, 842, p + 1).create();
                PdfDocument.Page page = doc.startPage(info);
                Canvas canvas = page.getCanvas();
                canvas.drawColor(Color.WHITE);
                canvas.save();
                canvas.scale(scale, scale);
                canvas.translate(0, -p * pageH);
                view.draw(canvas);
                canvas.restore();
                doc.finishPage(page);
            }
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                doc.writeTo(fos);
            }
            doc.close();
            doc = null;
            pendingPdfView = null;

            Uri pdfUri = PdfFileProvider.getUriForFile(outFile);
            launchPdfShareIntent(pdfUri, safeName, mode, target, subject, bodyText);
        } catch (Exception e) {
            Toast.makeText(this, "Erreur génération PDF: " + e.getMessage(), Toast.LENGTH_LONG).show();
        } finally {
            if (doc != null) {
                try { doc.close(); } catch (Exception ignored) {}
            }
            pendingPdfView = null;
        }
    }

    private void launchPdfShareIntent(Uri pdfUri, String safeName, String mode, String target, String subject, String bodyText) {
        String label = (safeName != null && !safeName.isEmpty()) ? safeName : "Document_MaghrebInox.pdf";
        Intent base = new Intent(Intent.ACTION_SEND);
        base.setType("application/pdf");
        base.putExtra(Intent.EXTRA_STREAM, pdfUri);
        base.setClipData(ClipData.newRawUri(label, pdfUri));
        base.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (subject != null && !subject.isEmpty()) base.putExtra(Intent.EXTRA_SUBJECT, subject);
        if (bodyText != null && !bodyText.isEmpty()) base.putExtra(Intent.EXTRA_TEXT, bodyText);

        PackageManager pm = getPackageManager();
        if (mode != null && mode.startsWith("pkg:") && mode.length() > 4) {
            String targetPkg = mode.substring(4).trim();
            if (!targetPkg.isEmpty()) {
                base.setPackage(targetPkg);
                grantUriPermission(targetPkg, pdfUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    startActivity(base);
                    return;
                } catch (Exception ignored) {
                    base.setPackage(null);
                }
            }
        }
        if (mode != null && mode.startsWith("whatsapp")) {
            if (bodyText != null && !bodyText.trim().isEmpty()) {
                try {
                    ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("Message Maghreb Inox", bodyText));
                } catch (Exception ignored) {}
            }
            String waPkg = resolveWhatsAppPackage(pm, mode);
            if (waPkg != null) {
                base.setPackage(waPkg);
                grantUriPermission(waPkg, pdfUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (target != null && !target.trim().isEmpty()) {
                    String digits = target.replaceAll("[^0-9]", "");
                    if (!digits.isEmpty()) base.putExtra("jid", digits + "@s.whatsapp.net");
                }
                try {
                    Toast.makeText(this, "PDF prêt sur WhatsApp • Message client joint", Toast.LENGTH_SHORT).show();
                    startActivity(base);
                    return;
                } catch (Exception ignored) {
                    base.setPackage(null);
                    base.removeExtra("jid");
                }
            }
            startActivity(Intent.createChooser(base, "Partager " + label + " sur WhatsApp"));
            return;
        }

        if ("email".equals(mode)) {
            if (target != null && !target.trim().isEmpty()) {
                base.putExtra(Intent.EXTRA_EMAIL, new String[]{target.trim()});
            }
            Intent mailQuery = new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:"));
            List<ResolveInfo> mailApps = pm.queryIntentActivities(mailQuery, 0);
            Set<String> seen = new HashSet<>();
            List<Intent> targeted = new ArrayList<>();
            for (ResolveInfo ri : mailApps) {
                String pkg = ri.activityInfo.packageName;
                if (seen.add(pkg)) {
                    grantUriPermission(pkg, pdfUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    Intent ei = new Intent(base);
                    ei.setPackage(pkg);
                    targeted.add(ei);
                }
            }
            if (targeted.size() == 1) {
                try {
                    startActivity(targeted.get(0));
                    return;
                } catch (Exception ignored) {}
            } else if (targeted.size() > 1) {
                Intent chooser = Intent.createChooser(targeted.remove(0), "Envoyer " + label + " par Email");
                chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, targeted.toArray(new Intent[0]));
                startActivity(chooser);
                return;
            }
            startActivity(Intent.createChooser(base, "Envoyer " + label + " par Email"));
            return;
        }

        if ("view".equals(mode) || "open".equals(mode)) {
            Intent viewIntent = new Intent(Intent.ACTION_VIEW);
            viewIntent.setDataAndType(pdfUri, "application/pdf");
            viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            List<ResolveInfo> viewers = pm.queryIntentActivities(viewIntent, PackageManager.MATCH_DEFAULT_ONLY);
            for (ResolveInfo ri : viewers) {
                grantUriPermission(ri.activityInfo.packageName, pdfUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            try {
                startActivity(Intent.createChooser(viewIntent, "Ouvrir " + label));
                return;
            } catch (Exception ignored) {}
        }

        List<ResolveInfo> shareTargets = pm.queryIntentActivities(base, PackageManager.MATCH_DEFAULT_ONLY);
        for (ResolveInfo ri : shareTargets) {
            grantUriPermission(ri.activityInfo.packageName, pdfUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }
        Intent chooser = Intent.createChooser(base, "Partager PDF : " + label);
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivity(chooser);
    }

    private File pendingInstallApk;

    private void notifyUpdateProgress(final int pct, final String status, final String msg) {
        runOnUiThread(() -> {
            if (webView == null) return;
            String safeSt = (status != null ? status : "").replace("\\", "\\\\").replace("'", "\\'");
            String safeMsg = (msg != null ? msg : "").replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ");
            webView.evaluateJavascript(
                    "(function(){if(window.miUpdateProgress)window.miUpdateProgress(" + pct + ",'" + safeSt + "','" + safeMsg + "');})()",
                    null
            );
        });
    }

    private void launchApkInstaller(File apkFile) {
        try {
            if (apkFile == null || !apkFile.exists()) {
                notifyUpdateProgress(0, "error", "Fichier APK introuvable");
                return;
            }
            if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                pendingInstallApk = apkFile;
                notifyUpdateProgress(100, "need_perm", "Autorisez l'installation depuis Maghreb Inox puis revenez ici.");
                Toast.makeText(this, "Activez « Autoriser depuis cette source » pour installer la mise à jour", Toast.LENGTH_LONG).show();
                Intent perm = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()));
                startActivity(perm);
                return;
            }
            pendingInstallApk = null;
            Uri apkUri = PdfFileProvider.getUriForFile(apkFile);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            List<ResolveInfo> installers = getPackageManager().queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY);
            for (ResolveInfo ri : installers) {
                grantUriPermission(ri.activityInfo.packageName, apkUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            startActivity(intent);
            notifyUpdateProgress(100, "installing", "Installateur Android lancé — confirmez « Mettre à jour ».");
        } catch (Exception e) {
            notifyUpdateProgress(0, "error", "Impossible d'ouvrir l'installateur: " + (e.getMessage() != null ? e.getMessage() : ""));
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (pendingInstallApk != null && pendingInstallApk.exists()
                && (Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls())) {
            File f = pendingInstallApk;
            pendingInstallApk = null;
            launchApkInstaller(f);
        }
        if (webView != null) {
            webView.onResume();
            webView.evaluateJavascript("(function(){if(window.miAppResume)window.miAppResume();})()", null);
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript("(function(){return window.miBack?window.miBack():false;})()", val -> {
                if (!"true".equals(val)) {
                    if (webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        long now = System.currentTimeMillis();
                        if (now - lastBackPress < 2200L) {
                            MainActivity.super.onBackPressed();
                        } else {
                            lastBackPress = now;
                            Toast.makeText(MainActivity.this, "Appuyez encore pour quitter Maghreb Inox", Toast.LENGTH_SHORT).show();
                        }
                    }
                }
            });
        } else {
            super.onBackPressed();
        }
    }
}
