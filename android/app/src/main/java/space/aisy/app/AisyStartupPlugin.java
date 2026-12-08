package space.aisy.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.util.JsonReader;
import android.util.JsonToken;
import android.util.Log;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.io.StringReader;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.ConnectionPool;
import okhttp3.CookieJar;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "AisyStartup")
public class AisyStartupPlugin extends Plugin {
    private static final Pattern OPAQUE = Pattern.compile("[A-Za-z0-9_-]{16,128}");
    private static final Pattern VERIFIER = Pattern.compile("[A-Za-z0-9_-]{43}");
    private static final Pattern CREDENTIAL = Pattern.compile("ad1_[A-Za-z0-9_-]{43}");
    private static final Pattern RETURN_FRAGMENT =
        Pattern.compile("flow=([A-Za-z0-9_-]{16,128})&(ticket|status)=([A-Za-z0-9_-]{1,128})");
    private static final int MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
    private static final int MAX_BODY_BYTES = 512 * 1024;
    private static final int MAX_READING_FULL_BODY_BYTES = 8 * 1024;
    private static final int MAX_ACCOUNT_DELETE_BODY_BYTES = 512;
    private static final int MAX_PASSWORD_LINK_BODY_BYTES = 2048;
    private static final long MAX_FLOW_DURATION = 30 * 60 * 1000L;
    private static final String OWNER = "x-easyboost-expected-owner";
    private static final String RESPONSE_OWNER = "x-easyboost-response-owner";
    private static final String ME_PATH = "/api/v1/me";
    private static final String LOGOUT_PATH = "/api/v1/logout";
    private static final String ACCOUNT_DELETE_PATH = "/api/v1/account";
    private static final String ACCOUNT_EXPORT_PATH = "/api/v1/account/export";
    private static final String PASSWORD_LINK_PATH = "/api/v1/auth/aisy/link";
    private static final String PROVIDERS_PATH = "/api/v1/auth/providers";
    private static final String READING_FULL_SUBMISSIONS_PATH = "/api/v1/reading/full-submissions";
    private static final Pattern LISTENING_RECEIPT_PATH = Pattern.compile(
        "/api/v1/listening/attempts/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}"
            + "-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}/receipt");
    private static final String DICTIONARY_PATH = "/api/v1/ai/generate-content";
    private static final Pattern DICTIONARY_WORD = Pattern.compile("[\\p{L}\\p{M}' -]+");
    private static final String WRITING_SUBMIT_PATH = "/api/v1/ai/evaluate-writing";
    private static final String WRITING_STATUS_PATH = "/api/v1/ai/writing-evaluation-status";
    private static final String WRITING_ATTEMPTS_PATH = "/api/v1/ai/writing-attempts";
    private static final String WRITING_REPEAT_HEADER = "x-easyboost-acknowledge-provider-repeat";
    private static final String BUILD_ID = BuildConfig.VERSION_NAME + "-auth04";
    private static final MediaType JSON = MediaType.get("application/json; charset=utf-8");
    private static final MediaType WAV = MediaType.get("audio/wav");
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Executor DOCUMENT_IO = Executors.newSingleThreadExecutor();
    // The UI dispatcher serializes the authority across Activity recreation.
    private static Authority authority;
    private static WeakReference<AisyStartupPlugin> attached = new WeakReference<>(null);

    private static final OkHttpClient HTTP = new OkHttpClient.Builder()
        .cookieJar(CookieJar.NO_COOKIES)
        .connectionPool(new ConnectionPool(0, 1, TimeUnit.SECONDS))
        .followRedirects(false)
        .followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .callTimeout(8, TimeUnit.SECONDS)
        .build();

