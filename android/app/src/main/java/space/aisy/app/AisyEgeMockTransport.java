package space.aisy.app;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class AisyEgeMockTransport {
    static final String FEEDBACK_HEADER = "x-easyboost-speaking-feedback";
    // Items 37 and 38 run sequentially, with fallback and one repair each.
    // Allow time to settle storage after up to 315 seconds of provider calls.
    static final int ASSESSMENT_TIMEOUT_SECONDS = 360;
    private static final String ATTEMPTS = "/api/v1/ege-mocks/attempts";
    private static final String UUID = "(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}"
        + "-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000"
        + "|ffffffff-ffff-ffff-ffff-ffffffffffff)";
    private static final Pattern OPERATION_KEY = Pattern.compile(UUID);
    private static final Pattern ATTEMPT = Pattern.compile(ATTEMPTS + "/" + UUID + "(.*)");
    private static final Pattern HISTORY_QUERY = Pattern.compile("attemptId=" + UUID);
    private static final Pattern ASSESSMENT = Pattern.compile(ATTEMPTS + "/" + UUID + "/assessment/(?:run|retry)");

    private AisyEgeMockTransport() {}

    static boolean allows(String route, String method, String query) {
        if ("GET".equals(method) && (ATTEMPTS + "/history").equals(route)) {
            return query == null || HISTORY_QUERY.matcher(query).matches();
        }
        if (query != null) return false;
        if ("GET".equals(method) && (ATTEMPTS + "/current").equals(route)) return true;
        if ("POST".equals(method) && ATTEMPTS.equals(route)) return true;

        Matcher attempt = ATTEMPT.matcher(route);
        if (!attempt.matches()) return false;
        String suffix = attempt.group(1);
        return switch (method) {
            case "GET" -> suffix.isEmpty() || "/result".equals(suffix);
            case "PUT" -> "/draft".equals(suffix);
            case "POST" -> switch (suffix) {
                case "/written/submit", "/oral/start", "/oral/stage", "/oral/submit",
                     "/assessment/run", "/assessment/retry" -> true;
                default -> false;
            };
            default -> false;
        };
    }

    static boolean validHeaders(String method, String idempotencyKey, String speakingFeedback) {
        if (!"text-estimate-v1".equals(speakingFeedback)) return false;
        return "GET".equals(method) ? idempotencyKey == null
            : idempotencyKey != null && OPERATION_KEY.matcher(idempotencyKey).matches();
    }

    static int assessmentTimeoutSeconds(String route, String method) {
        return "POST".equals(method) && ASSESSMENT.matcher(route).matches() ? ASSESSMENT_TIMEOUT_SECONDS : 0;
    }
}
