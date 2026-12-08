package space.aisy.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

/** A same-origin resource for one durable, owner-bound Reading draft. */
final class AisyReadingDraftStore extends BridgeWebViewClient {
    private static final String ORIGIN = "https://localhost";
    private static final String URL = ORIGIN + "/__aisy_android/reading-draft";
    private static final String PREFERENCES = "aisy-reading-native-drafts";
    private static final int MAX_DRAFT_HEADER = 8192;
    private static final long MAX_GENERATION = 9007199254740991L;
    private static String verifiedOwner;
    private static String verifiedCredentialDigest;
    private static long verifiedUntil;

    private final SharedPreferences drafts;

    AisyReadingDraftStore(Bridge bridge) {
        super(bridge);
        drafts = preferences(bridge.getContext());
    }

    static synchronized void bind(String owner, long expiresAt, String credentialDigest) {
        verifiedOwner = owner != null && owner.matches("[!-~]{1,64}") ? owner : null;
        verifiedCredentialDigest = verifiedOwner == null ? null : credentialDigest;
        verifiedUntil = verifiedOwner == null ? 0 : expiresAt;
    }

    static synchronized void revoke() {
        verifiedOwner = null;
        verifiedCredentialDigest = null;
        verifiedUntil = 0;
    }

    static synchronized boolean purgeOwner(Context context, String owner, String credentialDigest) {
        if (!owner.equals(verifiedOwner) || !credentialDigest.equals(verifiedCredentialDigest)) return false;
        revoke();
        return preferences(context).edit().remove(slotFor(owner)).commit();
    }

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
    }

    private static String slotFor(String owner) {
        return Base64.encodeToString(owner.getBytes(StandardCharsets.UTF_8), Base64.URL_SAFE | Base64.NO_WRAP);
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        if (!URL.equals(request.getUrl().toString())) return super.shouldInterceptRequest(view, request);
        if (request.isForMainFrame() || request.isRedirect()) return reply(404, "Not Found", "null");
        Map<String, String> headers = request.getRequestHeaders();
        String origin = header(headers, "Origin");
        String site = header(headers, "Sec-Fetch-Site");
        if ((origin != null && !ORIGIN.equals(origin)) || (site != null && !"same-origin".equals(site))) {
            return reply(403, "Forbidden", "null");
        }
        String method = request.getMethod();
        if (!"GET".equals(method) && !"POST".equals(method)) return reply(405, "Method Not Allowed", "null");
        return handle(drafts, method, headers);
    }

    private static synchronized WebResourceResponse handle(SharedPreferences drafts, String method,
                                                           Map<String, String> headers) {
        String owner = header(headers, "X-Aisy-Reading-Owner");
        String generationHeader = header(headers, "X-Aisy-Reading-Generation");
        if (verifiedOwner == null || verifiedCredentialDigest == null || verifiedUntil <= System.currentTimeMillis()) {
            return reply(401, "Unauthorized", "null");
        }
        if (!verifiedOwner.equals(owner)) return reply(409, "Conflict", "null");
        if (generationHeader == null || !generationHeader.matches("0|[1-9][0-9]{0,15}")) {
            return reply(400, "Bad Request", "null");
        }
        long generation = Long.parseLong(generationHeader);
        if (generation > MAX_GENERATION) return reply(400, "Bad Request", "null");
        String key = slotFor(owner);
        try {
            String saved = drafts.getString(key, null);
            JSONObject stored = saved == null ? null : new JSONObject(saved);
            if (stored != null && !verifiedCredentialDigest.equals(stored.optString("credentialDigest"))) stored = null;
            long savedGeneration = stored == null ? -1 : stored.getLong("generation");
            if (savedGeneration > generation) return reply(409, "Conflict", "null");
            if ("GET".equals(method)) {
                return savedGeneration == generation
                    ? reply(200, "OK", stored.get("draft").toString()) : reply(404, "Not Found", "null");
            }
            String encoded = header(headers, "X-Aisy-Reading-Draft");
            if (encoded == null || encoded.length() > MAX_DRAFT_HEADER || !encoded.matches("[A-Za-z0-9_-]+")) {
                return reply(400, "Bad Request", "null");
            }
            JSONTokener input = new JSONTokener(new String(Base64.decode(encoded, Base64.URL_SAFE), StandardCharsets.UTF_8));
            Object draft = input.nextValue();
            if (input.nextClean() != 0 || (draft != JSONObject.NULL && (!(draft instanceof JSONObject value)
                || !owner.equals(value.optString("ownerId"))))) {
                return reply(400, "Bad Request", "null");
            }
            String record = new JSONObject().put("generation", generation)
                .put("credentialDigest", verifiedCredentialDigest).put("draft", draft).toString();
            if (!drafts.edit().putString(key, record).commit()) {
                // SharedPreferences can update memory even when its disk write fails.
                SharedPreferences.Editor restore = drafts.edit();
                if (saved == null) restore.remove(key);
                else restore.putString(key, saved);
                restore.commit();
                return reply(503, "Service Unavailable", "null");
            }
            return reply(204, "No Content", "");
        } catch (IllegalArgumentException | JSONException ignored) {
            return reply(400, "Bad Request", "null");
        }
    }

    private static String header(Map<String, String> headers, String name) {
        for (Map.Entry<String, String> header : headers.entrySet()) {
            if (name.equalsIgnoreCase(header.getKey())) return header.getValue();
        }
        return null;
    }

    private static WebResourceResponse reply(int status, String reason, String body) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        return new WebResourceResponse("application/json", "UTF-8", status, reason, headers,
            new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8)));
    }
}