    // Match the editor's end-to-end budget. The synchronous evaluator can take
    // longer than the ordinary bridge's call and socket read deadlines.
    private static final OkHttpClient WRITING_HTTP = HTTP.newBuilder()
        .callTimeout(210, TimeUnit.SECONDS)
        .readTimeout(210, TimeUnit.SECONDS)
        .build();
    private static final OkHttpClient EGE_MOCK_ASSESSMENT_HTTP = HTTP.newBuilder()
        .callTimeout(AisyEgeMockTransport.ASSESSMENT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .readTimeout(AisyEgeMockTransport.ASSESSMENT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .build();
    private static final OkHttpClient SPEAKING_HTTP = HTTP.newBuilder()
        .callTimeout(125, TimeUnit.SECONDS)
        .readTimeout(125, TimeUnit.SECONDS)
        .build();
    private static final OkHttpClient EXPORT_HTTP = HTTP.newBuilder()
        .callTimeout(60, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .build();

    private static final class Pending {
        final String id;
        final String verifier;
        final long expiresAt;

        Pending(String id, String verifier, long expiresAt) {
            this.id = id;
            this.verifier = verifier;
            this.expiresAt = expiresAt;
        }
    }

    private static final class Session {
        final String credential;
        final long expiresAt;
        String owner;

        Session(String credential, long expiresAt) {
            this.credential = credential;
            this.expiresAt = expiresAt;
        }
    }

    private static final class PendingExport {
        final String callbackId;
        final Session session;
        byte[] data;

        PendingExport(String callbackId, Session session) {
            this.callbackId = callbackId;
            this.session = session;
        }
    }

    private static final class Authority {
        final AisyAuthorityFile file;
        final Set<Call> runningPageCalls = new HashSet<>();
        long revision;
        String status = "signed-out";
        boolean sessionLost;
        boolean passwordAuthenticating;
        Pending pending;
        volatile PendingExport pendingExport;
        Session session;

        Authority(AisyAuthorityFile file) {
            this.file = file;
        }
    }

    private static final class Reply {
        final int status;
        final String body;
        final JSObject headers;
        final String audioBase64;

        Reply(int status, String body, JSObject headers) {
            this(status, body, headers, null);
        }

        Reply(int status, String body, JSObject headers, String audioBase64) {
            this.status = status;
            this.body = body;
            this.headers = headers;
            this.audioBase64 = audioBase64;
        }

        JSObject toJson() {
            JSObject result = new JSObject().put("status", status).put("body", body).put("headers", headers);
            if (audioBase64 != null) result.put("audioBase64", audioBase64);
            return result;
        }
    }

    private interface Completion {
        void complete(Reply reply);
    }

    @Override
    public void load() {
        MAIN.post(() -> {
            attached = new WeakReference<>(this);
            state();
        });
    }

    private Authority state() {
        if (authority != null) return authority;
        authority = new Authority(new AisyAuthorityFile(getContext().getApplicationContext()));
        try {
            JSONObject stored = authority.file.read();
            long expiresAt = stored.optLong("expiresAt", 0L);
            if (stored.length() == 0) return authority;
            if (expiresAt <= System.currentTimeMillis()) {
                clear("expired");
            } else if (CREDENTIAL.matcher(stored.optString("credential")).matches()) {
                authority.session = new Session(stored.optString("credential"), expiresAt);
                AisyReadingDraftStore.bind(stored.optString("readingDraftOwner", null), expiresAt,
                    challenge(authority.session.credential));
                change("signed-in");
                expireAt(expiresAt);
            } else if (OPAQUE.matcher(stored.optString("flowId")).matches()
                && VERIFIER.matcher(stored.optString("verifier")).matches()) {
                authority.pending = new Pending(stored.optString("flowId"), stored.optString("verifier"), expiresAt);
                change("pending");
                expireAt(expiresAt);
            } else {
                clear("failed");
            }
        } catch (GeneralSecurityException | IOException | JSONException ignored) {
            clear("failed");
        }
        return authority;
    }

    private static JSObject snapshot() {
        return new JSObject().put("status", authority.status).put("revision", authority.revision)
            .put("sessionLost", authority.sessionLost);
    }

    private static void change(String status) {
        change(status, false);
    }

    private static void change(String status, boolean sessionLost) {
        change(status, sessionLost, true);
    }

    private static void change(String status, boolean sessionLost, boolean notifyPage) {
        authority.revision++;
        authority.status = status;
        authority.sessionLost = sessionLost;
        authority.pendingExport = null;
        for (Call call : authority.runningPageCalls) call.cancel();
        authority.runningPageCalls.clear();
        Log.i("AisyAndroidAuth", "build=" + BUILD_ID + " status=" + status);
        AisyStartupPlugin plugin = attached.get();
        if (notifyPage && plugin != null) plugin.notifyListeners("authState", snapshot());
    }

    private static void clear(String status) {
        clear(status, true);
    }

    private static void clear(String status, boolean notifyPage) {
        boolean sessionLost = authority.session != null;
        AisyReadingDraftStore.revoke();
        authority.passwordAuthenticating = false;
        authority.pending = null;
        authority.session = null;
        try {
            authority.file.clear();
        } catch (IOException | GeneralSecurityException ignored) {
            status = "failed";
        }
        change(status, sessionLost, notifyPage);
    }

    private static void checkExpiry() {
        long now = System.currentTimeMillis();
        if ((authority.pending != null && authority.pending.expiresAt <= now)
            || (authority.session != null && authority.session.expiresAt <= now)) clear("expired");
    }

    private static void expireAt(long expiresAt) {
        long revision = authority.revision;
        MAIN.postDelayed(() -> {
            if (revision == authority.revision) checkExpiry();
        }, Math.max(1L, expiresAt - System.currentTimeMillis()));
    }

    private static void savePending(Pending pending) throws IOException, GeneralSecurityException, JSONException {
        authority.file.write(new JSONObject().put("flowId", pending.id)
            .put("verifier", pending.verifier).put("expiresAt", pending.expiresAt));
        authority.pending = pending;
        expireAt(pending.expiresAt);
    }

    private boolean trustedPage() {
        if (getBridge() == null) return false;
        String url = getBridge().getWebView().getUrl();
        if (url == null) return false;
        Uri page = Uri.parse(url);
        String path = page.getEncodedPath();
        return "https".equals(page.getScheme()) && "localhost".equals(page.getEncodedAuthority())
            && (path == null || path.isEmpty() || "/".equals(path) || "/index.html".equals(path));
    }

    private void onPage(PluginCall call, Runnable operation) {
        MAIN.post(() -> {
            if (!trustedPage()) {
                call.reject("Unexpected WebView origin");
                return;
            }
            state();
            checkExpiry();
            operation.run();
        });
    }

    @PluginMethod
    public void getState(PluginCall call) {
        onPage(call, () -> call.resolve(snapshot()));
    }

    @PluginMethod
    public void beginLogin(PluginCall call) {
        onPage(call, () -> {
            if (authority.passwordAuthenticating) {
                call.reject("Sign-in already in progress");
                return;
            }
            if (authority.session != null) {
                call.reject("Sign out before starting another login");
                return;
            }
            Pending previous = authority.pending;
            clear("pending");
            cancelFromServer(previous);
            if ("failed".equals(authority.status)) {
                call.reject("Local authority storage unavailable");
                return;
            }
            long revision = authority.revision;
            byte[] random = new byte[32];
            RANDOM.nextBytes(random);
            String verifier = encode(random);
            JSObject payload = new JSObject().put("challenge", challenge(verifier));
            sendJson("/api/v1/auth/android/flows", payload, reply -> openBrowser(call, verifier, revision, reply));
        });
    }

    @PluginMethod
    public void passwordAuth(PluginCall call) {
        onPage(call, () -> {
            String mode = call.getString("mode");
            Object suppliedLogin = call.getData().opt("login");
            Object suppliedPassword = call.getData().remove("password");
            boolean register = "register".equals(mode);
            if (!(register || "login".equals(mode)) || !(suppliedLogin instanceof String login)
                || !(suppliedPassword instanceof String password) || login.length() > 64 || password.length() > 256) {
                call.reject("Invalid sign-in input", "AISY_INPUT_INVALID");
                return;
            }
            if (authority.session != null || authority.passwordAuthenticating || "pending".equals(authority.status)) {
                call.reject("Another sign-in is active", "AISY_AUTH_BUSY");
                return;
            }
            authority.passwordAuthenticating = true;
            long revision = authority.revision;
            JSObject payload = new JSObject().put("login", login).put("password", password);
            String path = register ? "/api/v1/auth/aisy/android/register" : "/api/v1/auth/aisy/android/login";
            sendJson(path, payload, reply -> finishPasswordAuth(call, revision, register ? 201 : 200, reply));
        });
    }

    private void finishPasswordAuth(PluginCall call, long revision, int expectedStatus, Reply reply) {
        boolean current = revision == authority.revision && authority.passwordAuthenticating;
        if (current) authority.passwordAuthenticating = false;
        Activity activity = getActivity();
        boolean accepted = current && activity != null && !activity.isFinishing() && !activity.isDestroyed() && trustedPage();
        if (reply == null || reply.status != expectedStatus) {
            call.reject("Android sign-in rejected", accepted ? passwordError(reply) : "AISY_AUTH_UNAVAILABLE");
            return;
        }
        try {
            if (installIssuedSession(reply, expectedStatus, accepted)) {
                call.resolve(snapshot());
            } else {
                call.reject("Sign-in superseded", "AISY_AUTH_UNAVAILABLE");
            }
        } catch (IOException | GeneralSecurityException | JSONException ignored) {
            if (current) clear("failed");
            call.reject("Android sign-in unavailable", "AISY_AUTH_UNAVAILABLE");
        }
    }

    private static String passwordError(Reply reply) {
        if (reply != null) {
            try {
                String code = new JSONObject(reply.body).getJSONObject("error").getString("code");
                return switch (code) {
                    case "AISY_INPUT_INVALID", "AISY_INVALID_CREDENTIALS", "AISY_LOGIN_UNAVAILABLE", "RATE_LIMITED" -> code;
                    default -> "AISY_AUTH_UNAVAILABLE";
                };
            } catch (JSONException ignored) {
                return "AISY_AUTH_UNAVAILABLE";
            }
        }
        return "AISY_AUTH_UNAVAILABLE";
    }

    private void openBrowser(PluginCall call, String verifier, long revision, Reply reply) {
        Pending flow = null;
        try {
            JSONObject result = requireJson(reply, 201);
            String id = result.getString("flowId");
            long expiresAt = result.getLong("expiresAt");
            long remaining = expiresAt - System.currentTimeMillis();
            if (!OPAQUE.matcher(id).matches() || remaining <= 0 || remaining > MAX_FLOW_DURATION) {
                throw new JSONException("Invalid native flow");
            }
            flow = new Pending(id, verifier, expiresAt);
            HttpUrl browser = browserStartUrl(result.getString("startUrl"));
            if (revision != authority.revision) {
                cancelFromServer(flow);
                call.reject("Login superseded");
                return;
            }
            if (!trustedPage() || getActivity().isFinishing()) throw new JSONException("Sign-in origin changed");
            savePending(flow);
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(browser.toString()))
                .addCategory(Intent.CATEGORY_BROWSABLE);
            getActivity().startActivity(intent);
            call.resolve(snapshot());
        } catch (RuntimeException | GeneralSecurityException | IOException | JSONException ignored) {
            cancelFromServer(flow);
            if (revision == authority.revision) clear("failed");
            call.reject("Could not start Android sign-in");
        }
    }

    @PluginMethod
    public void cancelLogin(PluginCall call) {
        onPage(call, () -> {
            if ("pending".equals(authority.status)) {
                Pending pending = authority.pending;
                clear("cancelled");
                cancelFromServer(pending);
            }
            call.resolve(snapshot());
        });
    }

    void acceptReturn(Uri uri) {
        if (uri == null) return;
        state();
        checkExpiry();
        Uri expected = Uri.parse(BuildConfig.ANDROID_RETURN_URL);
        if (!"https".equals(uri.getScheme()) || !expected.getEncodedAuthority().equals(uri.getEncodedAuthority())
            || !expected.getEncodedPath().equals(uri.getEncodedPath()) || uri.getEncodedQuery() != null) return;
        String fragment = uri.getEncodedFragment();
        if (fragment == null || fragment.length() > 290) return;
        Matcher parsed = RETURN_FRAGMENT.matcher(fragment);
        if (!parsed.matches()) return;
        Pending flow = authority.pending;
        if (flow == null || !flow.id.equals(parsed.group(1))) return;
        String value = parsed.group(3);
        if ("status".equals(parsed.group(2))) {
            if (!"cancelled".equals(value) && !"failed".equals(value) && !"expired".equals(value)) return;
            clear(value);
            cancelFromServer(flow);
            return;
        }
        if (!OPAQUE.matcher(value).matches()) return;
        // Remove the reusable verifier from persistent storage before redeeming the ticket.
        clear("pending");
        if (!"pending".equals(authority.status)) return;
        long revision = authority.revision;
        JSObject data = new JSObject().put("flowId", flow.id).put("ticket", value).put("verifier", flow.verifier);
        sendJson("/api/v1/auth/android/redeem", data, reply -> finishRedeem(revision, reply));
    }

    private static void finishRedeem(long revision, Reply reply) {
        try {
            installIssuedSession(reply, 201, revision == authority.revision);
        } catch (IOException | GeneralSecurityException | JSONException ignored) {
            if (revision == authority.revision) {
                clear(reply != null && reply.status == 410 ? "expired" : "failed");
            }
        }
    }

    private static boolean installIssuedSession(Reply reply, int expectedStatus, boolean accepted)
        throws IOException, GeneralSecurityException, JSONException {
        JSONObject result = requireJson(reply, expectedStatus);
        String credential = result.getString("credential");
        if (!CREDENTIAL.matcher(credential).matches()) throw new JSONException("Invalid Android credential");
        if (!accepted) {
            revokeFromServer(credential);
            return false;
        }
        long expiresAt;
        try {
            expiresAt = result.getLong("expiresAt");
            if (expiresAt <= System.currentTimeMillis()) throw new JSONException("Expired Android credential");
            authority.file.write(new JSONObject().put("credential", credential).put("expiresAt", expiresAt));
        } catch (IOException | GeneralSecurityException | JSONException error) {
            revokeFromServer(credential);
            throw error;
        }
        authority.session = new Session(credential, expiresAt);
        change("signed-in");
        expireAt(expiresAt);
        return true;
    }

    private static HttpUrl browserStartUrl(String url) throws JSONException {
        HttpUrl browser = HttpUrl.parse(url);
        HttpUrl api = HttpUrl.get(BuildConfig.API_ORIGIN);
        if (browser == null || !api.scheme().equals(browser.scheme()) || !api.host().equals(browser.host())
            || api.port() != browser.port() || !"/api/v1/auth/android/start".equals(browser.encodedPath())
            || !browser.encodedUsername().isEmpty() || !browser.encodedPassword().isEmpty()
            || browser.fragment() != null || browser.querySize() != 1) {
            throw new JSONException("Invalid browser start URL");
        }
        String launch = browser.queryParameter("launch");
        if (launch == null || !OPAQUE.matcher(launch).matches()) throw new JSONException("Invalid browser launch token");
        return browser;
    }

    private static String encode(byte[] bytes) {
        return Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    }

    private static String challenge(String verifier) {
        try {
            return encode(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
        } catch (GeneralSecurityException impossible) {
            throw new IllegalStateException("SHA-256 unavailable", impossible);
        }
    }

    private static JSONObject requireJson(Reply reply, int expectedStatus) throws JSONException {
        if (reply == null || reply.status != expectedStatus) throw new JSONException("Unexpected auth response");
        return new JSONObject(reply.body);
    }

    private static void sendJson(String path, JSONObject data, Completion completion) {
        enqueue(nativeRequest(BuildConfig.API_ORIGIN + path, "POST", data.toString()).build(), completion);
    }

    private static void cancelFromServer(Pending flow) {
        if (flow == null) return;
        JSObject data = new JSObject().put("flowId", flow.id).put("verifier", flow.verifier);
        Request request = nativeRequest(BuildConfig.API_ORIGIN + "/api/v1/auth/android/cancel", "POST", data.toString()).build();
        enqueue(request, ignored -> {});
    }

    private static void revokeFromServer(String credential) {
        enqueue(nativeRequest(BuildConfig.API_ORIGIN + LOGOUT_PATH, "POST", "{}")
            .header("Authorization", "Bearer " + credential).build(), ignored -> {});
    }

    private static Request.Builder nativeRequest(String url, String method, String body) {
        return new Request.Builder().url(url).method(method, body == null ? null : RequestBody.create(body, JSON))
            .header("Accept", "application/json")
            .header("Cache-Control", "no-store")
            .header("X-Aisy-Client-Build", BUILD_ID);
    }

    @PluginMethod
    public void exportAccount(PluginCall call) {
        onPage(call, () -> {
            Session session = authority.session;
            if (session == null || session.owner == null || !session.owner.equals(call.getString("owner"))) {
                call.reject("Account changed", "OWNER_CHANGED");
                return;
            }
            if (authority.pendingExport != null) {
                call.reject("Account export already in progress");
                return;
            }
            PendingExport pending = new PendingExport(call.getCallbackId(), session);
            authority.pendingExport = pending;
            Request request = nativeRequest(BuildConfig.API_ORIGIN + ACCOUNT_EXPORT_PATH, "GET", null)
                .header("Authorization", "Bearer " + session.credential)
                .header(OWNER, session.owner)
                .build();
            enqueue(request, true, reply -> stageExport(call, pending, reply));
        });
    }

    private void stageExport(PluginCall call, PendingExport pending, Reply reply) {
        if (!currentExport(pending)) {
            call.reject("Account changed", "OWNER_CHANGED");
            return;
        }
        if (reply == null || reply.status != 200) {
            authority.pendingExport = null;
            if (reply != null && reply.status == 401) {
                clear("signed-out");
                call.reject("Sign-in required", "SESSION_REVOKED");
            } else if (reply != null && reply.status == 409) {
                call.reject("Account changed", "OWNER_CHANGED");
            } else {
                call.reject("Cannot prepare account export");
            }
            return;
        }
        if (!pending.session.owner.equals(reply.headers.optString(RESPONSE_OWNER))) {
            authority.pendingExport = null;
            call.reject("Account changed", "OWNER_CHANGED");
            return;
        }
        MediaType type = MediaType.parse(reply.headers.optString("content-type"));
        if (type == null || !"application".equals(type.type()) || !"json".equals(type.subtype()) || reply.body.isEmpty()) {
            authority.pendingExport = null;
            call.reject("Unexpected account export response");
            return;
        }
        pending.data = reply.body.getBytes(StandardCharsets.UTF_8);
        Intent destination = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/json")
            .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
            .putExtra(Intent.EXTRA_TITLE, "aisy-account-data.json");
        try {
            startActivityForResult(call, destination, "accountExportDestination");
        } catch (RuntimeException ignored) {
            authority.pendingExport = null;
            call.reject("Cannot open the local save dialog");
        }
    }

    @ActivityCallback
    private void accountExportDestination(PluginCall call, ActivityResult result) {
        MAIN.post(() -> {
            PendingExport pending = state().pendingExport;
            Uri destination = result.getResultCode() == Activity.RESULT_OK && result.getData() != null
                ? result.getData().getData() : null;
            ContentResolver resolver = getContext().getApplicationContext().getContentResolver();
            if (destination != null && !DocumentsContract.isDocumentUri(getContext(), destination)) destination = null;
            if (call == null) {
                authority.pendingExport = null;
                removeUnfinishedExport(resolver, destination);
                return;
            }
            if (pending == null || !pending.callbackId.equals(call.getCallbackId()) || !currentExport(pending)) {
                removeUnfinishedExport(resolver, destination);
                call.reject("Account changed", "OWNER_CHANGED");
                return;
            }
            if (result.getResultCode() == Activity.RESULT_CANCELED) {
                authority.pendingExport = null;
                call.resolve(new JSObject().put("saved", false));
                return;
            }
            if (destination == null) {
                authority.pendingExport = null;
                call.reject("Unexpected local export destination");
                return;
            }
            writeAccountExport(call, pending, resolver, destination);
        });
    }

    private boolean currentExport(PendingExport pending) {
        checkExpiry();
        if (authority.pendingExport != pending || authority.session != pending.session) return false;
        if (trustedPage()) return true;
        authority.pendingExport = null;
        return false;
    }

    private static void removeUnfinishedExport(ContentResolver resolver, Uri destination) {
        if (destination == null) return;
        // ACTION_CREATE_DOCUMENT creates a new file, even when a name already exists.
        DOCUMENT_IO.execute(() -> {
            try {
                if (!DocumentsContract.deleteDocument(resolver, destination)) {
                    Log.w("AisyAndroidAuth", "Could not remove unfinished account export");
                }
            } catch (IOException | RuntimeException ignored) {
                Log.w("AisyAndroidAuth", "Could not remove unfinished account export");
            }
        });
    }

    private void writeAccountExport(PluginCall call, PendingExport pending, ContentResolver resolver, Uri destination) {
        byte[] data = pending.data;
        pending.data = null;
        DOCUMENT_IO.execute(() -> {
            boolean saved = false;
            if (data != null && authority.pendingExport == pending) {
                try (OutputStream output = resolver.openOutputStream(destination, "wt")) {
                    if (output != null && authority.pendingExport == pending) {
                        output.write(data);
                        saved = true;
                    }
                } catch (IOException | RuntimeException ignored) {
                    saved = false;
                }
            }
            boolean written = saved;
            MAIN.post(() -> {
                boolean current = currentExport(pending);
                if (!current || !written) removeUnfinishedExport(resolver, destination);
                if (!current) {
                    call.reject("Account changed", "OWNER_CHANGED");
                    return;
                }
                authority.pendingExport = null;
                if (written) call.resolve(new JSObject().put("saved", true));
                else call.reject("Cannot save account export");
            });
        });
    }

    private static void enqueue(Request request, Completion completion) {
        enqueue(request, false, completion);
    }

    private static void enqueue(Request request, boolean pageCall, Completion completion) {
        String route = request.url().encodedPath();
        boolean tts = pageCall && AisySpeakingTransport.TTS.equals(route);
        boolean speakingProvider = pageCall && (tts || AisySpeakingTransport.isWavUpload(route)
            || AisySpeakingTransport.EVALUATION.equals(route) || "/api/v1/ai/generate-speaking-sample".equals(route));
        boolean writingProvider = pageCall && "POST".equals(request.method())
            && WRITING_SUBMIT_PATH.equals(route);
        boolean examAssessment = pageCall && AisyEgeMockTransport.assessmentTimeoutSeconds(route, request.method()) > 0;
        OkHttpClient client = HTTP;
        if (speakingProvider) client = SPEAKING_HTTP;
        else if (ACCOUNT_EXPORT_PATH.equals(route)) client = EXPORT_HTTP;
        else if (writingProvider) client = WRITING_HTTP;
        else if (examAssessment) client = EGE_MOCK_ASSESSMENT_HTTP;
        Call networkCall = client.newCall(request);
        if (pageCall) authority.runningPageCalls.add(networkCall);
        networkCall.enqueue(new Callback() {
            @Override
            public void onFailure(Call ignored, IOException error) {
                deliver(null);
            }

            @Override
            public void onResponse(Call ignored, Response response) {
                Reply result = null;
                try (response) {
                    if (response.code() < 300 || response.code() >= 400) {
                        byte[] bytes = response.peekBody(MAX_RESPONSE_BYTES + 1L).bytes();
                        if (bytes.length <= MAX_RESPONSE_BYTES) {
                            JSObject headers = new JSObject();
                            for (String name : new String[] { "content-type", "date", "x-request-id",
                                RESPONSE_OWNER, "retry-after", "x-easyboost-writing-evaluation-state" }) {
                                String value = response.header(name);
                                if (value != null) headers.put(name, value);
                            }
                            if (tts && response.code() == 200) {
                                if ("audio/mpeg".equals(response.header("content-type")) && bytes.length > 0) {
                                    result = new Reply(response.code(), "", headers, Base64.encodeToString(bytes, Base64.NO_WRAP));
                                }
                            } else {
                                result = new Reply(response.code(), new String(bytes, StandardCharsets.UTF_8), headers);
                            }
                        }
                    }
                } catch (IOException ignoredError) {
                    result = null;
                }
                deliver(result);
            }

            private void deliver(Reply reply) {
                MAIN.post(() -> {
                    if (pageCall) authority.runningPageCalls.remove(networkCall);
                    completion.complete(reply);
                });
            }
        });
    }

    @PluginMethod
    public void request(PluginCall call) {
        onPage(call, () -> requestOnPage(call));
    }

    private void requestOnPage(PluginCall call) {
        String method = call.getString("method");
        String path = call.getString("path");
        String body = call.getString("body");
        String audioBase64 = call.getString("audioBase64");
        String safeMethod = method == null ? "" : method;
        HttpUrl url = applicationUrl(path, safeMethod);
        String route = url == null ? "" : url.encodedPath();
        boolean readingFullSubmission = READING_FULL_SUBMISSIONS_PATH.equals(route);
        boolean listeningReceipt = LISTENING_RECEIPT_PATH.matcher(route).matches();
        boolean grammarWorkflow = url != null && AisyGrammarTransport.allows(route, safeMethod, url.encodedQuery());
        boolean adaptiveWorkflow = AisyAdaptiveTransport.allows(route, safeMethod);
        boolean egeMock = url != null && AisyEgeMockTransport.allows(route, safeMethod, url.encodedQuery());
        boolean accountDeletion = ACCOUNT_DELETE_PATH.equals(route);
        boolean passwordLink = PASSWORD_LINK_PATH.equals(route);
        boolean accountData = accountDeletion || passwordLink;
        if (passwordLink) call.getData().remove("body");
        boolean wavUpload = "POST".equals(safeMethod) && AisySpeakingTransport.isWavUpload(route);
        int bodyLimit = passwordLink ? MAX_PASSWORD_LINK_BODY_BYTES
            : readingFullSubmission ? MAX_READING_FULL_BODY_BYTES
            : accountDeletion ? MAX_ACCOUNT_DELETE_BODY_BYTES : MAX_BODY_BYTES;
        if (url == null || ("GET".equals(safeMethod) && body != null)
            || (wavUpload ? audioBase64 == null || body != null : audioBase64 != null)
            || (readingFullSubmission && (body == null || body.isEmpty()))
            || (egeMock && !"GET".equals(safeMethod) && (body == null || body.isEmpty()))
            || (body != null && body.getBytes(StandardCharsets.UTF_8).length > bodyLimit)) {
            call.reject("Unsupported Android API request");
            return;
        }
        if (DICTIONARY_PATH.equals(route) && !isDictionaryLookup(body)) {
            call.reject("Unsupported Android API request");
            return;
        }
        String deletionOwner = accountDeletion ? accountDeletionOwner(body) : null;
        if (accountDeletion && deletionOwner == null) {
            call.reject("Unsupported Android API request");
            return;
        }
        Request.Builder request = nativeRequest(url.toString(), safeMethod,
            "GET".equals(safeMethod) ? null : body == null ? "{}" : body);
        try {
            String expected = applyPageHeaders(call.getObject("headers"), request, route, wavUpload, egeMock);
            if (egeMock) {
                Request examRequest = request.build();
                if (expected == null || !AisyEgeMockTransport.validHeaders(safeMethod,
                    examRequest.header(AisySpeakingTransport.IDEMPOTENCY),
                    examRequest.header(AisyEgeMockTransport.FEEDBACK_HEADER))) {
                    call.reject("Unsupported Android API headers");
                    return;
                }
            }
            boolean provider = PROVIDERS_PATH.equals(route);
            Session session = provider ? null : authority.session;
            if (provider && expected != null) {
                call.reject("Provider discovery must be anonymous");
                return;
            }
            if (session != null && session.owner != null && expected != null && !session.owner.equals(expected)) {
                resolveOwnerChange(call);
                return;
            }
            if (LOGOUT_PATH.equals(route)) {
                logout(call, request, session, expected);
                return;
            }
            boolean protectedRoute = !provider && !ME_PATH.equals(route);
            if (protectedRoute && (session == null || session.owner == null)) {
                call.resolve(new Reply(401, "{}", new JSObject()).toJson());
                return;
            }
            if ((readingFullSubmission || listeningReceipt || accountData || wavUpload || grammarWorkflow
                || adaptiveWorkflow) && expected == null) {
                call.reject("Unsupported Android API headers");
                return;
            }
            if (accountDeletion && !deletionOwner.equals(expected)) {
                resolveOwnerChange(call);
                return;
            }
            if (session != null) {
                request.header("Authorization", "Bearer " + session.credential);
                if (session.owner != null) request.header(OWNER, session.owner);
            }
            if (wavUpload) {
                byte[] audio = speakingWavBody(route, audioBase64, request.build());
                if (audio == null) {
                    call.reject("Unsupported Android API audio request");
                    return;
                }
                request.method("POST", RequestBody.create(audio, WAV));
            }
            long revision = authority.revision;
            enqueue(request.build(), true, reply -> completePageRequest(call, route, session, revision, reply));
        } catch (IllegalArgumentException | JSONException ignored) {
            call.reject("Unsupported Android API headers");
        }
    }

    private static byte[] speakingWavBody(String route, String base64, Request request) {
        String task = request.header(AisySpeakingTransport.TASK);
        String duration = request.header(AisySpeakingTransport.DURATION_SECONDS);
        int limit = AisySpeakingTransport.wavLimit(route, task);
        if (limit == 0 || base64.length() > 4 * ((limit + 2) / 3)
            || !AisySpeakingTransport.validWavHeaders(route, request.header(AisySpeakingTransport.CONTENT_TYPE),
                request.header(AisySpeakingTransport.IDEMPOTENCY), task, request.header(AisySpeakingTransport.ITEM),
                request.header(AisySpeakingTransport.LOCALE), duration, request.header(AisySpeakingTransport.ASSESSMENT_KEY))) {
            return null;
        }
        byte[] audio = Base64.decode(base64, Base64.NO_WRAP);
        return AisySpeakingTransport.validWav(audio, limit, duration) ? audio : null;
    }

    private static String applyPageHeaders(JSObject headers, Request.Builder request, String route,
        boolean wavUpload, boolean egeMock) throws JSONException {
        boolean repeatAcknowledged = false;
        if (headers == null) return null;
        String expected = null;
        Set<String> strictHeaders = wavUpload || egeMock ? new HashSet<>() : null;
        Iterator<String> names = headers.keys();
        while (names.hasNext()) {
            String key = names.next();
            String name = key.toLowerCase(Locale.ROOT);
            Object supplied = headers.get(key);
            if (!(supplied instanceof String)) throw new JSONException("Invalid header value");
            String value = (String) supplied;
            if (!value.matches("[ -~]{1,512}")) throw new JSONException("Invalid header value");
            if (strictHeaders != null && !strictHeaders.add(name)) throw new JSONException("Duplicate request header");
            if (AisySpeakingTransport.isAudioHeader(name)) {
                if (!wavUpload) throw new JSONException("Audio upload headers require WAV");
                request.header(name, value);
                continue;
            }
            switch (name) {
                case "content-type":
                    if (wavUpload) {
                        if (!"audio/wav".equals(value)) throw new JSONException("Invalid WAV content type");
                        request.header(name, value);
                        break;
                    }
                    if (!"application/json".equalsIgnoreCase(value)
                        && !"application/json; charset=utf-8".equalsIgnoreCase(value)) {
                        throw new JSONException("Only JSON request bodies are allowed");
                    }
                    break;
                case "accept":
                    if (!"application/json".equalsIgnoreCase(value)) {
                        throw new JSONException("Only JSON requests are allowed");
                    }
                    break;
                case OWNER:
                    if (expected != null || value.trim().isEmpty() || value.length() > 64 || !value.trim().equals(value)) {
                        throw new JSONException("Invalid expected owner");
                    }
                    expected = value;
                    request.header(OWNER, value);
                    break;
                case WRITING_REPEAT_HEADER:
                    if (!WRITING_SUBMIT_PATH.equals(route) || repeatAcknowledged
                        || !value.matches("(?i)[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")) {
                        throw new JSONException("Invalid writing repeat acknowledgement");
                    }
                    repeatAcknowledged = true;
                    request.header(name, value);
                    break;
                case AisySpeakingTransport.IDEMPOTENCY:
                case AisyEgeMockTransport.FEEDBACK_HEADER:
                    request.header(name, value);
                    break;
                default:
                    throw new JSONException("Unsupported request header");
            }
        }
        return expected;
    }

    private void completePageRequest(PluginCall call, String route, Session session, long revision, Reply reply) {
        if (ACCOUNT_DELETE_PATH.equals(route) && reply != null && reply.status >= 200 && reply.status < 300) {
            completeAccountDeletion(call, session, revision, reply);
            return;
        }
        checkExpiry();
        if (revision != authority.revision || !trustedPage()) {
            call.reject("Request superseded");
            return;
        }
        if (reply == null) {
            call.reject("API unavailable");
            return;
        }
        if (session != null && reply.status == 401) clear("signed-out");
        if (session != null && ME_PATH.equals(route) && reply.status == 200) {
            try {
                JSONObject data = new JSONObject(reply.body);
                String owner = data.getString("username");
                if (!data.getBoolean("authenticated") || owner.length() > 64 || !owner.matches("[!-~]+")
                    || !owner.equals(reply.headers.optString(RESPONSE_OWNER))
                    || (session.owner != null && !session.owner.equals(owner))) {
                    throw new JSONException("Session authority mismatch");
                }
                if (session.owner == null) {
                    // This cached binding only opens the local draft. Network authority still needs /me.
                    try {
                        authority.file.write(new JSONObject().put("credential", session.credential)
                            .put("expiresAt", session.expiresAt).put("readingDraftOwner", owner));
                    } catch (IOException | GeneralSecurityException ignored) {
                        Log.w("AisyAndroidAuth", "Could not cache local reading draft authority");
                    }
                }
                session.owner = owner;
                AisyReadingDraftStore.bind(owner, session.expiresAt, challenge(session.credential));
            } catch (JSONException ignored) {
                clear("failed");
                resolveOwnerChange(call);
                return;
            }
        }
        if (session != null && !ME_PATH.equals(route) && reply.status >= 200 && reply.status < 300
            && !session.owner.equals(reply.headers.optString(RESPONSE_OWNER))) {
            resolveOwnerChange(call);
            return;
        }
        call.resolve(reply.toJson());
    }

    private void completeAccountDeletion(PluginCall call, Session session, long revision, Reply reply) {
        if (revision != authority.revision || session == null || authority.session != session || session.owner == null) {
            call.reject("Request superseded");
            return;
        }
        if (!session.owner.equals(reply.headers.optString(RESPONSE_OWNER))) {
            resolveOwnerChange(call);
            return;
        }
        try {
            JSONObject body = new JSONObject(reply.body);
            if (reply.status != 200 || !Boolean.TRUE.equals(body.opt("ok"))) {
                call.reject("Unexpected Android account deletion confirmation");
                return;
            }
            boolean erased = AisyReadingDraftStore.purgeOwner(getContext(), session.owner, challenge(session.credential));
            // The profile consumes the confirmed reply to clear its WebView data, then reloads.
            clear("signed-out", false);
            if (!trustedPage()) {
                call.reject("Request superseded");
                return;
            }
            if (!erased) body.put("nativeReadingDraftErased", false);
            call.resolve(new Reply(reply.status, body.toString(), reply.headers).toJson());
        } catch (JSONException ignored) {
            call.reject("Unexpected Android account deletion confirmation");
        }
    }

    private void logout(PluginCall call, Request.Builder request, Session session, String expected) {
        if (expected == null || (session != null && !expected.equals(session.owner))) {
            resolveOwnerChange(call);
            return;
        }
        Pending pending = authority.pending;
        clear("signed-out");
        cancelFromServer(pending);
        if (!"signed-out".equals(authority.status)) {
            if (session != null) revokeFromServer(session.credential);
            call.reject("Local authority storage unavailable");
            return;
        }
        long revision = authority.revision;
        if (session == null) {
            resolveLocalLogout(call, expected);
            return;
        }
        enqueue(request.header("Authorization", "Bearer " + session.credential).build(), reply -> {
            if (revision != authority.revision || !trustedPage()) {
                call.reject("Logout superseded");
            } else if (reply == null || reply.status == 401 || reply.status >= 500) {
                resolveLocalLogout(call, expected);
            } else {
                call.resolve(reply.toJson());
            }
        });
    }

    private static void resolveLocalLogout(PluginCall call, String owner) {
        call.resolve(new Reply(200, "{\"ok\":true,\"remoteRevoked\":false}",
            new JSObject().put(RESPONSE_OWNER, owner)).toJson());
    }

    private static void resolveOwnerChange(PluginCall call) {
        call.resolve(new Reply(409, "{\"error\":{\"code\":\"OWNER_CHANGED\"}}", new JSObject()).toJson());
    }

    private static boolean writingAttemptId(String id) {
        return id.matches("[1-9][0-9]{0,15}") && Long.parseLong(id) <= 9007199254740991L;
    }

    private static boolean isDictionaryLookup(String body) {
        if (body == null || body.length() > 1024) return false;
        // This URL also hosts other operations. Validate the entire dictionary request before forwarding it.
        try (JsonReader reader = new JsonReader(new StringReader(body))) {
            String operation = null;
            String word = null;
            reader.beginObject();
            while (reader.hasNext()) {
                String key = reader.nextName();
                if (reader.peek() != JsonToken.STRING) return false;
                switch (key) {
                    case "operation":
                        if (operation != null) return false;
                        operation = reader.nextString();
                        break;
                    case "word":
                        if (word != null) return false;
                        word = reader.nextString();
                        break;
                    default:
                        return false;
                }
            }
            reader.endObject();
            if (!"dictionary_lookup".equals(operation) || word == null) return false;
            String trimmedWord = word.trim();
            return !trimmedWord.isEmpty() && trimmedWord.length() <= 80 && DICTIONARY_WORD.matcher(word).matches()
                && reader.peek() == JsonToken.END_DOCUMENT;
        } catch (IOException | IllegalStateException ignored) {
            return false;
        }
    }

    private static String accountDeletionOwner(String body) {
        if (body == null) return null;
        try (JsonReader reader = new JsonReader(new StringReader(body))) {
            String confirmation = null;
            String owner = null;
            reader.beginObject();
            while (reader.hasNext()) {
                String key = reader.nextName();
                if (reader.peek() != JsonToken.STRING) return null;
                switch (key) {
                    case "confirmation":
                        if (confirmation != null) return null;
                        confirmation = reader.nextString();
                        break;
                    case "owner":
                        if (owner != null) return null;
                        owner = reader.nextString();
                        break;
                    default:
                        return null;
                }
            }
            reader.endObject();
            return "DELETE".equals(confirmation) && owner != null && owner.matches("[!-~]{1,64}")
                && reader.peek() == JsonToken.END_DOCUMENT ? owner : null;
        } catch (IOException | IllegalStateException ignored) {
            return null;
        }
    }

    private static HttpUrl applicationUrl(String path, String method) {
        if (path == null || !path.startsWith("/api/v1/")
            || path.indexOf('#') >= 0 || path.indexOf('\\') >= 0) return null;
        int lengthLimit = path.startsWith(AisySpeakingTransport.TTS + "?") ? 6144 : 512;
        if (path.length() > lengthLimit) return null;
        HttpUrl url = HttpUrl.parse(BuildConfig.API_ORIGIN + path);
        int question = path.indexOf('?');
        String route = question < 0 ? path : path.substring(0, question);
        if (url == null || !route.equals(url.encodedPath())) return null;
        if (PASSWORD_LINK_PATH.equals(route)) {
            return question < 0 && ("GET".equals(method) || "POST".equals(method)) ? url : null;
        }
        if (AisySpeakingTransport.TTS.equals(route)) {
            return "GET".equals(method) && validTtsQuery(url) ? url : null;
        }
        if (question < 0 && AisySpeakingTransport.allows(route, method)) return url;
        if (question < 0 && AisyAdaptiveTransport.allows(route, method)) return url;
        if (AisyGrammarTransport.allows(route, method, url.encodedQuery())) return url;
        if (AisyEgeMockTransport.allows(route, method, url.encodedQuery())) return url;
        if ("GET".equals(method)) {
            if (LISTENING_RECEIPT_PATH.matcher(route).matches()) return question < 0 ? url : null;
            if (WRITING_ATTEMPTS_PATH.equals(route)) {
                if (question < 0) return null;
                String query = path.substring(question + 1);
                String firstPage = "limit=20";
                String nextPage = firstPage + "&beforeId=";
                if (firstPage.equals(query) || (query.startsWith(nextPage)
                    && writingAttemptId(query.substring(nextPage.length())))) return url;
                return null;
            }
            if (route.startsWith(WRITING_ATTEMPTS_PATH + "/")) {
                return question < 0 && writingAttemptId(route.substring(WRITING_ATTEMPTS_PATH.length() + 1))
                    ? url : null;
            }
            if (WRITING_STATUS_PATH.equals(route)) return question < 0 ? url : null;
            if (route.equals("/api/v1/reading/report")) {
                String scope = url.queryParameter("scope");
                if (url.querySize() == 0 || (url.querySize() == 1
                    && ("base".equals(scope) || "expanded".equals(scope)))) return url;
                return null;
            }
            if (route.equals("/api/v1/payments/requests")) {
                if (url.querySize() == 1 && "premium_voice".equals(url.queryParameter("product"))) return url;
                return null;
            }
            if (url.querySize() != 0) return null;
            switch (route) {
                case PROVIDERS_PATH:
                case ME_PATH:
                case "/api/v1/progress":
                case "/api/v1/word-progress":
                case "/api/v1/learning-rewards":
                case "/api/v1/privacy/consent":
                    return url;
                default:
                    return null;
            }
        }
        if (url.querySize() != 0) return null;
        if ("POST".equals(method)) {
            switch (route) {
                case DICTIONARY_PATH:
                case READING_FULL_SUBMISSIONS_PATH:
                case WRITING_SUBMIT_PATH:
                    return question < 0 ? url : null;
                case LOGOUT_PATH:
                case "/api/v1/progress":
                case "/api/v1/progress/modules":
                case "/api/v1/module-attempts":
                case "/api/v1/grammar/mastery-events/batch":
                case "/api/v1/error-bank":
                case "/api/v1/tasks/next":
                case "/api/v1/payments/requests":
                    return url;
                default:
                    return null;
            }
        }
        if ("PUT".equals(method) && ("/api/v1/word-progress".equals(route)
            || "/api/v1/privacy/consent".equals(route))) return url;
        if ("DELETE".equals(method) && ACCOUNT_DELETE_PATH.equals(route) && question < 0) return url;
        return null;
    }

    private static boolean validTtsQuery(HttpUrl url) {
        String text = url.queryParameter("text");
        String voice = url.queryParameter("voice");
        String slow = url.queryParameter("slow");
        if (text == null || text.trim().isEmpty() || text.length() > 500 || voice == null
            || url.querySize() != (slow == null ? 2 : 3)
            || (slow != null && !"1".equals(slow))) return false;
        return switch (voice) {
            case "en-GB-SoniaNeural", "en-GB-RyanNeural", "en-GB-LibbyNeural", "en-GB-ThomasNeural" -> true;
            default -> false;
        };
    }
}
