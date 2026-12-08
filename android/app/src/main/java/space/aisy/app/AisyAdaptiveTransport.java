package space.aisy.app;

import java.util.regex.Pattern;

final class AisyAdaptiveTransport {
    private static final String BASE = "/api/v1/adaptive-learning";
    private static final String SESSIONS = BASE + "/sessions";
    private static final String DIAGNOSTICS = BASE + "/diagnostics";
    private static final String UUID_V4 =
        "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}";
    private static final Pattern SESSION_MUTATION = Pattern.compile(SESSIONS + "/" + UUID_V4
        + "/(?:start|advance|bind-attempt|finish|replace)");
    private static final Pattern DIAGNOSTIC_MUTATION = Pattern.compile(DIAGNOSTICS + "/" + UUID_V4
        + "/(?:answers|complete)");

    private AisyAdaptiveTransport() {}

    static boolean allows(String route, String method) {
        return switch (method) {
            case "GET" -> route.equals(BASE + "/overview") || route.equals(BASE + "/goal")
                || route.equals(SESSIONS + "/current") || route.equals(DIAGNOSTICS + "/current");
            case "PUT" -> route.equals(BASE + "/goal");
            case "POST" -> route.equals(SESSIONS + "/preview") || route.equals(SESSIONS)
                || route.equals(DIAGNOSTICS + "/start") || SESSION_MUTATION.matcher(route).matches()
                || DIAGNOSTIC_MUTATION.matcher(route).matches();
            default -> false;
        };
    }
}
