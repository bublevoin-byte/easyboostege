package space.aisy.app;

import java.util.regex.Pattern;

final class AisyGrammarTransport {
    private static final String GRAMMAR = "/api/v1/grammar/";
    private static final String MISSIONS = GRAMMAR + "missions";
    private static final String UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
    private static final Pattern GET_MISSION = Pattern.compile(MISSIONS
        + "/(?:(?:history/)?" + UUID + "|" + UUID + "/(?:receipt|plan-status)|plan-block/" + UUID + "/asb_[0-9a-f]{16}_[0-9]{2})");
    private static final Pattern POST_MISSION = Pattern.compile(MISSIONS + "/"
        + UUID + "/(?:plan-binding|completions|abandon)");
    private static final Pattern HISTORY_QUERY = Pattern.compile("limit=[1-9][0-9]?(?:&cursor=" + UUID + ")?");

    private AisyGrammarTransport() {}

    static boolean allows(String route, String method, String query) {
        if ("GET".equals(method)) {
            if ((MISSIONS + "/history").equals(route)) {
                return query == null || HISTORY_QUERY.matcher(query).matches();
            }
            return query == null && (route.equals(GRAMMAR + "catalog") || route.equals(GRAMMAR + "objectives")
                || route.equals(MISSIONS + "/active") || GET_MISSION.matcher(route).matches());
        }
        return "POST".equals(method) && query == null && (MISSIONS.equals(route)
            || POST_MISSION.matcher(route).matches());
    }
}

